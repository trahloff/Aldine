import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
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

/** Opens the project through a share link that lets people in without an account. */
async function guest(browser: Browser, baseURL: string, owner: Person, id: string, role: 'review' | 'view', options: BrowserContextOptions = {}) {
  expect((await owner.page.request.post(`/api/projects/${id}/links`, { data: { role, guests: true } })).ok()).toBeTruthy();
  const { token } = (await (await owner.page.request.get(`/api/projects/${id}`)).json()).share.links.at(-1);
  n += 1;
  const ctx = await browser.newContext({ baseURL, storageState: tourSeen(baseURL), extraHTTPHeaders: { 'x-forwarded-for': `203.0.115.${(n % 250) + 1}` }, ...options });
  const page = await ctx.newPage();
  await page.goto(`/p/${id}#link=${token}`);
  await page.getByTestId('guest-name').fill('Gus');
  await page.getByTestId('guest-join-submit').click();
  return { page, email: '' };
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

test('while the compiler does not answer, who cannot edit keeps the PDF, and a guest is told of no typeset', async ({ browser, baseURL }) => {
  const [owner, vera, phone] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Vera'), await person(browser, baseURL!, 'Pia', PHONE)];
  const id = await paper(owner, 'Poppies without a compiler');
  await invite(owner, id, vera, 'view');
  await invite(owner, id, phone, 'review');
  try {
    for (const { page } of [vera, phone]) {
      await page.route('**/compile', (r) => r.fulfill({ status: 503, json: { error: 'The typesetting service isn’t answering.' } }));
      await page.goto(`/p/${id}`);
      await expect(page.getByTestId('pdf-stale')).toContainText('Could not typeset. This PDF is out of date.', { timeout: 60_000 });
      await expect(pages(page)).toBeVisible();
      await page.unroute('**/compile');
      await page.getByTestId('pdf-retry').click();
      await expect(page.getByTestId('pdf-stale')).toHaveCount(0, { timeout: 60_000 });
      await expect(pages(page)).toBeVisible();
    }
    const gus = await guest(browser, baseURL!, owner, id, 'view');
    await expect(gus.page.getByTestId('pdf-stale')).toHaveText('This is the last typeset PDF. It may be older than the text.', { timeout: 60_000 });
    await gus.page.context().close();
  } finally {
    await close(owner, id, vera, phone);
  }
});

for (const mode of ['source', 'visual'] as const) {
  test(`words selected in the PDF are let go of by a right click in the ${mode} text`, async ({ browser, baseURL }) => {
    const owner = await person(browser, baseURL!, 'Olive');
    const id = await paper(owner, 'Right click in the text');
    const { page } = owner;
    try {
      await page.addInitScript((m) => { localStorage.setItem('aldine.layout', 'both'); localStorage.setItem('aldine.editorMode', m); }, mode);
      await page.goto(`/p/${id}`);
      const line = page.locator('.cm-line').filter({ hasText: 'We counted every petal' });
      await expect(line).toBeVisible();
      const quote = page.getByTestId('comment-quote');
      const rightClick = async () => {
        await selectInPdf(page, 'lean away from the evening');
        const box = (await line.boundingBox())!;
        await page.mouse.click(box.x + 30, box.y + box.height / 2, { button: 'right' });
      };

      // words selected in the text after it are the ones the comment is on
      await rightClick();
      await page.keyboard.press('Home');
      for (let i = 0; i < 'We counted'.length; i++) await page.keyboard.press('Shift+ArrowRight');
      await page.getByTestId('add-comment').click();
      await expect(quote).toHaveText('We counted');
      await page.keyboard.press('Escape');
      await expect(quote).toHaveCount(0);

      // and without any, the ones in the PDF do not come back: a system that
      // selects the word under a right click has that one
      await rightClick();
      await page.getByTestId('add-comment').click();
      await expect(quote.or(page.locator('.toast')).first()).toBeVisible();
      await expect(page.getByText('lean away from the evening', { exact: true }).and(quote)).toHaveCount(0);
    } finally {
      await close(owner, id);
    }
  });
}

test('on a phone someone who can edit starts on the text of a project without a PDF, and keeps their pane for the others', async ({ browser, baseURL }) => {
  const ed = await person(browser, baseURL!, 'Edda', PHONE);
  const [bare, done] = [await paper(ed, 'No PDF yet', false), await paper(ed, 'Has a PDF')];
  const { page } = ed;
  try {
    await page.route('**/compile', (r) => r.fulfill({ status: 503, json: { error: 'The compiler is down.' } }));
    await page.addInitScript(() => { if (!localStorage.getItem('aldine.phonePane')) localStorage.setItem('aldine.phonePane', 'pdf'); });
    await page.goto(`/p/${bare}`);
    await expect(page.locator('.cm-content')).toContainText('Tall poppies lean');
    await expect(code(page)).toBeVisible();
    await expect(page.getByTestId('phone-show-editor')).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => localStorage.getItem('aldine.phonePane'))).toBe('pdf');
    await page.unroute('**/compile');
    await page.goto(`/p/${done}`);
    await expect(pages(page)).toBeVisible({ timeout: 60_000 });
    await expect(code(page)).toBeHidden();
  } finally {
    await page.request.delete(`/api/projects/${done}?permanent=1`);
    await close(ed, bare);
  }
});

test('on a phone the tour shows someone who starts on the PDF where the files are, and gives the PDF back', async ({ browser, baseURL }) => {
  const [owner, rita] = [await person(browser, baseURL!, 'Olive'), await person(browser, baseURL!, 'Rita', PHONE)];
  const id = await paper(owner, 'Tour of the poppies');
  await invite(owner, id, rita, 'review');
  const { page } = rita;
  const card = page.getByTestId('tour-card');
  const start = async () => {
    await page.getByTestId('toolbar-more').click();
    await page.getByTestId('toolbar-more-sheet').getByTestId('menu-tour').click();
    await expect(card).toHaveAttribute('data-stop', 'files');
    await expect(page.getByTestId('phone-files')).toBeInViewport();
    await expect(code(page)).toBeVisible();
  };
  try {
    await page.goto(`/p/${id}`);
    await expect(pages(page)).toBeVisible({ timeout: 60_000 });
    await start();
    await page.getByTestId('tour-next').click();
    await expect(card).toHaveAttribute('data-stop', 'typeset');
    await expect(code(page)).toBeHidden();
    await page.getByTestId('tour-back').click();
    await expect(card).toHaveAttribute('data-stop', 'files');
    await expect(code(page)).toBeVisible();
    await page.getByTestId('tour-skip').click();
    await expect(code(page)).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('aldine.phonePane'))).toBeNull();

    // the person's own switch during the stop wins (the card is over it: by keyboard)
    await start();
    await page.getByTestId('phone-show-pdf').press('Space');
    await expect(card).toHaveAttribute('data-stop', 'typeset');
    await expect(code(page)).toBeHidden();
  } finally {
    await close(owner, id, rita);
  }
});

/**
 * A server of the test's own that can be started again. It typesets with the
 * suite's compiler, the only one with TeX on the build machines. That one
 * knows the suite's data folder, so this server's lies inside it, and a small
 * proxy puts the folder's name before each project path.
 */
async function ownStack() {
  const root = path.join(__dirname, '..', '..');
  const shared = path.join(root, '..', '.data-auth');
  fs.mkdirSync(shared, { recursive: true });
  const dir = fs.mkdtempSync(path.join(shared, 'reader-restart-'));
  const compiler = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const asked = body ? JSON.parse(body) : undefined;
    if (asked?.projectDir) asked.projectDir = path.join(path.basename(dir), 'data', asked.projectDir);
    try {
      const got = await fetch(`${process.env.COMPILER_URL || 'http://localhost:4020'}${req.url}`, { method: req.method, headers: { 'content-type': 'application/json' }, ...(asked ? { body: JSON.stringify(asked) } : {}) });
      res.writeHead(got.status, { 'content-type': got.headers.get('content-type') ?? 'application/json' }).end(Buffer.from(await got.arrayBuffer()));
    } catch { res.writeHead(502).end(); }
  });
  await new Promise<void>((r) => { compiler.listen(0, r); });
  const free = () => new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const { port } = s.address() as net.AddressInfo; s.close(() => r(port)); }); });
  const port = await free();
  const base = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, DATA_DIR: `${dir}/data` };
  for (const k of ['DATABASE_URL', 'REDIS_URL', 'BASE_PATH', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN', 'REMOTE_PROVIDERS', 'NODE_OPTIONS', 'SENTRY_DSN']) delete env[k];
  const up = (url: string) => expect.poll(() => fetch(url).then((r) => r.ok, () => false), { timeout: 150_000 }).toBe(true); // a cold start on a busy machine
  const stop = (c: ChildProcess) => new Promise<void>((r) => {
    if (c.exitCode !== null || c.signalCode !== null) { r(); return; }
    c.once('exit', () => r());
    c.kill('SIGTERM');
    setTimeout(() => c.kill('SIGKILL'), 15_000).unref();
  });
  fs.mkdirSync(`${dir}/data`);
  const start = async () => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: path.join(root, 'server'), stdio: 'ignore',
      env: { ...env, PORT: String(port), META_DIR: `${dir}/meta`, CACHE_DIR: `${dir}/cache`, COMPILER_URL: `http://localhost:${(compiler.address() as net.AddressInfo).port}`, AUTH_ENABLED: '1', ALDINE_TEST_HOOKS: '1', TRUST_PROXY: '1', RL_REGISTER_BURST: '200' },
    });
    await up(`${base}/api/health`);
    return child;
  };
  let server = await start();
  return {
    base,
    restart: async () => { await stop(server); server = await start(); },
    end: async () => { await stop(server); compiler.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

test('after the server has restarted, who cannot edit still starts on the PDF, a guest too', async ({ browser }) => {
  test.skip(!!process.env.ALDINE_AUTH_URL, 'starts servers of its own');
  test.setTimeout(400_000); // two cold starts
  const s = await ownStack();
  try {
    const [owner, vera, phone, other] = [await person(browser, s.base, 'Olive'), await person(browser, s.base, 'Vera'), await person(browser, s.base, 'Pia', PHONE), await person(browser, s.base, 'Sam')];
    const id = await paper(owner, 'Poppies after an update');
    await invite(owner, id, vera, 'view');
    await invite(owner, id, phone, 'review');
    await s.restart();
    // no new typeset ends while this looks, so what shows is the PDF from before
    for (const p of [vera, phone]) await p.page.route('**/compile', () => {});
    for (const { page } of [vera, phone]) {
      await watchText(page);
      await page.goto(`/p/${id}`);
    }
    const gus = await guest(browser, s.base, owner, id, 'view');
    for (const { page } of [vera, phone, gus]) {
      await expect(pages(page)).toBeVisible({ timeout: 60_000 });
      await expect(page.locator('.pdf-text').first()).toContainText('Tall poppies lean');
      await expect(code(page)).toHaveAttribute('data-loaded', 'true');
      await expect(code(page)).toBeHidden();
    }
    for (const { page } of [vera, phone]) expect(await textSeen(page)).toBe(0);

    // the answer is for those who may read the PDF, and only them
    const status = `/api/projects/${id}/compile-status?branch=main`;
    const { result, lastPdf } = await (await vera.page.request.get(status)).json();
    expect(result).toBeNull();
    expect((await vera.page.request.get(lastPdf.pdfUrl)).status()).toBe(200);
    const refused = await other.page.request.get(lastPdf.pdfUrl);
    expect(refused.ok()).toBe(false);
    expect((await other.page.request.get(status)).status()).toBe(refused.status());
    for (const p of [owner, vera, phone, other, gus]) await p.page.context().close();
  } finally {
    await s.end();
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
