import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, expectTypesetOk, openPluginTab } from './helpers';

/**
 * Where keyboard focus lands (access audit 2026-12b: ACC-1 to ACC-4, DES-11):
 * the text reached without a pointer lets the first Tab move on, a dialog
 * keeps Tab inside, Back to projects returns to the card that was opened,
 * a posted comment hands focus back to the text, and the log opens on its
 * text rather than on a project setting.
 */

const MAIN = [
  '\\documentclass{article}',
  '\\begin{document}',
  '\\section{Intro}',
  'Some words to comment on.',
  'More words.',
  '\\end{document}',
  '',
].join('\n');

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function seed(request: Parameters<typeof createProject>[0], name: string, content = MAIN) {
  const id = await createProject(request, name);
  await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } });
  return id;
}

/** Focus back on the page itself: the browser's next Tab starts from the top. */
const fromTheTop = (page: Page) => page.evaluate(() => {
  document.body.tabIndex = -1;
  document.body.focus();
  document.body.removeAttribute('tabindex');
  window.getSelection()?.removeAllRanges();
});

const onDisk = async (request: Parameters<typeof createProject>[0], id: string) =>
  (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

/** F6 until the text has focus, however many panes come first. */
async function f6ToText(page: Page) {
  const content = page.locator('.cm-content');
  await expect(async () => {
    await page.keyboard.press('F6');
    await expect(content).toBeFocused({ timeout: 250 });
  }).toPass({ intervals: [0], timeout: 15_000 });
}

/** Another window comes to the front and goes again, as the browser reports it: blur and
 *  focus on the text and the window, the text the page's focused element throughout.
 *  (Playwright keeps every page focused, so the switch itself cannot be made here.) */
async function switchWindowAndBack(page: Page) {
  await page.keyboard.press(mod);
  await page.evaluate(() => {
    const el = document.activeElement!;
    el.dispatchEvent(new FocusEvent('blur'));
    window.dispatchEvent(new FocusEvent('blur'));
    window.dispatchEvent(new FocusEvent('focus'));
    el.dispatchEvent(new FocusEvent('focus'));
  });
}

const line = (page: Page, text: string) => page.locator('.cm-line', { hasText: text });
const lineText = (page: Page, text: string) => line(page, text).evaluate((el) => el.textContent);

/** Tab indents the line that reads `text`, and focus stays. */
async function expectTabIndents(page: Page, text: string) {
  const was = await lineText(page, text);
  await page.keyboard.press('Tab');
  await expect.poll(() => lineText(page, text)).toMatch(/^\s/);
  expect(await lineText(page, text)).not.toBe(was);
  await expect(page.locator('.cm-content')).toBeFocused();
}

/** Tab moves on from the text, which stays as it is. */
async function expectTabLeaves(page: Page) {
  const content = page.locator('.cm-content');
  const was = await content.textContent();
  await page.keyboard.press('Tab');
  await expect(content).not.toBeFocused();
  expect(await content.textContent()).toBe(was);
}

test.describe('keyboard focus', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the text reached by Skip to editor, F6 or Shift+Tab lets the first Tab move on; a click makes it indent', async ({ page, request }) => {
    const id = await seed(request, 'Focus Tab Out');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      const before = await content.textContent();

      // Skip to editor
      await fromTheTop(page);
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('skip-to-editor')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await content.textContent()).toBe(before);

      // Shift+Tab back in from the stop after the text, then Tab again
      const after = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80));
      await page.keyboard.press('Shift+Tab');
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))).toBe(after);
      expect(await content.textContent()).toBe(before);

      // F6 from the toolbar and the sidebar to the text
      await fromTheTop(page);
      await f6ToText(page);
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await content.textContent()).toBe(before);

      // Find closed with Escape hands focus back the same way
      await content.focus();
      await page.keyboard.press(`${mod}+f`);
      await expect(page.getByTestId('find-input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await content.textContent()).toBe(before);

      // a click in the text: Tab indents, and Shift+Tab takes it back
      await page.locator('.cm-line', { hasText: 'More words.' }).click();
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(before);
      const indent = (await lineText(page, 'More words.'))!.replace('More words.', '');
      // once this edit is in the file, any earlier one would be too: it is the only one
      await expect.poll(() => onDisk(request, id), { timeout: 20_000 }).toBe(MAIN.replace('More words.', `${indent}More words.`));
      await page.keyboard.press('Shift+Tab');
      await expect.poll(() => content.textContent()).toBe(before);
    } finally { await cleanup(request, id); }
  });

  test('switching windows and back leaves Tab as it was', async ({ page, request }) => {
    const id = await seed(request, 'Focus Window');
    try {
      await openProject(page, id);
      await line(page, 'More words.').click();
      await page.keyboard.press('End');
      await page.keyboard.type(' Typed.');
      await switchWindowAndBack(page);
      await expectTabIndents(page, 'More words. Typed.');

      // reached from the keyboard and not used yet: Tab still moves on
      await fromTheTop(page);
      await f6ToText(page);
      await switchWindowAndBack(page);
      await expectTabLeaves(page);
    } finally { await cleanup(request, id); }
  });

  test('an outline heading clicked keeps Tab for indenting, one opened with Enter lets it move on', async ({ page, request }) => {
    const id = await seed(request, 'Focus Outline');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      const toggle = page.getByTestId('outline-toggle');
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
      const heading = page.getByTestId('outline-item').filter({ hasText: 'Intro' });

      await heading.focus();
      await page.keyboard.press('Enter');
      await expect(content).toBeFocused();
      await expectTabLeaves(page);

      await heading.click();
      await expect(content).toBeFocused();
      await expectTabIndents(page, '\\section{Intro}');
    } finally { await cleanup(request, id); }
  });

  test('after a snippet, a citation or an image put in from the keyboard, Tab indents', async ({ page, request }) => {
    const id = await seed(request, 'Focus Insert');
    try {
      const bib = '@book{lamport1994,\n  author = {Lamport, Leslie},\n  title = {LaTeX},\n  year = {1994}\n}\n';
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'refs.bib', content: bib } });
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await line(page, 'More words.').click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');

      // a snippet, from the command palette opened off its toolbar button
      await page.getByTestId('palette-open').focus();
      await page.keyboard.press('Enter');
      await page.keyboard.type('Insert equation');
      await expect(page.getByTestId('palette-item-snippet-eq')).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Enter');
      await expect(line(page, '\\label{eq:}')).toHaveCount(1);
      await expect(content).toBeFocused();
      const was = await content.textContent();
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(was);

      // a citation, from the references panel
      await line(page, 'More words.').click();
      await page.keyboard.press('End');
      await openPluginTab(page, 'references');
      await page.getByTestId('cite-bib-lamport1994').focus();
      await page.keyboard.press('Enter');
      await expect(line(page, 'More words.')).toContainText('cite{lamport1994}');
      await expect(content).toBeFocused();
      await expectTabIndents(page, 'More words.');

      // a pasted image, whose dialog hands focus back as it closes
      await line(page, 'Some words to comment on.').click();
      await page.keyboard.press('End');
      await content.evaluate(async (el) => {
        const canvas = document.createElement('canvas');
        canvas.width = 2; canvas.height = 2;
        const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), 'image/png'));
        const dt = new DataTransfer();
        dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await page.getByTestId('paste-image-path').fill('figures/plot.png');
      await page.getByTestId('paste-image-insert').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
      await expect(line(page, 'figures/plot.png')).toHaveCount(1);
      await expect(content).toBeFocused();
      const withImage = await content.textContent();
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(withImage);
    } finally { await cleanup(request, id); }
  });

  test('after a formula saved with Enter, Tab indents', async ({ page, request }) => {
    const id = await seed(request, 'Focus Formula', MAIN.replace('More words.', 'Math $x+y$ here.'));
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await page.getByTestId('mode-visual').click();
      await expect(page.getByTestId('vis-math')).toBeVisible();
      await line(page, 'Math').click({ position: { x: 5, y: 8 } });
      await page.keyboard.press('Home');
      for (let i = 0; i < 'Math '.length; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.press(`${mod}+Enter`);
      await expect(page.getByTestId('math-field')).toBeFocused();
      await page.keyboard.press('End');
      await page.keyboard.type('+z');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('math-popover')).toHaveCount(0);
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => onDisk(request, id), { timeout: 20_000 }).toMatch(/^[ \t]+Math \$x\+y\+z\$ here\.$/m);
    } finally { await cleanup(request, id); }
  });

  test('after Alt+Enter in Find selects every match, Tab indents their lines', async ({ page, request }) => {
    const id = await seed(request, 'Focus Matches');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await line(page, 'More words.').click();
      await page.keyboard.press(`${mod}+f`);
      await expect(page.getByTestId('find-input')).toBeFocused();
      await page.keyboard.type('words');
      await page.keyboard.press('Alt+Enter');
      await expect(content).toBeFocused();
      await expectTabIndents(page, 'More words.');
      expect(await lineText(page, 'Some words to comment on.')).toMatch(/^\s/);
    } finally { await cleanup(request, id); }
  });

  test('the editor\'s own Tab key toggle stays on until it is toggled again', async ({ page, request }) => {
    const id = await seed(request, 'Focus Toggle');
    try {
      const toggle = process.platform === 'darwin' ? 'Shift+Alt+m' : 'Control+m';
      await openProject(page, id);
      await line(page, 'More words.').click();
      await page.keyboard.press(toggle);
      await expectTabLeaves(page);
      await f6ToText(page);
      await page.keyboard.press('End');
      await page.keyboard.type(' Typed.');
      await expectTabLeaves(page);
      await line(page, 'More words. Typed.').click();
      await expectTabLeaves(page);

      await f6ToText(page);
      await page.keyboard.press(toggle);
      await expectTabIndents(page, 'More words. Typed.');
    } finally { await cleanup(request, id); }
  });

  test('a reference keeps focus when the file list loads again', async ({ page, request }) => {
    const id = await seed(request, 'Focus Reference');
    try {
      const entry = (key: string) => `@book{${key},\n  author = {Lamport, Leslie},\n  title = {${key}},\n  year = {1994}\n}\n`;
      const put = (path: string, content: string) => request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } });
      await put('refs.bib', entry('lamport1994'));
      await openProject(page, id);
      await openPluginTab(page, 'references');
      await page.getByTestId('cite-bib-lamport1994').focus();
      await put('more.bib', entry('second1995'));
      await expect(page.getByTestId('cite-bib-second1995')).toBeVisible();
      await expect(page.getByTestId('cite-bib-lamport1994')).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('when the focused reference is deleted, focus goes to the next one, or to the list\'s nearest control', async ({ page, request }) => {
    const id = await seed(request, 'Focus Deleted Reference');
    try {
      const put = (keys: string[]) => request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'references.bib', content: keys.map((k) => `@book{${k},\n  author = {Lamport, Leslie},\n  title = {${k}},\n  year = {1994}\n}\n`).join('') },
      });
      const row = (key: string) => page.getByTestId(`cite-bib-${key}`);
      await put(['one', 'two', 'three']);
      await openProject(page, id);
      await openPluginTab(page, 'references');
      await row('two').focus();
      await put(['one', 'three']);
      await expect(row('two')).toHaveCount(0);
      await expect(row('three')).toBeFocused();
      // the last one: the one before it is the nearest
      await put(['one']);
      await expect(row('three')).toHaveCount(0);
      await expect(row('one')).toBeFocused();
      // a reload that fails deletes nothing
      await page.route('**/bib?*', (route) => route.fulfill({ status: 502, body: '{}' }));
      const failed = page.waitForResponse((r) => /\/bib\?/.test(r.url()) && r.status() === 502);
      await put(['one', 'four']);
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'new.tex', content: 'x' } });
      await failed;
      await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
      await expect(row('one')).toBeFocused();
      await page.unroute('**/bib?*');
      await put([]);
      await expect(page.getByTestId('cite-bib-empty')).toBeVisible();
      await expect(page.getByTestId('cite-import-zotero')).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('a file opened from the palette is ready to type in, unless focus has moved on', async ({ page, request }) => {
    const id = await seed(request, 'Focus Open File');
    try {
      const content = page.locator('.cm-content');
      const put = (path: string, text: string) => request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content: text } });
      await put('second.tex', 'The second file.\n');
      await put('third.tex', 'The third file.\n');
      const pick = async (path: string) => {
        await page.keyboard.press(`${mod}+k`);
        await page.keyboard.type(path);
        await expect(page.getByTestId(`palette-item-open-${path}`)).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('Enter');
      };
      await openProject(page, id);
      await line(page, 'More words.').click();
      await pick('second.tex');
      await expect(content).toContainText('The second file.');
      await expect(content).toBeFocused();
      await expectTabLeaves(page);
      await f6ToText(page);
      await page.keyboard.type('Typed. ');
      await expect(content).toContainText('Typed. The second file.');

      // an image has no text to focus: its view takes the keys, also when it is open already
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
      await page.getByTestId('upload-input').setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: png });
      await expect(page.getByTestId('file-dot.png')).toBeVisible();
      await pick('dot.png');
      await expect(page.getByTestId('preview-stage')).toBeFocused();
      await expect(page.getByTestId('preview-dimensions')).toBeVisible(); // zoom needs the loaded image's size
      await page.keyboard.press('+');
      await expect(page.getByTestId('preview-zoom-fit')).toHaveText('150%');
      await page.getByTestId('typeset-button').focus();
      await pick('dot.png');
      await expect(page.getByTestId('preview-stage')).toBeFocused();

      // the third file's text is held back; focus moves meanwhile and stays where it went
      let release = () => {};
      const held = new Promise<void>((done) => { release = done; });
      await page.routeWebSocket(/.*/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => server.send(m));
        server.onMessage(async (m) => { await held; ws.send(m); });
      });
      await page.reload();
      await expect(page.getByTestId('palette-open')).toBeVisible();
      await pick('third.tex');
      await page.getByTestId('typeset-button').focus();
      release();
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await expect(content).toContainText('The third file.');
      await expect(page.getByTestId('typeset-button')).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('closing the log after another typeset has run gives focus to the status that is there now', async ({ page, request }) => {
    const id = await seed(request, 'Focus Log Rerun', MAIN.replace('More words.', '\\undefinedmacro'));
    try {
      await openProject(page, id);
      const status = page.getByTestId('pdf-status-log');
      await expect(status).toContainText('error', { timeout: 60_000 });
      await status.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('log-view')).toBeFocused();
      // a typeset that starts behind the log takes the button away and draws a new one
      const old = await status.elementHandle();
      await page.getByTestId('typeset-button').evaluate((el: HTMLElement) => el.click());
      await expect.poll(() => old!.evaluate((el) => el.isConnected)).toBe(false);
      await expect(status).toBeVisible({ timeout: 60_000 });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('log-view')).toHaveCount(0);
      await expect(status).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('Tab accepts from a completion list opened right after the keyboard reached the text', async ({ page, request }) => {
    const id = await seed(request, 'Focus Completion', MAIN.replace('More words.', '\\textb'));
    try {
      await openProject(page, id);
      await line(page, '\\textb').click();
      await page.keyboard.press('End');
      await fromTheTop(page);
      await f6ToText(page);
      await page.keyboard.press('Control+Space');
      await expect(page.locator('.cm-tooltip-autocomplete li[aria-selected]')).toContainText('\\textbf');
      // a list does not take a key in its first moments (CodeMirror's interactionDelay)
      await page.waitForTimeout(150);
      await page.keyboard.press('Tab');
      await expect(line(page, '\\textbf{')).toHaveCount(1);
      await expect(page.locator('.cm-content')).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('a dialog keeps Tab inside when its last control is out of the Tab order', async ({ page, request }) => {
    const id = await seed(request, 'Focus Trap');
    try {
      await openProject(page, id);
      await page.getByTestId('project-settings-open').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      for (const pane of ['project', 'editor', 'shortcuts']) {
        await page.getByTestId(`settings-tab-${pane}`).click();
        // Light picked, the Theme control's last option is out of the Tab order: the
        // pane's last control in the document is one Tab cannot stop on
        if (pane === 'editor') {
          await page.getByTestId('settings-theme-light').click();
          await expect(dialog.locator('.seg__btn').last()).toHaveAttribute('tabindex', '-1');
        }
        for (const key of ['Tab', 'Shift+Tab']) {
          for (let i = 0; i < 40; i++) {
            await page.keyboard.press(key);
            const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
            expect(inside, `${pane}: ${key} #${i + 1} stays in the dialog`).toBe(true);
          }
        }
      }

      // a dialog that ends in a closed details: its summary is a stop, the button folded away is not
      await dialog.evaluate((el) => {
        const d = document.createElement('details');
        d.innerHTML = '<summary>More</summary><button>Folded away</button>';
        el.append(d);
      });
      const summary = dialog.locator('summary');
      await summary.focus();
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
      await expect(summary).not.toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(summary).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('back from a project, by its button or the browser, focus returns to its card', async ({ page, request }) => {
    const id = await seed(request, 'Focus Back Card');
    try {
      await page.goto('/');
      const card = page.getByTestId(`open-${id}`);
      await card.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await page.getByTestId('back-to-projects').focus();
      await page.keyboard.press('Enter');
      await expect(card).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await page.goBack();
      await expect(card).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('a card that was not there on the way back takes no focus later', async ({ page, request }) => {
    const id = await seed(request, 'Focus Stale Card');
    try {
      const card = page.getByTestId(`open-${id}`);
      const listLoaded = () => page.waitForResponse((res) => res.request().method() === 'GET' && new URL(res.url()).pathname === '/api/projects');
      const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.tagName);

      // the way back is to a search that does not show the project
      await page.goto('/?q=no-such-project');
      await expect(page.getByTestId('search-empty')).toBeVisible();
      await openProject(page, id);
      await page.goto('/?q=no-such-project');
      await expect(page.getByTestId('search-empty')).toBeVisible();
      await page.getByTestId('search-clear').click();
      await expect(card).toBeVisible();
      expect(await focused()).not.toBe(`open-${id}`);

      // nor on a later load of the list
      let loaded = listLoaded();
      await page.goto('/');
      await loaded;
      await expect(card).toBeVisible();
      expect(await focused()).toBe('BODY');

      // cleared before the list has come: still the person's own doing, not the way back
      await openProject(page, id);
      let release = () => {};
      const held = new Promise<void>((done) => { release = done; });
      await page.route(/\/api\/projects$/, async (route) => { await held; await route.continue(); });
      await page.goto('/?q=no-such-project');
      await page.getByTestId('search-clear').click();
      await expect(card).toBeVisible();
      loaded = listLoaded();
      release();
      await loaded;
      expect(await focused()).not.toBe(`open-${id}`);
    } finally { await cleanup(request, id); }
  });

  test('after posting a comment from the keyboard, focus is back in the text', async ({ page, request }) => {
    const id = await seed(request, 'Focus Comment');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await page.locator('.cm-line', { hasText: 'Some words to comment on.' }).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+End');
      await page.keyboard.press(`${mod}+Shift+m`);
      await expect(page.getByTestId('comment-composer')).toBeVisible();
      await page.keyboard.type('A keyboard comment');
      const reloaded = page.waitForResponse((res) => res.request().method() === 'GET' && /\/comments\?/.test(res.url()));
      await page.keyboard.press(`${mod}+Enter`);
      await expect(page.getByTestId('comment-composer')).toHaveCount(0);
      await expect(page.getByTestId('review-panel')).toContainText('A keyboard comment');
      await expect(content).toBeFocused();
      // and stays there once the comments have loaded
      await reloaded;
      await expect(content).toBeFocused();
      // the caret is where the comment is: typing goes on from its end
      await page.keyboard.press('ArrowRight');
      await page.keyboard.type(' Typed after.');
      await expect(page.locator('.cm-line', { hasText: 'Some words to comment on. Typed after.' })).toHaveCount(1);
    } finally { await cleanup(request, id); }
  });

  test('the log opens with focus on its text, not on the Stop on first error switch', async ({ page, request }) => {
    const id = await seed(request, 'Focus Log');
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      await page.getByTestId('pdf-status-log').focus();
      await page.keyboard.press('Enter');
      const log = page.getByTestId('log-view');
      await expect(log).toBeFocused();
      await expect(page.getByTestId('stop-on-error-toggle')).not.toBeFocused();
      // Space scrolls the text; it does not flip the setting
      const was = await page.getByTestId('stop-on-error-toggle').getAttribute('aria-checked');
      await page.keyboard.press('Space');
      await expect(page.getByTestId('stop-on-error-toggle')).toHaveAttribute('aria-checked', was ?? 'false');
      await page.keyboard.press('Escape');
      await expect(log).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test('Check before submission: Close is a plain button, signing off is the primary action', async ({ page, request }) => {
    const id = await seed(request, 'Focus Presub');
    try {
      await openProject(page, id);
      await page.getByTestId('palette-open').click();
      await page.keyboard.type('Check before submission');
      await page.keyboard.press('Enter');
      const panel = page.getByTestId('presub');
      await expect(panel.getByTestId('presub-signoff-button')).toBeVisible();
      await expect(panel.getByTestId('presub-signoff-button')).toHaveClass(/btn--primary/);
      await expect(panel.getByTestId('presub-close')).not.toHaveClass(/btn--primary/);
      await expect(panel.locator('.btn--primary')).toHaveCount(1);
      await panel.getByTestId('presub-close').click();
      await expect(panel).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });
});
