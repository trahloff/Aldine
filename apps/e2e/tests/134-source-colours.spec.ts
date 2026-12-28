import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

test('a comment in one’s own selection takes the text’s colour, and its own again after', async ({ page, request }) => {
  const id = await createProject(request, 'Selected comment');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'Text.\n% a quiet remark\n' } });
    await openProject(page, id);
    await page.locator('.cm-line', { hasText: 'quiet remark' }).click();
    await page.keyboard.press('ControlOrMeta+a');
    const colours = await page.locator('.cm-line span', { hasText: 'quiet remark' }).evaluate((el) => ({
      text: getComputedStyle(el.closest('.cm-content')!).color,
      comment: getComputedStyle(el).color,
      selected: getComputedStyle(el, '::selection').color,
    }));
    expect(colours.selected).toBe(colours.text);
    expect(colours.comment).not.toBe(colours.text);
  } finally { await cleanup(request, id); }
});
