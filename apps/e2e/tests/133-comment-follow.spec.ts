import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, openSidebarTab, cleanup } from './helpers';

/**
 * A comment stays with its sentence when words of it change, and says so. One
 * that lost its text is attached again by hand. Undo after Accept takes back
 * the suggestion, not what was typed before it.
 */
const S = 'The wells in the north are deep.';
const TEXT = `Opening line.\n${S}\nA later paragraph.\n`;
const read = async (request: APIRequestContext, id: string, file = 'main.tex') => (await request.get(`/api/projects/${id}/file?branch=main&path=${file}`)).text();
const write = async (request: APIRequestContext, id: string, content: string, file = 'main.tex') => {
  expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: file, content } })).ok()).toBeTruthy();
};
const comment = async (request: APIRequestContext, id: string, quote: string, suggestion?: string, file = 'main.tex'): Promise<string> => {
  const from = (await read(request, id, file)).indexOf(quote);
  const res = await request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file, anchor: { from, to: from + quote.length, quote }, body: `On ${quote}`, author: 'Ada', ...(suggestion !== undefined ? { suggestion } : {}) } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return (await res.json()).id;
};
/** Selects `word` on the line with the mouse. */
async function select(page: Page, line: string | RegExp, word: string) {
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
}
const mark = (page: Page, id: string) => page.locator(`.cm-content [data-comment-id="${id}"]`);
const marked = (page: Page, id: string) => expect.poll(async () => (await mark(page, id).allTextContents()).join(''));
const toast = (page: Page, hasText: string | RegExp) => page.locator('.toast').filter({ hasText });
const lines = (page: Page) => expect.poll(async () => (await page.locator('.cm-line').allTextContents()).join('\n'));
const UNDO = 'ControlOrMeta+z', REDO = 'ControlOrMeta+Shift+z';
/** The caret to the end of the first line, and `word` typed there. */
async function typeFirst(page: Page, word: string) {
  await page.locator('.cm-line').first().click();
  await page.keyboard.press('End');
  await page.keyboard.type(word);
}

test.describe('comments on text that changes', () => {
  test('words inside, first and last changed: the comment stays with the sentence and says so', async ({ page, request }) => {
    const id = await createProject(request, 'Follow words');
    try {
      await write(request, id, TEXT);
      const on = await comment(request, id, S);
      const own = await comment(request, id, S, 'Most wells are deep.');
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await marked(page, on).toBe(S);
      await expect(page.getByTestId(`changed-${on}`)).toHaveCount(0);

      await select(page, 'wells', 'north');
      await page.keyboard.type('east');
      await expect(page.getByTestId(`changed-${on}`)).toHaveText('The text was changed since this comment was made.');
      await marked(page, on).toBe('The wells in the east are deep.');
      await select(page, 'wells', 'The');
      await page.keyboard.type('Most');
      await marked(page, on).toBe('Most wells in the east are deep.');
      await select(page, 'wells', 'deep');
      await page.keyboard.type('shallow');
      await marked(page, on).toBe('Most wells in the east are shallow.');
      const card = page.getByTestId(`comment-${on}`);
      await expect(card.locator('.review__quote')).toHaveText(`“${S}”`);

      // the same from what is stored, on a page opened now
      await expect.poll(() => read(request, id)).toContain('Most wells in the east are shallow.');
      await page.reload();
      await openSidebarTab(page, 'review');
      await marked(page, on).toBe('Most wells in the east are shallow.');
      await card.locator('.review__anchor').click();
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('Most wells in the east are shallow.');

      await expect(page.getByTestId(`changed-${own}`)).toHaveText('The text was changed since, so this suggestion can no longer be applied.');
      await page.getByTestId(`accept-${own}`).click();
      await expect(toast(page, /was changed since.*nothing was applied.*by hand/)).toBeVisible();
      await expect(page.getByTestId(`accept-${own}`), 'it stays open').toBeVisible();
      expect(await read(request, id)).toContain('Most wells in the east are shallow.');
    } finally {
      await cleanup(request, id);
    }
  });

  test('the sentence is gone: the comment is attached to the words selected', async ({ page, request }) => {
    const id = await createProject(request, 'Follow attach');
    try {
      await write(request, id, TEXT);
      const on = await comment(request, id, S);
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await marked(page, on).toBe(S);
      await expect(page.getByTestId(`attach-${on}`)).toHaveCount(0);
      await write(request, id, TEXT.replace(`${S}\n`, ''));
      await expect(page.getByTestId(`lost-${on}`)).toBeVisible();
      await page.getByTestId(`attach-${on}`).click();
      await expect(toast(page, 'Select the words this comment is about')).toBeVisible();
      await select(page, 'later', 'paragraph');
      await page.getByTestId(`attach-${on}`).click();
      await marked(page, on).toBe('paragraph');
      await expect(page.getByTestId(`lost-${on}`)).toHaveCount(0);
      await expect(page.getByTestId(`made-on-${on}`)).toHaveText(`First made on “${S}”.`);
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('undo after Accept', () => {
  for (const click of [true, false]) test(`the undo key takes back the suggestion, then the typing before it${click ? '' : ', without a click into the text'}`, async ({ page, request }) => {
    const id = await createProject(request, 'Undo accept');
    try {
      await write(request, id, TEXT);
      const cid = await comment(request, id, 'north', 'east');
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await marked(page, cid).toBe('north');
      await typeFirst(page, ' Mine');
      await page.getByTestId(`accept-${cid}`).click();
      const accepted = TEXT.replace('north', 'east').replace('line.', 'line. Mine');
      await lines(page).toBe(accepted);
      await expect(page.getByTestId('accept-undo')).toBeVisible();
      if (click) await page.locator('.cm-line').last().click();

      await page.keyboard.press(UNDO);
      await lines(page).toBe(TEXT.replace('line.', 'line. Mine'));
      await expect(toast(page, 'Suggestion undone. It is open again.')).toBeVisible();
      await expect(page.getByTestId(`accept-${cid}`), 'open again').toBeVisible();
      await marked(page, cid).toBe('north');
      await expect(page.getByTestId('accept-undo'), 'no second way to undo it').toHaveCount(0);

      await page.keyboard.press(REDO);
      await lines(page).toBe(accepted);
      await page.keyboard.press(UNDO);
      await lines(page).toBe(TEXT.replace('line.', 'line. Mine'));
      if (!click) await page.locator('.cm-line').last().click();
      await page.keyboard.press(UNDO);
      await lines(page).toBe(TEXT);
      await expect.poll(() => read(request, id)).toBe(TEXT);
    } finally {
      await cleanup(request, id);
    }
  });

  test('typed since: that goes first; typed into the suggestion: it stays, and the page says why', async ({ page, request, browser }) => {
    const id = await createProject(request, 'Undo accept typed');
    const other = await browser.newContext();
    try {
      await write(request, id, TEXT);
      const cid = await comment(request, id, 'north', 'eastern part');
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await marked(page, cid).toBe('north');
      await typeFirst(page, ' Mine');
      await page.getByTestId(`accept-${cid}`).click();
      const accepted = TEXT.replace('north', 'eastern part').replace('line.', 'line. Mine');
      await lines(page).toBe(accepted);
      await typeFirst(page, ' More');
      await page.keyboard.press(UNDO);
      await lines(page).toBe(accepted);

      const second = await other.newPage();
      await openProject(second, id);
      await select(second, 'wells', 'eastern');
      await second.keyboard.press('ArrowRight');
      await second.keyboard.type(' and western');
      const theirs = accepted.replace('eastern', 'eastern and western');
      await expect.poll(() => read(request, id)).toBe(theirs);
      await page.keyboard.press(UNDO);
      await expect(toast(page, /changed since the suggestion was accepted.*no longer be undone/)).toBeVisible();
      await expect.poll(() => read(request, id)).toBe(theirs);
      await expect(page.getByTestId(`accept-${cid}`)).toHaveCount(0);
      await page.keyboard.press(UNDO);
      await expect.poll(() => read(request, id), 'the next one is the person’s own').toBe(theirs.replace(' Mine', ''));
    } finally {
      await other.close();
      await cleanup(request, id);
    }
  });

  test('a suggestion in another file, by the notice and by the undo key', async ({ page, request }) => {
    const id = await createProject(request, 'Undo accept elsewhere');
    try {
      await write(request, id, TEXT);
      await write(request, id, TEXT, 'other.tex');
      const cid = await comment(request, id, 'north', 'east', 'other.tex');
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await expect(page.locator('.cm-content')).toContainText(S);
      await typeFirst(page, ' Mine');
      const mine = TEXT.replace('line.', 'line. Mine');
      for (const how of ['notice', 'key']) {
        await page.getByTestId(`accept-${cid}`).click();
        await expect.poll(() => read(request, id, 'other.tex')).toBe(TEXT.replace('north', 'east'));
        if (how === 'notice') await page.getByTestId('accept-undo').click();
        else {
          await expect(page.getByTestId('accept-undo')).toBeVisible();
          await page.locator('.cm-line').last().click();
          await page.keyboard.press(UNDO);
        }
        await expect(toast(page, 'Suggestion in other.tex undone. It is open again.').first()).toBeVisible();
        await expect.poll(() => read(request, id, 'other.tex'), how).toBe(TEXT);
        await lines(page).toBe(mine);
        await expect(page.getByTestId(`accept-${cid}`)).toBeVisible();
      }
    } finally {
      await cleanup(request, id);
    }
  });
});
