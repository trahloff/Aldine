import { test, expect } from '../fixtures';
import { openSidebarTab } from './helpers';

/** A person asks for a decision about the whole project, and the answer to it
 *  comes from another tab first. Nothing about decisions shows before. */
test('ask for a decision from the palette; the first of two answers stands', async ({ page, request }) => {
  const project = await (await request.post('/api/projects', { data: { name: 'Decide Here', files: { 'main.tex': 'One line of text.\n' } } })).json();
  try {
    await page.goto(`/p/${project.id}`);
    await expect(page.locator('.cm-content')).toContainText('One line', { timeout: 15_000 });
    await openSidebarTab(page, 'review');
    const panel = page.getByTestId('review-panel');
    await expect(panel.getByTestId('review-empty')).toBeVisible();
    await expect(panel.getByTestId('review-decisions')).toHaveCount(0);

    await page.keyboard.press('ControlOrMeta+k');
    await page.getByTestId('palette-input').fill('ask for a decision');
    await page.keyboard.press('Enter');
    const form = page.getByTestId('decision-composer');
    await expect(form).toContainText('About the whole project.');
    await form.getByTestId('decision-question').fill('Is <b>Tides</b> a good title?');
    await form.getByTestId('decision-label-0').fill('Keep it');
    await expect(form.getByTestId('decision-submit')).toBeDisabled();
    await form.getByTestId('decision-label-1').fill('Find another');
    await form.getByTestId('decision-consequence-1').fill('We ask the editor for a week.');
    await form.getByTestId('decision-waiting').fill('The cover letter');
    await form.getByTestId('decision-submit').click();
    await expect(form).toHaveCount(0);

    const section = panel.getByTestId('review-decisions');
    await expect(section).toContainText('Decisions (1)');
    await expect(section).toContainText('Is <b>Tides</b> a good title?');
    await expect(section).toContainText('Waiting on this: The cover letter');
    const [c] = await (await request.get(`/api/projects/${project.id}/comments?branch=main`)).json();
    await section.getByTestId(`decision-option-${c.id}-1`).check();

    // someone else is quicker, by the time this answer takes to arrive
    await page.route('**/decide', async (route) => {
      expect((await request.post(`/api/projects/${project.id}/comments/${c.id}/decide`, { data: { option: 0, author: 'Bea' } })).ok()).toBeTruthy();
      await route.continue();
    });
    await section.getByTestId(`decide-${c.id}`).click();
    await expect(page.getByText('Bea already decided this: “Keep it”. Yours was not saved.')).toBeVisible();
    await expect(panel.getByTestId(`decision-answer-${c.id}`)).toContainText('Decided by Bea');
    await expect(panel.getByTestId(`decision-record-${c.id}`)).toHaveCount(0);
    // the choice is still there, and can replace theirs knowingly
    await expect(section.getByTestId(`decision-overtaken-${c.id}`)).toContainText('Bea decided this while you were choosing.');
    await expect(section.getByTestId(`decision-option-${c.id}-1`)).toBeChecked();
    await page.unroute('**/decide');
    await section.getByTestId(`decide-${c.id}`).click();
    await expect(section.getByTestId(`decision-answer-${c.id}`)).toContainText('instead of “Keep it”');
    await expect(section.getByTestId(`decision-overtaken-${c.id}`)).toHaveCount(0);
    // it goes to Resolved once the person has left the panel
    await openSidebarTab(page, 'history');
    await openSidebarTab(page, 'review');
    await expect(section).toHaveCount(0);
    await expect(panel.getByTestId(`decision-answer-${c.id}`)).toBeVisible();
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

const two = { options: [{ label: 'Keep it' }, { label: 'Find another' }] };

test('a link to a decision puts the keyboard on its card, not on the selected passage', async ({ page, request }) => {
  const project = await (await request.post('/api/projects', { data: { name: 'Decide Keys', files: { 'main.tex': 'One line of text.\n' } } })).json();
  try {
    const c = await (await request.post(`/api/projects/${project.id}/comments`, { data: { file: 'main.tex', anchor: { from: 4, to: 8, quote: 'line' }, author: 'Bea', decision: { question: 'Line or row?', ...two } } })).json();
    await page.goto(`/p/${project.id}?comment=${c.id}`);
    const card = page.getByTestId(`comment-${c.id}`);
    await expect(page.locator('.cm-content')).toContainText('One line', { timeout: 15_000 });
    await expect(card).toBeFocused();
    await page.waitForTimeout(800);
    await expect(card).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await expect(card.getByTestId(`decision-option-${c.id}-0`)).toBeChecked();
    await page.waitForTimeout(500);
    expect(await page.locator('.cm-content').innerText()).toContain('One line of text.');
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('someone else deciding leaves what a person is typing', async ({ page, request }) => {
  const project = await (await request.post('/api/projects', { data: { name: 'Decide Typing', files: { 'main.tex': 'One line of text.\n' } } })).json();
  try {
    const c = await (await request.post(`/api/projects/${project.id}/comments`, { data: { author: 'Bea', decision: { question: 'Which title?', ...two } } })).json();
    await page.goto(`/p/${project.id}`);
    await openSidebarTab(page, 'review');
    const card = page.getByTestId(`comment-${c.id}`);
    await card.getByTestId(`decision-other-${c.id}`).check();
    const own = card.getByTestId(`decision-own-${c.id}`);
    await own.fill('A longer title of my own');
    expect((await request.post(`/api/projects/${project.id}/comments/${c.id}/decide`, { data: { option: 0, author: 'Bea' } })).ok()).toBeTruthy();
    await expect(card.getByTestId(`decision-overtaken-${c.id}`)).toContainText('Bea decided this while you were choosing. Your answer is not saved');
    await expect(card.getByTestId(`decision-answer-${c.id}`)).toContainText('Keep it');
    await expect(own).toHaveValue('A longer title of my own');
    await expect(own).toBeFocused();
    await card.getByTestId(`decide-${c.id}`).click();
    await expect(card.getByTestId(`decision-answer-${c.id}`)).toContainText('A longer title of my own');
    await expect(card.getByTestId(`decision-answer-${c.id}`)).toContainText('instead of “Keep it”');
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

test('a decision asked on a branch shows on main, opens there, and outlives the branch', async ({ page, request }) => {
  const project = await (await request.post('/api/projects', { data: { name: 'Decide Branch', files: { 'main.tex': 'One line of text.\n' } } })).json();
  try {
    expect((await request.post(`/api/projects/${project.id}/branches`, { data: { name: 'draft', from: 'main' } })).ok()).toBeTruthy();
    await page.goto(`/p/${project.id}`);
    await openSidebarTab(page, 'review');
    await expect(page.getByTestId('review-empty')).toBeVisible();
    // asked on the draft, it arrives on main by itself
    const c = await (await request.post(`/api/projects/${project.id}/comments`, { data: { branch: 'draft', file: 'main.tex', anchor: { from: 4, to: 8, quote: 'line' }, author: 'Bea', decision: { question: 'Line or row?', ...two } } })).json();
    const card = page.getByTestId(`comment-${c.id}`);
    await expect(card).toContainText('draft · main.tex');
    await card.locator('.review__anchor').click();
    await expect(page).toHaveURL(/branch=draft/);
    await expect(card).toBeFocused({ timeout: 15_000 });
    await expect(card).not.toContainText('draft · main.tex');
    expect((await request.delete(`/api/projects/${project.id}/branches?name=draft`)).ok()).toBeTruthy();
    await page.goto(`/p/${project.id}?comment=${c.id}`);
    await expect(card).toBeFocused({ timeout: 15_000 });
    await card.getByTestId(`decision-option-${c.id}-0`).check();
    await card.getByTestId(`decide-${c.id}`).click();
    await expect(card.getByTestId(`decision-answer-${c.id}`)).toContainText('Keep it');
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});

for (const order of ['while the panel is open', 'while they are on Files', 'while they are out of the project']) {
  test(`an answer begun is kept, with word of it, when someone else decides ${order}`, async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Decide Draft', files: { 'main.tex': 'One line of text.\n' } } })).json();
    try {
      const ask = async (question: string) => (await request.post(`/api/projects/${project.id}/comments`, { data: { author: 'Bea', decision: { question, ...two } } })).json();
      const c = await ask('Which title?');
      const other = await ask('Which journal?');
      const bea = async () => { expect((await request.post(`/api/projects/${project.id}/comments/${c.id}/decide`, { data: { option: 0, author: 'Bea' } })).ok()).toBeTruthy(); };
      await page.goto(`/p/${project.id}`);
      await openSidebarTab(page, 'review');
      const card = page.getByTestId(`comment-${c.id}`);
      const own = card.getByTestId(`decision-own-${c.id}`);
      const reason = card.getByTestId(`decision-reason-${c.id}`);
      const word = card.getByTestId(`decision-overtaken-${c.id}`);
      await card.getByTestId(`decision-other-${c.id}`).check();
      await own.fill('A longer title of my own');
      await reason.fill('It says more');
      const still = async () => {
        await expect(word).toContainText('Bea decided this while you were choosing.');
        await expect(own).toHaveValue('A longer title of my own');
        await expect(reason).toHaveValue('It says more');
        // at the top with the open ones, not under Resolved
        await expect(page.getByTestId('review-decisions').getByTestId(`comment-${c.id}`)).toBeVisible();
      };
      if (order.includes('panel')) {
        await bea();
        await still();
        await openSidebarTab(page, 'files');
      } else if (order.includes('Files')) {
        await openSidebarTab(page, 'files');
        await bea();
      } else {
        await page.goto('/');
        await bea();
        await page.goto(`/p/${project.id}`);
      }
      await openSidebarTab(page, 'review');
      await still();
      await page.reload();
      await openSidebarTab(page, 'review');
      await still();
      if (order.includes('Files')) {
        await card.getByTestId(`decision-cancel-${c.id}`).click();
        await expect(card.getByTestId(`decision-answer-${c.id}`)).toContainText('Keep it');
      } else {
        await card.getByTestId(`decide-${c.id}`).click();
        await expect(card.getByTestId(`decision-answer-${c.id}`)).toContainText('A longer title of my own');
      }
      await expect(word).toHaveCount(0);
      await expect(own).toHaveCount(0);
      await page.reload();
      await openSidebarTab(page, 'review');
      await expect(page.getByTestId(`comment-${other.id}`)).toBeVisible();
      await expect(own).toHaveCount(0);
      expect(await page.evaluate(() => sessionStorage.getItem('aldine.decisionDrafts'))).toBeNull();
    } finally {
      await request.delete(`/api/projects/${project.id}`);
    }
  });
}
