import { test, expect } from '../fixtures';
import { createProject, cleanup } from './helpers';

/** The branch on screen is deleted elsewhere, and a new one gets its name. */
test('a page on a deleted branch says so, offers what was typed, and never writes into a new branch of the name', async ({ page, request }) => {
  const id = await createProject(request, 'Branch reuse');
  const branch = (method: 'post' | 'delete') => (method === 'post'
    ? request.post(`/api/projects/${id}/branches`, { data: { name: 'draft', from: 'main' } })
    : request.delete(`/api/projects/${id}/branches?name=draft`));
  const text = async () => (await request.get(`/api/projects/${id}/file?branch=draft&path=main.tex`)).text();
  try {
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'Text of main.\n' } })).ok()).toBeTruthy();
    expect((await branch('post')).ok()).toBeTruthy();
    await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
    await page.goto(`/p/${id}?branch=draft`);
    const code = page.locator('.cm-content');
    await expect(code).toContainText('Text of main.');

    // deleted: said once, nothing moves by itself
    expect((await branch('delete')).ok()).toBeTruthy();
    const open = page.getByTestId('doc-ended-open');
    await expect(page.getByTestId('toasts').getByText('The branch draft no longer exists.')).toBeVisible();
    await expect(open).toHaveText('Open main');
    await expect(page).toHaveURL(/branch=draft/);

    // typed since then, with a new branch of the name in its place
    await code.click();
    await page.keyboard.type('OLD ');
    expect((await branch('post')).ok()).toBeTruthy();
    await page.waitForTimeout(3000);
    expect(await text()).toBe('Text of main.\n');
    await open.click();
    await expect(page).not.toHaveURL(/branch=draft/);
    // what was typed is offered, not dropped
    await expect(page.getByTestId('dialog-title')).toHaveText('Your last edits to main.tex could not be saved', { timeout: 20_000 });
    const download = page.waitForEvent('download');
    await page.getByTestId('dialog-confirm').click();
    await download;
    await expect(code).toHaveText('Text of main.');

    // deleted and made again in one go: the page is offered the new version
    await page.goto(`/p/${id}?branch=draft`);
    await expect(code).toContainText('Text of main.');
    expect((await branch('delete')).ok()).toBeTruthy();
    expect((await branch('post')).ok()).toBeTruthy();
    await expect(open).toBeVisible();
    if (await open.textContent() === 'Open the new version') {
      await open.click();
      await code.click();
      await page.keyboard.type('NEW ');
      await expect.poll(text).toContain('NEW ');
    }
    expect(await text()).not.toContain('OLD');
  } finally {
    await cleanup(request, id);
  }
});
