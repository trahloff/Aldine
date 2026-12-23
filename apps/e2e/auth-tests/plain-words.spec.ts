import { test, expect } from '../fixtures';

/** What accounts change about words a person reads: who History names for a
 *  file that reached the project without typing, who is told how to install a
 *  package, and names the admin page cuts off. */
type Browser = import('@playwright/test').Browser;
const uniq = (tag: string) => `${tag}${Date.now()}${Math.floor(Math.random() * 1000)}`;

/** The admin account may exist from an earlier spec, which gave it this password too. */
async function account(browser: Browser, email: string, name: string, ip: string) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  const data = { email, password: 'password123', name };
  if (!(await page.request.post('/api/auth/register', { data })).ok()) {
    expect((await page.request.post('/api/auth/login', { data })).ok()).toBeTruthy();
  }
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  if (link) await page.request.post('/api/auth/confirm-email', { data: { token: new URL(link, 'http://x').searchParams.get('confirm_email') } });
  return { ctx, page };
}

test('History names who uploaded a file', async ({ browser }) => {
  test.setTimeout(120_000);
  const ada = await account(browser, `${uniq('uploader')}@test.com`, 'Ada Uploader', '203.0.113.91');
  const proj = await (await ada.page.request.post('/api/projects', { data: { name: 'Upload Names' } })).json();
  try {
    await ada.page.goto(`/p/${proj.id}`);
    await expect(ada.page.getByTestId('file-tree')).toBeVisible();
    await ada.page.locator('[data-testid="upload-input"]').setInputFiles({ name: 'data.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') });
    type Entry = { message: string; author: string };
    await expect.poll(async () => {
      const log: Entry[] = await (await ada.page.request.get(`/api/projects/${proj.id}/log?branch=main`)).json();
      return log.find((e) => e.message === 'aldine: autosave')?.author ?? null;
    }, { timeout: 60_000, intervals: [1000] }).toBe('Ada Uploader');
    await ada.page.getByTestId('tab-history').click();
    await expect(ada.page.getByTestId('history-people').first()).toHaveText('Ada Uploader');
  } finally {
    await ada.page.request.delete(`/api/projects/${proj.id}?permanent=1`);
    await ada.ctx.close();
  }
});

test('a missing package: an author reads whom to ask, a server admin how to install it', async ({ browser }) => {
  const people = [
    await account(browser, `${uniq('author')}@test.com`, 'Ada Author', '203.0.113.92'),
    await account(browser, 'admin@test.com', 'Admin', '203.0.113.93'),
  ];
  try {
    for (const [i, { page }] of people.entries()) {
      const proj = await (await page.request.post('/api/projects', { data: { name: 'Missing Package' } })).json();
      try {
        // the auth suite has no compiler: the run's answer is made up here
        await page.route('**/api/projects/*/compile', (route) => route.request().method() !== 'POST' ? route.continue() : route.fulfill({ json: {
          ok: false, pdf: null, pdfUrl: null, log: '', durationMs: 5, runId: Date.now(),
          errors: [{ type: 'error', line: 2, message: "LaTeX Error: File `nosuchpackagexyz.sty' not found." }],
        } }));
        await page.goto(`/p/${proj.id}`);
        await page.getByTestId('typeset-button').click();
        const hint = page.locator('.errors__hint').first();
        if (i === 0) {
          await expect(hint).toHaveText(/^Ask the administrator of this server.* to install the package “nosuchpackagexyz”, or check its spelling\.$/);
          await expect(hint).not.toContainText(/tlmgr|ALDINE_TEXLIVE|README/);
        } else {
          await expect(hint).toContainText('RUN tlmgr install nosuchpackagexyz');
        }
      } finally { await page.request.delete(`/api/projects/${proj.id}?permanent=1`); }
    }
  } finally { for (const p of people) await p.ctx.close(); }
});

test('the admin page shows a cut-off name and address in a tooltip', async ({ browser }) => {
  const name = 'Maximiliana-Konstantinopolitanische-Wissenschaftlerin von Hohenzollern';
  const email = `${uniq('an-address-long-enough-to-be-cut-off-in-the-table')}@test.com`;
  const long = await account(browser, email, name, '203.0.113.94');
  const admin = await account(browser, 'admin@test.com', 'Admin', '203.0.113.95');
  try {
    // Short enough that hovering the row always scrolls to it first, however few accounts there are.
    await admin.page.setViewportSize({ width: 1280, height: 330 });
    await admin.page.goto('/admin');
    const row = admin.page.getByTestId('admin-user-row').filter({ hasText: email });
    await row.locator('.admin-person__text').hover();
    await expect(admin.page.getByTestId('tooltip')).toHaveText(name);
    await row.locator('.admin-person__email').hover();
    await expect(admin.page.getByTestId('tooltip')).toHaveText(email);
  } finally {
    await long.ctx.close();
    await admin.ctx.close();
  }
});
