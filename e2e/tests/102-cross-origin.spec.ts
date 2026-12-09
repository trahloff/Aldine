import http from 'node:http';
import { test, expect } from '../fixtures';

/**
 * Requests from another site. This suite runs with accounts off, where any
 * page the operator visits could otherwise drive the server: a
 * state-changing request or a collab socket that carries a foreign Origin is
 * refused, while the app's own pages, and clients that send no Origin
 * (curl, agents), keep working.
 */

/** The status a WebSocket upgrade to /collab gets with `origin`: 101 when it is accepted. */
function upgradeStatus(baseURL: string, origin: string): Promise<number> {
  const u = new URL(baseURL);
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: u.hostname, port: u.port, path: '/collab',
      headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', origin },
    });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode ?? 0); });
    req.on('response', (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    req.on('error', reject);
    req.end();
  });
}

test.describe('requests from another site', () => {
  test('a cross-origin POST and socket are refused; same-origin ones work', async ({ page, request, baseURL }) => {
    const own = new URL(baseURL!).origin;
    const name = `Cross-origin ${Date.now()}`;

    const foreign = await request.post('/api/projects', { data: { name }, headers: { origin: 'https://evil.example' } });
    expect(foreign.status()).toBe(403);
    expect((await foreign.json()).code).toBe('cross-origin');
    const list = await (await request.get('/api/projects')).json();
    expect(list.map((p: { name: string }) => p.name)).not.toContain(name);

    const same = await request.post('/api/projects', { data: { name }, headers: { origin: own } });
    expect(same.status()).toBe(200);
    const { id } = await same.json();
    // A client that sends no Origin (curl, an agent) is not a browser on another site.
    const bare = await request.patch(`/api/projects/${id}`, { data: { name: `${name} (renamed)` } });
    expect(bare.status()).toBe(200);

    expect(await upgradeStatus(baseURL!, 'https://evil.example')).toBe(403);
    expect(await upgradeStatus(baseURL!, own)).toBe(101);

    // The app's own page still opens its collab socket and syncs.
    const sockets: string[] = [];
    page.on('websocket', (ws) => sockets.push(ws.url()));
    await page.goto(`/p/${id}`);
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' SAME-ORIGIN-EDIT');
    await expect.poll(async () => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text(), { timeout: 15_000 }).toContain('SAME-ORIGIN-EDIT');
    expect(sockets.some((u) => u.includes('/collab'))).toBe(true);
  });
});
