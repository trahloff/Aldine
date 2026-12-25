import { test, expect } from '../fixtures';
import { openSidebarTab } from '../tests/helpers';

/**
 * @mentions and assignment on review comments: a collaborator types @ in the
 * composer, picks the owner from the project's people, and assigns the
 * thread to her. The owner finds it under For you on Home, which opens the
 * project at the thread, and under For me in the Comments panel.
 */
const uniq = (tag: string) => `${tag}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;

async function signUp(browser: import('@playwright/test').Browser, name: string, ip: string) {
  // its own client address keeps it off the sign-in limit the suite shares
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  const email = uniq(name.split(' ')[0].toLowerCase());
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  // a share entry names an account once its address is confirmed (ALDINE_TEST_HOOKS hands over the link)
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  const token = new URL(link, 'http://x').searchParams.get('confirm_email');
  expect((await page.request.post('/api/auth/confirm-email', { data: { token } })).ok()).toBeTruthy();
  return { ctx, page, email };
}

test('mention someone with @, assign them the thread, and they find it under For you', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada Lovelace', '203.0.113.71');
  const bea = await signUp(browser, 'Bea Reviewer', '203.0.113.72');
  const proj = await (await ada.page.request.post('/api/projects', { data: { name: 'Mention Paper', files: { 'main.tex': 'PLACEHOLDER needs a source.\n' } } })).json();
  try {
    expect((await ada.page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bea.email] } })).ok()).toBeTruthy();
    // sharing invites; Bea accepts (Home's Invitations strip does the same)
    const invites = await (await bea.page.request.get('/api/invitations')).json();
    const invite = invites.find((i: { project: { id: string } }) => i.project.id === proj.id);
    expect(invite).toBeTruthy();
    expect((await bea.page.request.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();

    // ---- Bea comments and mentions Ada ----
    const page = bea.page;
    await page.goto(`/p/${proj.id}`);
    await expect(page.locator('.cm-content')).toContainText('PLACEHOLDER', { timeout: 15_000 });
    const line = await page.locator('.cm-line').first().boundingBox();
    await page.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
    await expect.poll(async () => await page.evaluate(() => window.getSelection()?.toString())).toBe('PLACEHOLDER');
    await page.getByTestId('add-comment').click();
    const body = page.getByTestId('comment-body');
    await body.pressSequentially('Can you cite this, @lov');
    const menu = page.getByTestId('mention-menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByTestId('mention-option')).toHaveText(['Ada Lovelace']);
    await body.press('Enter');
    await expect(menu).toHaveCount(0);
    await expect(body).toHaveValue('Can you cite this, @Ada Lovelace ');
    await body.pressSequentially('?');
    // Escape closes the menu and leaves the composer open
    await body.pressSequentially(' @');
    await expect(menu).toBeVisible();
    await body.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(page.getByTestId('comment-composer')).toBeVisible();
    await body.press('Backspace');
    await body.press('Backspace');
    await page.getByTestId('comment-submit').click();

    const panel = page.getByTestId('review-panel');
    await expect(panel.getByTestId('mention')).toHaveText('@Ada Lovelace', { timeout: 10_000 });
    const [thread] = await (await page.request.get(`/api/projects/${proj.id}/comments?branch=main`)).json();
    const me = (await (await ada.page.request.get('/api/auth/me')).json()).user;
    expect(thread.mentions).toEqual([me.id]);

    // ---- and assigns it to her ----
    // a quiet chip on an unassigned thread opens the people; so does … → Assign to
    await expect(panel.getByTestId(`assign-${thread.id}`)).toHaveAccessibleName('Assign to someone');
    await panel.getByTestId(`thread-more-${thread.id}`).click();
    await page.getByTestId(`assign-menu-${thread.id}`).click();
    await page.getByTestId(`assign-${thread.id}-${me.id}`).click();
    await expect.poll(async () => (await (await page.request.get(`/api/projects/${proj.id}/comments?branch=main`)).json())[0].assignee?.id).toBe(me.id);
    await expect(panel.getByTestId(`assign-${thread.id}`)).toHaveAccessibleName('Assigned to Ada Lovelace');
    // the chip itself changes it: to nobody, and back to Ada in one more pick
    const comments = async () => (await (await page.request.get(`/api/projects/${proj.id}/comments?branch=main`)).json())[0].assignee?.id ?? null;
    await panel.getByTestId(`assign-${thread.id}`).click();
    await page.getByTestId(`assign-${thread.id}-nobody`).click();
    await expect.poll(comments).toBe(null);
    await expect(panel.getByTestId(`assign-${thread.id}`)).toHaveAccessibleName('Assign to someone');
    await panel.getByTestId(`assign-${thread.id}`).click();
    await expect(page.getByTestId(`assign-${thread.id}-menu`)).toBeVisible();
    await page.getByTestId(`assign-${thread.id}-${me.id}`).click();
    await expect.poll(comments).toBe(me.id);
    await expect(panel.getByTestId(`assign-${thread.id}`)).toHaveAccessibleName('Assigned to Ada Lovelace');
    await page.getByTestId('review-filter').click();
    await expect(page.getByTestId('review-filter-mine')).toContainText('For me');
    await page.keyboard.press('Escape');

    // ---- Ada finds it on Home and opens it there ----
    await ada.page.goto('/');
    const forYou = ada.page.getByTestId('home-for-you');
    await expect(forYou).toBeVisible({ timeout: 15_000 });
    // one group of what waits on a decision, under the filter, which keeps its place
    const attention = ada.page.getByTestId('home-attention');
    await expect(attention.getByRole('heading', { level: 2 })).toHaveText('Needs your attention');
    await expect(attention.getByTestId('home-for-you')).toBeVisible();
    const filterBox = (await ada.page.getByTestId('home-filter').boundingBox())!;
    expect((await attention.boundingBox())!.y).toBeGreaterThan(filterBox.y + filterBox.height);
    await expect(forYou.getByTestId('home-for-you-item')).toContainText(['Assigned to you in Mention Paper']);
    await forYou.getByTestId('home-for-you-item').first().getByRole('link').click();
    await expect(ada.page).toHaveURL(new RegExp(`/p/${proj.id}$`));
    const adaPanel = ada.page.getByTestId('review-panel');
    await expect(adaPanel).toBeVisible({ timeout: 15_000 });
    await expect(adaPanel.getByTestId(`comment-${thread.id}`)).toHaveAttribute('aria-current', 'true');
    // the filter is a menu in the panel's head: For me shows the count, the note says how to get back
    const filter = ada.page.getByTestId('review-filter');
    await filter.click();
    await expect(ada.page.getByTestId('review-filter-mine')).toContainText('For me (1)');
    await expect(ada.page.getByTestId('review-filter-all')).toHaveAttribute('aria-checked', 'true');
    await ada.page.getByTestId('review-filter-mine').click();
    await expect(adaPanel.getByTestId('review-mine-note')).toContainText('Threads for you');
    await expect(filter).toHaveAccessibleName(/for me/);
    await adaPanel.getByTestId('review-show-all').click();
    await expect(adaPanel.getByTestId('review-mine-note')).toHaveCount(0);
    await filter.press('Enter');
    await expect(ada.page.getByTestId('review-filter-menu')).toBeVisible();
    await ada.page.getByTestId('review-filter-mine').click();
    await expect(adaPanel.getByTestId('review-mine-note')).toBeVisible();
    await expect(adaPanel.locator('[data-comment-card]')).toHaveCount(1);

    // ---- a reply mention ----
    const reply = adaPanel.getByTestId(`reply-${thread.id}`);
    await reply.pressSequentially('Done, thanks @Bea');
    await expect(ada.page.getByTestId('mention-menu').getByTestId('mention-option')).toHaveText(['Bea Reviewer']);
    await reply.press('Tab');
    await reply.press('Enter');
    await expect(adaPanel.locator('.review__reply .mention')).toHaveText('@Bea Reviewer', { timeout: 10_000 });

    // ---- a long, old thread folds up to the reply that mentions its reader ----
    for (let i = 1; i <= 20; i++) expect((await bea.page.request.post(`/api/projects/${proj.id}/comments/${thread.id}/reply`, { data: { body: i === 7 ? `Old ${i} @Ada Lovelace` : `Old ${i}`, mentions: i === 7 ? [me.id] : [] } })).ok()).toBeTruthy();
    for (const { page: reader, hidden } of [{ page: ada.page, hidden: 7 }, { page: bea.page, hidden: 0 }]) {
      await reader.route(/\/api\/projects\/[^/]+\/comments\?/, async (route) => {
        const response = await route.fetch();
        // a page still open when the project goes gets an error, not a list
        if (!response.ok()) return route.fulfill({ response });
        const comments = await response.json();
        for (const c of comments) for (const r of c.replies) r.createdAt = new Date(Date.now() - 15 * 86_400_000).toISOString();
        await route.fulfill({ response, json: comments });
      });
      await reader.goto(`/p/${proj.id}`);
      await openSidebarTab(reader, 'review');
      await expect(reader.getByTestId(`comment-${thread.id}`).locator('.review__reply').last()).toContainText('Old 20');
      // the first reply mentions Bea, so nothing folds for them
      const fold = reader.getByTestId(`replies-fold-${thread.id}`);
      if (hidden) await expect(fold).toHaveText(`Show ${hidden} earlier replies`);
      else await expect(fold).toHaveCount(0);
    }
    await ada.page.unroute(/\/api\/projects\/[^/]+\/comments\?/);

    // resolved, it no longer waits on anyone
    await adaPanel.getByTestId(`resolve-${thread.id}`).click();
    await expect.poll(async () => (await (await ada.page.request.get('/api/for-me')).json()).length).toBe(0);
  } finally {
    await ada.page.request.delete(`/api/projects/${proj.id}?permanent=1`);
    await ada.ctx.close();
    await bea.ctx.close();
  }
});

test('a reviewer’s point is given to someone, who finds it on Home and under Mine', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada Lovelace', '203.0.113.75');
  const bea = await signUp(browser, 'Bea Reviewer', '203.0.113.76');
  const letter = String.raw`\documentclass{article}
\usepackage{aldine-response}
\begin{document}
\reviewer{Reviewer 1}
\begin{point}{R1.1}
Name the software.
\end{point}
\begin{answer}{R1.1}
\end{answer}
\begin{point}{R1.2}
Fix the caption.
\end{point}
\begin{answer}{R1.2}
\end{answer}
\end{document}
`;
  const proj = await (await ada.page.request.post('/api/projects', { data: { name: 'Shared Letter', files: { 'main.tex': 'A paper.\n', 'aldine-response.sty': '% the style\n', 'response-1.tex': letter } } })).json();
  try {
    expect((await ada.page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bea.email] } })).ok()).toBeTruthy();
    const invite = (await (await bea.page.request.get('/api/invitations')).json()).find((i: { project: { id: string } }) => i.project.id === proj.id);
    expect((await bea.page.request.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();
    const beaId = (await (await bea.page.request.get('/api/auth/me')).json()).user.id;

    await ada.page.goto(`/p/${proj.id}`);
    await openSidebarTab(ada.page, 'revision');
    const who = ada.page.getByTestId('revision-who-R1.2');
    await expect(who).toHaveAccessibleName('Say who answers R1.2');
    // someone who can only view cannot answer, so is not offered
    const roles = async (role: 'view' | 'edit') => expect((await ada.page.request.put(`/api/projects/${proj.id}/collaborators/${encodeURIComponent(bea.email)}`, { data: { role } })).ok()).toBeTruthy();
    await roles('view');
    await ada.page.reload();
    await openSidebarTab(ada.page, 'revision');
    await who.click();
    await expect(ada.page.getByRole('menuitemradio', { name: '(you)' })).toBeVisible();
    await expect(ada.page.getByTestId(`revision-assign-R1.2-${beaId}`)).toHaveCount(0);
    await roles('edit');
    await ada.page.reload();
    await openSidebarTab(ada.page, 'revision');
    await who.click();
    await ada.page.getByTestId(`revision-assign-R1.2-${beaId}`).click();
    await expect(who).toHaveAccessibleName('R1.2 is with Bea Reviewer');
    const threads = await (await ada.page.request.get(`/api/projects/${proj.id}/comments?branch=main`)).json();
    expect(threads).toHaveLength(1);
    expect(threads[0]).toMatchObject({ file: 'response-1.tex', assignee: { id: beaId }, anchor: { quote: 'Fix the caption.' } });
    expect(threads[0].body).not.toContain('R1.2');

    await bea.page.goto('/');
    await expect(bea.page.getByTestId('home-for-you-item')).toContainText(['Assigned to you in Shared Letter']);
    await bea.page.goto(`/p/${proj.id}`);
    await openSidebarTab(bea.page, 'revision');
    await bea.page.getByTestId('revision-filter-mine').click();
    await expect(bea.page.getByTestId('revision-point-R1.2')).toBeVisible();
    await expect(bea.page.getByTestId('revision-point-R1.1')).toHaveCount(0);
    await expect(bea.page.locator('.revpanel__name')).toContainText('1 open');

    // the point keeps its person when the numbers change
    const save = async (content: string) => expect((await ada.page.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'response-1.tex', content } })).ok()).toBeTruthy();
    const first = ada.page.getByTestId('revision-who-R1.1');
    await save(letter.replaceAll('{R1.1}', '{X}').replaceAll('{R1.2}', '{R1.1}').replaceAll('{X}', '{R1.2}'));
    await expect(first).toHaveAccessibleName('R1.1 is with Bea Reviewer', { timeout: 30_000 });
    await expect(who).toHaveAccessibleName('Say who answers R1.2');
    await save(letter.replaceAll('{R1.2}', '{R1.3}'));
    await expect(ada.page.getByTestId('revision-who-R1.3')).toHaveAccessibleName('R1.3 is with Bea Reviewer', { timeout: 30_000 });
    const second = letter.slice(letter.indexOf('\\begin{point}{R1.2}'), letter.indexOf('\\end{document}'));
    await save(letter.replace(second, '').replace('\\begin{point}{R1.1}', () => `${second}\\begin{point}{R1.1}`));
    await expect(ada.page.getByTestId('revision-panel').locator('[data-testid^="revision-point-"]').first()).toHaveAttribute('data-testid', 'revision-point-R1.2', { timeout: 30_000 });
    await expect(who).toHaveAccessibleName('R1.2 is with Bea Reviewer', { timeout: 30_000 });
    await expect(first).toHaveAccessibleName('Say who answers R1.1');
    await save(letter);
    await expect(who).toHaveAccessibleName('R1.2 is with Bea Reviewer', { timeout: 30_000 });

    // cut and pasted in the editor, too
    await openSidebarTab(ada.page, 'files');
    await ada.page.getByTestId('file-tree').getByText('response-1.tex', { exact: true }).click();
    await expect(ada.page.locator('.cm-content')).toContainText('Fix the caption.');
    await openSidebarTab(ada.page, 'revision');
    await ada.page.locator('.cm-line', { hasText: '\\begin{point}{R1.2}' }).click();
    await ada.page.keyboard.press('Home');
    for (let i = 0; i < 5; i++) await ada.page.keyboard.press('Shift+ArrowDown');
    await ada.page.keyboard.press('ControlOrMeta+x');
    await expect(who).toHaveCount(0, { timeout: 30_000 });
    await ada.page.locator('.cm-line', { hasText: '\\begin{point}{R1.1}' }).click();
    await ada.page.keyboard.press('Home');
    await ada.page.keyboard.press('ControlOrMeta+v');
    await expect(who).toHaveAccessibleName('R1.2 is with Bea Reviewer', { timeout: 30_000 });
    await expect(first).toHaveAccessibleName('Say who answers R1.1');

    // answered and the thread resolved: still who had it, and nothing to assign
    const open = await (await ada.page.request.get(`/api/projects/${proj.id}/comments?branch=main`)).json();
    const resolve = async (resolved: boolean) => expect((await ada.page.request.post(`/api/projects/${proj.id}/comments/${open[0].id}/resolve`, { data: { resolved } })).ok()).toBeTruthy();
    await save(letter.replace('\\begin{answer}{R1.2}\n', '\\begin{answer}{R1.2}\nDone.\n').replace('\\begin{answer}{R1.1}\n', '\\begin{answer}{R1.1}\nDone.\n'));
    await resolve(true);
    await ada.page.reload();
    await openSidebarTab(ada.page, 'revision');
    await expect(ada.page.getByTestId('revision-had-R1.2')).toContainText('Bea Reviewer', { timeout: 30_000 });
    await expect(who).toHaveCount(0);
    await expect(first).toHaveCount(0);
    await resolve(false);
    await save(letter);
    await ada.page.reload();
    await openSidebarTab(ada.page, 'revision');
    await expect(who).toHaveAccessibleName('R1.2 is with Bea Reviewer', { timeout: 30_000 });

    // no longer able to edit: said, and open to assign again
    await roles('view');
    await ada.page.reload();
    await openSidebarTab(ada.page, 'revision');
    await expect(ada.page.getByTestId('revision-lost-R1.2')).toHaveText('Bea Reviewer had this, but can no longer edit the project.', { timeout: 30_000 });
    await expect(who).toHaveText('Assign');
    await roles('edit');
    await ada.page.reload();
    await openSidebarTab(ada.page, 'revision');
    await expect(who).toHaveAccessibleName('R1.2 is with Bea Reviewer', { timeout: 30_000 });

    // taken back: the same thread, not a second one
    await who.click();
    await ada.page.getByRole('menuitemradio', { name: 'Nobody' }).click();
    await expect(who).toHaveAccessibleName('Say who answers R1.2');
    expect(await (await ada.page.request.get(`/api/projects/${proj.id}/comments?branch=main`)).json()).toHaveLength(1);

    // pasted reviews do not stay in the browser after signing out
    await ada.page.getByTestId('typeset-options').click();
    await ada.page.getByTestId('typeset-revision').click();
    await ada.page.getByTestId('revision-paste').fill('Reviewer 1: secret');
    await ada.page.getByTestId('revision-close').click();
    const drafts = () => ada.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('aldine.revisionDraft')).length);
    expect(await drafts()).toBe(1);
    await ada.page.request.delete(`/api/projects/${proj.id}?permanent=1`);
    await ada.page.goto('/');
    await ada.page.getByTestId('account-menu').click();
    await ada.page.getByTestId('logout').click();
    await expect.poll(drafts).toBe(0);
  } finally {
    await ada.page.request.delete(`/api/projects/${proj.id}?permanent=1`);
    await ada.ctx.close();
    await bea.ctx.close();
  }
});

test('a mention names who wrote it, shows inside the project, and goes once it is answered', async ({ browser }) => {
  test.setTimeout(120_000);
  const ada = await signUp(browser, 'Ada Lovelace', '203.0.113.73');
  const bea = await signUp(browser, 'Bea Reviewer', '203.0.113.74');
  const { page } = ada;
  const proj = await (await page.request.post('/api/projects', { data: { name: 'Who Asked', files: { 'main.tex': 'First 12 \\% of words here.\n\nMore words here.\n' } } })).json();
  const url = `/api/projects/${proj.id}/comments`;
  try {
    expect((await page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bea.email] } })).ok()).toBeTruthy();
    const invite = (await (await bea.page.request.get('/api/invitations')).json()).find((i: { project: { id: string } }) => i.project.id === proj.id);
    expect((await bea.page.request.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();
    const me = (await (await page.request.get('/api/auth/me')).json()).user.id;
    const threads: Array<{ id: string }> = [];
    for (let i = 0; i < 9; i++) threads.push(await (await page.request.post(url, { data: { file: 'main.tex', anchor: { from: 0, to: 11, quote: 'First 12 \\%' }, body: `Note ${i}` } })).json());
    // Bea asks in threads Ada began
    const asks = async (id: string) => expect((await bea.page.request.post(`${url}/${id}/reply`, { data: { body: '@Ada Lovelace is this right?', mentions: [me] } })).ok()).toBeTruthy();
    for (const t of threads.slice(0, 6)) await asks(t.id);

    // ---- Home: who asked, as text, and all of them in place ----
    await page.goto('/');
    const rows = page.getByTestId('home-for-you-item').filter({ hasText: 'Who Asked' });
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText('Bea Reviewer mentioned you in Who Asked');
    await expect(rows.first()).toContainText('“First 12 %”');
    await page.getByTestId('home-for-you-more').click();
    await expect(rows).toHaveCount(6);
    await expect(rows.last().getByRole('link')).toBeFocused();
    for (const t of threads.slice(1, 6)) await page.request.post(`${url}/${t.id}/reply`, { data: { body: 'Yes.' } });

    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto(`/p/${proj.id}`);
    const tab = page.getByTestId('tab-review');
    await expect(page.getByTestId('tab-review-count')).toHaveText('1');
    await expect(tab).toHaveAccessibleName('Comments, 1 for you, 9 open threads');
    await openSidebarTab(page, 'review');

    // ---- the list of people opens where it can be seen, also at the panel's end ----
    const panel = page.getByTestId('review-panel');
    const box = panel.locator('[data-comment-card]').last().locator('textarea');
    // the panel's end just below the box, as in a short window
    await box.evaluate((el) => { (el.closest('.panel__body') as HTMLElement).style.maxHeight = '300px'; });
    await box.click();
    await box.evaluate(async (el) => { await Promise.all(el.getAnimations().map((a) => a.finished)); const p = el.closest('.panel__body')!; p.scrollTop += el.getBoundingClientRect().bottom + 6 - p.getBoundingClientRect().bottom; });
    await box.pressSequentially('@');
    const menu = page.getByTestId('mention-menu');
    await expect(menu).toBeVisible();
    await expect.poll(() => menu.evaluate((m) => {
      const r = m.getBoundingClientRect();
      return [r.top + 5, r.bottom - 5].every((y) => m.contains(document.elementFromPoint(r.left + 5, y)));
    })).toBe(true);

    // ---- For me is kept over a reload; an answered thread stays in it, and leaves the count ----
    await page.getByTestId('review-filter').click();
    // also where the menu lies over the caret's comment card in the editor
    await page.getByTestId('review-filter-mine').click({ timeout: 10_000 });
    await expect(panel.locator('[data-comment-card]')).toHaveCount(6);
    await page.reload();
    await openSidebarTab(page, 'review');
    await expect(panel.getByTestId('review-mine-note')).toContainText('Threads for you (1 waiting)');
    await panel.getByTestId(`reply-${threads[0].id}`).fill('Yes, it is.');
    await panel.getByTestId(`reply-send-${threads[0].id}`).click();
    await expect(tab).toHaveAccessibleName('Comments, 9 open threads');
    await expect(page.getByTestId('tab-review-count')).toHaveCount(0);
    await expect(page.getByTestId('tab-review-dot')).toBeVisible();
    await expect(panel.locator('[data-comment-card]')).toHaveCount(6);
    // a link to a thread that is not for this person still shows it
    await page.goto(`/p/${proj.id}?comment=${threads[8].id}`);
    await expect(panel.getByTestId(`comment-${threads[8].id}`)).toBeVisible();
    const listed = page.waitForResponse((r) => r.url().endsWith('/api/for-me'));
    await page.goto('/');
    await listed;
    await expect(page.getByText('Who Asked').first()).toBeVisible();
    await expect(rows).toHaveCount(0);
  } finally {
    await page.request.delete(`/api/projects/${proj.id}`);
    await ada.ctx.close();
    await bea.ctx.close();
  }
});

/** The keys that follow a pick must land after the name however fast they come: anywhere else, the sentence reads as someone else's. */
test('typing right after picking a name goes on behind it: in a new comment, a reply and a decision', async ({ browser }) => {
  test.setTimeout(120_000);
  const bea = await signUp(browser, 'Bea Reviewer', '203.0.113.75');
  const { page } = bea;
  const proj = await (await page.request.post('/api/projects', { data: { name: 'Fast Hands', files: { 'main.tex': 'PLACEHOLDER words here.\n' } } })).json();
  const url = `/api/projects/${proj.id}/comments`;
  try {
    const thread = await (await page.request.post(url, { data: { file: 'main.tex', anchor: { from: 0, to: 11, quote: 'PLACEHOLDER' }, body: 'Note' } })).json();
    const decision = await (await page.request.post(url, { data: { branch: 'main', decision: { question: 'Which one?', options: [{ label: 'This' }, { label: 'That' }] } } })).json();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/p/${proj.id}`);
    await openSidebarTab(page, 'review');
    // frames as slow as on a busy machine, once `late` is set
    await page.evaluate(() => {
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (fn) => ((window as any).late ? window.setTimeout(() => raf(fn), 300) : raf(fn));
    });
    const menu = page.getByTestId('mention-menu');
    const picks = async (box: import('@playwright/test').Locator) => {
      // the box grows as it takes the caret, and the list may change sides with it
      await box.focus();
      await box.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {}));
      for (const late of [false, true]) for (const how of ['mouse', 'Enter', 'Tab']) {
        await page.evaluate((on) => { (window as any).late = on; }, late);
        for (const [before, after] of [['', ''], ['Ask ', ' about it']]) {
          await box.fill(before + after);
          await box.evaluate((el: HTMLTextAreaElement, at) => el.setSelectionRange(at, at), before.length);
          await page.keyboard.type('@Bea');
          await expect(menu).toBeVisible();
          if (how === 'mouse') {
            const o = (await menu.getByTestId('mention-option').boundingBox())!;
            await page.mouse.move(o.x + 10, o.y + o.height / 2);
            await page.mouse.down();
            await page.keyboard.type('I think so.'); // on its way before the button is even up
            await page.mouse.up();
          } else {
            await page.keyboard.press(how);
            await page.keyboard.type('I think so.');
          }
          if (late) await page.waitForTimeout(400);
          await page.keyboard.type(' Yes');
          await expect(box, `${how}, ${late ? 'late' : 'usual'} frames`).toHaveValue(`${before}@Bea Reviewer I think so. Yes${after}`);
        }
      }
      await box.fill('');
      await page.evaluate(() => { (window as any).late = false; });
    };
    const panel = page.getByTestId('review-panel');
    await panel.getByTestId(`reply-${thread.id}`).click();
    await picks(panel.getByTestId(`reply-${thread.id}`));
    await panel.getByTestId(`decision-reply-${decision.id}`).click();
    await page.keyboard.type('At once');
    await expect(panel.getByTestId(`reply-${decision.id}`)).toHaveValue('At once');
    await picks(panel.getByTestId(`reply-${decision.id}`));
    // Undo takes the picked name back, and Redo brings it again
    const reply = panel.getByTestId(`reply-${thread.id}`);
    await reply.click();
    await page.keyboard.type('Ask @Bea');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(reply).toHaveValue('Ask @Bea Reviewer ');
    await page.keyboard.press('ControlOrMeta+z');
    // Playwright's WebKit takes back everything since the page opened in one step,
    // typing in other boxes too, with or without a pick
    await expect(reply).toHaveValue(browser.browserType().name() === 'webkit' ? '' : 'Ask @Bea');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(reply).toHaveValue('Ask @Bea Reviewer ');
    await reply.fill('');
    const line = (await page.locator('.cm-line').first().boundingBox())!;
    await page.mouse.dblclick(line.x + 30, line.y + line.height / 2);
    await page.getByTestId('add-comment').click();
    await expect(page.getByTestId('comment-body')).toBeFocused();
    // a dialog moves up when a toast above it goes, and the name with it from under the pointer
    await expect(page.locator('.toast')).toHaveCount(0);
    await picks(page.getByTestId('comment-body'));
  } finally {
    await page.request.delete(`/api/projects/${proj.id}`);
    await bea.ctx.close();
  }
});

test('a picked name does not open the list again for a longer one: Enter sends', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada', '203.0.113.76');
  const long = await signUp(browser, 'Ada Lovelace', '203.0.113.77');
  const { page } = ada;
  const proj = await (await page.request.post('/api/projects', { data: { name: 'Two Adas', files: { 'main.tex': 'Words here.\n' } } })).json();
  const url = `/api/projects/${proj.id}/comments`;
  try {
    await page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [long.email] } });
    const invite = (await (await long.page.request.get('/api/invitations')).json()).find((i: { project: { id: string } }) => i.project.id === proj.id);
    expect((await long.page.request.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();
    const thread = await (await page.request.post(url, { data: { file: 'main.tex', anchor: { from: 0, to: 5, quote: 'Words' }, body: 'Note' } })).json();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/p/${proj.id}`);
    await openSidebarTab(page, 'review');
    const box = page.getByTestId(`reply-${thread.id}`);
    const menu = page.getByTestId('mention-menu');
    const options = menu.getByTestId('mention-option');
    const replies = async () => (await (await page.request.get(`${url}?branch=main`)).json())[0].replies.map((r: { body: string }) => r.body);
    await box.click();
    await page.keyboard.type('@Ada');
    await expect(options).toHaveText(['Ada', 'Ada Lovelace']);
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect.poll(replies).toEqual(['@Ada']);
    await expect(box).toHaveValue('');
    // a sentence that goes on like the longer name
    await page.keyboard.type('@Ada');
    await expect(options).toHaveCount(2);
    await page.keyboard.press('Enter');
    await page.keyboard.type('L');
    await expect(menu).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect.poll(replies).toEqual(['@Ada', '@Ada L']);
    await expect(box).toHaveValue('');
    // typed by hand, the longer name is still offered
    await page.keyboard.type('@Ada Lo');
    await expect(options).toHaveText(['Ada Lovelace']);
    await page.keyboard.press('Enter');
    await expect(box).toHaveValue('@Ada Lovelace ');
    // what is typed while a reply is on its way stays, for the next one
    let go = () => {};
    const held = new Promise<void>((r) => { go = r; });
    await page.route('**/reply', async (route) => { await held; await route.continue(); });
    await box.fill('First.');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' Second');
    go();
    await expect(box).toHaveValue('Second');
    expect((await replies()).pop()).toBe('First.');
  } finally {
    await page.request.delete(`/api/projects/${proj.id}`);
    await ada.ctx.close();
    await long.ctx.close();
  }
});

test('a longer name mentions one person, and a half-written reply outlives its thread being resolved', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada', '203.0.113.78');
  const long = await signUp(browser, 'Ada Lovelace', '203.0.113.79');
  const { page } = ada;
  const proj = await (await page.request.post('/api/projects', { data: { name: 'Kept Words', files: { 'main.tex': 'Words here.\n' } } })).json();
  const url = `/api/projects/${proj.id}/comments`;
  try {
    await page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [long.email] } });
    const invite = (await (await long.page.request.get('/api/invitations')).json()).find((i: { project: { id: string } }) => i.project.id === proj.id);
    expect((await long.page.request.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();
    const idOf = async (p: typeof page) => (await (await p.request.get('/api/auth/me')).json()).user.id;
    const [adaId, longId] = [await idOf(page), await idOf(long.page)];
    const make = async (data: object) => (await (await page.request.post(url, { data })).json()).id as string;
    const note = await make({ file: 'main.tex', anchor: { from: 0, to: 5, quote: 'Words' }, body: 'Note' });
    const given = await make({ file: 'main.tex', anchor: { from: 0, to: 5, quote: 'Words' }, body: 'For Ada' });
    const asked = await long.page.request.post(url, { data: { branch: 'main', decision: { question: 'Which one?', options: [{ label: 'This' }, { label: 'That' }] } } });
    const decision = (await asked.json()).id as string;
    expect((await page.request.post(`${url}/${given}/assign`, { data: { to: adaId } })).ok()).toBeTruthy();
    const thread = async (id: string) => (await (await page.request.get(`${url}?branch=main`)).json()).find((c: { id: string }) => c.id === id);
    const bodies = async (id: string) => (await thread(id)).replies.map((r: { body: string }) => r.body);
    await page.goto(`/p/${proj.id}`);
    await openSidebarTab(page, 'review');
    const panel = page.getByTestId('review-panel');
    const box = panel.getByTestId(`reply-${note}`);

    // ---- the longest name at each place ----
    await box.click();
    await page.keyboard.type('@Ada Lo');
    await expect(page.getByTestId('mention-option')).toHaveText(['Ada Lovelace']);
    await page.keyboard.press('Enter');
    await page.keyboard.type('please');
    await page.keyboard.press('Enter');
    const marked = panel.getByTestId(`comment-${note}`).getByTestId('mention');
    await expect(marked).toHaveText(['@Ada Lovelace']);
    expect((await thread(note)).replies[0].mentions).toEqual([longId]);

    // ---- resolved while a reply is on its way ----
    await expect(box).toHaveValue('');
    let go = () => {};
    const held = new Promise<void>((r) => { go = r; });
    await page.route('**/reply', async (route) => { await held; await route.continue(); });
    await box.click();
    await page.keyboard.type('First.');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' Second');
    const resolve = panel.getByTestId(`resolve-${note}`);
    // it waits: what is typed behind the reply on its way would be left unsent
    await expect(resolve).toHaveAttribute('aria-disabled', 'true');
    await resolve.click({ force: true });
    await expect(box).toHaveValue('First. Second');
    go();
    await expect(box).toHaveValue('Second');
    expect(await bodies(note)).toEqual(['@Ada Lovelace please', 'First.']);
    expect((await thread(note)).resolved).toBe(false);
    await expect(resolve).toHaveText('Reply and resolve');
    await resolve.click();
    await expect(resolve).toHaveText('Reopen');
    expect(await bodies(note)).toEqual(['@Ada Lovelace please', 'First.', 'Second']);
    await resolve.click();
    await expect(resolve).toHaveText('Resolve');
    // emptied, a thread someone else resolved takes its box away
    await box.fill('Third');
    expect((await long.page.request.post(`${url}/${note}/resolve`, { data: { resolved: true } })).ok()).toBeTruthy();
    await page.getByTestId('tab-files').click();
    await openSidebarTab(page, 'review');
    await expect(resolve).toHaveText('Reopen');
    await expect(box).toHaveValue('Third');
    await box.fill('');
    await expect(box).toHaveCount(0);

    // ---- resolved by someone else mid-sentence, also where For me would drop it, and a decision ----
    await page.getByTestId('review-filter').click();
    await page.getByTestId('review-filter-mine').click();
    await panel.getByTestId(`decision-reply-${decision}`).click();
    await long.page.goto(`/p/${proj.id}`);
    await openSidebarTab(long.page, 'review');
    const other = long.page.getByTestId('review-panel');
    for (const id of [decision, given]) {
      const reply = panel.getByTestId(`reply-${id}`);
      await reply.click();
      await page.keyboard.type('Half a');
      if (id === decision) {
        await other.getByTestId(`thread-more-${id}`).click();
        await long.page.getByTestId(`resolve-${id}`).click();
      } else await other.getByTestId(`resolve-${id}`).click();
      await expect(panel.getByTestId(`resolve-${id}`)).toHaveText('Reopen');
      await page.keyboard.type(' sentence');
      await expect(reply).toHaveValue('Half a sentence');
      expect(await bodies(id)).toEqual([]);
    }
  } finally {
    await page.request.delete(`/api/projects/${proj.id}`);
    await ada.ctx.close();
    await long.ctx.close();
  }
});

test('someone who joins while the page is open can be mentioned and assigned without a reload', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada Lovelace', '203.0.113.86');
  const bea = await signUp(browser, 'Bea Reviewer', '203.0.113.87');
  const { page } = ada;
  const proj = await (await page.request.post('/api/projects', { data: { name: 'Late Joiner', files: { 'main.tex': 'PLACEHOLDER words here.\n' } } })).json();
  try {
    const thread = await (await page.request.post(`/api/projects/${proj.id}/comments`, { data: { file: 'main.tex', anchor: { from: 0, to: 11, quote: 'PLACEHOLDER' }, body: 'Note' } })).json();
    let asked = 0;
    page.on('request', (r) => { if (r.url().endsWith(`/api/projects/${proj.id}/people`)) asked++; });
    await page.goto(`/p/${proj.id}`);
    await openSidebarTab(page, 'review');
    const reply = page.getByTestId(`reply-${thread.id}`);
    await expect(reply).toBeVisible();
    await expect.poll(() => asked).toBeGreaterThan(0);

    expect((await page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bea.email] } })).ok()).toBeTruthy();
    const [invite] = await (await bea.page.request.get('/api/invitations')).json();
    expect((await bea.page.request.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();
    await bea.page.goto(`/p/${proj.id}`);
    await expect(bea.page.locator('.cm-content')).toContainText('PLACEHOLDER', { timeout: 15_000 });

    await expect(async () => {
      await reply.fill('');
      await reply.pressSequentially('@Be');
      await expect(page.getByTestId('mention-option')).toHaveText(['Bea Reviewer'], { timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await reply.press('Enter');
    await reply.press('Enter');
    const { id: beaId } = (await (await bea.page.request.get('/api/auth/me')).json()).user;
    await expect.poll(async () => (await (await page.request.get(`/api/projects/${proj.id}/comments?branch=main`)).json())[0].replies[0]?.mentions).toEqual([beaId]);
    await page.getByTestId(`assign-${thread.id}`).click();
    await expect(page.getByTestId(`assign-${thread.id}-${beaId}`)).toBeVisible();
    // read again for the one newcomer, not over and over
    const settled = asked;
    await page.waitForTimeout(1500);
    expect(asked).toBe(settled);
    expect(asked).toBeLessThanOrEqual(4);
  } finally {
    await page.request.delete(`/api/projects/${proj.id}`);
    await ada.ctx.close();
    await bea.ctx.close();
  }
});
