import fs from 'node:fs';
import { firefox, type APIRequestContext, type Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

/*
 * Copied and pasted with the keyboard, so the clipboard is the browser's own.
 * The other paste tests build the event themselves, and Firefox does not treat
 * such an event as it treats a real one.
 */

const DOC = '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nIntro.\n\\begin{tabular}{ll}\na & b \\\\\nc & d \\\\\n\\end{tabular}\nplain end\n\\end{document}\n';

const wordItem = (level: number, marker: string, text: string) =>
  `<p class=MsoListParagraphCxSpMiddle style='margin-left:${36 * level}.0pt;text-indent:-18.0pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>${text}<o:p></o:p></p>`;
const WORD = {
  'text/html': `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><!--StartFragment--><h1 style='margin-left:21.6pt;text-indent:-21.6pt;mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>1<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span><![endif]>Introduction<o:p></o:p></h1>${wordItem(1, '·', 'First')}${wordItem(2, 'o', 'Nested')}<p class=MsoNormal>At 10<sup>-3</sup> s we saw it.<o:p></o:p></p><!--EndFragment--></body></html>`,
  'text/plain': '1 Introduction\n· First\no Nested\nAt 10-3 s we saw it.',
};
const WORD_TEX = '\\section{Introduction}\n\n\\begin{itemize}\n\\item First\n\\begin{itemize}\n\\item Nested\n\\end{itemize}\n\\end{itemize}\nAt 10\\textsuperscript{-3} s we saw it.';
const TABLE = '<table><tr><td>X</td><td>Y</td><td>Z 5%</td></tr><tr><td>1</td><td>2</td><td>3</td></tr></table>';

const stored = async (request: APIRequestContext, id: string) =>
  (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

/** Runs `copy` in a page of its own, which says in its title when the clipboard is filled. */
async function elsewhere(page: Page, copy: (source: Page) => Promise<void>) {
  const source = await page.context().newPage();
  await copy(source);
  await expect(source).toHaveTitle('copied');
  await source.close();
  await page.bringToFront();
}

/** Copies all of `html`; with `types` the page puts these on the clipboard instead, as an office program on the web does. */
const copyAll = (page: Page, html: string, types?: Record<string, string>) => elsewhere(page, async (source) => {
  await source.setContent(html);
  await source.evaluate((own) => document.addEventListener('copy', (e) => {
    if (own) {
      for (const [type, value] of Object.entries(own)) e.clipboardData!.setData(type, value);
      e.preventDefault();
    }
    setTimeout(() => { document.title = 'copied'; });
  }), types);
  await source.locator('body').click();
  await source.keyboard.press('ControlOrMeta+a');
  await source.keyboard.press('ControlOrMeta+c');
});

const copyImage = (page: Page) => elsewhere(page, async (source) => {
  // the clipboard is open to a page of a secure origin only, and the app sets titles of its own
  await source.goto('/api/health');
  await source.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2; canvas.height = 2;
    canvas.getContext('2d')!.fillRect(0, 0, 2, 2);
    const png = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    document.title = 'copied';
  });
});

async function pasteAtEnd(page: Page) {
  await page.locator('.cm-line', { hasText: 'plain end' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('ControlOrMeta+v');
}

for (const mode of ['source', 'visual'] as const) {
  test.describe(`really pasting in ${mode} mode`, () => {
    let id = '';
    test.beforeEach(async ({ page, request, browserName }) => {
      test.skip(browserName === 'firefox' && !fs.existsSync(firefox.executablePath()), 'Firefox is not installed (npx playwright install firefox)');
      id = await createProject(request, `Real Paste ${browserName}`);
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      await page.addInitScript((m) => localStorage.setItem('aldine.editorMode', m), mode);
      await openProject(page, id);
      await expect(page.getByTestId(`mode-${mode}`)).toHaveAttribute('aria-checked', 'true');
    });
    test.afterEach(async ({ request }) => {
      if (id) await cleanup(request, id);
      id = '';
    });

    test('plain text', async ({ page, request }) => {
      await copyAll(page, '<pre>one line\nand 50% & more</pre>');
      await pasteAtEnd(page);
      await expect.poll(() => stored(request, id)).toContain(mode === 'visual' ? 'and 50\\% \\& more' : 'and 50% & more');
    });

    test('an image', async ({ page, request, browserName }) => {
      test.skip(browserName === 'firefox', 'the clipboard of a Firefox without a screen holds no images');
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await copyImage(page);
      await pasteAtEnd(page);
      await expect(page.getByTestId('paste-image-dialog')).toBeVisible();
      await page.getByTestId('paste-image-path').fill('figures/shot.png');
      await page.getByTestId('paste-image-insert').click();
      await expect.poll(() => stored(request, id)).toContain('{figures/shot.png}');
    });

    test('text from Word', async ({ page, request }) => {
      await copyAll(page, 'Word', WORD);
      await pasteAtEnd(page);
      await expect.poll(() => stored(request, id)).toContain(mode === 'visual' ? WORD_TEX : 'First\no Nested');
    });

    if (mode === 'visual') test('a table spreads over the cells', async ({ page, request }) => {
      await copyAll(page, TABLE);
      await page.getByTestId('vis-table').locator('td', { hasText: /^c$/ }).click();
      await page.keyboard.press('ControlOrMeta+v');
      await expect.poll(() => stored(request, id)).toContain('X & Y & Z 5\\% \\\\\n1 & 2 & 3 \\\\\n');
    });
  });
}
