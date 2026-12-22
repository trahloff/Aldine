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
    await expect(section).toHaveCount(0);
    await expect(panel.getByTestId(`decision-record-${c.id}`)).toHaveCount(0);
  } finally {
    await request.delete(`/api/projects/${project.id}`);
  }
});
