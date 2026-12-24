import type { Browser, Page } from '@playwright/test';
import { test, expect, tourSeen } from '../fixtures';

/**
 * A co-author who has never seen Aldine: from the invitation or the share
 * link to a first comment, and the owner who finds it.
 */

const TEX = String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
Gardeners have long suspected that sunflowers lean towards warm walls. Few have measured it.

One row stood \emph{next to a brick wall}, the other in the open field.
\end{document}
`;
let n = 0;
const headers = () => ({ 'x-forwarded-for': `203.0.114.${(n = (n + 1) % 250) + 1}` });

async function newcomer(browser: Browser, baseURL: string, options: Parameters<Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext({ baseURL, storageState: tourSeen(baseURL), extraHTTPHeaders: headers(), ...options });
  return ctx.newPage();
}

async function paper(browser: Browser, baseURL: string, name: string) {
  const page = await newcomer(browser, baseURL);
  const email = `owner${Date.now()}${n}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Olive Owner' } })).ok()).toBeTruthy();
  const { id } = await (await page.request.post('/api/projects', { data: { name } })).json();
  expect((await page.request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: TEX } })).ok()).toBeTruthy();
  return { page, id: id as string, email };
}

const shareLink = async (page: Page, id: string, role: string) =>
  `/p/${id}#link=${(await (await page.request.post(`/api/projects/${id}/links`, { data: { role } })).json()).link.token}`;

/** Drags over `words` as they stand on one line of the PDF. */
async function selectInPdf(page: Page, words: string) {
  const span = page.locator('.pdf-text > span').filter({ hasText: words }).first();
  await expect(span).toBeVisible({ timeout: 60_000 });
  // a pane that changed its width lays its pages out again a moment later
  await expect(async () => {
    const box = await span.evaluate((el, w) => {
      el.scrollIntoView({ block: 'center' });
      // a press on selected words drags those instead, and the browser then drops the selection
      getSelection()?.removeAllRanges();
      const text = el.firstChild as Text, at = text.data.indexOf(w), r = document.createRange();
      r.setStart(text, at);
      r.setEnd(text, at + w.length);
      const b = r.getBoundingClientRect();
      return { l: b.left, r: b.right, y: b.top + b.height / 2 };
    }, words);
    await page.mouse.move(box.l + 1, box.y);
    await page.mouse.down();
    await page.mouse.move(box.r - 1, box.y, { steps: 8 });
    await page.mouse.up();
    expect(await page.evaluate(() => String(getSelection()))).toContain(words.slice(1, -1));
  }).toPass({ timeout: 20_000 });
}

test('a newcomer gets from the invitation to a first comment on the PDF, and the owner sees it', async ({ browser, baseURL }) => {
  const owner = await paper(browser, baseURL!, 'Sunflowers');
  const guest = await newcomer(browser, baseURL!);
  const email = `newcomer${Date.now()}@test.com`;
  try {
    // ---- the owner invites a reviewer ----
    await owner.page.goto(`/p/${owner.id}`);
    await owner.page.getByTestId('share-project').click();
    await owner.page.getByTestId('share-emails').fill(email);
    await owner.page.getByTestId('share-invite').click();
    await expect(owner.page.getByTestId('invite-row')).toHaveCount(1);
    const [inv] = await (await owner.page.request.get(`/api/projects/${owner.id}/invitations`)).json();
    expect((await owner.page.request.put(`/api/projects/${owner.id}/collaborators/${encodeURIComponent(email)}`, { data: { role: 'review' } })).ok()).toBeTruthy();
    await owner.page.getByTestId('share-done').click();

    // ---- the link: a wrong first guess, then an account ----
    await guest.goto(`/invite/${inv.id}`);
    await expect(guest.getByTestId('auth-info')).toContainText(`Olive Owner invited ${email} to a project.`);
    await expect(guest.getByTestId('auth-password')).toBeFocused();
    await guest.keyboard.type('a-new-password');
    await guest.keyboard.press('Enter');
    await expect(guest.getByTestId('auth-error')).toContainText('If you have no account here yet, choose Create an account.');
    await guest.getByTestId('auth-switch').click();
    await expect(guest.getByTestId('auth-name')).toBeFocused();
    await guest.keyboard.type('Nora Newcomer');
    await guest.getByTestId('auth-password').fill('a-new-password');
    await guest.getByTestId('auth-submit').click();
    await expect(guest.getByTestId('invite-unconfirmed')).toBeVisible();
    const { link } = await (await guest.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
    await guest.goto(link);
    await expect(guest.getByTestId('invite-pending')).toContainText('Accept to open the paper, comment on it and suggest changes.');
    await guest.getByTestId('invite-accept').click();

    // ---- the first comment, from the page itself ----
    await expect(guest.getByTestId('view-only-note')).toContainText('Select words in the text or in the PDF, then choose Comment.');
    await selectInPdf(guest, 'sunflowers lean towards');
    await guest.getByTestId('add-comment').click();
    await expect(guest.getByTestId('comment-quote')).toHaveText('sunflowers lean towards');
    await expect(guest.getByTestId('comment-reach')).toContainText('Everyone in this project can see it.');
    await guest.keyboard.type('Which species?');
    await guest.getByTestId('comment-submit').click();
    await expect(guest.getByTestId('review-panel')).toContainText('Which species?');

    // ---- the owner, still in the project, sees it without a reload and answers ----
    await expect(owner.page.getByTestId('tab-review')).toHaveAccessibleName(/1 open thread/);
    await owner.page.getByTestId('tab-review').click();
    const card = owner.page.getByTestId('review-panel').locator('[data-comment-card]');
    await expect(card).toContainText('Which species?');
    await expect(card).toContainText('Nora Newcomer');
    await card.locator('textarea').fill('Helianthus annuus.');
    await card.locator('textarea').press('Enter');
    await expect(guest.getByTestId('review-panel')).toContainText('Helianthus annuus.');
  } finally {
    await owner.page.request.delete(`/api/projects/${owner.id}?permanent=1`);
    await owner.page.context().close();
    await guest.context().close();
  }
});

test('a share link says what it opens before anyone signs up, and one that does not work says why', async ({ browser, baseURL }) => {
  const owner = await paper(browser, baseURL!, 'Linked sunflowers');
  const page = await newcomer(browser, baseURL!);
  try {
    const url = await shareLink(owner.page, owner.id, 'review');
    // cut short by a mail program
    await page.goto(url.slice(0, -9));
    await expect(page.getByTestId('share-link-problem-text')).toContainText('Check that you copied all of it');
    await page.getByTestId('share-link-sign-in').click();
    await expect(page.locator('.login__title')).toHaveText('Sign in to open the project.');
    // with more behind it than was copied, or its # escaped: it says so as well, and nothing is guessed
    for (const odd of [`${url}.`, `${url}A`, url.replace('#', '%23')]) {
      await page.goto('about:blank');
      await page.goto(odd);
      await expect(page.getByTestId('share-link-problem-text'), odd).toContainText('This share link does not work.');
    }
    await page.goto('about:blank');
    await page.goto(url);
    await expect(page.locator('.login__title')).toHaveText('Sign in to open “Linked sunflowers”.');
    await expect(page.getByTestId('auth-info')).toContainText('You can read it, comment on it and suggest changes.');
    await page.getByTestId('auth-switch').click();
    await expect(page.locator('.login__title')).toHaveText('Create an account to open “Linked sunflowers”.');
    await page.getByTestId('auth-name').fill('Lina Link');
    await page.getByTestId('auth-email').fill(`lina${Date.now()}@test.com`);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('view-only-note')).toContainText('You can review this project');
    // turned off: someone without an account hears it before making one
    const { share } = await (await owner.page.request.get(`/api/projects/${owner.id}`)).json();
    expect((await owner.page.request.delete(`/api/projects/${owner.id}/links/${share.links[0].id}`)).ok()).toBeTruthy();
    const late = await newcomer(browser, baseURL!);
    await late.goto(url);
    await expect(late.getByTestId('share-link-problem-text')).toHaveText('The owner turned this share link off. Ask them for a new one.');
    await late.context().close();
  } finally {
    await owner.page.request.delete(`/api/projects/${owner.id}?permanent=1`);
    await owner.page.context().close();
    await page.context().close();
  }
});

test('words selected in the PDF alone are commented on where they are, and the PDF stays', async ({ browser, baseURL }) => {
  const { page, id } = await paper(browser, baseURL!, 'PDF comments');
  try {
    await page.goto(`/p/${id}`);
    await expect(page.locator('.pdf-text > span').first()).toBeAttached({ timeout: 60_000 });
    await page.getByTestId('layout-pdf').click();
    await expect(page.getByTestId('code-pane')).toBeHidden();
    await page.getByTestId('sidebar-collapse').click();
    // a caret or a selection in the text does not count once words are selected in the PDF
    await selectInPdf(page, 'lean towards warm walls');
    await page.getByTestId('add-comment').click();
    await expect(page.getByTestId('comment-quote')).toHaveText('lean towards warm walls');
    await page.getByTestId('comment-body').fill('How warm?');
    await page.getByTestId('comment-submit').click();
    await expect(page.locator('.toast').filter({ hasText: 'Comment added. Everyone in this project can see it.' })).toBeVisible();
    await expect(page.getByTestId('code-pane')).toBeHidden();
    await page.getByTestId('comment-added-show').click();
    await expect(page.getByTestId('review-panel')).toContainText('How warm?');
    const [c] = await (await page.request.get(`/api/projects/${id}/comments?branch=main`)).json();
    expect(TEX.slice(c.anchor.from, c.anchor.to)).toBe('lean towards warm walls');
    // those words have their comment: the next one needs words selected again
    await page.getByTestId('add-comment').click();
    await expect(page.locator('.toast').filter({ hasText: 'Select the words you want to comment on' })).toBeVisible();
    await expect(page.getByTestId('comment-quote')).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/projects/${id}?permanent=1`);
    await page.context().close();
  }
});

test('words of the PDF that are not surely in the text get no comment, and nor does another file', async ({ browser, baseURL }) => {
  const { page, id } = await paper(browser, baseURL!, 'PDF refusals');
  const quote = page.getByTestId('comment-quote'), toast = (text: string) => page.locator('.toast').filter({ hasText: text });
  const comment = async () => { await selectInPdf(page, 'sunflowers lean towards'); await page.getByTestId('add-comment').click(); };
  try {
    expect((await page.request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'notes.tex', content: 'Gardeners have long suspected that sunflowers lean towards warm walls.' } })).ok()).toBeTruthy();
    await page.goto(`/p/${id}`);
    await expect(page.locator('.pdf-text > span').first()).toBeAttached({ timeout: 60_000 });

    // SyncTeX names a file outside the project: the open one holds these words, yet they are not from there
    await page.route('**/synctex', (r) => r.fulfill({ json: { records: [{ input: '.aldine-out/main.bbl', line: 4 }] } }));
    await comment();
    const unsure = toast('Aldine is not sure where these words stand in the text');
    await expect(unsure).toBeVisible();
    await expect(quote).toHaveCount(0);
    // the same again: one notice, and all of it can be read on a phone
    await comment();
    await page.waitForTimeout(300);
    await expect(unsure).toHaveCount(1);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await unsure.locator('.toast__text').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1280, height: 720 });

    // no answer from SyncTeX: the words around them tell the place
    await page.unroute('**/synctex');
    await page.route('**/synctex', (r) => r.fulfill({ json: { records: [] } }));
    await comment();
    await expect(quote).toHaveText('sunflowers lean towards');
    await page.keyboard.press('Escape');
    await expect(quote).toHaveCount(0);

    // a slow answer is announced, and another file opened meanwhile gets no comment
    await page.unroute('**/synctex');
    let answer = () => {};
    const asked = new Promise<void>((ok) => { answer = ok; });
    await page.route('**/synctex', async (r) => { await asked; await r.continue(); });
    await comment();
    await expect(toast('Looking for these words in the text…')).toBeVisible();
    await page.getByTestId('file-notes.tex').click();
    await expect(page.locator('.cm-content')).not.toContainText('documentclass');
    answer();
    await expect(toast('You opened another file before Aldine had found these words')).toBeVisible();
    await expect(toast('Looking for these words in the text…')).toHaveCount(0);
    await expect(quote).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/projects/${id}?permanent=1`);
    await page.context().close();
  }
});

test('words beside a note that is switched off are commented on, and a refusal names the note', async ({ browser, baseURL }) => {
  const { page, id } = await paper(browser, baseURL!, 'Silent notes');
  const quote = page.getByTestId('comment-quote');
  const tex = String.raw`\documentclass{article}
\newcommand{\ownernote}[1]{}
\begin{document}
The plants were watered daily and stood in the open field. We measured the angle \ownernote{ask Bea} in every plot at noon.

Shade had little effect on the growth of the leaves \ownernote{this is not sure} in the second group of plants.
\end{document}
`;
  try {
    expect((await page.request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: tex } })).ok()).toBeTruthy();
    await page.goto(`/p/${id}`);
    await selectInPdf(page, 'measured the angle');
    await page.getByTestId('add-comment').click();
    await expect(quote).toHaveText('measured the angle');
    await page.keyboard.press('Escape');
    await expect(quote).toHaveCount(0);
    await selectInPdf(page, 'growth of the leaves');
    await page.getByTestId('add-comment').click();
    await expect(page.locator('.toast').filter({ hasText: 'A note or command beside these words is not in the PDF' })).toBeVisible();
    await expect(quote).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/projects/${id}?permanent=1`);
    await page.context().close();
  }
});

test('a sentence that stands twice is commented on where it was selected, or not at all', async ({ browser, baseURL }) => {
  const { page, id } = await paper(browser, baseURL!, 'Twins');
  const put = async (path: string, content: string) => expect((await page.request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
  const doc = (body: string) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
  const quote = page.getByTestId('comment-quote'), twin = 'The effect was significant in the first year';
  try {
    // one file per section: SyncTeX names the next one for the start of a file's last paragraph
    const intro = `\\section{Introduction}\n${twin}. We measured it in every plot.\n`;
    await put('intro.tex', intro);
    await put('method.tex', `\\section{Method}\nThe stems were tied to a stake. ${twin}. We measured it at noon.\n`);
    await put('main.tex', doc('\\input{intro}\n\\input{method}'));
    await page.goto(`/p/${id}`);
    await selectInPdf(page, twin);
    await page.getByTestId('add-comment').click();
    await expect(quote).toHaveText(twin);
    await page.getByTestId('comment-body').fill('Which year?');
    await page.getByTestId('comment-submit').click();
    await expect(quote).toHaveCount(0);
    const [c] = await (await page.request.get(`/api/projects/${id}/comments?branch=main`)).json();
    expect([c.file, c.anchor.from]).toEqual(['intro.tex', intro.indexOf(twin)]);

    // the PDF is one edit behind: the selected sentence is gone, its twin is not
    const first = 'In the first group, the plants were watered daily.', second = `In the second group, the plants were left dry. ${twin}. We then moved them indoors.`;
    await put('main.tex', doc(`${first} ${twin}. We then repeated the test.\n\n${second}`));
    await page.goto(`/p/${id}`);
    await expect(page.locator('.pdf-text')).toContainText(['first group'], { timeout: 60_000 });
    // the page comes back with the file of the comment open
    await page.getByTestId('file-main.tex').click();
    await expect(page.getByTestId('code-pane')).toContainText('first group');
    await put('main.tex', doc(`${first} We then repeated the test.\n\n${second}`));
    await expect(page.getByTestId('code-pane')).toContainText('daily. We then');
    await selectInPdf(page, 'The effect was significant');
    await page.getByTestId('add-comment').click();
    await expect(page.locator('.toast').filter({ hasText: 'Aldine is not sure where these words stand in the text' })).toBeVisible();
    await expect(quote).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/projects/${id}?permanent=1`);
    await page.context().close();
  }
});

test('a copy of a whole paragraph gets no comment meant for the one it was copied from', async ({ browser, baseURL }) => {
  const { page, id } = await paper(browser, baseURL!, 'Copies');
  const put = async (body: string) => expect((await page.request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n` } })).ok()).toBeTruthy();
  const quote = page.getByTestId('comment-quote'), code = page.getByTestId('code-pane');
  try {
    // both paragraphs alike, the first one edited since the PDF was made
    const same = 'All procedures followed the guidelines of the university and were approved in advance. Participants were recruited online and paid five euros. They gave their consent before the study began. Each session took twenty minutes and was supervised by one of the authors. Nobody was told the purpose of the study until the very end.';
    const both = (first: string) => `\\section{Experiment 1}\n${first}\n\n\\section{Experiment 2}\n${same}`;
    await put(both(same));
    await page.goto(`/p/${id}`);
    await expect(page.locator('.pdf-text')).toContainText(['Experiment 1'], { timeout: 60_000 });
    await expect(code).toContainText('Experiment 1');
    await put(both(same.replace('their consent', 'written consent')));
    await expect(code).toContainText('written consent');
    await selectInPdf(page, 'their consent before');
    await page.getByTestId('add-comment').click();
    await expect(page.locator('.toast').filter({ hasText: 'Aldine is not sure where these words stand in the text' })).toBeVisible();
    await expect(quote).toHaveCount(0);

    // the twin's neighbours begin with a formula
    const twin = 'The untied stems were measured every day at noon by two people using a wooden protractor.', text = `The rows ran from north to south. ${twin}\n\n\\newpage\nLeaves were counted once a week. The plots were watered at a distance of $x = 12$.\n${twin}`;
    await put(text);
    await page.goto(`/p/${id}`);
    await expect(page.locator('.pdf-text').first()).toContainText('The rows ran', { timeout: 60_000 });
    await expect(code).toContainText('The rows ran');
    await selectInPdf(page, 'day at noon');
    await page.getByTestId('add-comment').click();
    await expect(quote).toHaveText('day at noon');
    await page.getByTestId('comment-body').fill('Which noon?');
    await page.getByTestId('comment-submit').click();
    await expect(quote).toHaveCount(0);
    const [c] = await (await page.request.get(`/api/projects/${id}/comments?branch=main`)).json();
    expect(c.anchor.from).toBe(`\\documentclass{article}\n\\begin{document}\n${text}`.indexOf('day at noon'));
  } finally {
    await page.request.delete(`/api/projects/${id}?permanent=1`);
    await page.context().close();
  }
});

test('where people only sign in through the organisation, nobody is told to create an account', async ({ browser, baseURL }) => {
  const owner = await paper(browser, baseURL!, 'Single sign-on');
  const page = await newcomer(browser, baseURL!), to = `sso${Date.now()}@test.com`;
  try {
    await page.route('**/api/auth/me', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...(await res.json()), passwordAuth: false } }); });
    await page.goto(await shareLink(owner.page, owner.id, 'review'));
    await expect(page.getByTestId('auth-info')).toHaveText('You’re invited to this project. You can read it, comment on it and suggest changes.');
    const { invitations: [inv] } = await (await owner.page.request.post(`/api/projects/${owner.id}/invitations`, { data: { to, role: 'review' } })).json();
    await page.goto(`/invite/${inv.id}`);
    await expect(page.getByTestId('auth-info')).toHaveText(`Olive Owner invited ${to} to a project. Sign in with that address to see it.`);
  } finally {
    await owner.page.request.delete(`/api/projects/${owner.id}?permanent=1`);
    await owner.page.context().close();
    await page.context().close();
  }
});

test('on a phone, the link in a comment email opens the thread, ready for an answer', async ({ browser, baseURL }) => {
  const { page: owner, id, email } = await paper(browser, baseURL!, 'Phone comments');
  const quote = 'Few have measured it.', from = TEX.indexOf(quote);
  const page = await newcomer(browser, baseURL!, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  try {
    const c = await (await owner.request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + quote.length, quote }, body: 'Do you know a source?' } })).json();
    await page.goto(`/p/${id}?comment=${c.id}`);
    await expect(page.locator('.login__title')).toHaveText('Sign in to open the comment.');
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    const card = page.getByTestId(`comment-${c.id}`);
    await expect(card).toBeInViewport({ timeout: 20_000 });
    await expect(card.getByTestId(`reply-${c.id}`)).toBeInViewport();
    // its passage is one tap away
    await card.locator('.review__anchor').tap();
    await expect(page.locator('.cm-content')).toBeInViewport();
    await expect(card).not.toBeInViewport();

    // the caret was left in that passage: the link to another thread still marks the other
    await page.locator('.cm-line', { hasText: 'Few have measured it.' }).tap();
    await expect(page.locator('.cm-content')).toBeFocused();
    const rest = 'One row stood', at = TEX.indexOf(rest);
    const other = await (await owner.request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from: at, to: at + rest.length, quote: rest }, body: 'Only one?' } })).json();
    await page.goto('/');
    await page.goto(`/p/${id}?comment=${other.id}`);
    const second = page.getByTestId(`comment-${other.id}`);
    await expect(second).toHaveAttribute('aria-current', 'true', { timeout: 20_000 });
    await expect(page.locator('.cm-comment, .cm-comment-range').first()).toBeAttached();
    await page.waitForTimeout(500);
    await expect(second).toHaveAttribute('aria-current', 'true');
    await expect(second).toBeInViewport();
    await expect(card).not.toHaveAttribute('aria-current', 'true');
  } finally {
    await owner.request.delete(`/api/projects/${id}?permanent=1`);
    await owner.context().close();
    await page.context().close();
  }
});
