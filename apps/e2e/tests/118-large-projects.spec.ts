import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, openSidebarTab, cleanup } from './helpers';

/**
 * A project with a lot in it: long comment threads fold their middle, deep
 * folders keep readable names, and tabs of files named alike show what
 * differs. Share with many people is auth-tests/share-many.spec.ts.
 */
async function longThread(request: APIRequestContext, id: string, replies: number): Promise<string> {
  const r = await request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 14, quote: '\\documentclass' }, body: 'START of the thread', author: 'Ada' } });
  expect(r.ok()).toBeTruthy();
  const { id: cid } = await r.json();
  await addReplies(request, id, cid, 1, replies);
  return cid;
}
async function addReplies(request: APIRequestContext, id: string, cid: string, from: number, to: number) {
  for (let i = from; i <= to; i++) expect((await request.post(`/api/projects/${id}/comments/${cid}/reply`, { data: { body: `Reply number ${i}.`, author: 'Bob' } })).ok()).toBeTruthy();
}
/** Replies made here are new: the page gets the first `old` of each thread 15 days older. */
async function age(page: Page, old: number) {
  await page.route(/\/api\/projects\/[^/]+\/comments\?/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    // a page still open when the project goes gets an error, not a list
    if (!response.ok()) return route.fulfill({ response });
    const comments = await response.json();
    for (const c of comments) c.replies.forEach((r: { createdAt: string }, i: number) => { if (i < old) r.createdAt = new Date(Date.now() - 15 * 86_400_000).toISOString(); });
    await route.fulfill({ response, json: comments });
  });
}
const numbers = async (page: Page, cid: string) => (await page.getByTestId(`comment-${cid}`).locator('.review__reply').allTextContents()).map((t) => Number(/number (\d+)\./.exec(t)?.[1]));
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

test.describe('long comment threads', () => {
  test('show their start and newest replies, and the rest with one press', async ({ page, request }) => {
    const id = await createProject(request, 'Long Thread');
    try {
      const long = await longThread(request, id, 40);
      const short = await longThread(request, id, 8);
      await age(page, 1000);
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      const card = page.getByTestId(`comment-${long}`);
      await expect(card).toContainText('START of the thread');
      expect(await numbers(page, long)).toEqual(range(37, 40));
      // a thread of ordinary length has no button
      expect(await numbers(page, short)).toEqual(range(1, 8));
      await expect(page.getByTestId(`replies-fold-${short}`)).toHaveCount(0);

      // from the keyboard: the button keeps the focus and folds them again
      const fold = page.getByTestId(`replies-fold-${long}`);
      await expect(fold).toHaveText('Show 36 earlier replies');
      await fold.focus();
      await page.keyboard.press('Enter');
      expect(await numbers(page, long)).toEqual(range(1, 40));
      await expect(fold).toBeFocused();
      await expect(fold).toHaveAttribute('aria-expanded', 'true');
      await expect(fold).toHaveText('Hide 36 earlier replies');
      await page.keyboard.press('Enter');
      expect(await numbers(page, long)).toEqual(range(37, 40));

      // a reply half written stays through others' replies, which stay on screen with the ones before
      const box = page.getByTestId(`reply-${long}`);
      await box.fill('My draft');
      await addReplies(request, id, long, 41, 46);
      // the last one from another window, which tells this one
      const other = await page.context().newPage();
      await openProject(other, id);
      await openSidebarTab(other, 'review');
      await other.getByTestId(`reply-${long}`).fill('Reply number 47.');
      await other.getByTestId(`reply-send-${long}`).click();
      await expect.poll(() => numbers(page, long)).toEqual(range(37, 47));
      await other.close();
      await page.bringToFront();
      await expect(box).toHaveValue('My draft');
      await expect(box).toBeFocused();
      await box.press('Enter');
      await expect(card).toContainText('My draft');
      await expect(card.locator('.review__reply')).toHaveCount(12);

      // resolved, it stays folded, and Reopen is there
      await page.getByTestId(`resolve-${long}`).click();
      await expect(card).toHaveClass(/review__item--resolved/);
      await expect(fold).toHaveText('Show 36 earlier replies');
      await expect(page.getByTestId(`resolve-${long}`)).toHaveText('Reopen');
    } finally {
      await cleanup(request, id);
    }
  });

  test('never fold a reply of the last 14 days, nor a thread a link opened', async ({ page, request }) => {
    const id = await createProject(request, 'Recent Thread');
    try {
      const cid = await longThread(request, id, 20);
      // all of it from today, on a device that never showed it
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await expect(page.getByTestId(`comment-${cid}`)).toBeVisible();
      expect(await numbers(page, cid)).toEqual(range(1, 20));
      await expect(page.getByTestId(`replies-fold-${cid}`)).toHaveCount(0);

      await age(page, 7);
      await page.reload();
      await openSidebarTab(page, 'review');
      await expect(page.getByTestId(`replies-fold-${cid}`)).toHaveText('Show 7 earlier replies');
      expect(await numbers(page, cid)).toEqual(range(8, 20));

      await page.goto(`/p/${id}?comment=${cid}`);
      await expect(page.getByTestId(`comment-${cid}`)).toHaveAttribute('aria-current', 'true');
      expect(await numbers(page, cid)).toEqual(range(1, 20));
    } finally {
      await cleanup(request, id);
    }
  });
});

test('deep folders keep readable names, and shallow ones their indent', async ({ page, request }) => {
  const id = await createProject(request, 'Deep Folders');
  const levels = ['thesis', 'part-one', 'chapters', 'methods', 'trials', 'series', 'session-a', 'raw-data', 'plots', 'final', 'reviewed', 'printed'];
  const path = `${levels.join('/')}/deepest.tex`;
  try {
    // without autosave the new file keeps its change mark, which takes 16px of its name's room
    expect((await request.patch(`/api/projects/${id}`, { data: { manualCommits: true } })).ok()).toBe(true);
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content: 'x\n' } });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/p/${id}?file=${encodeURIComponent(path)}`);
      await expect(page.getByTestId('active-file')).toHaveText(path);
      if (width === 390) {
        await page.getByTestId('toolbar-more').click();
        await page.getByTestId('sidebar-toggle').click();
      }
      const row = page.getByTestId(`file-${path}`);
      for (let i = 1; i <= levels.length && !(await row.isVisible()); i++) {
        const dir = page.getByTestId(`dir-${levels.slice(0, i).join('/')}`);
        if (await dir.getAttribute('aria-expanded') === 'false') await dir.click();
      }
      await expect(row.getByTestId('tree-change-added')).toBeVisible();
      const names = await page.locator('.tree__name').evaluateAll((els) => els.map((e) => ({ name: e.textContent, room: e.clientWidth, needs: e.scrollWidth })));
      // short names are whole at every level, the open file's too beside its … button
      for (const n of names) expect(n.room, `${n.name} at ${width}px`).toBeGreaterThanOrEqual(n.needs === n.room ? 0 : 34);
      expect(names.filter((n) => n.name !== 'deepest.tex' && n.room < n.needs)).toEqual([]);
      expect(await page.locator('.filetree').evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
      const pads = await page.locator('.tree__dir').evaluateAll((els) => els.slice(0, 5).map((e) => getComputedStyle(e).paddingLeft));
      expect(pads).toEqual(['8px', '26px', '44px', '62px', '80px']);
      // every level below them starts further in than the one above
      const all = (await page.locator('.tree__dir').evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).paddingLeft))));
      expect(all).toHaveLength(levels.length);
      for (let i = 1; i < all.length; i++) expect(all[i] - all[i - 1], `level ${i + 1} at ${width}px`).toBeGreaterThanOrEqual(2.9);
    }
  } finally {
    await cleanup(request, id);
  }
});

test('a few tabs of files named alike are as wide as their names', async ({ page, request }) => {
  const id = await createProject(request, 'Few Alike');
  const paths = ['part-one.tex', 'part-two.tex', 'ch-a-1.tex', 'ch-a-2.tex', 'a/main.tex'];
  try {
    for (const path of paths) await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content: 'x\n' } });
    await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`aldine.openTabs.${id}.main`, JSON.stringify(['main.tex', ...paths])]);
    await page.setViewportSize({ width: 1920, height: 900 });
    await openProject(page, id);
    await expect(page.getByTestId('file-tab')).toHaveCount(6);
    // the space between a name and its × is the paddings' alone
    const gaps = await page.getByTestId('file-tab').evaluateAll((tabs) => tabs.filter((t) => t.getBoundingClientRect().width > 88.5).map((t) => {
      const names = [...t.querySelectorAll('.file-tab__label > span')];
      const last = names[names.length - 1];
      return Math.round(t.querySelector('.file-tab__close')!.getBoundingClientRect().left - last.getBoundingClientRect().right + parseFloat(getComputedStyle(last).paddingRight));
    }));
    expect(gaps.length).toBeGreaterThanOrEqual(4);
    for (const g of gaps) expect(g).toBeLessThanOrEqual(6);
    for (const p of paths) expect(await page.locator(`[data-testid="file-tab"][data-path="${p}"] .file-tab__label > span`).evaluateAll((s) => s.every((e) => e.scrollWidth <= e.clientWidth))).toBe(true);
  } finally {
    await cleanup(request, id);
  }
});

test('no two crowded tabs read the same, at any width', async ({ page, request }) => {
  const id = await createProject(request, 'Same Tabs');
  const paths = [
    'chapter-results-delta-one/introduction-long-name.tex', 'chapter-results-delta-two/introduction-long-name.tex',
    'chapter-results-alpha/intro.tex', 'chapter-results-beta/intro.tex',
    'chapter-alpha-long1.tex', 'section-alpha-long2.tex', 'chapter-beta.tex', 'section-beta.tex', 'comm.tex', 'comp.tex',
  ];
  try {
    for (const path of paths) await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content: 'x\n' } });
    await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`aldine.openTabs.${id}.main`, JSON.stringify(['main.tex', ...paths])]);
    await openProject(page, id);
    await expect(page.getByTestId('file-tab')).toHaveCount(paths.length + 1);
    const seen = await page.getByTestId('file-tabs').evaluate((strip) => {
      strip.style.flex = 'none';
      return Array.from({ length: 60 }, (_, k) => {
        strip.style.width = `${200 + k * 30}px`;
        return [...strip.querySelectorAll<HTMLElement>('.file-tab__label')].map((label) => [...label.children].map((part) => {
          const text = part.firstChild!;
          const box = part.getBoundingClientRect();
          const ellipsis = part.scrollWidth > part.clientWidth && getComputedStyle(part).textOverflow === 'ellipsis';
          const end = Math.min(box.right - parseFloat(getComputedStyle(part).paddingRight), label.parentElement!.getBoundingClientRect().right) - (ellipsis ? 12 : 0) + 0.6;
          const r = document.createRange();
          let n = 0;
          while (n < text.textContent!.length) { r.setStart(text, n); r.setEnd(text, n + 1); if (r.getBoundingClientRect().right > end) break; n++; }
          return text.textContent!.slice(0, n);
        }).join(''));
      });
    });
    for (const names of seen) expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    expect(seen[0]).toContainEqual(expect.stringMatching(/^c?one\/intr/));
    // no wider than telling them apart takes
    await page.getByTestId('file-tabs').evaluate((strip) => { strip.style.width = '200px'; });
    expect((await page.locator('[data-testid="file-tab"][data-path="chapter-beta.tex"]').boundingBox())!.width).toBeLessThanOrEqual(130);
  } finally {
    await cleanup(request, id);
  }
});

test('crowded tabs of files named alike show the part that differs', async ({ page, request }) => {
  const id = await createProject(request, 'Alike Tabs');
  const alike: Record<string, string> = {
    'chapter-results-alpha.tex': 'alpha', 'chapter-results-beta.tex': 'beta', 'chapter-results-gamma.tex': 'gamma',
    'chapter-discussion-a-1.tex': 'a-1', 'chapter-discussion-a-2.tex': 'a-2', 'chapter-discussion-b-1.tex': 'b-1',
    'book/one/introduction.tex': 'one/', 'book/two/introduction.tex': 'two/',
  };
  const others = ['abstract.tex', 'methods.tex', 'outlook.tex', 'thanks.tex', 'glossary.tex', 'preface.tex'];
  try {
    for (const path of [...Object.keys(alike), ...others]) await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content: 'x\n' } });
    await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v); }, [`aldine.openTabs.${id}.main`, JSON.stringify(['main.tex', ...Object.keys(alike), ...others])]);
    await openProject(page, id);
    await expect(page.getByTestId('file-tab')).toHaveCount(15);
    /** Whether the characters `part` of a tab's name are inside every box that could cut them. */
    const shows = (path: string, part: string) => page.locator(`[data-testid="file-tab"][data-path="${path}"]`).evaluate((tab, want) => {
      const box = [...tab.querySelectorAll<HTMLElement>('.file-tab__label > span')].reverse().find((s) => s.textContent!.includes(want));
      if (!box?.firstChild) return false;
      const at = box.textContent!.lastIndexOf(want);
      const r = document.createRange();
      r.setStart(box.firstChild, at);
      r.setEnd(box.firstChild, at + want.length);
      const text = r.getBoundingClientRect();
      // an ellipsis takes the last 1em of a box that is cut
      const end = box.getBoundingClientRect().right - (box.scrollWidth > box.clientWidth && getComputedStyle(box).textOverflow === 'ellipsis' ? 13 : 0);
      return text.right <= end + 0.5 && text.right <= tab.querySelector('.file-tab__close')!.getBoundingClientRect().left + 0.5;
    }, part);
    for (const [path, part] of Object.entries(alike)) expect(await shows(path, part), path).toBe(true);
    // and hardly more than that: six fit where six of any names do
    for (const path of Object.keys(alike)) expect((await page.locator(`[data-testid="file-tab"][data-path="${path}"]`).boundingBox())!.width, path).toBeLessThanOrEqual(path.includes('/') ? 130 : 117);
    // a name like no other's narrows as before
    expect((await page.locator('[data-testid="file-tab"][data-path="methods.tex"]').boundingBox())!.width).toBeCloseTo(88, 0);
    // the whole path is still the tab's name
    await page.locator('[data-path="book/two/introduction.tex"]').getByTestId('file-tab-name').click();
    await expect(page.getByTestId('active-file')).toHaveText('book/two/introduction.tex');
  } finally {
    await cleanup(request, id);
  }
});
