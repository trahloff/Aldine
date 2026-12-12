import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import { cleanup, createProject, projectAction } from './helpers';

/**
 * Project tags (#435): a person tags projects from their menu, filters the
 * list with a tag chip (in the address, so Back returns to it), finds them
 * by tag in the search, removes a tag, and renames or deletes one on every
 * project at once. Tags survive a reload, and nothing overflows on a phone.
 */

const card = (page: Page, id: string) => page.getByTestId(`project-card-${id}`);

async function addTags(page: Page, id: string, tags: string[]) {
  await projectAction(page, id, 'menu-tags');
  const dialog = page.getByTestId('tags-dialog');
  await expect(dialog).toBeVisible();
  for (const t of tags) {
    await dialog.getByTestId('tags-input').fill(t);
    await dialog.getByTestId('tags-input').press('Enter');
  }
  await dialog.getByTestId('tags-save').click();
  await expect(dialog).toHaveCount(0);
}

test('tag projects, filter by a chip, search by tag, remove a tag, keep them over a reload', async ({ page, request }) => {
  const s = Date.now().toString(36);
  const thesis = `Thesis${s}`;
  const draft = `draft${s}`;
  const a = await createProject(request, `Tagged alpha ${s}`);
  const b = await createProject(request, `Tagged bravo ${s}`);
  const c = await createProject(request, `Tagged charlie ${s}`);
  try {
    await page.goto('/');
    await expect(card(page, a)).toBeVisible();

    await addTags(page, a, [` ${thesis} `, draft]);
    await expect(page.getByTestId(`project-tags-${a}`)).toHaveText(`#${thesis}#${draft}`);
    await expect(page.getByTestId(`open-${a}`)).toHaveAccessibleDescription(new RegExp(`Your tags: ${thesis}, ${draft}`));

    // The second project takes the spelling the first one has, from the suggestions.
    await projectAction(page, b, 'menu-tags');
    const dialog = page.getByTestId('tags-dialog');
    await dialog.getByTestId('tags-input').fill(thesis.toLowerCase().slice(0, 4));
    await dialog.getByTestId(`tags-suggest-${thesis}`).click();
    await expect(dialog.getByTestId('tags-dialog-tag')).toHaveText([thesis]);
    await dialog.getByTestId('tags-save').click();
    await expect(page.getByTestId(`project-tags-${b}`)).toHaveText(`#${thesis}`);

    // A chip narrows the list; a second click widens it again; Back returns to it.
    await page.getByTestId(`tag-chip-${thesis}`).click();
    await expect(page).toHaveURL(new RegExp(`[?&]tag=${thesis}`));
    await expect(page.getByTestId(`tag-chip-${thesis}`)).toHaveAttribute('aria-current', 'true');
    await expect(card(page, a)).toBeVisible();
    await expect(card(page, b)).toBeVisible();
    await expect(card(page, c)).toHaveCount(0);
    await page.getByTestId(`tag-chip-${thesis}`).click();
    await expect(page).not.toHaveURL(/tag=/);
    await expect(card(page, c)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`[?&]tag=${thesis}`));
    await expect(card(page, c)).toHaveCount(0);
    await page.getByTestId(`tag-chip-${thesis}`).click();

    // The search finds a tag like a name.
    await page.getByTestId('home-search').fill(draft);
    await expect(card(page, a)).toBeVisible();
    await expect(card(page, b)).toHaveCount(0);
    await page.getByTestId('home-search-clear').click();

    // Remove a tag.
    await projectAction(page, a, 'menu-tags');
    await page.getByTestId(`tags-remove-${draft}`).click();
    await page.getByTestId('tags-save').click();
    await expect(page.getByTestId(`project-tags-${a}`)).toHaveText(`#${thesis}`);
    await expect(page.getByTestId(`tag-chip-${draft}`)).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId(`project-tags-${a}`)).toHaveText(`#${thesis}`);
    await expect(page.getByTestId(`project-tags-${b}`)).toHaveText(`#${thesis}`);
    await expect(page.getByTestId(`project-tags-${c}`)).toHaveCount(0);
    await expect(page.getByTestId(`tag-chip-${thesis}`)).toBeVisible();
  } finally {
    for (const id of [a, b, c]) await cleanup(request, id);
  }
});

test('a tag that is too long is refused in the dialog', async ({ page, request }) => {
  const id = await createProject(request, `Tag limits ${Date.now()}`);
  try {
    await page.goto('/');
    await projectAction(page, id, 'menu-tags');
    await page.getByTestId('tags-input').fill('x'.repeat(41));
    await page.getByTestId('tags-input').press('Enter');
    await expect(page.getByTestId('tags-hint')).toHaveText('A tag can be at most 40 characters.');
    await expect(page.getByTestId('tags-dialog-tag')).toHaveCount(0);
    await page.getByTestId('tags-cancel').click();
  } finally { await cleanup(request, id); }
});

test('rename and delete a tag on every project', async ({ page, request }) => {
  const s = Date.now().toString(36);
  const grant = `grant${s}`;
  const funding = `Funding${s}`;
  const a = await createProject(request, `Renamed alpha ${s}`);
  const b = await createProject(request, `Renamed bravo ${s}`);
  try {
    expect((await request.put(`/api/projects/${a}/tags`, { data: { tags: [grant, 'keep'] } })).ok()).toBeTruthy();
    expect((await request.put(`/api/projects/${b}/tags`, { data: { tags: [grant] } })).ok()).toBeTruthy();
    await page.goto(`/?tag=${grant}`);
    await expect(card(page, a)).toBeVisible();
    await page.getByTestId('tag-menu').click();
    await page.getByTestId('tag-rename').click();
    await page.getByTestId('dialog-input').fill(funding);
    await page.getByTestId('dialog-confirm').click();
    await expect(page).toHaveURL(new RegExp(`[?&]tag=${funding}`));
    await expect(page.getByTestId(`project-tags-${a}`)).toHaveText(`#${funding}#keep`);
    await expect(page.getByTestId(`project-tags-${b}`)).toHaveText(`#${funding}`);

    await page.getByTestId('tag-menu').click();
    await page.getByTestId('tag-delete').click();
    await page.getByTestId('dialog-confirm').click();
    await expect(page).not.toHaveURL(/tag=/);
    await expect(page.getByTestId(`project-tags-${a}`)).toHaveText('#keep');
    await expect(page.getByTestId(`project-tags-${b}`)).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId(`project-tags-${b}`)).toHaveCount(0);
  } finally {
    for (const id of [a, b]) await cleanup(request, id);
  }
});

test('tags fit a phone: the chips scroll sideways, the card and the dialog stay inside', async ({ page, request }) => {
  const s = Date.now().toString(36);
  const tags = Array.from({ length: 10 }, (_, i) => `a rather long tag number ${i} ${s}`.slice(0, 40));
  const id = await createProject(request, `Phone tags ${s}`);
  try {
    expect((await request.put(`/api/projects/${id}/tags`, { data: { tags } })).ok()).toBeTruthy();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await expect(page.getByTestId(`project-tags-${id}`)).toBeVisible();
      await expect(page.getByTestId('home-tags')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `page at ${width}px`).toBeLessThanOrEqual(0);
      const row = await page.getByTestId('home-tags').boundingBox();
      expect(row!.height, 'the chips stay on one row').toBeLessThan(48);
      await page.getByTestId(`project-menu-${id}`).click();
      await page.getByTestId('menu-tags').click();
      const box = await page.getByTestId('tags-dialog').boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await page.getByTestId('tags-cancel').click();
      await expect(page.getByTestId('tags-dialog')).toHaveCount(0);
    }
  } finally { await cleanup(request, id); }
});
