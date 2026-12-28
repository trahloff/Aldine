import { test, expect, takeBlocked } from '../fixtures';
import { createProject, cleanup } from './helpers';

/**
 * The Content-Security-Policy stops what it is for, in the browser: a script
 * put into the page as text, a handler in markup, eval and a request to
 * another server. That it does not stop the app itself is checked after
 * every test of every suite (fixtures.ts).
 */
test('text that becomes code in the page does not run, and nothing leaves for another server', async ({ page, request }) => {
  const id = await createProject(request, 'Policy');
  let outside = 0;
  await page.route('https://elsewhere.example/**', (route) => { outside++; return route.fulfill({ body: 'x' }); });
  await page.goto(`/p/${id}`);
  await expect(page.locator('.cm-content')).toBeVisible();
  const got = await page.evaluate(async () => {
    const w = window as unknown as Record<string, unknown>;
    const broken: string[] = [];
    document.addEventListener('securitypolicyviolation', (e) => broken.push(e.effectiveDirective));
    const box = document.createElement('div');
    box.innerHTML = '<img src="data:," onerror="window.__handler = 1">';
    document.body.append(box);
    const s = document.createElement('script');
    s.textContent = 'window.__inline = 1';
    document.body.append(s);
    const far = document.createElement('script');
    far.src = 'https://elsewhere.example/x.js';
    document.body.append(far);
    // in a task of its own: DevTools lifts the ban on eval while it starts this function
    const evaluated = await new Promise<unknown>((r) => setTimeout(() => { try { r((0, eval)('1 + 1')); } catch { r('no'); } }));
    const asked = await fetch('https://elsewhere.example/steal').then(() => 'sent', () => 'blocked');
    const here = await fetch('/api/health').then((r) => r.status);
    await new Promise((r) => setTimeout(r, 300));
    box.remove(); s.remove(); far.remove();
    return { handler: w.__handler, inline: w.__inline, evaluated, asked, here, broken: [...new Set(broken)].sort() };
  });
  expect(got).toEqual({ handler: undefined, inline: undefined, evaluated: 'no', asked: 'blocked', here: 200, broken: ['connect-src', 'script-src', 'script-src-attr', 'script-src-elem'] });
  expect(outside).toBe(0);
  expect(takeBlocked().length).toBeGreaterThan(0);
  await cleanup(request, id);
});
