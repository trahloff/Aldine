import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

const stored = async (request: APIRequestContext, id: string) =>
  (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

/** Waits out the collab store debounce. */
const expectStored = (request: APIRequestContext, id: string, expected: string) =>
  expect.poll(() => stored(request, id), { timeout: 20_000 }).toBe(expected);

const line = (page: Page, text: string) => page.locator('.cm-line', { hasText: text });
const list = (page: Page) => page.locator('.cm-tooltip-autocomplete:not(.cm-tooltip-autocomplete-disabled)');

/** Enough lines that the editor scrolls. */
const FILLER = Array.from({ length: 120 }, (_, i) => `Filler line ${i + 1}.`).join('\n') + '\n';

const intersects = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

const DOC = [
  '\\documentclass{article}',
  '\\begin{document}',
  '\\noindent See',
  '\\begin{tabular}{cc}',
  'Row',
  '\\end{tabular}',
  '\\end{document}',
  '',
].join('\n');

async function seed(request: APIRequestContext, name: string, extra: Record<string, string> = {}): Promise<string> {
  const id = await createProject(request, name);
  for (const [path, content] of Object.entries({ 'main.tex': DOC, ...extra })) {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } });
  }
  return id;
}

async function openSource(page: Page, id: string) {
  await openProject(page, id);
  await expect(page.getByTestId('mode-source')).toHaveAttribute('aria-checked', 'true');
}

test.describe('typing LaTeX', () => {
  test('\\\\ and Enter ends a table row, and closing quotes stay single', async ({ page, request }) => {
    const id = await seed(request, 'Row Break');
    try {
      await openSource(page, id);
      await line(page, 'Row').click();
      await page.keyboard.press('End');
      await page.keyboard.type(' a & b \\\\');
      // longer than CodeMirror's activateOnTypingDelay: a list reopened from the second \ would be live by now
      await page.waitForTimeout(400);
      await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
      await page.keyboard.press('Enter');
      await page.keyboard.type("``quoted'' and $f''(x)$");
      await expect.poll(() => stored(request, id), { timeout: 20_000 }).toMatch(/Row a & b \\\\\n\s*``quoted'' and \$f''\(x\)\$\n\\end\{tabular\}/);
    } finally {
      await cleanup(request, id);
    }
  });

  test('Tab takes the highlighted completion, which brings its braces', async ({ page, request }) => {
    const id = await seed(request, 'Tab Completion');
    try {
      await openSource(page, id);
      await line(page, 'Row').click();
      await page.keyboard.press('End');
      await page.keyboard.type(' \\textb');
      await expect(list(page).locator('li[aria-selected] .cm-completionLabel')).toHaveText('\\textbf');
      // Tab falls through to indenting for CodeMirror's interactionDelay (75 ms) after the list opens
      await page.waitForTimeout(150);
      await page.keyboard.press('Tab');
      await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
      await page.keyboard.type('bold');
      await expectStored(request, id, DOC.replace('Row\n', 'Row \\textbf{bold}\n'));
    } finally {
      await cleanup(request, id);
    }
  });

  test('Mod-I makes the selection italic', async ({ page, request }) => {
    const id = await seed(request, 'Italic Shortcut');
    try {
      await openSource(page, id);
      await line(page, 'See').click();
      await page.keyboard.press('End');
      for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
      await page.keyboard.press(`${mod}+i`);
      await expectStored(request, id, DOC.replace('\\noindent See', '\\noindent \\textit{See}'));
      // the selection stays on the word, inside the new \textit: a second press unwraps it
      await page.keyboard.press(`${mod}+i`);
      await expectStored(request, id, DOC);
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('in-file Find', () => {
  test('floats over the text as one pill: no reflow, keys step, toggles press, Escape gives the editor back', async ({ page, request }) => {
    const id = await seed(request, 'Find Pill', { 'main.tex': DOC + 'See again, see once more.\n' + FILLER });
    try {
      await openSource(page, id);
      const scroller = page.locator('.cm-scroller');
      const before = (await scroller.boundingBox())!;
      await line(page, 'Row').click();
      await page.keyboard.press(`${mod}+f`);
      const panel = page.getByTestId('find');
      await expect(panel.locator('input[name=search]')).toBeFocused();
      // the pane does not move, and the pill is one row at the top right
      expect((await scroller.boundingBox())!.y).toBe(before.y);
      const pill = (await panel.boundingBox())!;
      // layout width, not the box: the pill pops in with a scale
      const width = () => panel.evaluate((el: HTMLElement) => el.offsetWidth);
      const pillWidth = await width();
      expect(pill.height).toBeLessThanOrEqual(40);
      expect(before.x + before.width - (pill.x + pill.width)).toBeLessThan(24);

      await page.keyboard.type('see');
      // the count has a fixed slot: the pill keeps its width as it changes
      await expect(panel.getByTestId('find-count')).toHaveText('3 matches');
      expect(await width()).toBe(pillWidth);
      const status = panel.getByTestId('find-status');
      await expect(status).toHaveText('3 matches');
      // from the cursor on Row: the next match is the line below it
      await page.keyboard.press(`${mod}+g`);
      await expect(status).toHaveText('2 of 3');
      await page.keyboard.press(`${mod}+g`);
      await expect(status).toHaveText('3 of 3');
      await page.keyboard.press(`Shift+${mod}+g`);
      await expect(status).toHaveText('2 of 3');
      await panel.getByTestId('find-case').click();
      await expect(panel.getByTestId('find-case')).toHaveAttribute('aria-pressed', 'true');
      await expect(status).toHaveText('1 match');
      await panel.getByTestId('find-regex').click();
      await expect(panel.getByTestId('find-regex')).toHaveAttribute('aria-pressed', 'true');
      await panel.locator('input[name=search]').fill('S.e');
      await expect(page.locator('.cm-searchMatch')).toHaveCount(2);
      await panel.locator('input[name=search]').fill('(');
      await expect(status).toHaveText('Not a valid regular expression');
      await expect(panel.getByTestId('find-count')).toHaveText('Invalid');
      await expect(panel.locator('input[name=search]')).toHaveAttribute('aria-invalid', 'true');
      expect(await width()).toBe(pillWidth);
      await expect(panel.getByTestId('find-next')).toBeDisabled();
      await panel.getByTestId('find-regex').click();
      await panel.getByTestId('find-case').click();

      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(page.locator('.cm-content')).toBeFocused();
      // Mod+Alt+F opens it on Replace
      await page.keyboard.press(`${mod}+Alt+f`);
      await expect(panel.locator('input[name=replace]')).toBeFocused();
      await panel.getByTestId('find-close').click();
      await expect(panel).toHaveCount(0);
      await expect(page.locator('.cm-content')).toBeFocused();
    } finally {
      await cleanup(request, id);
    }
  });

  test('opening Find moves nothing scrolled down, clears line 1 at the top, and lets the text scroll and close at the end', async ({ page, request }) => {
    const long = Array.from({ length: 300 }, (_, i) => `Filler line ${i + 1}.`).join('\n') + '\n';
    const id = await seed(request, 'Find Room', { 'main.tex': DOC + long });
    try {
      await openSource(page, id);
      const scroller = page.locator('.cm-scroller');
      const panel = page.getByTestId('find');
      const scrollTop = () => scroller.evaluate((el) => el.scrollTop);
      const setTop = (v: number) => scroller.evaluate((el, to) => { el.scrollTop = to; }, v);
      const y = async (text: string) => (await line(page, text).boundingBox())!.y;

      // at the top: line 1 moves down once, clear of the pill
      await line(page, 'Row').click();
      await page.keyboard.press(`${mod}+f`);
      await expect(panel).toBeVisible();
      const first = page.locator('.cm-line').first();
      await expect.poll(async () => intersects((await first.boundingBox())!, (await panel.boundingBox())!)).toBe(false);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);

      // scrolled down: nothing moves on open
      await setTop(600);
      await line(page, 'Filler line 40.').scrollIntoViewIfNeeded();
      await line(page, 'Filler line 40.').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await line(page, 'Filler line 40.').click();
      const before = await y('Filler line 40.');
      await page.keyboard.press(`${mod}+f`);
      await expect(panel).toBeVisible();
      await page.waitForTimeout(400);
      expect(Math.abs((await y('Filler line 40.')) - before)).toBeLessThan(1);

      // the first scroll after opening is the reader's: nothing snaps back to a match
      await panel.locator('input[name=search]').fill('Filler');
      const start = await scrollTop();
      const box = (await scroller.boundingBox())!;
      await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
      await page.mouse.wheel(0, 1200);
      await expect.poll(scrollTop).toBeGreaterThan(start + 1000);
      await page.waitForTimeout(600);
      expect(Math.abs((await scrollTop()) - (start + 1200))).toBeLessThan(60);

      // at the end of the document, closing does not move the last line
      await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await page.waitForTimeout(300);
      const last = 'Filler line 300.';
      const lastY = await y(last);
      await panel.locator('input[name=search]').focus();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await page.waitForTimeout(300);
      expect(Math.abs((await y(last)) - lastY)).toBeLessThan(1);
    } finally {
      await cleanup(request, id);
    }
  });

  test('steps with Ctrl+G and back with Shift+Ctrl+G where Ctrl is the modifier (Linux, Windows)', async ({ page, request }) => {
    // CodeMirror and the app read the platform at load: this page is a Linux one on any host
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'Linux x86_64' });
      Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' });
    });
    const id = await seed(request, 'Find Ctrl Keys', { 'main.tex': DOC + 'See again, see once more.\n' });
    try {
      await openProject(page, id);
      await line(page, 'Row').click();
      await page.keyboard.press('Control+f');
      const panel = page.getByTestId('find');
      await page.keyboard.type('see');
      const status = panel.getByTestId('find-status');
      await expect(status).toHaveText('3 matches');
      // in the field, then in the text
      await page.keyboard.press('Control+g');
      await expect(status).toHaveText('2 of 3');
      await page.keyboard.press('Control+g');
      await expect(status).toHaveText('3 of 3');
      await page.keyboard.press('Shift+Control+g');
      await expect(status).toHaveText('2 of 3');
      await page.locator('.cm-content').focus();
      await page.keyboard.press('Shift+Control+g');
      await expect(status).toHaveText('1 of 3');
      await page.keyboard.press('Control+g');
      await expect(status).toHaveText('2 of 3');
    } finally {
      await cleanup(request, id);
    }
  });

  for (const width of [1024, 390]) test(`a match on the first line shows below the pill at ${width} px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 800 });
    const first = '\\documentclass{article} % a long first line, so its words reach under the pill on any width, ending with the word zanzibar';
    const id = await seed(request, `Find First Line ${width}`, { 'main.tex': DOC.replace('\\documentclass{article}', first) + FILLER });
    try {
      await openProject(page, id);
      await page.locator('.cm-line').first().click();
      await page.keyboard.press(`${mod}+f`);
      const panel = page.getByTestId('find');
      await expect(panel.locator('input[name=search]')).toBeFocused();
      for (const word of ['zanzibar', 'documentclass']) {
        await panel.locator('input[name=search]').fill(word);
        await page.keyboard.press('Enter');
        const hit = page.locator('.cm-searchMatch-selected');
        await expect(hit).toBeVisible();
        await expect.poll(async () => intersects((await hit.boundingBox())!, (await panel.boundingBox())!)).toBe(false);
      }
      // the pill grows with Replace (and the options row on a phone); the match stays clear of it
      if (width === 390) await panel.getByTestId('find-options').click();
      await panel.getByTestId('find-replace-toggle').click();
      await expect(panel.locator('input[name=replace]')).toBeVisible();
      const hit = page.locator('.cm-searchMatch-selected');
      await expect.poll(async () => intersects((await hit.boundingBox())!, (await panel.boundingBox())!)).toBe(false);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a match in the middle scrolls clear of the pill', async ({ page, request }) => {
    const id = await seed(request, 'Find Margin', { 'main.tex': DOC + FILLER.replace('Filler line 90.', 'Filler line 90 zanzibar.') });
    try {
      await openSource(page, id);
      await line(page, 'Row').click();
      // the match's line at the very top of the scroller, under where the pill opens
      await page.evaluate(() => {
        const s = document.querySelector('.cm-scroller')!;
        const l = [...document.querySelectorAll('.cm-line')].find((n) => n.textContent?.includes('Filler line 85.'));
        if (l) s.scrollTop += l.getBoundingClientRect().top - s.getBoundingClientRect().top;
      });
      await page.keyboard.press(`${mod}+f`);
      const panel = page.getByTestId('find');
      await panel.locator('input[name=search]').fill('zanzibar');
      await page.keyboard.press('Enter');
      const hit = page.locator('.cm-searchMatch-selected');
      await expect(hit).toBeVisible();
      await expect.poll(async () => intersects((await hit.boundingBox())!, (await panel.boundingBox())!)).toBe(false);
      // and it is not hidden under the pill by a later step either
      await page.keyboard.press(`${mod}+g`);
      await expect.poll(async () => intersects((await hit.boundingBox())!, (await panel.boundingBox())!)).toBe(false);
    } finally {
      await cleanup(request, id);
    }
  });

  test('selects every match with Mod+Shift+L, with Alt+Enter, and from the palette', async ({ page, request }) => {
    const id = await seed(request, 'Find Select All', { 'main.tex': DOC + 'See again, see once more.\n' });
    try {
      await openSource(page, id);
      await line(page, 'Row').click();
      await page.keyboard.press(`${mod}+f`);
      const panel = page.getByTestId('find');
      const cursors = page.locator('.cm-cursorLayer .cm-cursor');
      await page.keyboard.type('see');
      await page.keyboard.press(`${mod}+Shift+l`);
      await expect(cursors).toHaveCount(3);
      await expect(page.locator('.cm-content')).toBeFocused();
      await page.keyboard.type('saw');
      await expectStored(request, id, (DOC + 'See again, see once more.\n').replace(/see/gi, 'saw'));

      await page.keyboard.press(`${mod}+f`);
      await panel.locator('input[name=search]').fill('saw');
      await page.keyboard.press('Alt+Enter');
      await expect(cursors).toHaveCount(3);
      await page.keyboard.type('met');
      await expectStored(request, id, (DOC + 'See again, see once more.\n').replace(/see/gi, 'met'));

      await line(page, 'Row').click();
      await expect(cursors).toHaveCount(1);
      await panel.locator('input[name=search]').fill('met');
      await page.keyboard.press(`${mod}+k`);
      await page.getByTestId('palette-input').fill('select all matches');
      await expect(page.getByTestId('palette-item-select-all-matches').locator('.palette__hint')).not.toBeEmpty();
      await page.keyboard.press('Enter');
      await expect(cursors).toHaveCount(3);
    } finally {
      await cleanup(request, id);
    }
  });

  test('Tab goes from Find to Replace and back; Escape from Replace and Mod+F while open', async ({ page, request }) => {
    const id = await seed(request, 'Find Keys');
    try {
      await openSource(page, id);
      await line(page, 'Row').click();
      await page.keyboard.press(`${mod}+Alt+f`);
      const panel = page.getByTestId('find');
      const field = panel.locator('input[name=search]');
      const replace = panel.locator('input[name=replace]');
      await expect(replace).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(field).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(replace).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(panel.getByTestId('find-replace-one')).toBeFocused();
      // past Close, Tab leaves the pill for the text, not back to Replace
      await panel.getByTestId('find-close').focus();
      await page.keyboard.press('Tab');
      await expect(page.locator('.cm-content')).toBeFocused();
      await expect(panel).toBeVisible();
      // Mod+F with the pill open takes the focus back to Find, its text selected
      await replace.click();
      await field.fill('Row');
      await replace.click();
      await page.keyboard.press(`${mod}+f`);
      await expect(field).toBeFocused();
      expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 3]);
      // Escape from the Replace field closes Find and gives the text the focus
      await replace.click();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await expect(page.locator('.cm-content')).toBeFocused();
    } finally {
      await cleanup(request, id);
    }
  });

  test('finds \\noindent and replaces it with \\textit as typed', async ({ page, request }) => {
    const id = await seed(request, 'Find Literal');
    try {
      await openSource(page, id);
      await line(page, 'Row').click();
      await page.keyboard.press(`${mod}+f`);
      const panel = page.getByTestId('find');
      const field = panel.locator('input[name=search]');
      await expect(field).toBeFocused();
      // every keystroke commits a new query: literal has to survive all of them
      await page.keyboard.type('\\noindent');
      await expect(page.locator('.cm-searchMatch')).toHaveCount(1);
      await expect(page.locator('.cm-searchMatch')).toHaveText('\\noindent');
      await panel.getByTestId('find-replace-toggle').click();
      await panel.locator('input[name=replace]').click();
      await page.keyboard.type('\\textit');
      await panel.getByRole('button', { name: 'Replace all' }).click();
      await expectStored(request, id, DOC.replace('\\noindent', '\\textit'));
    } finally {
      await cleanup(request, id);
    }
  });

  test('Go to line opens above the text, like Find, and puts the cursor on the line', async ({ page, request }) => {
    const id = await seed(request, 'Go To Line');
    try {
      await openSource(page, id);
      await line(page, 'Row').click();
      await page.keyboard.press(`${mod}+Alt+g`);
      const dialog = page.locator('.cm-panels-top .cm-dialog');
      await expect(dialog).toContainText('Go to line');
      await expect(page.locator('.cm-panels-bottom .cm-dialog')).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: 'Go', exact: true })).toBeVisible();
      const field = dialog.locator('input[name=line]');
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('5');
      await field.fill('3');
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await page.keyboard.type('X');
      await expectStored(request, id, DOC.replace('\\noindent See', 'X\\noindent See'));
    } finally {
      await cleanup(request, id);
    }
  });

  test('reads in the dark theme, in sentence case, and keeps its query for the next file', async ({ page, request }) => {
    const id = await seed(request, 'Find Look', { 'chapter.tex': 'Chapter text with \\noindent too.\n' });
    try {
      await openSource(page, id);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await line(page, 'Row').click();
      await page.keyboard.press(`${mod}+f`);
      const panel = page.getByTestId('find');
      const field = panel.locator('input[name=search]');
      await page.keyboard.type('\\noindent');
      const look = await field.evaluate((el) => {
        const s = getComputedStyle(el), body = getComputedStyle(document.body);
        return { background: s.backgroundColor, color: s.color, bodyColor: body.color, fontSize: parseFloat(s.fontSize) };
      });
      expect(look.background).not.toBe('rgb(255, 255, 255)');
      expect(look.color).toBe(look.bodyColor);
      expect(look.fontSize).toBeGreaterThanOrEqual(13);
      // one pill: the toggles in the field, previous/next/close as icons, Replace behind the chevron
      for (const name of ['Match case', 'Regular expression', 'Whole word']) await expect(panel.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'false');
      for (const name of ['Previous match', 'Next match', 'Close Find']) await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
      await expect(panel.locator('input[name=replace]')).toBeHidden();
      await panel.getByTestId('find-replace-toggle').click();
      await expect(panel.getByTestId('find-replace-toggle')).toHaveAttribute('aria-expanded', 'true');
      await expect(panel.locator('input[name=replace]')).toBeFocused();
      for (const name of ['Replace this match', 'Replace all']) await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();
      await expect(panel.locator('input[name=replace]')).toHaveAttribute('placeholder', 'Replace with');

      await panel.getByRole('button', { name: 'Match case', exact: true }).click();
      await expect(panel.getByTestId('find-case')).toHaveAttribute('aria-pressed', 'true');
      await page.getByTestId('file-chapter.tex').click();
      await expect(page.locator('.cm-content')).toContainText('Chapter text');
      await line(page, 'Chapter text').click();
      await page.keyboard.press(`${mod}+f`);
      await expect(field).toHaveValue('\\noindent');
      await expect(panel.getByTestId('find-case')).toHaveAttribute('aria-pressed', 'true');
      await expect(panel.locator('input[name=replace]')).toBeVisible();
      await expect(page.locator('.cm-searchMatch')).toHaveCount(1);
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('in-file Find on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('is one 52px row with Done; the toggles and Replace are behind Options', async ({ page, request }) => {
    const id = await seed(request, 'Phone Find');
    try {
      await openProject(page, id);
      await line(page, 'Row').tap();
      await page.keyboard.press(`${mod}+f`);
      const panel = page.getByTestId('find');
      await expect(panel).toBeVisible();
      const box = (await panel.boundingBox())!;
      expect(Math.round(box.height)).toBeLessThanOrEqual(52);
      expect(box.width).toBeGreaterThan(360);
      await expect(panel.getByTestId('find-close')).toHaveText('Done');
      await expect(panel.getByTestId('find-case')).toBeHidden();
      await panel.locator('input[name=search]').fill('Row');
      await expect(panel.getByTestId('find-status')).toHaveText('1 match');
      // the interface font at 16px, and \begin{figure} fits with the count clear of it
      const input = panel.locator('input[name=search]');
      expect(await input.evaluate((el) => getComputedStyle(el).fontFamily)).toBe(await panel.getByTestId('find-close').evaluate((el) => getComputedStyle(el).fontFamily));
      expect(await input.evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
      await input.fill('\\begin{figure}');
      const fit = await input.evaluate((el: HTMLInputElement) => {
        const s = getComputedStyle(el);
        const ctx = document.createElement('canvas').getContext('2d')!;
        ctx.font = `${s.fontSize} ${s.fontFamily}`;
        const textRight = el.getBoundingClientRect().left + parseFloat(s.paddingLeft) + ctx.measureText(el.value).width;
        const count = el.closest('.find-pill__field')!.querySelector('.find-pill__count')!;
        const shown = count.getClientRects().length > 0 && count.textContent !== '';
        return { overflow: el.scrollWidth > el.clientWidth, clear: !shown || count.getBoundingClientRect().left >= textRight };
      });
      expect(fit).toEqual({ overflow: false, clear: true });
      await input.fill('Row');
      for (const t of ['find-input', 'find-prev', 'find-next', 'find-options', 'find-close']) {
        expect(Math.round((await panel.getByTestId(t).boundingBox())!.height)).toBe(44);
      }
      await panel.getByTestId('find-options').tap();
      await expect(panel.getByTestId('find-options')).toHaveAttribute('aria-expanded', 'true');
      for (const t of ['find-case', 'find-word', 'find-regex', 'find-replace-toggle']) await expect(panel.getByTestId(t)).toBeVisible();
      await panel.getByTestId('find-replace-toggle').tap();
      await expect(panel.locator('input[name=replace]')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await panel.getByTestId('find-close').tap();
      await expect(panel).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });
});
