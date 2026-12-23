import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { test, expect } from '../fixtures';
import { openSidebarTab } from '../tests/helpers';

/**
 * An assistant asks for a decision over MCP; a person finds it on Home and in
 * the project and decides; the assistant reads the answer, and DECISIONS.md
 * has it once, under the person's name. The assistant cannot decide itself.
 * DECISIONS_SHOTS names a folder to also save pictures of both views in.
 */
const uniq = () => `decide${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
const SHOTS = process.env.DECISIONS_SHOTS;

async function connect(base: string, token: string) {
  const client = new Client({ name: 'aldine-e2e-auth', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await client.callTool({ name, arguments: args });
    const text = (res.content as Array<{ text: string }>)[0]?.text ?? '';
    return { isError: res.isError === true, text, body: res.isError ? null : JSON.parse(text) };
  };
  return { client, call };
}

test('an assistant asks, a person decides from Home, and the assistant reads the answer', async ({ browser, baseURL }) => {
  if (SHOTS) test.slow();
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.91' } });
  const page = await ctx.newPage();
  const api = page.request;
  expect((await api.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Ada Lovelace' } })).ok()).toBeTruthy();
  const project = await (await api.post('/api/projects', { data: { name: 'Screen time and sleep', files: {
    'main.tex': '\\documentclass{article}\n\\begin{document}\nWe report the pooled model in Table 2.\n\nParticipants came from one large retailer.\n\\end{document}\n',
    'DECISIONS.md': '# Decisions\n\n| Date | Decision | Why | By |\n|---|---|---|---|\n',
  } } })).json();
  const { token } = await (await api.post('/api/tokens', { data: { name: 'Decisions e2e' } })).json();
  const { client, call } = await connect(baseURL!, token);
  try {
    const ask = (args: Record<string, unknown>) => call('ask_decision', { project: project.id, ...args });
    // the less blocking one first: order is by what waits, not by age
    expect((await ask({
      question: 'Do we name the retailer the participants came from?',
      why: 'The ethics approval allows it, but the retailer has not been asked.',
      options: [{ label: 'Name it', consequence: 'Readers can judge how typical the sample is; we need the retailer’s consent first.' }, { label: 'Say “a large retailer”', consequence: 'No consent needed; reviewers may ask which one.' }],
    })).isError).toBe(false);
    const asked = await ask({
      path: 'main.tex', quote: 'the pooled model', question: 'Which model do we report in Table 2?',
      why: 'The two models disagree: the effect of screen time is clear in one and uncertain in the other.',
      options: [
        { label: 'Random effects', consequence: 'Allows for differences between the schools. The abstract then has to say “may reduce sleep”.' },
        { label: 'Fixed effects', consequence: 'Keeps the abstract as it is. A reviewer may object, because the schools differ a lot.' },
      ],
      recommended: 1, waiting: ['Section 4.2', 'the abstract'],
    });
    const id = asked.body.comment.id;

    // ---- the assistant cannot decide, by tool or by token ----
    expect((await api.fetch(`/api/projects/${project.id}/comments/${id}/decide`, { method: 'POST', data: { option: 0 }, headers: { authorization: `Bearer ${token}`, cookie: '' } })).status()).toBe(403);
    const rewrite = await call('edit_comment', { project: project.id, comment_id: id, body: 'Decided: Random effects' });
    expect(rewrite.isError).toBe(true);
    expect((await (await api.get(`/api/projects/${project.id}/comments?branch=main`)).json()).find((c: any) => c.id === id).decision.answer).toBeUndefined();

    // ---- Home: both, the more blocking first ----
    await page.goto('/');
    const rows = page.getByTestId('home-for-you-item');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('needs your decision in Screen time and sleep');
    await expect(rows.first()).toContainText('Which model do we report in Table 2?');
    await expect(rows.first()).toContainText('Waiting on this: Section 4.2, the abstract');
    const shots = async (name: string, ready: () => Promise<void>) => {
      if (!SHOTS) return;
      for (const theme of ['light', 'dark']) for (const width of [1440, 390]) {
        await page.evaluate((t) => localStorage.setItem('aldine.theme', t), theme);
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.reload();
        await ready();
        await page.screenshot({ path: `${SHOTS}/${name}-${width}-${theme}.png` });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.reload();
    };
    await shots('home', async () => { await expect(rows).toHaveCount(2); });

    // ---- the project, at the decision ----
    await rows.first().getByRole('link').click();
    const panel = page.getByTestId('review-panel');
    await expect(panel.getByTestId('review-decisions')).toContainText('Decisions (2)');
    const card = panel.getByTestId(`comment-${id}`);
    await expect(panel.locator('[data-comment-card]').first()).toHaveAttribute('data-comment-card', id);
    await expect(card.getByTestId(`decision-recommended-${id}`)).toHaveText('Recommended');
    await expect(card.getByTestId(`decide-${id}`)).toBeDisabled();
    await expect(card.getByTestId(`decide-${id}`)).toHaveAccessibleDescription(/^Not a vote: one person’s answer decides this for the project/);
    // Reply opens a box that takes what is typed at once
    await card.getByTestId(`decision-reply-${id}`).click();
    await page.keyboard.type('Which one is safer?');
    await expect(card.getByTestId(`reply-${id}`)).toHaveValue('Which one is safer?');
    await card.getByTestId(`reply-${id}`).fill('');
    await expect(page.locator('[data-testid="tab-review"]')).toHaveAccessibleName('Comments, 2 for you, 2 open decisions');
    if (SHOTS) {
      for (const theme of ['light', 'dark']) for (const width of [1440, 390]) {
        await page.evaluate((t) => localStorage.setItem('aldine.theme', t), theme);
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.goto(`/p/${project.id}?comment=${id}`);
        await card.getByTestId(`decision-option-${id}-0`).check();
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${SHOTS}/project-${width}-${theme}.png` });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/p/${project.id}?comment=${id}`);
    }
    // on a phone the link opens the card too, not the text over it
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/p/${project.id}?comment=${id}`);
    await expect(card.getByTestId(`decide-${id}`)).toBeInViewport({ timeout: 15_000 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/p/${project.id}?comment=${id}`);

    await expect(card).toBeFocused();
    await card.getByTestId(`decision-option-${id}-0`).check();
    await card.getByTestId(`decision-reason-${id}`).fill('The schools differ too much to pool them.');
    const before = (await card.boundingBox())!.y;
    await card.getByTestId(`decide-${id}`).click();
    await expect(card.getByTestId(`decision-answer-${id}`)).toContainText('Decided by Ada Lovelace');
    await expect(card.getByTestId(`decision-record-${id}`)).toHaveText('Added to DECISIONS.md.');
    await expect(panel.getByTestId('review-decisions')).toContainText('Decisions (1)');
    // the card stays where it was, with the way back in hand, and the answer is said
    expect(Math.abs((await card.boundingBox())!.y - before)).toBeLessThan(2);
    await expect(card.getByTestId(`decision-change-${id}`)).toBeFocused();
    await expect(page.getByTestId('review-announce')).toHaveText('Decided: Random effects.');
    if (SHOTS) {
      // without a reload: the card keeps its place only while the panel stays open
      const theme = (t: string) => page.evaluate((x) => { document.documentElement.dataset.theme = x; }, t);
      for (const t of ['light', 'dark']) for (const width of [1440, 390]) {
        await theme(t);
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${SHOTS}/just-decided-${width}-${t}.png` });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    if (SHOTS) {
      for (const theme of ['light', 'dark']) for (const width of [1440, 390]) {
        await page.evaluate((t) => localStorage.setItem('aldine.theme', t), theme);
        await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        await page.goto(`/p/${project.id}?comment=${id}`);
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(600);
        await page.screenshot({ path: `${SHOTS}/decided-${width}-${theme}.png` });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/p/${project.id}`);
    }

    // ---- the assistant's next visit ----
    const structure = await call('project_structure', { project: project.id });
    expect(structure.body.decisions).toMatchObject({ open: 1, decided: 1 });
    const read = await call('list_comments', { project: project.id, decisions: true });
    const answered = read.body.comments.find((c: any) => c.id === id);
    expect(answered.decision).toMatchObject({ state: 'decided', answer: { option: 1, text: 'Random effects', reason: 'The schools differ too much to pool them.', by: 'Ada Lovelace', inDecisionsFile: true } });
    const file = async () => (await call('read_file', { project: project.id, path: 'DECISIONS.md' })).body.content as string;
    expect((await file()).split('Which model do we report in Table 2?').length - 1).toBe(1);
    expect(await file()).toContain('| Which model do we report in Table 2? Random effects | The schools differ too much to pool them. | Ada Lovelace |');
    const [last] = await (await api.get(`/api/projects/${project.id}/log?branch=main`)).json();
    expect(last.author).toBe('Ada Lovelace');
    const undo = await call('resolve_comment', { project: project.id, comment_id: id, resolved: false });
    expect(undo.isError).toBe(true);
    expect(undo.text).toMatch(/A person decided this/);

    // ---- a changed mind, in their own words ----
    await openSidebarTab(page, 'review');
    await card.getByTestId(`decision-change-${id}`).click();
    await card.getByTestId(`decision-other-${id}`).check();
    await card.getByTestId(`decision-own-${id}`).fill('Report both side by side');
    await card.getByTestId(`decide-${id}`).click();
    await expect(card.getByTestId(`decision-answer-${id}`)).toContainText('Report both side by side');
    await expect(card.getByTestId(`decision-answer-${id}`)).toContainText('instead of “Random effects”');
    await page.goto('/');
    await expect(rows).toHaveCount(1);
  } finally {
    await client.close().catch(() => {});
    await api.delete(`/api/projects/${project.id}`);
    await ctx.close();
  }
});

test('an answer begun is shown to nobody else who signs in to the same tab, and goes at sign-out', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.92' } });
  const page = await ctx.newPage();
  const api = page.request;
  const ada = uniq();
  const bea = uniq();
  const as = async (email: string) => { expect((await api.post('/api/auth/login', { data: { email, password: 'password123' } })).ok()).toBeTruthy(); };
  for (const [email, name] of [[bea, 'Bea'], [ada, 'Ada']]) expect((await api.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  const project = await (await api.post('/api/projects', { data: { name: 'Shared browser', files: { 'main.tex': 'One line of text.\n' } } })).json();
  try {
    expect((await api.post(`/api/projects/${project.id}/share`, { data: { mode: 'link', collaborators: [] } })).ok()).toBeTruthy();
    const c = await (await api.post(`/api/projects/${project.id}/comments`, { data: { decision: { question: 'Which title?', options: [{ label: 'Keep it' }, { label: 'Find another' }] } } })).json();
    const card = page.getByTestId(`comment-${c.id}`);
    const own = card.getByTestId(`decision-own-${c.id}`);
    const open = async () => {
      await page.goto(`/p/${project.id}?comment=${c.id}`);
      await expect(card.getByTestId(`decision-option-${c.id}-0`)).toBeVisible({ timeout: 15_000 });
    };
    const kept = () => page.evaluate(() => sessionStorage.getItem('aldine.decisionDrafts'));
    await open();
    await card.getByTestId(`decision-other-${c.id}`).check();
    await own.fill('Nobody reads this yet');

    // another account takes over the tab without a sign-out
    await as(bea);
    await open();
    await expect(card.getByTestId(`decision-other-${c.id}`)).not.toBeChecked();
    await expect(own).toHaveCount(0);
    await as(ada);
    await open();
    await expect(own).toHaveValue('Nobody reads this yet');

    // signing out takes it away for good
    await page.goto('/');
    expect(await kept()).toContain('Nobody reads this yet');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect.poll(kept).toBeNull();
    await as(ada);
    await open();
    await expect(own).toHaveCount(0);
  } finally {
    await as(ada);
    await api.delete(`/api/projects/${project.id}`);
    await ctx.close();
  }
});
