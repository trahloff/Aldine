import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const stored = async (request: APIRequestContext, id: string, path = 'main.tex') =>
  (await request.get(`/api/projects/${id}/file?branch=main&path=${encodeURIComponent(path)}`)).text();

const line = (page: Page, text: string) => page.locator('.cm-line', { hasText: text });

const DOC = '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nIntro.\n\nOutro.\n\\end{document}\n';

/**
 * A paste event as the browser fires it for the clipboard: a 2x2 PNG drawn
 * in the page, with the text types given.
 */
async function paste(page: Page, opts: { image?: boolean; text?: Record<string, string> } = {}) {
  await page.locator('.cm-content').evaluate(async (el, { image, text }) => {
    const dt = new DataTransfer();
    for (const [type, value] of Object.entries(text ?? {})) dt.setData(type, value);
    if (image) {
      const canvas = document.createElement('canvas');
      canvas.width = 2; canvas.height = 2;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#c33'; ctx.fillRect(0, 0, 2, 2);
      const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
      dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
    }
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, opts);
}

async function caretAfter(page: Page, text: string) {
  await line(page, text).click();
  await page.keyboard.press('End');
}

test.describe('pasting an image (#438)', () => {
  test('saves it in the project and inserts a figure at the cursor', async ({ page, request }) => {
    const id = await createProject(request, 'Paste Image');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      await openProject(page, id);
      await caretAfter(page, 'Intro.');
      await page.keyboard.press('Enter');
      await paste(page, { image: true, text: { 'text/html': '<img src="https://example.org/x.png">' } });
      const dialog = page.getByTestId('paste-image-dialog');
      await expect(dialog).toBeVisible();
      await expect(page.getByTestId('paste-image-preview')).toBeVisible();
      await expect(page.getByTestId('paste-image-path')).toHaveValue(/^figures\/pasted-\d{8}-\d{6}\.png$/);
      await expect(page.getByTestId('paste-image-figure')).toBeChecked();
      // a name LaTeX cannot read is refused in place
      await page.getByTestId('paste-image-path').fill('figures/my plot.png');
      await page.getByTestId('paste-image-insert').click();
      await expect(page.getByTestId('paste-image-error')).toContainText('spaces');
      await page.getByTestId('paste-image-path').fill('figures/plot.png');
      await page.getByTestId('paste-image-insert').click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => stored(request, id), { timeout: 20_000 }).toBe(DOC.replace('Intro.\n', [
        'Intro.',
        '\\begin{figure}[htbp]',
        '  \\centering',
        '  \\includegraphics[width=0.8\\linewidth]{figures/plot.png}',
        '  \\caption{}',
        '  \\label{fig:plot}',
        '\\end{figure}',
        '',
      ].join('\n')));
      const png = await request.get(`/api/projects/${id}/file?branch=main&path=figures/plot.png`);
      expect(png.ok()).toBe(true);
      expect((await png.body()).subarray(1, 4).toString()).toBe('PNG');

      // the same name again is refused, nothing is overwritten
      await caretAfter(page, 'Outro.');
      await paste(page, { image: true });
      await page.getByTestId('paste-image-path').fill('figures/plot.png');
      await page.getByTestId('paste-image-insert').click();
      await expect(page.getByTestId('paste-image-error')).toContainText('already exists');
      await page.getByTestId('paste-image-cancel').click();
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('names and labels stay unique, and a preamble without graphicx is pointed out', async ({ page, request }) => {
    const id = await createProject(request, 'Paste Image Names');
    const bare = '\\documentclass{article}\n\\begin{document}\nIntro.\n\\label{fig:shot}\n\\end{document}\n';
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: bare } });
      await openProject(page, id);
      await caretAfter(page, 'Intro.');
      await page.keyboard.press('Enter');
      await paste(page, { image: true });
      await page.getByTestId('paste-image-path').fill('shot.png');
      await page.getByTestId('paste-image-insert').click();
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
      await expect(page.getByText('main.tex does not load graphicx')).toBeVisible();
      await expect.poll(() => stored(request, id), { timeout: 20_000 }).toContain('\\label{fig:shot-2}');
      // two pastes in a row never propose the same file
      await caretAfter(page, 'Intro.');
      await paste(page, { image: true });
      const first = await page.getByTestId('paste-image-path').inputValue();
      await page.getByTestId('paste-image-insert').click();
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
      await expect.poll(async () => (await request.get(`/api/projects/${id}/files?branch=main`)).text()).toContain(first);
      await caretAfter(page, 'Intro.');
      await paste(page, { image: true });
      await expect(page.getByTestId('paste-image-path')).not.toHaveValue(first);
      await page.getByTestId('paste-image-cancel').click();
    } finally {
      await cleanup(request, id);
    }
  });

  test('text pastes as before, even with an image beside it', async ({ page, request }) => {
    const id = await createProject(request, 'Paste Text');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      await openProject(page, id);
      await caretAfter(page, 'Intro.');
      await paste(page, { image: true, text: { 'text/plain': ' Pasted words.', 'text/html': '<p>Pasted words.</p>' } });
      await expect(line(page, 'Intro.')).toHaveText('Intro. Pasted words.');
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('in Visual mode it inserts \\includegraphics and leaves the rest byte for byte', async ({ page, request }) => {
    const id = await createProject(request, 'Paste Image Visual');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      await openProject(page, id);
      await page.getByTestId('mode-visual').click();
      await expect(page.getByTestId('mode-visual')).toHaveAttribute('aria-checked', 'true');
      await caretAfter(page, 'Outro.');
      await page.keyboard.press('Enter');
      await paste(page, { image: true });
      await page.getByTestId('paste-image-figure').uncheck();
      const path = await page.getByTestId('paste-image-path').inputValue();
      await page.getByTestId('paste-image-insert').click();
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
      await expect.poll(() => stored(request, id), { timeout: 20_000 })
        .toBe(DOC.replace('Outro.\n', `Outro.\n\\includegraphics[width=0.8\\linewidth]{${path}}\n`));
      expect((await request.get(`/api/projects/${id}/file?branch=main&path=${encodeURIComponent(path)}`)).ok()).toBe(true);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a read-only project opens no dialog and saves nothing', async ({ page, request }) => {
    const id = await createProject(request, 'Paste Read Only');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      expect((await request.post(`/api/test/showcase/${id}`)).ok()).toBe(true);
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true');
      await line(page, 'Intro.').click();
      await paste(page, { image: true });
      await page.waitForTimeout(300);
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
      const files = await (await request.get(`/api/projects/${id}/files?branch=main`)).text();
      expect(files).not.toContain('pasted-');
    } finally {
      await cleanup(request, id);
    }
  });

  test('an image dropped on the editor opens the same dialog, under its own name, and lands where it fell (#497)', async ({ page, request }) => {
    const id = await createProject(request, 'Drop Image');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      await openProject(page, id);
      await caretAfter(page, 'Intro.');
      const box = (await line(page, 'Outro.').boundingBox())!;
      // a desktop drag: dragover, then drop, at the end of the Outro. line
      const taken = await page.evaluate(async ({ x, y }) => {
        const canvas = document.createElement('canvas');
        canvas.width = 2; canvas.height = 2;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#3c3'; ctx.fillRect(0, 0, 2, 2);
        const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/png'));
        const dt = new DataTransfer();
        dt.items.add(new File([blob], 'my plot.png', { type: 'image/png' }));
        const el = document.elementFromPoint(x, y)!;
        const opts = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y };
        el.dispatchEvent(new DragEvent('dragover', opts));
        return !el.dispatchEvent(new DragEvent('drop', opts));
      }, { x: box.x + Math.min(box.width - 4, 200), y: box.y + box.height / 2 });
      expect(taken).toBe(true);
      await expect(page.getByTestId('paste-image-dialog')).toBeVisible();
      await expect(page.getByTestId('paste-image-path')).toHaveValue('figures/my-plot.png');
      await page.getByTestId('paste-image-insert').click();
      await expect(page.getByTestId('paste-image-dialog')).toHaveCount(0);
      await expect.poll(() => stored(request, id), { timeout: 20_000 }).toContain('Outro.\n\\begin{figure}[htbp]');
      const text = await stored(request, id);
      expect(text).toContain('\\includegraphics[width=0.8\\linewidth]{figures/my-plot.png}');
      expect(text).toContain('\\label{fig:my-plot}');
      expect(text.indexOf('Intro.\n\nOutro.')).toBeGreaterThan(-1);
      expect((await request.get(`/api/projects/${id}/file?branch=main&path=figures/my-plot.png`)).ok()).toBe(true);
      // nothing else was uploaded at the top level
      const { files } = (await (await request.get(`/api/projects/${id}/files?branch=main`)).json()) as { files: { path: string }[] };
      expect(files.map((f) => f.path)).not.toContain('my plot.png');
    } finally {
      await cleanup(request, id);
    }
  });
});
