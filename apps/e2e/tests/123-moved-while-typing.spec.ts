import fs from 'node:fs';
import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

/**
 * A co-author renames, moves or deletes the file someone is typing in. The
 * tab follows a rename without losing a key, the caret or the view; a deleted
 * file's text stays on screen, read-only.
 */
const FILLER = Array.from({ length: 80 }, (_, i) => `Paragraph number ${i + 1} of the section.\n`).join('\n');
const SECTION = `\\section{Methods}\n\n${FILLER}\nHERE\n\n${FILLER}`;

const put = (r: APIRequestContext, id: string, path: string, content: string) => r.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } });
const get = (r: APIRequestContext, id: string, path: string) => r.get(`/api/projects/${id}/file`, { params: { branch: 'main', path } });
const read = async (r: APIRequestContext, id: string, path: string) => (await get(r, id, path)).text();
const rename = async (r: APIRequestContext, id: string, from: string, to: string, author = 'Dovran') => {
  const res = await r.post(`/api/projects/${id}/file/rename`, { data: { branch: 'main', from, to, author } });
  expect(res.ok(), await res.text()).toBeTruthy();
};
const remove = async (r: APIRequestContext, id: string, path: string) => {
  const res = await r.delete(`/api/projects/${id}/file`, { params: { branch: 'main', path, author: 'Dovran' } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).commit as string;
};
const words = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `zq${from + i}`);
const editor = (page: Page) => page.locator('.cm-content');
const opened = (page: Page, path: string) => expect(editor(page)).toHaveAttribute('aria-label', `Text of ${path}`);
/** The whole text the editor holds, also what is scrolled out of view. */
const screenText = (page: Page) => page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { state: { doc: { toString(): string } } } } } }).cmTile.root.view.state.doc.toString());
const revert = async (r: APIRequestContext, id: string, commit: string) => {
  const res = await r.post(`/api/projects/${id}/revert`, { data: { branch: 'main', hashes: [commit] } });
  expect(res.ok(), await res.text()).toBeTruthy();
};
const caretLine = (page: Page) => page.evaluate(() => document.getSelection()?.anchorNode?.parentElement?.closest('.cm-line')?.textContent ?? null);
const top = (page: Page) => page.locator('.cm-scroller').evaluate((el) => el.scrollTop);

/** The section open with the caret after HERE, in the middle of the file. */
async function open(page: Page, r: APIRequestContext, id: string, path: string) {
  await put(r, id, path, SECTION);
  await openProject(page, id);
  await page.goto(`/p/${id}?file=${encodeURIComponent(path)}&line=${SECTION.split('\n').indexOf('HERE') + 1}`);
  await opened(page, path);
  await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  await expect(page.locator('.cm-line', { hasText: /^HERE$/ })).toBeVisible();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' ');
}
/** Types the words without a pause; `during` runs once some are on their way. */
async function typeThrough(page: Page, list: string[], during: () => Promise<unknown>) {
  const typing = page.keyboard.type(`${list.join(' ')} `, { delay: 40 });
  await expect(editor(page)).toContainText(list[3]);
  await Promise.all([typing, during()]);
}
const expectText = (r: APIRequestContext, id: string, path: string, text: string) => expect.poll(() => read(r, id, path)).toBe(text);

/** The page's connection to the server, cut and restored at will. */
async function link(page: Page) {
  let down = false;
  const cuts = new Set<() => void>();
  await page.routeWebSocket(/\/collab$/, (ws) => {
    if (down) { void ws.close(); return; }
    const server = ws.connectToServer();
    const cut = () => { cuts.delete(cut); void ws.close(); void server.close(); };
    cuts.add(cut);
  });
  await page.route(/\/api\//, (route) => (down ? route.abort() : route.continue()));
  return {
    async cut() {
      down = true;
      for (const c of [...cuts]) c();
      await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
    },
    restore() { down = false; },
  };
}

for (const mode of ['source', 'visual'] as const) {
  test(`a rename while typing (${mode}): every word lands in the renamed file, caret and view stay`, async ({ page, request }) => {
    const id = await createProject(request, 'Renamed While Typing');
    try {
      await page.addInitScript((m) => localStorage.setItem('aldine.editorMode', m), mode);
      await open(page, request, id, 'sections/methods.tex');
      const main = await read(request, id, 'main.tex');
      const at = await top(page);
      expect(at).toBeGreaterThan(200);
      const list = words(1, 40);
      await typeThrough(page, list, async () => {
        await rename(request, id, 'sections/methods.tex', 'sections/approach.tex');
        await expect(page.locator('.toast')).toContainText('Dovran renamed sections/methods.tex to sections/approach.tex');
      });
      await opened(page, 'sections/approach.tex');
      await expect(editor(page)).toBeFocused();
      expect(await caretLine(page)).toBe(`HERE ${list.join(' ')} `);
      expect(Math.abs(await top(page) - at)).toBeLessThan(60); // the line itself wraps
      await expectText(request, id, 'sections/approach.tex', SECTION.replace('HERE', `HERE ${list.join(' ')} `));
      expect((await get(request, id, 'sections/methods.tex')).status()).toBe(404);
      expect(await read(request, id, 'main.tex')).toBe(main);
      await expect(page.getByTestId('app-dialog')).toHaveCount(0);
      await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'saved');
      // undo still reaches what was typed before the rename
      await page.keyboard.press('ControlOrMeta+z');
      await expect(editor(page)).not.toContainText('zq40');
    } finally { await cleanup(request, id); }
  });
}

test('a folder moved twice and moved back while typing: the tabs follow, and nothing is lost or doubled', async ({ page, request }) => {
  const id = await createProject(request, 'Folder Moved');
  try {
    await put(request, id, 'sections/other.tex', 'Other.\n');
    await open(page, request, id, 'sections/other.tex');
    await open(page, request, id, 'sections/methods.tex');
    await expect(page.getByRole('tab', { name: /other\.tex/ })).toBeVisible();
    const list = words(1, 60);
    await typeThrough(page, list, async () => {
      await rename(request, id, 'sections', 'parts');
      await rename(request, id, 'parts', 'book/parts');
      await rename(request, id, 'book/parts', 'sections');
      await rename(request, id, 'sections', 'chapters');
    });
    await opened(page, 'chapters/methods.tex');
    await expect(editor(page)).toBeFocused();
    await expectText(request, id, 'chapters/methods.tex', SECTION.replace('HERE', `HERE ${list.join(' ')} `));
    await page.getByRole('tab', { name: /other\.tex/ }).click();
    await opened(page, 'chapters/other.tex');
  } finally { await cleanup(request, id); }
});

test('renamed while the tab was offline, and the old name given to another file: the edits go with the file, once', async ({ page, request }) => {
  const id = await createProject(request, 'Renamed Offline');
  try {
    const net = await link(page);
    await open(page, request, id, 'a.tex');
    await net.cut();
    await page.keyboard.type('OFFLINE ');
    await rename(request, id, 'a.tex', 'b.tex');
    await put(request, id, 'c.tex', 'Another file.\n');
    await rename(request, id, 'c.tex', 'a.tex');
    await rename(request, id, 'b.tex', 'd.tex');
    net.restore();
    await opened(page, 'd.tex');
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('AFTER ');
    await expectText(request, id, 'd.tex', SECTION.replace('HERE', 'HERE OFFLINE AFTER '));
    expect(await read(request, id, 'a.tex')).toBe('Another file.\n');
    await expect(page.getByTestId('app-dialog')).toHaveCount(0);
  } finally { await cleanup(request, id); }
});

test('deleted while typing: the text stays, read-only, no key lands elsewhere, and the edits come back with the file', async ({ page, request }) => {
  const id = await createProject(request, 'Deleted While Typing');
  try {
    await open(page, request, id, 'a.tex');
    const main = await read(request, id, 'main.tex');
    let commit = '';
    const banner = page.getByTestId('deleted-file-banner');
    const list = words(1, 30);
    await typeThrough(page, list, async () => { commit = await remove(request, id, 'a.tex'); });
    await expect(banner).toContainText('Dovran deleted a.tex.');
    await opened(page, 'a.tex');
    await expect(editor(page)).toBeFocused();
    const shown = await caretLine(page);
    expect(shown).toContain('HERE zq1 zq2 zq3');
    await page.keyboard.type('more ');
    expect(await caretLine(page)).toBe(shown);
    expect((await get(request, id, 'a.tex')).status()).toBe(404);
    const download = page.waitForEvent('download');
    await page.getByTestId('deleted-file-download').click();
    expect(fs.readFileSync(await (await download).path(), 'utf8')).toBe(SECTION.replace('HERE', shown!));
    await expect(page.getByTestId('app-dialog')).toHaveCount(0);

    // the co-author's undo
    expect((await request.post(`/api/projects/${id}/revert`, { data: { branch: 'main', hashes: [commit] } })).ok()).toBeTruthy();
    await expect(banner).toHaveCount(0);
    await expectText(request, id, 'a.tex', SECTION.replace('HERE', shown!));
    await editor(page).focus();
    await page.keyboard.type('AGAIN ');
    await expectText(request, id, 'a.tex', SECTION.replace('HERE', `${shown}AGAIN `));
    expect(await read(request, id, 'main.tex')).toBe(main);
  } finally { await cleanup(request, id); }
});

for (const mode of ['source', 'visual'] as const) {
  test(`undo and redo in a deleted file's text change nothing (${mode}): the screen is the file when it comes back`, async ({ page, request }) => {
    const id = await createProject(request, 'Undo While Deleted');
    try {
      await page.addInitScript((m) => localStorage.setItem('aldine.editorMode', m), mode);
      await open(page, request, id, 'a.tex');
      await page.keyboard.type('one two three ');
      const text = SECTION.replace('HERE', 'HERE one two three ');
      await expectText(request, id, 'a.tex', text);
      const commit = await remove(request, id, 'a.tex');
      const banner = page.getByTestId('deleted-file-banner');
      await expect(banner).toBeVisible();
      for (const key of ['ControlOrMeta+z', 'ControlOrMeta+z', 'ControlOrMeta+Shift+z', 'ControlOrMeta+z']) await page.keyboard.press(key);
      expect(await screenText(page)).toBe(text);
      await expect(banner).not.toContainText('saved nowhere else');
      const download = page.waitForEvent('download');
      await page.getByTestId('deleted-file-download').click();
      expect(fs.readFileSync(await (await download).path(), 'utf8')).toBe(text);

      await revert(request, id, commit);
      await expect(banner).toHaveCount(0);
      // no text was typed, so nothing is said about it
      await expect(page.locator('.toast', { hasText: 'is back' })).toHaveCount(0);
      await editor(page).focus();
      await page.keyboard.type('AGAIN ');
      await expectText(request, id, 'a.tex', SECTION.replace('HERE', 'HERE one two three AGAIN '));
      expect(await screenText(page)).toBe(await read(request, id, 'a.tex'));
      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(() => read(request, id, 'a.tex')).not.toContain('AGAIN');
      expect(await screenText(page)).toBe(await read(request, id, 'a.tex'));
    } finally { await cleanup(request, id); }
  });
}

test('what was typed while the file was deleted is not added, and that is said once', async ({ page, request }) => {
  const id = await createProject(request, 'Typed While Deleted');
  try {
    await open(page, request, id, 'a.tex');
    await expectText(request, id, 'a.tex', SECTION.replace('HERE', 'HERE '));
    const commit = await remove(request, id, 'a.tex');
    await expect(page.getByTestId('deleted-file-banner')).toBeVisible();
    await page.keyboard.type('nowhere ');
    await revert(request, id, commit);
    await expect(page.locator('.toast')).toContainText('a.tex is back. What you typed while it was deleted was not added.');
    await expect(page.getByTestId('deleted-file-banner')).toHaveCount(0);
    await expectText(request, id, 'a.tex', SECTION.replace('HERE', 'HERE '));
  } finally { await cleanup(request, id); }
});

test('the name of a deleted file given to a new one: the deleted text stays until the new file is opened, and nothing is mixed', async ({ page, request }) => {
  const id = await createProject(request, 'Name Used Again');
  try {
    await open(page, request, id, 'a.tex');
    await page.keyboard.type('mine ');
    const text = SECTION.replace('HERE', 'HERE mine ');
    await expectText(request, id, 'a.tex', text);
    await remove(request, id, 'a.tex');
    const banner = page.getByTestId('deleted-file-banner');
    await expect(banner).toBeVisible();
    await put(request, id, 'a.tex', 'A new file.\n');
    await expect(banner).toContainText('Dovran deleted a.tex. There is a new file with this name now.');
    await page.keyboard.type('nowhere ');
    expect(await screenText(page)).toBe(text);
    expect(await read(request, id, 'a.tex')).toBe('A new file.\n');
    await page.getByTestId('deleted-file-open-new').click();
    await expect(banner).toHaveCount(0);
    await expect(editor(page)).toHaveText(/^A new file\./);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('NEW ');
    await expectText(request, id, 'a.tex', 'NEW A new file.\n');
    await expect(page.getByTestId('app-dialog')).toHaveCount(0);
  } finally { await cleanup(request, id); }
});

test('deleted while offline and its name used again: the unsent edits stay with the old text and are offered', async ({ page, request }) => {
  const id = await createProject(request, 'Name Used Again Offline');
  try {
    const net = await link(page);
    await open(page, request, id, 'a.tex');
    await net.cut();
    await page.keyboard.type('OFFLINE ');
    await remove(request, id, 'a.tex');
    await put(request, id, 'a.tex', 'A new file.\n');
    net.restore();
    const banner = page.getByTestId('deleted-file-banner');
    await expect(banner).toContainText('There is a new file with this name now.', { timeout: 40_000 });
    await expect(banner).toContainText('It has edits that are saved nowhere else.');
    await page.getByTestId('deleted-file-open-new').click();
    const dialog = page.getByTestId('app-dialog');
    await expect(dialog).toBeVisible({ timeout: 40_000 });
    const about = await dialog.getAttribute('aria-describedby');
    await expect(page.locator(`[id="${about}"]`)).toContainText('Your version is only in this tab.');
    const download = page.waitForEvent('download');
    await page.getByTestId('dialog-confirm').click();
    expect(fs.readFileSync(await (await download).path(), 'utf8')).toContain('HERE OFFLINE ');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('NEW ');
    await expectText(request, id, 'a.tex', 'NEW A new file.\n');
  } finally { await cleanup(request, id); }
});

test('no answer about where the file went: the new list shows, the text stays, and it is followed once there is one', async ({ page, request }) => {
  const id = await createProject(request, 'No Answer');
  try {
    let down = true;
    await page.route(/\/file\/moved\?/, (route) => (down ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"no"}' }) : route.continue()));
    await open(page, request, id, 'a.tex');
    await rename(request, id, 'a.tex', 'b.tex');
    await expect(page.getByTestId('file-b.tex')).toBeVisible();
    await expect(page.getByTestId('deleted-file-banner')).toContainText('a.tex is no longer on main');
    await expect(page.locator('.toast', { hasText: 'Could not refresh' })).toHaveCount(0);
    down = false;
    // the editor asks again every 15 s
    await expect(editor(page)).toHaveAttribute('aria-label', 'Text of b.tex', { timeout: 40_000 });
    await expect(page.getByTestId('deleted-file-banner')).toHaveCount(0);
    await editor(page).focus();
    await page.keyboard.type('AFTER ');
    await expectText(request, id, 'b.tex', SECTION.replace('HERE', 'HERE AFTER '));
  } finally { await cleanup(request, id); }
});

test('deleted while offline: leaving the text offers the edits, and a space or Enter answers nothing', async ({ page, request }) => {
  const id = await createProject(request, 'Deleted Offline');
  try {
    const net = await link(page);
    await open(page, request, id, 'a.tex');
    await net.cut();
    await page.keyboard.type('OFFLINE ');
    await remove(request, id, 'a.tex');
    net.restore();
    const banner = page.getByTestId('deleted-file-banner');
    await expect(banner).toContainText('It has edits that are saved nowhere else.', { timeout: 40_000 });
    await page.getByTestId('deleted-file-close').click();
    await opened(page, 'main.tex');
    const dialog = page.getByTestId('app-dialog');
    await expect(dialog).toContainText('Dovran deleted a.tex.');
    await expect(dialog).toBeFocused();
    let downloads = 0;
    page.on('download', () => { downloads++; });
    await page.keyboard.type('word and ');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    expect(downloads).toBe(0);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('dialog-confirm')).toBeFocused();
    const download = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    expect(fs.readFileSync(await (await download).path(), 'utf8')).toContain('HERE OFFLINE ');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /a\.tex/ })).toHaveCount(0);
    await expect(editor(page)).toBeFocused();
  } finally { await cleanup(request, id); }
});

test('the offer comes up while the person types in a field: the next keys go on there, not into the paper', async ({ page, request }) => {
  const id = await createProject(request, 'Offer Over A Field');
  try {
    const net = await link(page);
    await open(page, request, id, 'a.tex');
    await page.getByTestId('file-main.tex').click();
    await opened(page, 'main.tex');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    const main = await read(request, id, 'main.tex');
    await page.getByTestId('file-a.tex').click();
    await opened(page, 'a.tex');
    await net.cut();
    await editor(page).click();
    await page.keyboard.type('OFFLINE ');
    await page.getByTestId('file-main.tex').click();
    await opened(page, 'main.tex');
    await editor(page).click();
    await page.keyboard.press('ControlOrMeta+f');
    const find = page.getByTestId('find').locator('input').first();
    await expect(find).toBeFocused();
    await page.keyboard.type('first');
    await remove(request, id, 'a.tex');
    net.restore();
    const dialog = page.getByTestId('app-dialog');
    await expect(dialog).toContainText('Dovran deleted a.tex.', { timeout: 40_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.keyboard.type(' second');
    await expect(find).toHaveValue('first second');
    expect(await screenText(page)).toBe(main);
  } finally { await cleanup(request, id); }
});

test('a rename undone in History is a deletion for whoever has the new name open, and says no more than is known', async ({ page, request }) => {
  const id = await createProject(request, 'Rename Undone');
  try {
    await put(request, id, 'a.tex', SECTION);
    expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'before' } })).ok()).toBeTruthy();
    await rename(request, id, 'a.tex', 'b.tex');
    const { hash } = await (await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'rename' } })).json();
    await page.goto(`/p/${id}?file=b.tex`);
    await opened(page, 'b.tex');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    const back = await request.post(`/api/projects/${id}/revert`, { data: { branch: 'main', hashes: [hash] } });
    expect(back.ok(), await back.text()).toBeTruthy();
    await expect(page.getByTestId('deleted-file-banner')).toContainText('b.tex is no longer on main: it was deleted or renamed.');
    await expectText(request, id, 'a.tex', SECTION);
    await page.getByTestId('deleted-file-close').click();
    await opened(page, 'main.tex');
    await expect(editor(page)).toBeFocused();
    await page.getByTestId('file-a.tex').click();
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await expectText(request, id, 'a.tex', SECTION);
  } finally { await cleanup(request, id); }
});

test('the previewed document renamed by someone else stays the previewed one', async ({ page, request }) => {
  const id = await createProject(request, 'Main Renamed');
  try {
    await openProject(page, id);
    await rename(request, id, 'main.tex', 'paper.tex');
    await opened(page, 'paper.tex');
    await editor(page).click();
    await page.keyboard.type('zq');
    await expect.poll(() => read(request, id, 'paper.tex')).toContain('zq');
    await expect(page.getByTestId('deleted-file-banner')).toHaveCount(0);
  } finally { await cleanup(request, id); }
});

test('a server from before the update cannot say where the file went: the text and the unsent edits stay', async ({ page, request }) => {
  const id = await createProject(request, 'Older Server');
  try {
    await page.route(/\/file\/moved\?/, (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Route GET not found","error":"Not Found","statusCode":404}' }));
    await open(page, request, id, 'a.tex');
    await typeThrough(page, words(1, 12), () => rename(request, id, 'a.tex', 'b.tex'));
    await expect(page.getByTestId('deleted-file-banner')).toContainText('a.tex is no longer on main: it was deleted or renamed.');
    await expect(editor(page)).toContainText('HERE zq1 zq2 zq3');
    expect(await read(request, id, 'b.tex')).toContain('HERE zq1');
    expect((await get(request, id, 'a.tex')).status()).toBe(404);
  } finally { await cleanup(request, id); }
});

test('a double-click in a PDF from before a rename opens the renamed file, and from before a deletion says so', async ({ page, request }) => {
  const id = await createProject(request, 'Preview From Before');
  try {
    await page.addInitScript(() => localStorage.setItem('aldine.autoTypeset', '0'));
    // the trap: another file whose path ends the same
    await put(request, id, 'a.tex', 'Wrong file.\n');
    await put(request, id, 'sections/a.tex', 'Findings about wetlands.\n');
    await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\input{sections/a}\n\\end{document}\n');
    await openProject(page, id);
    await page.getByTestId('typeset-button').click();
    const word = page.getByTestId('pdf-text').first().locator('span', { hasText: 'Findings' }).first();
    await expect(word).toBeAttached({ timeout: 120_000 });
    await rename(request, id, 'sections/a.tex', 'parts/b.tex');
    await word.dblclick();
    await opened(page, 'parts/b.tex');
    await page.getByTestId('file-main.tex').click();
    await opened(page, 'main.tex');
    await remove(request, id, 'parts/b.tex');
    await expect(page.getByTestId('file-b.tex')).toHaveCount(0);
    await word.dblclick();
    await expect(page.locator('.toast', { hasText: 'which is not among the project’s files now' })).toBeVisible();
    await opened(page, 'main.tex');
  } finally { await cleanup(request, id); }
});

test('a link with a name the file had before opens it under its new one, at the line', async ({ page, request }) => {
  const id = await createProject(request, 'Old Link');
  try {
    await put(request, id, 'sections/methods.tex', SECTION);
    // the trap: another file whose path ends the same
    await put(request, id, 'methods.tex', 'Wrong file.\n');
    await rename(request, id, 'sections/methods.tex', 'sections/approach.tex');
    await rename(request, id, 'sections', 'parts');
    await page.goto(`/p/${id}?file=sections/methods.tex&line=${SECTION.split('\n').indexOf('HERE') + 1}`);
    await opened(page, 'parts/approach.tex');
    await expect(page.locator('.cm-line', { hasText: /^HERE$/ })).toBeVisible();
    await expect(page.locator('.toast', { hasText: 'is not in this project' })).toHaveCount(0);
    await remove(request, id, 'parts/approach.tex');
    await page.goto(`/p/${id}?file=parts/approach.tex`);
    await expect(page.locator('.toast', { hasText: 'Dovran deleted parts/approach.tex' })).toBeVisible();
    // the name was given to another file, and that one deleted: the link is not to the first
    await put(request, id, 'a.tex', 'First.\n');
    await rename(request, id, 'a.tex', 'b.tex');
    await put(request, id, 'a.tex', 'Second.\n');
    await remove(request, id, 'a.tex');
    // deleted, and a file whose path ends the same
    await put(request, id, 'sections/m.tex', 'Deep.\n');
    await put(request, id, 'm.tex', 'Wrong file.\n');
    await remove(request, id, 'sections/m.tex');
    for (const gone of ['a.tex', 'sections/m.tex']) {
      await page.goto(`/p/${id}?file=${gone}&line=1`);
      await expect(page.locator('.toast', { hasText: `Dovran deleted ${gone}` })).toBeVisible();
      await expect(editor(page)).not.toHaveAttribute('aria-label', /Text of (b|m)\.tex/);
    }
  } finally { await cleanup(request, id); }
});

test('files deleted while they are open in background tabs: their tabs close, and a message says who did it', async ({ page, request }) => {
  const id = await createProject(request, 'Background Tab');
  try {
    await put(request, id, 'sections/a.tex', 'One.\n');
    await put(request, id, 'sections/b.tex', 'Two.\n');
    await put(request, id, 'c.tex', 'Three.\n');
    await openProject(page, id);
    await page.getByTestId('dir-sections').click();
    for (const [file, path] of [['a.tex', 'sections/a.tex'], ['b.tex', 'sections/b.tex'], ['c.tex', 'c.tex'], ['main.tex', 'main.tex']]) {
      await page.getByTestId('file-tree').getByText(file, { exact: true }).click();
      await opened(page, path);
    }
    await remove(request, id, 'c.tex');
    await expect(page.locator('.toast', { hasText: 'Dovran deleted c.tex' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /c\.tex/ })).toHaveCount(0);
    await remove(request, id, 'sections');
    await expect(page.locator('.toast', { hasText: /Dovran deleted sections\/[ab]\.tex, and 1 more open file is gone/ })).toBeVisible();
    await opened(page, 'main.tex');
    await expect(page.getByTestId('deleted-file-banner')).toHaveCount(0);
  } finally { await cleanup(request, id); }
});

test('two files deleted here one right after the other are nobody else’s doing, however slow the server', async ({ page, request }) => {
  const id = await createProject(request, 'Two Deletions');
  try {
    for (const f of ['a.tex', 'b.tex']) await put(request, id, f, `${f}\n`);
    await openProject(page, id);
    for (const f of ['a.tex', 'b.tex', 'main.tex']) {
      await page.getByTestId(`file-${f}`).click();
      await opened(page, f);
    }
    await page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      new MutationObserver(() => { for (const t of document.querySelectorAll('.toast')) seen.push(t.textContent ?? ''); }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await page.route(/\/api\//, async (route) => { const res = await route.fetch(); await new Promise((r) => { setTimeout(r, 400); }); await route.fulfill({ response: res }).catch(() => {}); });
    for (const f of ['a.tex', 'b.tex']) {
      await page.getByTestId(`file-${f}`).click({ button: 'right' });
      await page.getByTestId('file-menu-delete').click();
      if (f === 'a.tex') await page.waitForTimeout(200);
    }
    await expect(page.getByTestId('file-a.tex')).toHaveCount(0);
    await expect(page.getByTestId('file-b.tex')).toHaveCount(0);
    await expect(page.locator('.toast', { hasText: 'Deleted b.tex' })).toBeVisible();
    await page.waitForTimeout(1500);
    expect((await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).filter((t) => t.includes('another window'))).toEqual([]);
  } finally { await cleanup(request, id); }
});
