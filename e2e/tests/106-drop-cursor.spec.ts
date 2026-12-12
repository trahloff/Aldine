import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

/** Text dragged within the editor shows where it will land (#425). */
test('dragging text over the editor marks where it lands, and the mark goes when the drag leaves', async ({ page, request }) => {
  const id = await createProject(request, 'Drop Cursor');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\nFirst line.\n\nSecond line.\n\\end{document}\n' } });
    await openProject(page, id);
    const box = (await page.locator('.cm-line', { hasText: 'Second line.' }).boundingBox())!;
    const at = { x: box.x + 20, y: box.y + box.height / 2 };
    const fire = (type: string) => page.evaluate(({ type, x, y }) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'First');
      document.elementFromPoint(x, y)!.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    }, { type, ...at });
    await fire('dragover');
    const mark = page.locator('.cm-dropCursor');
    await expect(mark).toBeVisible();
    const placed = (await mark.boundingBox())!;
    expect(Math.abs(placed.y + placed.height / 2 - at.y)).toBeLessThan(box.height);
    await fire('dragleave');
    await expect(mark).toHaveCount(0);
  } finally { await cleanup(request, id); }
});
