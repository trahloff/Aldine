import type { Browser } from '@playwright/test';
import { test, expect } from '../fixtures';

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

async function shared(owner: Person, name: string, others: [Person, 'review' | 'view'][]) {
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
