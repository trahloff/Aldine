import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import { test, expect, tourSeen } from '../fixtures';

/**
 * What someone who reads, comments or suggests, and cannot edit, sees first:
 * the PDF, never LaTeX code they did not ask for. And their way to a comment.
 */

const TEX = String.raw`\documentclass{article}
\newcommand{\plot}{plot}
\begin{document}
\section{Introduction}
Tall poppies lean away from the evening wind. Few have measured it.

\newpage
\section{Method}
We counted every petal twice before breakfast.
\end{document}
`;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;
let n = 0;

async function person(browser: Browser, baseURL: string, name: string, options: BrowserContextOptions = {}) {
  n += 1;
  const ctx = await browser.newContext({ baseURL, storageState: tourSeen(baseURL), extraHTTPHeaders: { 'x-forwarded-for': `203.0.115.${(n % 250) + 1}` }, ...options });
  const page = await ctx.newPage();
  const email = `${name.toLowerCase()}${Date.now()}${n}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  expect((await page.request.post('/api/auth/confirm-email', { data: { token: new URL(link, 'http://x').searchParams.get('confirm_email') } })).ok()).toBeTruthy();
  return { page, email };
}
type Person = Awaited<ReturnType<typeof person>>;

async function paper(owner: Person, name: string, typeset = true) {
  const { id } = await (await owner.page.request.post('/api/projects', { data: { name, files: { 'main.tex': TEX } } })).json();
  if (typeset) expect((await (await owner.page.request.post(`/api/projects/${id}/compile`, { data: { branch: 'main' } })).json()).pdfUrl).toBeTruthy();
  return id as string;
}

async function invite(owner: Person, id: string, who: Person, role: 'review' | 'view') {
  expect((await owner.page.request.post(`/api/projects/${id}/invitations`, { data: { to: who.email, role } })).ok()).toBeTruthy();
  const invites = await (await who.page.request.get('/api/invitations')).json();
  const mine = invites.find((i: { project: { id: string } }) => i.project.id === id);
  expect((await who.page.request.post(`/api/invitations/${mine.id}/accept`)).ok()).toBeTruthy();
}

const comment = async (by: Person, id: string, quote: string, body: string) => {
  const from = TEX.indexOf(quote);
  const res = await by.page.request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + quote.length, quote }, body } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as string;
};

const code = (page: Page) => page.getByTestId('code-pane');
const pages = (page: Page) => page.locator('.pdf-text > span').first();

/** Notes every time the text pane is on screen, from the first paint on. */
const watchText = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { textSeen: number };
  w.textSeen = 0;
  const look = () => {
    const el = document.querySelector('#editor-pane');
    if (el && getComputedStyle(el).visibility !== 'hidden') w.textSeen++;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
});
const textSeen = (page: Page) => page.evaluate(() => (window as unknown as { textSeen: number }).textSeen);

async function selectInPdf(page: Page, words: string) {
  const span = page.locator('.pdf-text > span').filter({ hasText: words }).first();
  await expect(span).toBeVisible({ timeout: 60_000 });
  let at = { x: 0, y: 0 };
  await expect(async () => {
    const box = await span.evaluate((el, w) => {
      el.scrollIntoView({ block: 'center' });
      getSelection()?.removeAllRanges();
      const text = el.firstChild as Text, i = text.data.indexOf(w), r = document.createRange();
      r.setStart(text, i);
      r.setEnd(text, i + w.length);
      const b = r.getBoundingClientRect();
      return { l: b.left, r: b.right, y: b.top + b.height / 2 };
    }, words);
    await page.mouse.move(box.l + 1, box.y);
    await page.mouse.down();
    await page.mouse.move(box.r - 1, box.y, { steps: 8 });
    await page.mouse.up();
    expect(await page.evaluate(() => String(getSelection()))).toContain(words.slice(1, -1));
    at = { x: (box.l + box.r) / 2, y: box.y };
  }).toPass({ timeout: 20_000 });
  return at;
}

async function close(owner: Person, id: string, ...others: Person[]) {
  await owner.page.request.delete(`/api/projects/${id}?permanent=1`);
  for (const p of [owner, ...others]) await p.page.context().close();
}

for (const role of ['view', 'review'] as const) {
  test(`someone who can ${role} starts on the PDF, gets to the text in one press, and finds their choice again`, async ({ browser, baseURL }) => {
    const [owner, reader] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Rhea')];
    const id = await paper(owner, 'Poppies');
    await invite(owner, id, reader, role);
    const { page } = reader;
    try {
      await watchText(page);
      await page.goto(`/p/${id}`);
      await expect(pages(page)).toBeVisible({ timeout: 60_000 });
      await expect(code(page)).toHaveAttribute('data-loaded', 'true');
      await expect(code(page)).toBeHidden();
      expect(await textSeen(page)).toBe(0);
      await expect(page.getByTestId('layout-pdf')).toHaveAttribute('aria-checked', 'true');

      // no choice was made: the next visit is the same
      await page.reload();
      await expect(pages(page)).toBeVisible({ timeout: 60_000 });
      await expect(code(page)).toBeHidden();

      // the text comes as it reads, beside the PDF, and stays chosen
      await page.getByTestId('show-text').click();
      await expect(code(page)).toBeVisible();
      await expect(page.getByTestId('mode-visual')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.cm-content')).not.toContainText('\\section');
      await expect(page.getByTestId('show-text')).toHaveCount(0);
      await expect(page.getByTestId('layout-both')).toBeFocused();
      await expect(page.getByTestId('preview')).toBeVisible();
      await page.reload();
      await expect(code(page)).toBeVisible();

      // Source, chosen, is what they get from then on
      await page.getByTestId('layout-pdf').click();
      await page.getByTestId('mode-source').click();
      await expect(page.locator('.cm-content')).toContainText('\\documentclass');
      await expect(code(page)).toBeVisible();
      await page.reload();
      await expect(page.locator('.cm-content')).toContainText('\\documentclass');
      await expect(code(page)).toBeVisible();
    } finally {
      await close(owner, id, reader);
    }
  });
}

test('without a PDF someone who cannot edit starts on the readable text, and it stays when the PDF arrives', async ({ browser, baseURL }) => {
  const [owner, desk, phone] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Dora'), await person(browser, baseURL!, 'Pia', PHONE)];
  const id = await paper(owner, 'Not typeset yet', false);
  await invite(owner, id, desk, 'view');
  await invite(owner, id, phone, 'review');
  try {
    // nothing typesets by itself, so there is no PDF for as long as this looks
    for (const p of [desk, phone]) await p.page.route('**/compile', (r) => r.fulfill({ status: 503, json: { error: 'The compiler is down.' } }));
    for (const { page } of [desk, phone]) {
      await page.goto(`/p/${id}`);
      await expect(page.locator('.cm-content')).toContainText('Tall poppies lean');
      await expect(code(page)).toBeVisible();
      await expect(page.locator('.cm-content')).not.toContainText('\\section');
    }
    await phone.page.unroute('**/compile');
    await phone.page.getByTestId('typeset-button').click();
    await expect(phone.page.getByTestId('preview')).toHaveAttribute('data-pdf', /.+/, { timeout: 60_000 });
    await expect(code(phone.page)).toBeVisible();
  } finally {
    await close(owner, id, desk, phone);
  }
});

test('on a phone a reviewer starts on the PDF, and the chosen pane survives a reload for everyone', async ({ browser, baseURL }) => {
  const [owner, rita, ed] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Rita', PHONE), await person(browser, baseURL!, 'Edda', PHONE)];
  const id = await paper(owner, 'Poppies on a phone');
  await invite(owner, id, rita, 'review');
  const own = await paper(ed, 'My own poppies');
  try {
    const { page } = rita;
    await watchText(page);
    await page.goto(`/p/${id}`);
    await expect(pages(page)).toBeVisible({ timeout: 60_000 });
    await expect(code(page)).toHaveAttribute('data-loaded', 'true');
    expect(await textSeen(page)).toBe(0);
    await page.getByTestId('phone-show-editor').click();
    await expect(page.locator('.cm-content')).toContainText('Tall poppies lean');
    await expect(page.locator('.cm-content')).not.toContainText('\\section');
    await page.reload();
    await expect(code(page)).toBeVisible();
    await expect(page.getByTestId('phone-show-editor')).toHaveAttribute('aria-checked', 'true');

    // someone who can edit: the text first, as before, then what they chose
    await ed.page.goto(`/p/${own}`);
    await expect(ed.page.locator('.cm-content')).toContainText('\\documentclass');
    await expect(code(ed.page)).toBeVisible();
    await ed.page.getByTestId('phone-show-pdf').click();
    await expect(code(ed.page)).toBeHidden();
    await ed.page.reload();
    await expect(pages(ed.page)).toBeVisible({ timeout: 60_000 });
    await expect(code(ed.page)).toBeHidden();
    // a link to a line still shows it
    await ed.page.goto(`/p/${own}?file=main.tex&line=9`);
    await expect(ed.page.locator('.cm-line').filter({ hasText: 'We counted every petal' })).toBeInViewport();
    await ed.page.request.delete(`/api/projects/${own}?permanent=1`);
  } finally {
    await close(owner, id, rita, ed);
  }
});

test('links to a line and to a comment open that place for a reader, and are not taken for a choice', async ({ browser, baseURL }) => {
  const [owner, reader] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Lea')];
  const id = await paper(owner, 'Linked poppies');
  await invite(owner, id, reader, 'review');
  const thread = await comment(owner, id, 'counted every petal', 'Which petals?');
  const { page } = reader;
  const line = page.locator('.cm-line').filter({ hasText: 'We counted every petal' });
  try {
    await page.goto(`/p/${id}?file=main.tex&line=9`);
    await expect(line).toBeInViewport();
    await page.goto(`/p/${id}?comment=${thread}`);
    await expect(line).toBeInViewport();
    await expect(page.getByTestId(`comment-${thread}`)).toBeInViewport();
    await page.goto(`/p/${id}`);
    await expect(pages(page)).toBeVisible({ timeout: 60_000 });
    await expect(code(page)).toBeHidden();
    // from the card in the panel, too
    await page.getByTestId('tab-review').click();
    await page.getByTestId(`comment-${thread}`).getByText('counted every petal').first().click();
    await expect(line).toBeInViewport();
  } finally {
    await close(owner, id, reader);
  }
});

test('a role that changes while the project is open moves no pane', async ({ browser, baseURL }) => {
  const [owner, ben] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Ben')];
  const id = await paper(owner, 'Changing roles');
  await invite(owner, id, ben, 'view');
  const role = async (to: string) => expect((await owner.page.request.put(`/api/projects/${id}/collaborators/${encodeURIComponent(ben.email)}`, { data: { role: to } })).ok()).toBeTruthy();
  const { page } = ben;
  try {
    await page.goto(`/p/${id}`);
    await expect(pages(page)).toBeVisible({ timeout: 60_000 });
    await role('edit');
    await expect(page.getByTestId('view-only-note')).toHaveCount(0, { timeout: 30_000 });
    await expect(code(page)).toBeHidden();
    await page.reload();
    await expect(code(page)).toBeVisible();
    await expect(page.locator('.cm-content')).toContainText('\\documentclass');
    await role('view');
    await expect(page.getByTestId('view-only-note')).toBeVisible({ timeout: 30_000 });
    await expect(code(page)).toBeVisible();
    await expect(page.locator('.cm-content')).toContainText('\\documentclass');
  } finally {
    await close(owner, id, ben);
  }
});

test('the comment button says Comment, and a right click in the PDF keeps the words for it', async ({ browser, baseURL }) => {
  const [owner, rita] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Rita')];
  const id = await paper(owner, 'Right click');
  await invite(owner, id, rita, 'review');
  const { page } = rita;
  try {
    await page.goto(`/p/${id}`);
    await expect(page.getByTestId('view-only-note')).toContainText('then choose Comment.');
    await expect(page.getByTestId('add-comment')).toHaveText('Comment');
    for (const press of ['right', 'control'] as const) {
      const at = await selectInPdf(page, 'lean away from the evening');
      if (press === 'right') await page.mouse.click(at.x, at.y, { button: 'right' });
      else if (process.platform === 'darwin') { await page.keyboard.down('Control'); await page.mouse.click(at.x, at.y); await page.keyboard.up('Control'); }
      await page.keyboard.press('Escape');
      await page.getByTestId('add-comment').click();
      await expect(page.getByTestId('comment-quote')).toHaveText('lean away from the evening');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('comment-quote')).toHaveCount(0);
    }
    // a plain click elsewhere in the pages still lets go of them
    const at = await selectInPdf(page, 'lean away from the evening');
    await page.mouse.click(at.x, at.y + 80);
    await page.getByTestId('add-comment').click();
    await expect(page.locator('.toast').filter({ hasText: 'Then choose Comment again.' })).toBeVisible();

    // a window with no room for the button: the notice names the row that is there
    await page.setViewportSize({ width: 880, height: 800 });
    await expect(page.getByTestId('view-only-note')).toContainText('open the … menu and choose Comment on the selection.');
    await page.getByTestId('toolbar-more').click();
    await expect(page.getByTestId('more-comment')).toHaveText('Comment on the selection');
  } finally {
    await close(owner, id, rita);
  }
});

for (const [where, options] of [['a phone', PHONE], ['a desktop', {}]] as const) {
  test(`Show, after a comment or a suggestion, goes to the new thread on ${where}`, async ({ browser, baseURL }) => {
    const [owner, rita] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Rita', options)];
    const id = await paper(owner, 'Long list');
    await invite(owner, id, rita, 'review');
    for (let i = 0; i < 12; i++) await comment(owner, id, 'Tall poppies', `Remark ${i}, about poppies`);
    const { page } = rita;
    const phone = where === 'a phone';
    try {
      await page.goto(`/p/${id}`);
      await expect(page.locator('.pdf-text > span').first()).toBeAttached({ timeout: 60_000 });
      if (phone) await expect(page.getByTestId('view-only-note')).toContainText('then open the … menu and choose Comment on the selection.');
      else await page.getByTestId('sidebar-collapse').click();
      for (const [words, suggestion] of [['counted every petal', ''], ['twice before breakfast', 'three times before noon']]) {
        // a finger's long press is the system's: the selection it leaves is set here
        await page.evaluate((w) => {
          const span = [...document.querySelectorAll('.pdf-text > span')].find((el) => el.textContent!.includes(w))!;
          const text = span.firstChild as Text, i = text.data.indexOf(w);
          getSelection()!.setBaseAndExtent(text, i, text, i + w.length);
        }, words);
        // a phone has two … menus over the PDF: either will do
        const menu = suggestion ? 'pdf-more' : 'toolbar-more', row = suggestion ? 'pdf-more-comment' : 'more-comment';
        if (phone) { await page.getByTestId(menu).click(); await page.getByTestId(row).click(); } else await page.getByTestId('add-comment').click();
        await expect(page.getByTestId('comment-quote')).toHaveText(words);
        await page.getByTestId('comment-body').fill(`About ${words}`);
        if (suggestion) {
          await page.getByTestId('comment-suggest-toggle').click();
          await page.getByTestId('comment-suggestion').fill(suggestion);
        }
        await page.getByTestId('comment-submit').click();
        await page.getByTestId('comment-added-show').click();
        const card = page.locator('[data-comment-card]').filter({ hasText: `About ${words}` });
        await expect(card).toHaveAttribute('aria-current', 'true');
        await expect(card).toBeInViewport({ ratio: 0.9 });
        if (phone) await page.keyboard.press('Escape');
        else await page.getByTestId('sidebar-collapse').click();
        await expect(card).not.toBeInViewport();
      }
    } finally {
      await close(owner, id, rita);
    }
  });
}
