/**
 * ZIP import hardening (issue #11): archives the reader used to misread or
 * skip silently, each with the message the user sees, plus a 60 MB import
 * through the browser's multipart upload.
 */
import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { buildZip, cleanup, openProject } from './helpers';

const IMPORT_MAX_ZIP_BYTES = 60 * 1024 * 1024;
const doc = (body: string) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

const tmpZip = (name: string, zip: Buffer) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-zip11-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, zip);
  return { dir, file };
};

const projectNamed = async (page: Page, name: string) => {
  const list = await (await page.request.get('/api/projects')).json();
  return list.find((p: { name: string }) => p.name === name);
};

const importFromHome = async (page: Page, file: string) => {
  await page.goto('/');
  await page.getByTestId('import-input').setInputFiles(file);
};

test.describe('ZIP import hardening', () => {
  test('a bzip2 entry is refused with the method named, no project created', async ({ page }) => {
    const name = `bzip2-${Date.now()}`;
    const { dir, file } = tmpZip(`${name}.zip`, buildZip({ 'main.tex': doc('x'), 'figs/plot.pdf': { data: 'BZh91AY&SY', method: 12 } }));
    try {
      await importFromHome(page, file);
      await expect(page.locator('.toast').filter({ hasText: 'entry "figs/plot.pdf" uses bzip2 compression (method 12); only store and deflate are supported' })).toBeVisible();
      await expect(page.getByTestId('editor-shell')).toHaveCount(0);
      expect(await projectNamed(page, name)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a password-protected entry is refused, not imported as garbage', async ({ page }) => {
    const name = `encrypted-${Date.now()}`;
    const { dir, file } = tmpZip(`${name}.zip`, buildZip({ 'main.tex': { data: crypto.randomBytes(64), flags: 0x1 } }));
    try {
      await importFromHome(page, file);
      await expect(page.locator('.toast').filter({ hasText: 'entry "main.tex" is password protected (ZipCrypto); remove the password and export the archive again' })).toBeVisible();
      expect(await projectNamed(page, name)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a ZIP64 archive of a zipped folder imports without the folder, its root detected', async ({ page, request }) => {
    const name = `zip64-${Date.now()}`;
    const { dir, file } = tmpZip(`${name}.zip`, buildZip({
      'paper/main.tex': doc('ZIP64-IMPORTED'),
      'paper/refs.bib': { data: '@book{k, title={T}}\n', method: 8 },
      '__MACOSX/paper/._main.tex': 'junk',
    }, { zip64: true }));
    let id: string | null = null;
    try {
      await importFromHome(page, file);
      await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 20_000 });
      id = new URL(page.url()).pathname.split('/')[2];
      const meta = await (await request.get(`/api/projects/${id}`)).json();
      expect(meta.rootFile).toBe('main.tex');
      await expect(page.locator('.cm-content')).toContainText('ZIP64-IMPORTED');
      await expect(page.getByTestId('file-refs.bib')).toBeVisible();
      await expect(page.getByTestId('file-paper')).toHaveCount(0);
    } finally {
      if (id) await cleanup(request, id);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a folder keeps its name when a file sits beside it in the archive', async ({ page, request }) => {
    const name = `wrapper-kept-${Date.now()}`;
    const { dir, file } = tmpZip(`${name}.zip`, buildZip({
      'paper/main.tex': doc('WRAPPER-KEPT'),
      'README.md': 'Notes\n',
    }));
    let id: string | null = null;
    try {
      await importFromHome(page, file);
      await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 20_000 });
      id = new URL(page.url()).pathname.split('/')[2];
      const meta = await (await request.get(`/api/projects/${id}`)).json();
      expect(meta.rootFile).toBe('paper/main.tex');
      await expect(page.locator('.cm-content')).toContainText('WRAPPER-KEPT');
      const { files }: { files: { path: string }[] } = await (await request.get(`/api/projects/${id}/files?branch=main`)).json();
      expect(files.map((f) => f.path)).toEqual(expect.arrayContaining(['paper/main.tex', 'README.md']));
    } finally {
      if (id) await cleanup(request, id);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('cp437 file names from a Windows archive are decoded', async ({ page, request }) => {
    const name = `cp437-${Date.now()}`;
    // "résumé.tex" as Windows Explorer writes it: cp437 bytes, UTF-8 flag unset
    const raw = Buffer.concat([Buffer.from('r'), Buffer.from([0x82]), Buffer.from('sum'), Buffer.from([0x82]), Buffer.from('.tex')]);
    const { dir, file } = tmpZip(`${name}.zip`, buildZip({ x: { data: doc('CP437-NAME'), nameBytes: raw } }));
    let id: string | null = null;
    try {
      await importFromHome(page, file);
      await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 20_000 });
      id = new URL(page.url()).pathname.split('/')[2];
      const meta = await (await request.get(`/api/projects/${id}`)).json();
      expect(meta.rootFile).toBe('résumé.tex');
      await expect(page.getByTestId('file-résumé.tex')).toBeVisible();
      await expect(page.locator('.cm-content')).toContainText('CP437-NAME');
    } finally {
      if (id) await cleanup(request, id);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a 60 MB archive uploads as multipart and imports', async ({ page, request }) => {
    test.setTimeout(180_000);
    const name = `sixty-${Date.now()}`;
    const asset = crypto.randomBytes(IMPORT_MAX_ZIP_BYTES - 4096);
    const zip = buildZip({ 'main.tex': doc('SIXTY-MB'), 'assets/blob.bin': asset });
    expect(zip.length).toBeLessThanOrEqual(IMPORT_MAX_ZIP_BYTES);
    expect(zip.length).toBeGreaterThan(IMPORT_MAX_ZIP_BYTES - 4096);
    const { dir, file } = tmpZip(`${name}.zip`, zip);
    let id: string | null = null;
    try {
      await page.goto('/');
      const upload = page.waitForRequest((r) => r.url().endsWith('/api/projects/import') && r.method() === 'POST');
      await page.getByTestId('import-input').setInputFiles(file);
      const req = await upload;
      // the browser streams the File in a form; no base64 or JSON copy is made
      expect(req.headers()['content-type']).toMatch(/^multipart\/form-data; boundary=/);
      await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 120_000 });
      id = new URL(page.url()).pathname.split('/')[2];
      const meta = await (await request.get(`/api/projects/${id}`)).json();
      expect(meta.name).toBe(name);
      expect(meta.rootFile).toBe('main.tex');
      const { files } = (await (await request.get(`/api/projects/${id}/files?branch=main`)).json()) as { files: { path: string; size: number }[] };
      const blob = files.find((f: { path: string }) => f.path === 'assets/blob.bin');
      expect(blob?.size).toBe(asset.length);
    } finally {
      if (id) await cleanup(request, id);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('over 60 MB: the browser and the multipart API both state the size and the limit', async ({ page, request }) => {
    const name = `toobig-${Date.now()}`;
    const zip = buildZip({ 'main.tex': doc('x'), 'pad.bin': Buffer.alloc(IMPORT_MAX_ZIP_BYTES + 1024 * 1024) });
    const { dir, file } = tmpZip(`${name}.zip`, zip);
    try {
      await importFromHome(page, file);
      await expect(page.locator('.toast').filter({ hasText: /ZIP is 61(\.\d)? MB; the limit is 60 MB/ })).toBeVisible();
      const res = await request.post('/api/projects/import', { multipart: { name, zip: { name: `${name}.zip`, mimeType: 'application/zip', buffer: zip } } });
      expect(res.status()).toBe(413);
      expect((await res.json()).error).toBe('ZIP is 61 MB; the limit is 60 MB');
      expect(await projectNamed(page, name)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('the browser states the limit the server reports (ALDINE_IMPORT_MAX_MB), and spares the upload', async ({ page }) => {
    const name = `limit-${Date.now()}`;
    const { dir, file } = tmpZip(`${name}.zip`, buildZip({ 'main.tex': doc('x'), 'pad.bin': Buffer.alloc(2 * 1024 * 1024) }));
    let uploads = 0;
    await page.route('**/api/auth/me', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), importMaxMb: 1 } });
    });
    await page.route('**/api/projects/import', async (route) => { uploads += 1; await route.continue(); });
    try {
      await importFromHome(page, file);
      await expect(page.locator('.toast').filter({ hasText: 'ZIP is 2.0 MB; the limit is 1 MB' })).toBeVisible();
      expect(uploads).toBe(0);
      expect(await projectNamed(page, name)).toBeUndefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a figure the .gitignore names stays in the download when renamed; a new one is said to stay out', async ({ page, request }) => {
    const zip = buildZip({ '.gitignore': '*.pdf\n', 'main.tex': doc('x'), 'plot.pdf': '%PDF-1.4 plot' });
    const { id } = await (await request.post('/api/projects/import', { data: { name: `ignored-${Date.now()}`, zipBase64: zip.toString('base64') } })).json();
    const notice = page.locator('.toast').filter({ hasText: '.gitignore keeps' });
    const history = async () => {
      const file = path.join(os.tmpdir(), `aldine-zip-${id}.zip`);
      fs.writeFileSync(file, await (await request.get(`/api/projects/${id}/archive?branch=main`)).body());
      try { return execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }); } finally { fs.rmSync(file, { force: true }); }
    };
    try {
      await openProject(page, id);
      await page.getByTestId('source-only').click();
      await page.getByTestId('file-plot.pdf').click({ button: 'right' });
      await page.getByTestId('file-menu-rename').click();
      await page.getByTestId('tree-rename-input').fill('result.pdf');
      await page.getByTestId('tree-rename-input').press('Enter');
      await expect(page.getByTestId('file-result.pdf')).toBeVisible();
      await expect(notice).toHaveCount(0);

      await page.getByTestId('upload-input').setInputFiles(['one', 'two'].map((n) => ({ name: `${n}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })));
      await expect(notice).toHaveText(/\.gitignore keeps 2 of these files out of history, new branches and the ZIP download/);
      await expect(notice).toHaveCount(1);
      await expect.poll(history).toContain('result.pdf');
      expect(await history()).not.toMatch(/one\.pdf|two\.pdf|plot\.pdf/);
    } finally {
      await cleanup(request, id);
    }
  });

  test('the JSON base64 body keeps working for API clients', async ({ request }) => {
    const name = `base64-${Date.now()}`;
    const res = await request.post('/api/projects/import', { data: { name, zipBase64: buildZip({ 'main.tex': doc('B64') }).toString('base64') } });
    expect(res.ok()).toBeTruthy();
    const meta = await res.json();
    try {
      expect(meta.name).toBe(name);
      expect(meta.rootFile).toBe('main.tex');
    } finally {
      await cleanup(request, meta.id);
    }
  });
});
