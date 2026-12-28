import fs from 'node:fs';
import { test, expect } from '../fixtures';
import { unzip } from '../../server/src/unzip';

/**
 * #125: Export your data and Delete account, in Account settings. The export
 * is one download with account.json and each owned project's branches as
 * the Share dialog's ZIP; deleting asks for the address, names the projects
 * other people lose, removes the account and lands on the sign-in page.
 */
const uniq = () => `u${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;

test('a person exports their data and deletes their own account (#125)', async ({ browser }) => {
  // its own client address keeps it off the sign-in limit the suite shares
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.125' } });
  const page = await ctx.newPage();
  const email = uniq();
  await page.goto('/');
  await page.getByTestId('auth-switch').click();
  await page.getByTestId('auth-name').fill('Ada Export');
  await page.getByTestId('auth-email').fill(email);
  await page.getByTestId('auth-password').fill('password123');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });

  const proj = await (await page.request.post('/api/projects', { data: { name: 'Exported Paper' } })).json();
  expect((await page.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'notes.tex', content: 'EXPORT-MARKER\n' } })).ok()).toBeTruthy();
  const share = await page.request.post(`/api/projects/${proj.id}/invitations`, { data: { to: 'coauthor@example.org' } });
  expect(share.ok()).toBeTruthy();

  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  const settings = page.getByTestId('account-settings');
  await settings.getByTestId('account-tab-data').click();
  const exportLink = settings.getByTestId('account-export');
  await exportLink.scrollIntoViewIfNeeded();
  const [download] = await Promise.all([page.waitForEvent('download'), exportLink.click()]);
  expect(download.suggestedFilename()).toMatch(/^aldine-export-\d{4}-\d{2}-\d{2}\.zip$/);
  const files = unzip(fs.readFileSync((await download.path())!));
  const account = JSON.parse(files['account.json'].toString('utf8'));
  expect(account.account.email).toBe(email);
  expect(account.account.name).toBe('Ada Export');
  const row = account.ownedProjects.find((p: { id: string }) => p.id === proj.id);
  expect(row.name).toBe('Exported Paper');
  expect(unzip(files[row.branches.main])['notes.tex'].toString('utf8')).toBe('EXPORT-MARKER\n');

  // the confirmation takes the pane's place, with a way back, instead of a second dialog
  await settings.getByTestId('account-delete').click();
  const dialog = page.getByTestId('account-delete-dialog');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(settings.getByRole('heading', { name: 'Delete your account?' })).toBeVisible();
  await settings.getByTestId('account-confirm-back').click();
  await expect(dialog).toHaveCount(0);
  await expect(settings.getByTestId('account-export')).toBeVisible();
  await settings.getByTestId('account-delete').click();
  await expect(dialog.getByTestId('account-delete-projects')).toContainText('Your 1 project is deleted for good');
  await expect(dialog.getByTestId(`account-delete-shared-${proj.id}`)).toContainText('Exported Paper');
  await expect(dialog.getByTestId(`account-delete-shared-${proj.id}`)).toContainText('1 other person');
  const submit = dialog.getByTestId('account-delete-submit');
  await expect(submit).toBeDisabled();
  await dialog.getByTestId('account-delete-confirm-input').fill('not my address');
  await expect(submit).toBeDisabled();
  await dialog.getByTestId('account-delete-confirm-input').fill(email.toUpperCase());
  await expect(submit).toBeEnabled();
  await submit.click();

  await expect(page.getByTestId('auth-info')).toHaveText('Your account is deleted, together with the projects you owned.');
  expect((await (await page.request.get('/api/auth/me')).json()).user).toBeNull();
  expect((await page.request.get(`/api/projects/${proj.id}`)).status()).toBe(404);
  await page.getByTestId('auth-email').fill(email);
  await page.getByTestId('auth-password').fill('password123');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toContainText('Incorrect email or password');
  await ctx.close();
});

test('a project shared with a co-author who can edit goes on with them when its owner deletes the account', async ({ browser }) => {
  const person = async (name: string, ip: string) => {
    const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } });
    const page = await ctx.newPage();
    const email = uniq();
    await page.goto('/');
    await page.getByTestId('auth-switch').click();
    await page.getByTestId('auth-name').fill(name);
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
    const token = new URL(link, page.url()).searchParams.get('confirm_email');
    expect((await page.request.post('/api/auth/confirm-email', { data: { token } })).ok()).toBeTruthy();
    return { ctx, page, email };
  };
  const ada = await person('Ada Leaves', '203.0.113.126');
  const ben = await person('Ben Stays', '203.0.113.127');
  const shared = await (await ada.page.request.post('/api/projects', { data: { name: 'Joint Paper' } })).json();
  const own = await (await ada.page.request.post('/api/projects', { data: { name: 'Private Notes' } })).json();
  await ada.page.request.put(`/api/projects/${shared.id}/file`, { data: { branch: 'main', path: 'notes.tex', content: 'JOINT-WORK\n' } });
  const { invitations } = await (await ada.page.request.post(`/api/projects/${shared.id}/invitations`, { data: { to: ben.email } })).json();
  expect((await ben.page.request.post(`/api/invitations/${invitations[0].id}/accept`, { data: {} })).ok()).toBeTruthy();

  // in the trash it is deleted although Ben could edit it, and the page says how to keep it
  const binned = await (await ada.page.request.post('/api/projects', { data: { name: 'Binned Paper' } })).json();
  const offer = await (await ada.page.request.post(`/api/projects/${binned.id}/invitations`, { data: { to: ben.email } })).json();
  expect((await ben.page.request.post(`/api/invitations/${offer.invitations[0].id}/accept`, { data: {} })).ok()).toBeTruthy();
  expect((await ada.page.request.delete(`/api/projects/${binned.id}`)).ok()).toBeTruthy();

  await ada.page.getByTestId('account-menu').click();
  await ada.page.getByTestId('user-name').click();
  const settings = ada.page.getByTestId('account-settings');
  await settings.getByTestId('account-tab-data').click();
  await settings.getByTestId('account-delete').click();
  const dialog = ada.page.getByTestId('account-delete-dialog');
  await expect(dialog.getByTestId(`account-delete-kept-${shared.id}`)).toContainText('Joint Paper');
  await expect(dialog.getByTestId(`account-delete-kept-${shared.id}`)).toContainText('Ben Stays becomes the owner');
  await expect(dialog.getByTestId('account-delete-projects')).toHaveText('Your other 1 project and the 1 project in your trash are deleted for good, with their history.');
  await expect(dialog.getByTestId(`account-delete-shared-${binned.id}`)).toContainText('In your trash, 1 other person');
  await expect(dialog.getByTestId('account-delete-shared')).toContainText('restore it from the trash');
  await expect(dialog.getByTestId('account-delete-shared')).not.toContainText('Nobody in them can edit');

  // what the page shows is what happens: a change in between asks for another look
  await ada.page.request.put(`/api/projects/${shared.id}/collaborators/${encodeURIComponent(ben.email)}`, { data: { role: 'review' } });
  await dialog.getByTestId('account-delete-confirm-input').fill(ada.email);
  await dialog.getByTestId('account-delete-submit').click();
  await expect(dialog.getByTestId('account-delete-error')).toContainText('changed since this page was opened');
  await expect(dialog.getByTestId(`account-delete-shared-${shared.id}`)).toContainText('1 other person');
  await ada.page.request.put(`/api/projects/${shared.id}/collaborators/${encodeURIComponent(ben.email)}`, { data: { role: 'edit' } });
  await dialog.getByTestId('account-delete-submit').click();
  await expect(dialog.getByTestId(`account-delete-kept-${shared.id}`)).toBeVisible();
  await dialog.getByTestId('account-delete-submit').click();
  await expect(ada.page.getByTestId('auth-info')).toContainText('The projects you shared with a co-author go on with them');

  const kept = (await (await ben.page.request.get('/api/projects')).json()).find((p: { id: string }) => p.id === shared.id);
  expect(kept.access).toBe('owner');
  expect(await (await ben.page.request.get(`/api/projects/${shared.id}/file?branch=main&path=notes.tex`)).text()).toBe('JOINT-WORK\n');
  expect((await ben.page.request.get(`/api/projects/${own.id}`)).status()).toBe(404);
  await ada.ctx.close();
  await ben.ctx.close();
});

test('a project anyone who has its address can edit is named before it is deleted with the account', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.128' } });
  const page = await ctx.newPage();
  const email = uniq();
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Nora Address' } })).ok()).toBeTruthy();
  const open = await (await page.request.post('/api/projects', { data: { name: 'Open Paper' } })).json();
  // link sharing as clients before 1.17 turn it on
  expect((await page.request.post(`/api/projects/${open.id}/share`, { data: { mode: 'link' } })).ok()).toBeTruthy();
  await page.goto('/');
  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  await page.getByTestId('account-tab-data').click();
  await page.getByTestId('account-delete').click();
  const dialog = page.getByTestId('account-delete-dialog');
  await expect(dialog.getByTestId(`account-delete-by-address-${open.id}`)).toContainText('Open Paper');
  await expect(dialog.getByTestId('account-delete-by-address')).toContainText('1 project can still be edited by anyone signed in who has its address; it is deleted with the account.');
  await expect(dialog.getByTestId('account-delete-shared')).toHaveCount(0);
  await ctx.close();
});
