import { test, expect } from '../fixtures';
import { readFile } from 'node:fs/promises';
import { createProject, openProject, cleanup } from './helpers';

/** A single file from the tree's file menu (#513): the bytes as the server
 *  has them, including what was just typed and not yet saved to disk. */

// 1×1 transparent PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test.describe('file tree: download a file', () => {
  test('the file menu downloads a source file with its latest edit, and an image byte for byte', async ({ page, request }) => {
    const id = await createProject(request, 'Tree Download');
    try {
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'chapters/intro.tex', content: 'Intro text\n' } })).ok()).toBeTruthy();
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'figures/dot.png', content: PNG, encoding: 'base64' } })).ok()).toBeTruthy();
      await openProject(page, id);

      await page.getByTestId('dir-chapters').click();
      await page.getByTestId('file-chapters/intro.tex').click();
      await expect(page.getByTestId('active-file')).toHaveText('chapters/intro.tex');
      await page.locator('.cm-content').click();
      await page.keyboard.press('ControlOrMeta+End');
      await page.keyboard.type('Typed just now');

      await page.getByTestId('file-chapters/intro.tex').click({ button: 'right' });
      const [text] = await Promise.all([page.waitForEvent('download'), page.getByTestId('file-menu-download').click()]);
      expect(text.suggestedFilename()).toBe('intro.tex');
      expect(await readFile((await text.path())!, 'utf8')).toBe('Intro text\nTyped just now');

      await page.getByTestId('dir-figures').click();
      await page.getByTestId('file-figures/dot.png').click({ button: 'right' });
      const [image] = await Promise.all([page.waitForEvent('download'), page.getByTestId('file-menu-download').click()]);
      expect(image.suggestedFilename()).toBe('dot.png');
      expect((await readFile((await image.path())!)).equals(Buffer.from(PNG, 'base64'))).toBe(true);
    } finally { await cleanup(request, id); }
  });
});
