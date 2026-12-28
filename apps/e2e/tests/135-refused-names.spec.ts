import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

test('a rename into a file says why it is refused, and the file stays', async ({ page, request }) => {
  const id = await createProject(request, 'Refused Names');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'notes.tex', content: 'Notes.\n' } });
    await openProject(page, id);
    await page.getByTestId('file-notes.tex').click({ button: 'right' });
    await page.getByTestId('file-menu-rename').click();
    await page.getByTestId('tree-rename-input').fill('main.tex/notes.tex');
    await page.getByTestId('tree-rename-input').press('Enter');
    await expect(page.getByText('"main.tex" is a file, so nothing can be put inside it')).toBeVisible();
    await page.getByTestId('tree-rename-input').press('Escape');
    await expect(page.getByTestId('file-notes.tex')).toBeVisible();
  } finally { await cleanup(request, id); }
});

test('a name with more than 255 bytes opens where the disk takes it', async ({ page, request }) => {
  const id = await createProject(request, 'Long Name');
  const name = `${'ü'.repeat(200)}.tex`;
  try {
    const put = await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: name, content: 'Long name.\n' } });
    test.skip(put.status() === 400, 'the disk refuses the name');
    await openProject(page, id);
    await page.getByTestId(`file-${name}`).click();
    await expect(page.locator('.cm-content')).toContainText('Long name.');
    await page.locator('.cm-content').click();
    await page.keyboard.type('Typed. ');
    await expect.poll(async () => (await request.get(`/api/projects/${id}/file`, { params: { branch: 'main', path: name } })).text()).toContain('Typed. ');
  } finally { await cleanup(request, id); }
});
