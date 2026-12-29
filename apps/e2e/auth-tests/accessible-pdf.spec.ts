import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../fixtures';

/**
 * "Download accessible PDF" for someone who can only view, and for a guest
 * on a share link. The answers are made here, in the shape of
 * apps/compiler/access/README.md: test/accessible-pdf.test.mjs of the server
 * has who may ask for what.
 */
const TEXT = '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{speed}\n\\end{document}\n';
const figure = { file: 'main.tex', line: 4, nth: 1, source: '\\includegraphics{speed}', page: 1, kind: 'includegraphics', graphic: 'speed', label: 'Figure 1', part: 1, parts: 1, caption: 'Speed over time' };
const report = {
  passed: false, title: null, language: { tag: 'en-US', from: 'default' }, pages: { total: 1, equal: 1, standIn: [], different: [] },
  figures: [figure], described: 0, decorative: 0, named: [], fonts: [], symbols: [], untagged: [], notes: [], avoid: [], webError: null,
};

async function ownPage(browser: Browser): Promise<Page> {
  // its own client address keeps it off the sign-in limit the suite shares
  const addr = `198.19.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
  const page = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': addr } })).newPage();
  await page.addInitScript(() => localStorage.setItem('aldine.experimental.accessiblePdf', '1'));
  return page;
}
async function signUp(browser: Browser, name: string) {
  const page = await ownPage(browser);
  const email = `${name.toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  const token = new URL(link, 'http://x').searchParams.get('confirm_email');
  expect((await page.request.post('/api/auth/confirm-email', { data: { token } })).ok()).toBeTruthy();
  return page;
}

test('accessible PDF: a viewer sees what is open without fields, a guest gets the PDF made last', async ({ browser }) => {
  const [owner, viewer, guest] = [await signUp(browser, 'Olga'), await signUp(browser, 'Vic'), await ownPage(browser)];
  const { id } = await (await owner.request.post('/api/projects', { data: { name: 'Accessible for all', files: { 'main.tex': TEXT } } })).json();
  const link = async (guests: boolean) => (await (await owner.request.post(`/api/projects/${id}/links`, { data: { role: 'view', guests } })).json()).link.token as string;
  try {
    expect((await viewer.request.post('/api/share-links/join', { data: { project: id, token: await link(false) } })).ok()).toBeTruthy();
    await viewer.route(`**/api/projects/${id}/accessible`, (r) => r.fulfill({ status: 202, json: { job: 'j', state: 'running', step: '', elapsedMs: 0 } }));
    await viewer.route(`**/api/projects/${id}/accessible/j`, (r) => r.fulfill({ json: { job: 'j', state: 'done', step: '', elapsedMs: 1, url: `/api/projects/${id}/output?branch=main&path=.aldine-out/x.pdf`, report } }));
    await viewer.goto(`/p/${id}`);
    await viewer.getByTestId('pdf-download').click();
    await viewer.getByTestId('download-accessible').click();
    await expect(viewer.getByTestId('accessible-figures')).toContainText('You can view this project but not change it');
    await expect(viewer.getByTestId('accessible-jump')).toBeVisible();
    await expect(viewer.getByTestId('accessible-words')).toHaveCount(0);
    await expect(viewer.getByTestId('accessible-decorative')).toHaveCount(0);
    await expect(viewer.getByTestId('accessible-download')).toBeVisible();

    expect((await guest.request.post('/api/share-links/guest', { data: { project: id, token: await link(true), name: 'Gus' } })).ok()).toBeTruthy();
    await guest.goto(`/p/${id}`);
    await guest.getByTestId('pdf-download').click();
    await guest.getByTestId('download-accessible').click();
    await expect(guest.getByTestId('accessible-status')).toHaveText('There is no accessible PDF of this paper yet. Someone who can typeset it has to make one first.');
    await expect(guest.getByTestId('accessible-download')).toHaveCount(0);
    await expect(guest.getByTestId('accessible-again')).toHaveCount(0);
    await guest.getByTestId('accessible-close').click();

    await guest.route(`**/api/projects/${id}/accessible?**`, (r) => r.fulfill({ json: { url: `/api/projects/${id}/output?branch=main&path=.aldine-out/x.pdf`, web: `/api/projects/${id}/output?branch=main&path=.aldine-out/x.html`, madeAt: Date.UTC(2026, 3, 5, 12), older: true } }));
    await guest.getByTestId('pdf-download').click();
    await guest.getByTestId('download-accessible').click();
    await expect(guest.getByTestId('accessible-status')).toContainText('This one was made on April 5, 2026');
    await expect(guest.getByTestId('accessible-status')).toContainText('The project has changed since');
    await expect(guest.getByTestId('accessible-download')).toBeVisible();
    await expect(guest.getByTestId('accessible-download-web')).toBeVisible();
  } finally {
    await owner.request.delete(`/api/projects/${id}?permanent=1`);
  }
});
