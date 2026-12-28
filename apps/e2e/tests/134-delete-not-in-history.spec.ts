import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

/** The git index of a project, held as by another git command: no commit works meanwhile. */
const lockOf = (id: string) => path.join(__dirname, '../../../.data-e2e/projects', id, '.git/index.lock');

test('a file whose latest edits cannot get into the history is deleted only after a question', async ({ page, request }) => {
  test.skip(!!process.env.ALDINE_URL, 'reaches into the data folder of the local server');
  const id = await createProject(request, 'Delete Without History');
  const lock = lockOf(id);
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'notes.tex', content: 'Old text.\n' } });
    await openProject(page, id);
    await page.getByTestId('file-notes.tex').click();
    await expect(page.locator('.cm-content')).toContainText('Old text.');
    await page.locator('.cm-content').click();
    await page.keyboard.type('Latest. ');
    fs.writeFileSync(lock, '');
    const ask = async () => {
      await page.getByTestId('file-notes.tex').click({ button: 'right' });
      await page.getByTestId('file-menu-delete').click();
      await expect(page.getByRole('dialog')).toContainText('this deletion cannot be undone here. The project history may still have an earlier version.');
    };
    await ask();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    const text = async () => (await request.get(`/api/projects/${id}/file`, { params: { branch: 'main', path: 'notes.tex' } })).text();
    expect(await text()).toContain('Latest. ');
    await page.locator('.cm-content').click();
    await page.keyboard.type('More. ');
    await expect.poll(text).toContain('More. ');
    await ask();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByTestId('file-notes.tex')).toHaveCount(0);
    await expect(page.getByTestId('delete-undo')).toHaveCount(0);
  } finally {
    fs.rmSync(lock, { force: true });
    await cleanup(request, id);
  }
});
