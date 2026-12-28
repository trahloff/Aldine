/**
 * Tracked changes moved from Overleaf by the importer itself, from a small
 * made-up Overleaf: Keep leaves the text as it is, Undo takes the change back,
 * in Comments and on the change's card in the text, also in an emptied file.
 * Both are taken back like an Accept.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect } from '../fixtures';
import { cleanup, openProject } from './helpers';

const ROOT = path.resolve(__dirname, '../../..');
const ENV = { ...process.env, AUTH_ENABLED: '1', ALDINE_PUBLIC_URL: 'http://localhost', DATA_DIR: path.join(ROOT, '.data-e2e'), META_DIR: path.join(ROOT, '.secrets-e2e'), DATABASE_URL: '' };
const TEXT = 'We measured twelve samples.\nThe effect is large.\nIt was good.\n';

test.describe('tracked changes from Overleaf', () => {
  test.skip(!!process.env.ALDINE_URL, 'the importer needs the server\'s own folders');
  let dir: string;
  let source: string;
  let id: string;

  test.beforeEach(async () => {
    const { FakeOverleaf } = await import('../../server/test/overleaf-fixture.mjs');
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-tracked-'));
    const o = new FakeOverleaf(dir);
    const ada = o.user(`ada.${Date.now()}@example.org`, 'Ada', 'Lovelace');
    const by = { user_id: ada, ts: new Date('2023-07-01T10:00:00Z') };
    const p = o.project(ada, 'Tracked changes', { docs: {
      'main.tex': { text: TEXT, ranges: { changes: [
        { id: 'a1', op: { i: 'twelve ', p: TEXT.indexOf('twelve') }, metadata: by },
        { id: 'a2', op: { d: ' and clear', p: TEXT.indexOf('.\nIt') }, metadata: by },
        { id: 'a3', op: { i: 'good', p: TEXT.indexOf('good') }, metadata: by },
        { id: 'a4', op: { d: 'bad', p: TEXT.indexOf('good') }, metadata: by },
      ] } },
      'notes.tex': { text: '', ranges: { changes: [{ id: 'b1', op: { d: 'All that was here.', p: 0 }, metadata: by }] } },
    } });
    o.dump();
    execFileSync('npx', ['tsx', path.join(ROOT, 'apps/server/src/cli/overleaf-import.ts'), 'move', '--from', dir, '--keep-free', '0'], { cwd: ROOT, env: ENV, stdio: 'pipe' });
    const moves = path.join(ENV.META_DIR, 'overleaf-import');
    source = fs.readdirSync(moves).map((d) => path.join(moves, d)).find((d) => fs.existsSync(path.join(d, 'projects', `${p.id}.json`)))!;
    id = JSON.parse(fs.readFileSync(path.join(source, 'projects', `${p.id}.json`), 'utf8')).id;
  });
  test.afterEach(async ({ request }) => {
    if (id) await cleanup(request, id);
    if (source) fs.rmSync(source, { recursive: true, force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('Keep and Undo in Comments and on the card in the text', async ({ page, request }) => {
    const list = async () => (await (await request.get(`/api/projects/${id}/comments?branch=main`)).json()) as { id: string; file: string; resolved: boolean; tracked?: { kind: string; undone?: true } }[];
    const change = async (kind: string, file = 'main.tex') => (await list()).find((c) => c.tracked?.kind === kind && c.file === file)!;
    const text = async (file: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=${file}`)).text();
    const [inserted, deleted, replaced, emptied] = [await change('insert'), await change('delete'), await change('replace'), await change('delete', 'notes.tex')];

    await openProject(page, id);
    await expect(page.locator('.cm-content')).toContainText('twelve', { timeout: 10_000 });
    await page.getByTestId('tab-review').click();
    const card = (c: { id: string }) => page.getByTestId(`comment-${c.id}`);
    await expect(page.locator('[data-testid^="accept-"]'), 'no Accept, which would mean the opposite here').toHaveCount(0);
    await expect(card(deleted).locator('del')).toHaveText(' and clear');

    // Keep: settled, and the text stays
    await card(inserted).getByTestId(`keep-${inserted.id}`).click();
    await expect.poll(async () => (await change('insert')).resolved).toBe(true);
    await expect(page.locator('.cm-content')).toContainText('We measured twelve samples.');

    // Undo: the text without the change, and a reply still in the box goes first
    await card(deleted).getByTestId(`reply-${deleted.id}`).fill('It was clear to me.');
    await expect(card(deleted).getByTestId(`undo-${deleted.id}`)).toHaveText('Reply and undo');
    await card(deleted).getByTestId(`undo-${deleted.id}`).click();
    await expect(page.locator('.cm-content')).toContainText('The effect is large and clear.');
    await expect.poll(async () => (await change('delete')).tracked).toEqual({ kind: 'delete', undone: true });
    expect(((await change('delete')) as unknown as { replies: { body: string }[] }).replies.map((r) => r.body)).toEqual(['It was clear to me.']);

    // on the card in the text
    await page.locator(`.cm-comment-range[data-comment-id="${replaced.id}"]`).click();
    const tip = page.getByTestId('comment-tip');
    await expect(tip.getByTestId('vis-suggest-keep')).toHaveAttribute('aria-label', 'Keep this change');
    await expect(tip.locator('del')).toHaveText('bad');
    await tip.getByTestId('vis-suggest-undo').click();
    await expect(page.locator('.cm-content')).toContainText('It was bad.');

    // a file that is empty now
    await card(emptied).getByTestId(`undo-${emptied.id}`).click();
    await expect.poll(() => text('notes.tex')).toBe('All that was here.');
  });

  test('the undo key and the notice take a Keep or an Undo back, and a change whose words were edited is followed', async ({ page, request }) => {
    const list = async () => (await (await request.get(`/api/projects/${id}/comments?branch=main`)).json()) as { id: string; file: string; resolved: boolean; changed?: true; tracked?: { kind: string; undone?: true } }[];
    const change = async (kind: string) => (await list()).find((c) => c.tracked?.kind === kind && c.file === 'main.tex')!;
    const settled = (kind: string) => expect.poll(async () => { const c = await change(kind); return [c.resolved, c.tracked]; });
    const [inserted, deleted] = [await change('insert'), await change('delete')];
    const UNDO = 'ControlOrMeta+z', REDO = 'ControlOrMeta+Shift+Z';

    await openProject(page, id);
    const text = page.locator('.cm-content');
    await expect(text).toContainText('twelve', { timeout: 10_000 });
    await page.getByTestId('tab-review').click();

    // typed before: an undo right after Undo leaves it
    await page.locator('.cm-line', { hasText: 'It was' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Typed.');
    await page.getByTestId(`undo-${deleted.id}`).click();
    await expect(text).toContainText('The effect is large and clear.');
    await expect(page.getByText('Change undone', { exact: true })).toBeVisible();
    await page.keyboard.press(UNDO);
    await expect(text).toContainText('The effect is large.');
    await expect(text).toContainText('Typed.');
    await settled('delete').toEqual([false, { kind: 'delete' }]);
    await expect(page.getByTestId(`undo-${deleted.id}`)).toBeVisible();
    await page.keyboard.press(REDO);
    await expect(text).toContainText('The effect is large and clear.');
    await settled('delete').toEqual([true, { kind: 'delete', undone: true }]);
    await expect(page.getByTestId('accept-undo')).toHaveText('Put back');
    await page.getByTestId('accept-undo').click();
    await expect(text).toContainText('The effect is large.');
    await settled('delete').toEqual([false, { kind: 'delete' }]);

    // Keep changes no text, and is taken back by opening it again
    await page.getByTestId(`keep-${inserted.id}`).click();
    await settled('insert').toEqual([true, { kind: 'insert' }]);
    await expect(page.getByText('Change kept', { exact: true })).toBeVisible();
    await page.keyboard.press(UNDO);
    await settled('insert').toEqual([false, { kind: 'insert' }]);
    await expect(text).toContainText('We measured twelve samples.');
    await expect(text).toContainText('Typed.');

    // a word of it edited: the change stays on its place, and only Keep is left
    await page.locator(`.cm-comment-range[data-comment-id="${inserted.id}"]`).click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 'We measured twel'.length; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    await expect(page.getByTestId(`changed-${inserted.id}`)).toContainText('can no longer be undone here');
    await expect(page.getByTestId(`undo-${inserted.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`keep-${inserted.id}`)).toBeVisible();
    await page.getByTestId(`keep-${inserted.id}`).click();
    await settled('insert').toEqual([true, { kind: 'insert' }]);
  });
});
