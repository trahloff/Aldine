/**
 * Tracked changes moved from Overleaf by the importer itself, from a small
 * made-up Overleaf: Keep leaves the text as it is, Undo takes the change back,
 * in Comments and on the change's card in the text, also in an emptied file.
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

    // Undo: the text without the change
    await card(deleted).getByTestId(`undo-${deleted.id}`).click();
    await expect(page.locator('.cm-content')).toContainText('The effect is large and clear.');
    await expect.poll(async () => (await change('delete')).tracked).toEqual({ kind: 'delete', undone: true });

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
});
