import { test, expect } from '../fixtures';

/**
 * Share with as many people as a project takes: the title, the invite field
 * and Done stay where they are and only the list scrolls, on a desktop, on
 * a phone, on a phone held sideways, and with the keyboard open (the page is
 * then as low as what is left: interactive-widget=resizes-content).
 */
test('Share with many people keeps its title and invite field in place', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.118' } });
  const page = await ctx.newPage();
  const email = `many${Date.now()}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Mary Many' } })).ok()).toBeTruthy();
  const proj = await (await page.request.post('/api/projects', { data: { name: 'Shared with many' } })).json();
  try {
    const collaborators = Array.from({ length: 48 }, (_, i) => `person.${i}@university.example.edu`);
    expect((await page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators } })).ok()).toBeTruthy();
    // the sizes are the dialog's own: without the offer to publish, a toast it would make room for
    await page.addInitScript(() => localStorage.setItem('aldine.remoteNudged', '1'));
    await page.goto(`/p/${proj.id}`);
    await page.getByTestId('share-project').click();
    const dialog = page.getByTestId('share-modal');
    await expect(dialog.getByTestId('invite-row')).toHaveCount(48);
    const scroller = dialog.getByTestId('share-scroll');
    const fixed = [dialog.getByRole('heading', { level: 2 }), dialog.getByTestId('share-emails'), dialog.getByTestId('share-done')];
    for (const [width, height, room] of [[1440, 900, 300], [820, 1180, 300], [390, 844, 300], [390, 460, 88], [844, 390, 88], [844, 200, 44]]) {
      const size = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      await scroller.evaluate((e) => { e.scrollTop = 0; });
      const at = async () => Promise.all(fixed.map(async (l) => (await l.boundingBox())!.y));
      await expect.poll(async () => { const a = await at(); await page.waitForTimeout(100); return JSON.stringify(a) === JSON.stringify(await at()); }).toBe(true);
      const before = await at();
      // the end of the list, by the wheel over it
      const box = (await scroller.boundingBox())!;
      expect(box.height, `room for the list at ${size}`).toBeGreaterThanOrEqual(room);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 5000);
      await expect(dialog.getByTestId('share-links-empty')).toBeInViewport();
      expect(await at(), size).toEqual(before);
      for (const l of fixed) await expect(l, size).toBeInViewport({ ratio: 1 });
      expect(await dialog.evaluate((e) => e.scrollHeight - e.clientHeight), `the dialog itself does not scroll at ${size}`).toBeLessThanOrEqual(0);
    }
    // two toasts over a low phone: the list keeps two rows, and the dialog scrolls to its end
    await page.setViewportSize({ width: 390, height: 460 });
    for (const typed of ['first-wrong-address', 'second-wrong-address']) {
      await dialog.getByTestId('share-emails').fill(typed);
      await dialog.getByTestId('share-emails').press('Enter');
    }
    await expect(page.locator('.toast').filter({ hasText: '-wrong-address' })).toHaveCount(2);
    await expect.poll(() => page.evaluate(() => parseFloat(document.documentElement.style.getPropertyValue('--toasts-h')))).toBeGreaterThan(100);
    expect(Math.round((await scroller.boundingBox())!.height)).toBeGreaterThanOrEqual(88);
    expect(await dialog.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(0);
    await dialog.evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await expect(dialog.getByTestId('share-done')).toBeInViewport({ ratio: 1 });
    await expect(scroller).toBeInViewport({ ratio: 0.99 });
    // the keyboard brings a row into the list's own view, not under the field
    await page.setViewportSize({ width: 844, height: 390 });
    await scroller.evaluate((e) => { e.scrollTop = e.scrollHeight; });
    const row = dialog.getByTestId('invite-row').nth(20).getByTestId('invite-role');
    await row.focus();
    const [r, s] = [(await row.boundingBox())!, (await scroller.boundingBox())!];
    expect(r.y).toBeGreaterThanOrEqual(s.y);
    expect(r.y + r.height).toBeLessThanOrEqual(s.y + s.height);
  } finally {
    await page.request.delete(`/api/projects/${proj.id}?permanent=1`);
    await ctx.close();
  }
});
