import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, openSidebarTab, cleanup } from './helpers';

/**
 * A suggestion on a word that stands in the file more than once stays with the
 * place it was made on: text added above by another person and by a pull moves
 * it, Accept changes that place. When nothing tells the places apart any more,
 * Accept changes none and says so.
 */
const GITLAB_DATA = path.resolve(__dirname, '../../../.data-e2e-gitlab');
const git = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

const TEXT = 'The results are new.\nOther work came first.\nOur results hold.\nMore results follow later.\n';
const read = async (request: APIRequestContext, id: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();
const write = async (request: APIRequestContext, id: string, content: string) => {
  expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } })).ok()).toBeTruthy();
};

/** Select `word` on the line reading `line` with the mouse, and suggest `to` for it. */
async function suggest(page: Page, line: string, word: string, to: string) {
  const at = await page.locator('.cm-line', { hasText: line }).first().evaluate((el, w) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const i = n.textContent!.indexOf(w);
      if (i === -1) continue;
      const r = document.createRange();
      r.setStart(n, i); r.setEnd(n, i + w.length);
      const b = r.getBoundingClientRect();
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }
    return null;
  }, word);
  await page.mouse.dblclick(at!.x, at!.y);
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe(word);
  await page.getByTestId('add-comment').click();
  await page.getByTestId('comment-suggest-toggle').click();
  await page.getByTestId('comment-suggestion').fill(to);
  await page.getByTestId('comment-submit').click();
  await expect(page.locator('[data-testid^="accept-"]')).toBeVisible();
}

/** The commented line; the suggested word is drawn beside the old one. */
const HERE = /^Our results.* hold\.$/;
const marked = (page: Page) => page.locator('.cm-line', { has: page.locator('.cm-comment-range') });

test.describe('where a comment is', () => {
  test('text typed above by a second person and pulled in: Accept changes the word commented on', async ({ page, request, browser }) => {
    expect((await request.post('/api/remotes/gitlab/connect', { data: { token: 'e2e-token' } })).ok()).toBeTruthy();
    const id = await createProject(request, `Places ${Date.now()}`);
    const other = await browser.newContext();
    try {
      await write(request, id, TEXT);
      const link = await request.post(`/api/projects/${id}/remote/link`, { data: { provider: 'gitlab', name: `places-${Date.now()}` } });
      expect(link.ok(), await link.text()).toBeTruthy();
      const bare = path.join(GITLAB_DATA, `${(await link.json()).remote.fullName}.git`);

      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('Our results hold.');
      await suggest(page, 'Our results hold.', 'results', 'findings');
      await expect(marked(page)).toHaveText(HERE);

      // a second person types above it
      const second = await other.newPage();
      await openProject(second, id);
      await expect(marked(second)).toHaveText(HERE);
      await second.locator('.cm-line').first().click();
      await second.keyboard.press('Home');
      await second.keyboard.type('Early results came as a surprise. ');
      // the other person's cursor, with their name, is drawn inside the line
      await expect(page.locator('.cm-line').first()).toHaveText(/^Early results came as a surprise\. .*The results are new\.$/);
      await expect(marked(page)).toHaveText(HERE);

      // someone else pushes a line above it, which is pulled in
      expect((await request.post(`/api/projects/${id}/remote/push`, { data: { message: 'typed' } })).ok()).toBeTruthy();
      const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-e2e-places-'));
      try {
        git(['clone', '-q', bare, `${work}/clone`]);
        const abs = path.join(work, 'clone', 'main.tex');
        fs.writeFileSync(abs, `Pulled results stand here.\n${fs.readFileSync(abs, 'utf8')}`);
        git(['-c', 'user.email=e2e@aldine.dev', '-c', 'user.name=e2e', 'commit', '-q', '-am', 'elsewhere'], `${work}/clone`);
        git(['push', '-q', 'origin', 'main'], `${work}/clone`);
      } finally { fs.rmSync(work, { recursive: true, force: true }); }
      const pull = await request.post(`/api/projects/${id}/remote/pull`);
      expect(pull.ok(), await pull.text()).toBeTruthy();
      await expect(page.locator('.cm-line').first()).toHaveText('Pulled results stand here.');
      await expect(marked(page)).toHaveText(HERE);

      // a page opened now, with only what is stored to go by, agrees
      await second.reload();
      await expect(marked(second)).toHaveText(HERE);

      await page.locator('[data-testid^="accept-"]').click();
      await expect(page.locator('.toast').filter({ hasText: 'Suggestion applied' })).toBeVisible();
      const want = `Pulled results stand here.\nEarly results came as a surprise. ${TEXT.replace('Our results', 'Our findings')}`;
      await expect.poll(() => read(request, id)).toBe(want);
    } finally {
      await other.close();
      await cleanup(request, id);
    }
  });

  test('rows that read alike, one of them deleted: Accept changes none and says why', async ({ page, request }) => {
    const id = await createProject(request, 'Places alike');
    try {
      const rows = (n: number) => `\\begin{tabular}{cc}\n${'zero & 0 \\\\\n'.repeat(n)}\\end{tabular}\n`;
      await write(request, id, rows(3));
      await openProject(page, id);
      await expect(page.locator('.cm-line', { hasText: 'zero' })).toHaveCount(3);
      await suggest(page, 'zero', 'zero', 'one');
      await expect(marked(page)).toHaveCount(1);

      await write(request, id, rows(2));
      await expect(page.locator('.cm-line', { hasText: 'zero' })).toHaveCount(2);
      const thread = page.getByTestId('review-panel');
      await expect(thread.locator('[data-testid^="lost-"]')).toHaveText('The commented text now fits more than one place in the file.');
      await expect(marked(page)).toHaveCount(0);

      await page.locator('[data-testid^="accept-"]').click();
      await expect(page.locator('.toast').filter({ hasText: /more than one place.*nothing was applied.*by hand/ })).toBeVisible();
      expect(await read(request, id)).toBe(rows(2));
      await expect(page.locator('[data-testid^="accept-"]'), 'the thread stays open').toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('a commented line that is deleted: the thread says so and jumps nowhere', async ({ page, request }) => {
    const id = await createProject(request, 'Places gone');
    try {
      await write(request, id, TEXT);
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('Our results hold.');
      await suggest(page, 'Our results hold.', 'results', 'findings');
      await write(request, id, TEXT.replace('Our results hold.\n', ''));
      await expect(page.locator('.cm-content')).not.toContainText('Our results hold.');
      await openSidebarTab(page, 'review');
      await expect(page.locator('[data-testid^="lost-"]')).toHaveText('The commented text was changed or deleted.');
      await expect(marked(page)).toHaveCount(0);
      await page.locator('.review__anchor').click();
      await expect(page.locator('.toast').filter({ hasText: 'The commented text was changed or deleted.' })).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('the selected text changes while a comment is written: what was written waits for the next one in this file', async ({ page, request }) => {
    const id = await createProject(request, 'Places draft');
    const other = await createProject(request, 'Places other');
    const select = async (line: string) => {
      await page.locator('.cm-line', { hasText: line }).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+End');
      await page.getByTestId('add-comment').click();
      await expect(page.getByTestId('comment-composer')).toBeVisible();
    };
    try {
      await write(request, id, TEXT);
      await write(request, other, TEXT);
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'b.tex', content: 'Another file.\n' } })).ok()).toBeTruthy();
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('Our results hold.');
      await select('Our results hold.');
      await page.getByTestId('comment-body').fill('WORTH KEEPING');
      await page.getByTestId('comment-suggest-toggle').click();
      await page.getByTestId('comment-suggestion').fill('Our findings stand.');
      await write(request, id, TEXT.replace('Our results hold.', 'Our numbers changed.'));
      await expect(page.locator('.cm-content')).toContainText('Our numbers changed.');
      await page.getByTestId('comment-submit').click();
      await expect(page.locator('.toast', { hasText: 'What you wrote is kept: select the text again and add the comment.' })).toBeVisible();
      await expect(page.getByTestId('comment-composer'), 'the text can be selected again').toHaveCount(0);

      // another file starts empty
      await page.getByTestId('file-b.tex').click();
      await expect(page.locator('.cm-content')).toContainText('Another file.');
      await select('Another file.');
      await expect(page.getByTestId('comment-body')).toHaveValue('');
      await page.keyboard.press('Escape');
      await page.getByTestId('file-main.tex').click();

      await select('Our numbers changed.');
      await expect(page.getByTestId('comment-quote')).toContainText('Our numbers changed.');
      await expect(page.getByTestId('comment-body')).toHaveValue('WORTH KEEPING');
      await expect(page.getByTestId('comment-suggestion')).toHaveValue('Our findings stand.');
      await page.getByTestId('comment-submit').click();
      await expect(page.getByTestId('review-panel')).toContainText('WORTH KEEPING');

      // posted, it is not offered again
      await select('Other work came first.');
      await expect(page.getByTestId('comment-body')).toHaveValue('');
      await page.keyboard.press('Escape');
      await openProject(page, other);
      await select('Our results hold.');
      await expect(page.getByTestId('comment-body'), 'nor in another project').toHaveValue('');
    } finally {
      await cleanup(request, id);
      await cleanup(request, other);
    }
  });
});
