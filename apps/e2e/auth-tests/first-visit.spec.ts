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
    // whole, with the full stop of the sentence it stood in
    await page.goto('about:blank');
    await page.goto(`${url}.`);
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
    await expect(page.locator('.toast')).toContainText('Comment added. Everyone in this project can see it.');
    await expect(page.getByTestId('code-pane')).toBeHidden();
    await page.getByTestId('comment-added-show').click();
    await expect(page.getByTestId('review-panel')).toContainText('How warm?');
    const [c] = await (await page.request.get(`/api/projects/${id}/comments?branch=main`)).json();
    expect(TEX.slice(c.anchor.from, c.anchor.to)).toBe('lean towards warm walls');
  } finally {
    await page.request.delete(`/api/projects/${id}?permanent=1`);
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
  } finally {
    await owner.request.delete(`/api/projects/${id}?permanent=1`);
    await owner.context().close();
    await page.context().close();
  }
});
