import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

/** Moving a file or folder without dragging it: "Move to…" in its menu, and a path in Rename. */

const listing = async (request: APIRequestContext, id: string): Promise<string[]> =>
  ((await (await request.get(`/api/projects/${id}/files?branch=main`)).json()) as { files: { path: string; type: string }[] }).files.filter((f) => f.type === 'file').map((f) => f.path);
const put = (request: APIRequestContext, id: string, path: string, content = 'x\n') => request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } });
const seed = async (request: APIRequestContext, id: string) => {
  await put(request, id, 'chapters/intro.tex', 'Intro text\n');
  await put(request, id, 'chapters/taken.tex', 'In chapters\n');
  await put(request, id, 'figures/plot.tex');
  await put(request, id, 'taken.tex', 'At the top\n');
};
const openFolder = async (page: Page, dir: string) => { const row = page.getByTestId(`dir-${dir}`); if (await row.getAttribute('aria-expanded') !== 'true') await row.click(); };

test('the keyboard moves a file to another folder and to the top level, with Undo', async ({ page, request }) => {
  const id = await createProject(request, 'Move By Keyboard');
  try {
    await seed(request, id);
    await openProject(page, id);
    await openFolder(page, 'chapters');
    await page.getByTestId('file-chapters/intro.tex').click();
    await expect(page.getByTestId('active-file')).toHaveText('chapters/intro.tex');
    await page.getByTestId('file-chapters/intro.tex').focus();
    await page.keyboard.press('Shift+F10');
    await expect(page.getByTestId('file-menu-move')).toBeVisible();
    await page.getByTestId('file-menu-move').focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByTestId('move-dialog');
    await expect(dialog.getByRole('radio')).toHaveCount(2); // not the folder it is in
    await expect(page.getByTestId('move-to-')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('move-to-figures')).toBeChecked();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.toast', { hasText: 'Moved intro.tex to figures/' })).toBeVisible();
    await expect(page.getByTestId('active-file'), 'the open file follows').toHaveText('figures/intro.tex');
    await expect(page.getByTestId('file-figures/intro.tex')).toBeFocused();
    await page.getByTestId('undo-move').click();
    await expect(page.getByTestId('active-file')).toHaveText('chapters/intro.tex');
    expect(await listing(request, id)).toContain('chapters/intro.tex');
  } finally {
    await cleanup(request, id);
  }
});

test('a name taken in the folder is refused in the dialog, and a folder moves too', async ({ page, request }) => {
  const id = await createProject(request, 'Move Refused');
  try {
    await seed(request, id);
    await openProject(page, id);
    await openFolder(page, 'chapters');
    await page.getByTestId('file-chapters/taken.tex').click({ button: 'right' });
    await page.getByTestId('file-menu-move').click();
    await page.getByTestId('move-confirm').click(); // the top level is offered first
    await expect(page.getByTestId('move-error')).toHaveText('"taken.tex" already exists');
    await expect(page.getByTestId('move-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    expect(await listing(request, id)).toEqual(expect.arrayContaining(['taken.tex', 'chapters/taken.tex']));

    await page.getByTestId('dir-chapters').click({ button: 'right' });
    await page.getByTestId('folder-menu-move').click();
    await expect(page.getByTestId('move-dialog').getByRole('radio')).toHaveCount(1); // neither itself nor where it is
    await page.getByTestId('move-to-figures').check();
    await page.getByTestId('move-confirm').click();
    await expect(page.getByTestId('file-figures/chapters/intro.tex')).toBeVisible();
  } finally {
    await cleanup(request, id);
  }
});

test('Rename: "/name" goes to the top level, "./name" stays in the folder, a taken name is refused', async ({ page, request }) => {
  const id = await createProject(request, 'Rename To Top');
  try {
    await seed(request, id);
    await openProject(page, id);
    await openFolder(page, 'chapters');
    const input = page.getByTestId('tree-rename-input');
    const rename = async (path: string, to: string) => {
      await page.getByTestId(`file-${path}`).focus();
      await page.keyboard.press('F2');
      await input.fill(to);
      await input.press('Enter');
    };
    await rename('chapters/intro.tex', './opening.tex');
    await expect(page.getByTestId('file-chapters/opening.tex')).toBeVisible();
    await rename('chapters/opening.tex', '/opening.tex');
    await expect(page.getByTestId('file-opening.tex')).toBeVisible();
    await expect(page.locator('.toast', { hasText: 'Moved opening.tex to the top level' })).toBeVisible();
    expect(await listing(request, id)).not.toContain('chapters/opening.tex');
    await rename('chapters/taken.tex', '/taken.tex');
    await expect(page.getByTestId('rename-error')).toHaveText('"taken.tex" already exists');
    await expect(input).toHaveValue('/taken.tex');
    await input.press('Escape');
  } finally {
    await cleanup(request, id);
  }
});

test('a rename that is answered late leaves the field of the next one open', async ({ page, request }) => {
  const id = await createProject(request, 'Rename Twice');
  try {
    await seed(request, id);
    await openProject(page, id);
    await openFolder(page, 'chapters');
    const input = page.getByTestId('tree-rename-input');
    let answer = () => {};
    const held = new Promise<void>((r) => { answer = r; });
    await page.route('**/file/rename', async (route) => { const res = await route.fetch(); await held; await route.fulfill({ response: res }); });
    await page.getByTestId('file-chapters/intro.tex').focus();
    await page.keyboard.press('F2');
    await input.fill('opening.tex');
    await input.press('Enter');
    await page.getByTestId('file-chapters/taken.tex').focus();
    await page.keyboard.press('F2');
    await input.fill('second.tex');
    const answered = page.waitForResponse('**/file/rename');
    answer();
    await answered;
    await expect(page.getByTestId('file-chapters/opening.tex')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(input).toHaveValue('second.tex');
    await expect(input).toBeFocused();
    await input.press('Enter');
    await expect(page.getByTestId('file-chapters/second.tex')).toBeVisible();
    expect(await listing(request, id)).toEqual(expect.arrayContaining(['chapters/opening.tex', 'chapters/second.tex']));
  } finally {
    await cleanup(request, id);
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('a tap moves a file', async ({ page, request }) => {
    const id = await createProject(request, 'Move On A Phone');
    try {
      await seed(request, id);
      await openProject(page, id);
      await page.getByTestId('phone-files').tap();
      await expect(page.getByTestId('dir-chapters')).toBeVisible();
      await page.getByTestId('dir-chapters').tap();
      // a long press opens the row's menu
      const box = (await page.getByTestId('file-chapters/intro.tex').boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 60, y: box.y + box.height / 2 }] });
      await expect(page.getByTestId('file-menu-move')).toBeVisible();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.getByTestId('file-menu-move').tap();
      const row = page.locator('.move__row', { hasText: 'figures' });
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await row.tap();
      await page.getByTestId('move-confirm').tap();
      await expect(page.getByTestId('move-dialog')).toHaveCount(0);
      await expect.poll(() => listing(request, id)).toContain('figures/intro.tex');
    } finally {
      await cleanup(request, id);
    }
  });
});
