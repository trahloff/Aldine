import type { Browser } from '@playwright/test';
import { choseSource, test, expect } from '../fixtures';
import { openSidebarTab } from '../tests/helpers';

/**
 * What the Comments panel and a suggestion's card in the text offer to an
 * author, to someone who can review and to someone who can only view.
 */
const uniq = (tag: string) => `${tag}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
const TEXT = '\\documentclass{article}\n\\begin{document}\nThe method was unpopular with everyone.\n\\end{document}\n';

async function signUp(browser: Browser, name: string) {
  // its own client address keeps it off the sign-in limit the suite shares
  const addr = `198.19.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
  const page = await (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': addr } })).newPage();
  const email = uniq(name.toLowerCase());
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  const token = new URL(link, 'http://x').searchParams.get('confirm_email');
  expect((await page.request.post('/api/auth/confirm-email', { data: { token } })).ok()).toBeTruthy();
  return { page, email, api: page.request };
}
type Person = Awaited<ReturnType<typeof signUp>>;

async function shared(owner: Person, name: string, others: [Person, 'edit' | 'review' | 'view'][]) {
  const { id } = await (await owner.api.post('/api/projects', { data: { name, files: { 'main.tex': TEXT } } })).json();
  for (const [person, role] of others) {
    expect((await owner.api.post(`/api/projects/${id}/invitations`, { data: { to: person.email, role } })).ok()).toBeTruthy();
    const invites = await (await person.api.get('/api/invitations')).json();
    const invite = invites.find((i: { project: { id: string } }) => i.project.id === id);
    expect((await person.api.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();
  }
  return id as string;
}

const comment = async (by: Person, id: string, quote: string, more: Record<string, unknown>) => {
  const from = TEXT.indexOf(quote);
  const res = await by.api.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + quote.length, quote }, ...more } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as string;
};
const threads = async (by: Person, id: string) => (await by.api.get(`/api/projects/${id}/comments?branch=main`)).json() as Promise<{ id: string; resolved: boolean; replies: { body: string; author: string }[] }[]>;

async function open(who: Person, id: string) {
  await choseSource(who.page);
  await who.page.goto(`/p/${id}`);
  await expect(who.page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
}

test('a suggestion’s card in the text offers what the Comments panel offers', async ({ browser }) => {
  const [ada, bea, cy] = [await signUp(browser, 'Ada'), await signUp(browser, 'Bea'), await signUp(browser, 'Cy')];
  const id = await shared(ada, 'Card rights', [[bea, 'review'], [cy, 'view']]);
  const suggestion = await comment(bea, id, 'unpopular', { body: 'Softer', suggestion: 'contested' });
  try {
    const card = async (who: Person) => {
      await open(who, id);
      await who.page.locator(`.cm-content [data-comment-id="${suggestion}"]`).first().click();
      await expect(who.page.getByTestId('comment-tip')).toBeVisible();
      return who.page.getByTestId('comment-tip');
    };
    const author = await card(ada);
    await expect(author.getByTestId('vis-suggest-accept')).toBeVisible();
    await expect(author.getByTestId('vis-suggest-resolve')).toBeVisible();

    const reader = await card(cy);
    await expect(reader.getByTestId('comment-tip-open')).toBeVisible();
    await expect(reader.getByTestId('vis-suggest-accept')).toHaveCount(0);
    await expect(reader.getByTestId('vis-suggest-resolve')).toHaveCount(0);

    const reviewer = await card(bea);
    await expect(reviewer.getByTestId('vis-suggest-accept')).toHaveCount(0);
    // the keyboard's way into the card never lands on Dismiss, one Enter from closing the thread
    await bea.page.keyboard.press('Alt+Enter');
    await expect(reviewer.getByTestId('comment-tip-open')).toBeFocused();
    await reviewer.getByTestId('vis-suggest-resolve').click();
    await expect.poll(async () => (await threads(ada, id))[0].resolved).toBe(true);
    expect(await (await ada.api.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toBe(TEXT);
  } finally {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    for (const p of [ada, bea, cy]) await p.page.context().close();
  }
});

test('Resolve sends the reply in the box first, for a reviewer and from the keyboard too', async ({ browser }) => {
  const [ada, bea] = [await signUp(browser, 'Ada'), await signUp(browser, 'Bea')];
  const id = await shared(ada, 'Reply and resolve', [[bea, 'review']]);
  const [first, second, proposal, raced] = [await comment(ada, id, 'method', { body: 'Which?' }), await comment(ada, id, 'everyone', { body: 'Who?' }), await comment(bea, id, 'unpopular', { body: 'Softer', suggestion: 'contested' }), await comment(ada, id, 'was', { body: 'Tense?' })];
  const thread = async (of: string) => { const c = (await threads(ada, id)).find((t) => t.id === of)!; return { resolved: c.resolved, replies: c.replies.map((r) => `${r.author}: ${r.body}`) }; };
  try {
    const { page } = bea;
    await open(bea, id);
    await openSidebarTab(page, 'review');
    const box = (of: string) => page.getByTestId(`reply-${of}`);
    const resolve = (of: string) => page.getByTestId(`resolve-${of}`);

    // ---- the button says what it does, and does it ----
    await expect(resolve(first)).toHaveText('Resolve');
    await box(first).fill('  ');
    await expect(resolve(first)).toHaveText('Resolve');
    await box(first).fill('The second one.');
    await expect(resolve(first)).toHaveText('Reply and resolve');
    await resolve(first).click();
    await expect(resolve(first)).toHaveText('Reopen');
    expect(await thread(first)).toEqual({ resolved: true, replies: ['Bea: The second one.'] });
    await expect(box(first)).toHaveCount(0);

    // ---- a reply that is refused: nothing is resolved, the text stays ----
    let asked = 0;
    page.on('request', (r) => { if (r.url().endsWith(`${second}/resolve`)) asked++; });
    await page.route('**/reply', (route) => route.fulfill({ status: 500, json: { error: 'disk full' } }));
    await box(second).fill('All of them.');
    // Tab: past Reply, to the button
    await box(second).press('Tab');
    await page.keyboard.press('Tab');
    await expect(resolve(second)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Could not save the reply: disk full')).toBeVisible();
    await expect(resolve(second)).toHaveText('Reply and resolve');
    await expect(resolve(second)).toBeFocused();
    await expect(box(second)).toHaveValue('All of them.');
    expect(asked).toBe(0);
    expect(await thread(second)).toEqual({ resolved: false, replies: [] });

    // ---- again, from the keyboard ----
    await page.unroute('**/reply');
    await page.keyboard.press('Enter');
    await expect(resolve(second)).toHaveText('Reopen');
    expect(await thread(second)).toEqual({ resolved: true, replies: ['Bea: All of them.'] });
    await expect(page.locator('.review__item:not(.review__item--resolved):focus')).toHaveCount(1);

    // ---- someone else resolves it between the last look and the press: the reply still arrives ----
    await box(raced).fill('Past.');
    await expect(resolve(raced)).toHaveText('Reply and resolve');
    await page.route('**/reply', async (route) => {
      await ada.api.post(`/api/projects/${id}/comments/${raced}/resolve`, { data: { resolved: true } });
      await route.continue();
    });
    await resolve(raced).click();
    await expect(resolve(raced)).toHaveText('Reopen');
    expect(await thread(raced)).toEqual({ resolved: true, replies: ['Bea: Past.'] });
    await page.unroute('**/reply');

    // ---- × on the card in the text does not leave it behind either ----
    await box(proposal).fill('Never mind.');
    await page.locator(`.cm-content [data-comment-id="${proposal}"]`).first().click();
    await page.getByTestId('comment-tip').getByTestId('vis-suggest-resolve').click();
    await expect(page.getByText('Your reply to this suggestion is not sent.')).toBeVisible();
    expect(await thread(proposal)).toEqual({ resolved: false, replies: [] });
    await expect(box(proposal)).toHaveValue('Never mind.');
  } finally {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    for (const p of [ada, bea]) await p.page.context().close();
  }
});

test('after Resolve the focus is on the next open comment, on the screen', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada');
  const id = await shared(ada, 'Working through comments', []);
  const ids: string[] = [];
  for (const quote of ['documentclass', 'article', 'begin', 'The', 'method', 'was', 'unpopular', 'with', 'everyone']) ids.push(await comment(ada, id, quote, { body: `About ${quote}` }));
  try {
    const { page } = ada;
    await open(ada, id);
    await openSidebarTab(page, 'review');
    const card = (n: number) => page.getByTestId(`comment-${ids[n]}`);
    const resolve = (n: number) => page.getByTestId(`resolve-${ids[n]}`);
    const open_ = async () => { const all = await threads(ada, id); return ids.map((x, n) => (all.find((t) => t.id === x)!.resolved ? -1 : n)).filter((n) => n >= 0); };
    const at = async (n: number) => { await expect(card(n)).toBeFocused(); await expect(card(n)).toBeInViewport({ ratio: 0.9 }); };

    // ---- from the keyboard: Enter again does nothing, Tab goes on in that card ----
    await resolve(1).focus();
    await page.keyboard.press('Enter');
    await at(2);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    expect(await card(2).evaluate((el) => el !== document.activeElement && el.contains(document.activeElement))).toBe(true);
    expect(await open_()).toEqual([0, 2, 3, 4, 5, 6, 7, 8]);

    // ---- with the mouse ----
    await resolve(4).click();
    await at(5);

    // ---- the last one: to the one before it ----
    await resolve(8).focus();
    await page.keyboard.press('Enter');
    await at(7);

    // ---- Reopen, and the last open one: the focus stays with the thread ----
    await resolve(1).focus();
    await page.keyboard.press('Enter');
    await expect(resolve(1)).toHaveText('Resolve');
    await expect(card(1)).toBeFocused();
    expect(await open_()).toEqual([0, 1, 2, 3, 5, 6, 7]);
    for (const n of [0, 1, 2, 3, 5, 6]) expect((await ada.api.post(`/api/projects/${id}/comments/${ids[n]}/resolve`, { data: { resolved: true } })).ok()).toBeTruthy();
    await page.reload();
    await openSidebarTab(page, 'review');
    await expect(page.locator('.review__item:not(.review__item--resolved)')).toHaveCount(1);
    await resolve(7).focus();
    await page.keyboard.press('Enter');
    await expect(resolve(7)).toHaveText('Reopen');
    await expect(card(7)).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await open_()).toEqual([]);
  } finally {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    await ada.page.context().close();
  }
});

test('when the reply is saved and resolving fails, Enter tries again without a second reply', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada');
  const id = await shared(ada, 'Resolve refused', []);
  const [c, next] = [await comment(ada, id, 'method', { body: 'Which?' }), await comment(ada, id, 'everyone', { body: 'Who?' })];
  try {
    const { page } = ada;
    await open(ada, id);
    await openSidebarTab(page, 'review');
    const resolve = page.getByTestId(`resolve-${c}`);
    await page.route('**/resolve', (route) => route.fulfill({ status: 500, json: { error: 'disk full' } }));
    await page.getByTestId(`reply-${c}`).fill('Agreed.');
    await resolve.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Could not resolve the comment: disk full')).toBeVisible();
    await expect(resolve).toHaveText('Resolve');
    await expect(resolve).toBeFocused();
    await page.unroute('**/resolve');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId(`comment-${next}`)).toBeFocused();
    const t = (await threads(ada, id)).find((x) => x.id === c)!;
    expect([t.resolved, ...t.replies.map((r) => r.body)]).toEqual([true, 'Agreed.']);
  } finally {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    await ada.page.context().close();
  }
});

test('a reply begun on a thread someone else resolves is kept, and can be sent', async ({ browser }) => {
  const [ada, bea] = [await signUp(browser, 'Ada'), await signUp(browser, 'Bea')];
  const id = await shared(ada, 'Resolved meanwhile', [[bea, 'review']]);
  const c = await comment(ada, id, 'method', { body: 'Which?' });
  try {
    for (const p of [ada, bea]) { await open(p, id); await openSidebarTab(p.page, 'review'); }
    const box = bea.page.getByTestId(`reply-${c}`);
    await box.click();
    await bea.page.keyboard.type('The second');
    await ada.page.getByTestId(`resolve-${c}`).click();
    await expect(bea.page.getByTestId(`resolve-${c}`)).toHaveText('Reopen');
    await bea.page.keyboard.type(' one.');
    await expect(box).toHaveValue('The second one.');
    await bea.page.keyboard.press('Enter');
    await expect(box).toHaveCount(0);
    const [t] = await threads(ada, id);
    expect(t.replies.map((r) => r.body)).toEqual(['The second one.']);
    expect(t.resolved).toBe(true);
  } finally {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    for (const p of [ada, bea]) await p.page.context().close();
  }
});

test('closing a decision without deciding sends the reply in its box first', async ({ browser }) => {
  const ada = await signUp(browser, 'Ada');
  const id = await shared(ada, 'Reply and close', []);
  try {
    const asked = await ada.api.post(`/api/projects/${id}/comments`, { data: { branch: 'main', decision: { question: 'Which one?', options: [{ label: 'This' }, { label: 'That' }] } } });
    const decision = (await asked.json()).id as string;
    const { page } = ada;
    await open(ada, id);
    await openSidebarTab(page, 'review');
    await page.getByTestId(`decision-reply-${decision}`).click();
    // too long to be sent: closing waits, as Resolve does
    await page.getByTestId(`reply-${decision}`).fill('x'.repeat(20001));
    await page.getByTestId(`thread-more-${decision}`).click();
    await expect(page.getByTestId(`resolve-${decision}`)).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByTestId(`reply-${decision}`).fill('Neither fits.');
    await page.getByTestId(`thread-more-${decision}`).click();
    await expect(page.getByTestId(`resolve-${decision}`)).toHaveText('Reply and close without deciding');
    await page.getByTestId(`resolve-${decision}`).click();
    await expect.poll(async () => { const [t] = await threads(ada, id); return [t.resolved, ...t.replies.map((r) => r.body)]; }).toEqual([true, 'Neither fits.']);
    await expect(page.getByTestId(`reply-${decision}`)).toHaveCount(0);
  } finally {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    await ada.page.context().close();
  }
});

test('an accepted suggestion is undone by who accepted it, and a reviewer attaches a comment that lost its text', async ({ browser }) => {
  const [ada, bea, cy, dan] = [await signUp(browser, 'Ada'), await signUp(browser, 'Bea'), await signUp(browser, 'Cy'), await signUp(browser, 'Dan')];
  const id = await shared(ada, 'Undo rights', [[bea, 'review'], [cy, 'view'], [dan, 'edit']]);
  const suggestion = await comment(bea, id, 'unpopular', { body: 'Softer', suggestion: 'contested' });
  const lost = await comment(ada, id, 'with everyone', { body: 'Really?' });
  try {
    await open(ada, id);
    await openSidebarTab(ada.page, 'review');
    const answer = ada.page.waitForResponse(/\/accept$/);
    await ada.page.getByTestId(`accept-${suggestion}`).click();
    const { undo } = await (await answer).json();
    await expect(ada.page.getByTestId('accept-undo')).toBeVisible();

    const reply = await dan.api.post(`/api/projects/${id}/comments/${suggestion}/reply`, { data: { body: 'Fine' } });
    expect([reply.ok(), (await reply.text()).includes(undo)]).toEqual([true, false]);
    const theirs = await dan.api.post(`/api/projects/${id}/comments/${suggestion}/accept/undo`, { data: { token: undo } });
    expect([theirs.status(), (await theirs.json()).reason]).toEqual([403, 'not-yours']);
    await expect(ada.page.locator('.cm-content')).toContainText('was contested with');

    await ada.page.locator('.cm-line').last().click();
    await ada.page.keyboard.press('ControlOrMeta+z');
    await expect(ada.page.locator('.cm-content')).toContainText('was unpopular with');
    await expect(ada.page.getByTestId(`accept-${suggestion}`)).toBeVisible();

    expect((await ada.api.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: TEXT.replace(' with everyone', '') } })).ok()).toBeTruthy();
    await open(cy, id);
    await openSidebarTab(cy.page, 'review');
    await expect(cy.page.getByTestId(`lost-${lost}`)).toBeVisible();
    await expect(cy.page.getByTestId(`attach-${lost}`)).toHaveCount(0);
    await open(bea, id);
    await openSidebarTab(bea.page, 'review');
    const word = await bea.page.locator('.cm-line', { hasText: 'unpopular' }).evaluate((el) => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const i = n.textContent!.indexOf('method');
        if (i === -1) continue;
        const r = document.createRange();
        r.setStart(n, i); r.setEnd(n, i + 6);
        const b = r.getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
      return null;
    });
    await bea.page.mouse.dblclick(word!.x, word!.y);
    await bea.page.getByTestId(`attach-${lost}`).click();
    await expect(bea.page.getByTestId(`made-on-${lost}`)).toHaveText('First made on “with everyone”.');
    await expect(bea.page.locator(`.cm-content [data-comment-id="${lost}"]`)).toHaveText('method');
  } finally {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    for (const p of [ada, bea, cy, dan]) await p.page.context().close();
  }
});
