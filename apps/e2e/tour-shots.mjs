// Screenshots of the onboarding tour: the offer and every stop, light and
// dark, at 1440 and 390. Point ALDINE_URL at a running stack; OUT is where
// the pictures go (default apps/e2e/shots/tour/).
//   ALDINE_URL=http://localhost:3100 OUT=/tmp/tour node e2e/tour-shots.mjs
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const BASE = process.env.ALDINE_URL || 'http://localhost:5173';
const OUT = (process.env.OUT || new URL('./shots/tour/', import.meta.url).pathname).replace(/\/?$/, '/');
fs.mkdirSync(OUT, { recursive: true });
const PAPER = new URL('./fixtures/demo-paper/', import.meta.url).pathname;

const browser = await chromium.launch();
const boot = await browser.newContext();
const { id } = await (await boot.request.post(`${BASE}/api/projects`, { data: { name: 'Convergence of Replicated Documents' } })).json();
for (const f of fs.readdirSync(PAPER)) {
  await boot.request.put(`${BASE}/api/projects/${id}/file`, { data: { branch: 'main', path: f, content: fs.readFileSync(PAPER + f, 'utf8') } });
}
await boot.request.post(`${BASE}/api/projects/${id}/compile`, { data: { branch: 'main' }, timeout: 180000 }).catch(() => {});
await boot.close();

const SIZES = [['1440', { width: 1440, height: 900 }], ['390', { width: 390, height: 844 }]];
for (const [size, viewport] of SIZES) {
  for (const scheme of ['dark', 'light']) {
    const ctx = await browser.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: size === '390' ? 2 : 1, hasTouch: size === '390' });
    await ctx.addInitScript(([t, pid]) => {
      window.localStorage.setItem('aldine.theme', t);
      window.localStorage.setItem(`aldine.remoteNudged.${pid}`, '1');
    }, [scheme, id]);
    const page = await ctx.newPage();
    const shot = async (name) => {
      await page.waitForTimeout(350);
      await page.screenshot({ path: `${OUT}tour-${size}-${scheme}-${name}.png` });
      console.log('shot:', size, scheme, name);
    };
    const walk = async (prefix) => {
      const card = page.getByTestId('tour-card');
      for (let n = 1; n < 20; n++) {
        await card.waitFor({ state: 'visible' });
        await shot(`${prefix}${String(n).padStart(2, '0')}-${await card.getAttribute('data-stop')}`);
        const done = page.getByTestId('tour-done');
        if (await done.isVisible()) { await done.click(); return; }
        await page.getByTestId('tour-next').click();
      }
    };
    await page.goto(`${BASE}/`);
    await page.getByTestId('tour-offer').waitFor();
    await shot('00-offer');
    await page.getByTestId('tour-offer-start').click();
    await walk('home-');
    await page.goto(`${BASE}/p/${id}`);
    await page.waitForSelector('.cm-content');
    await page.waitForSelector('canvas.pdf-page', { timeout: size === '390' ? 5000 : 120000 }).catch(() => {});
    await walk('editor-');
    await ctx.close();
  }
}
await browser.close();
