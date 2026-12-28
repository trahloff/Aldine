import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, expectTypesetOk } from './helpers';

test.describe('review mode', () => {
  test('select text, add a comment with a suggestion, accept it, and see the file change', async ({ page, request }) => {
    const id = await createProject(request, 'Review');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'PLACEHOLDER needs replacing.\n' } });
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('PLACEHOLDER', { timeout: 10_000 });

      // double-click precisely on PLACEHOLDER (start of the line)
      const line = await page.locator('.cm-line').first().boundingBox();
      await page.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
      await expect.poll(async () => await page.evaluate(() => window.getSelection()?.toString())).toBe('PLACEHOLDER');

      // add a comment + suggestion via the integrated composer (no browser dialog)
      await page.getByTestId('add-comment').click();
      await expect(page.getByTestId('comment-composer')).toBeVisible();
      await page.getByTestId('comment-body').fill('Rename this');
      await page.getByTestId('comment-suggest-toggle').click();
      await page.getByTestId('comment-suggestion').fill('REPLACED');
      await page.getByTestId('comment-submit').click();

      // it lands in the Comments panel
      await expect(page.getByTestId('review-panel')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('review-panel')).toContainText('Rename this');
      await expect(page.getByTestId('review-panel')).toContainText('Suggested change');

      // accept the suggestion → file text updates
      await page.locator('[data-testid^="accept-"]').first().click();
      await expect(page.locator('.cm-content')).toContainText('REPLACED needs replacing', { timeout: 10_000 });
      await expect(page.locator('.cm-content')).not.toContainText('PLACEHOLDER');
    } finally {
      await cleanup(request, id);
    }
  });

  test('a suggestion starts from the selected text, and emptied it suggests deleting it', async ({ page, request }) => {
    const id = await createProject(request, 'Review Delete');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'REDUNDANT words stay.\n' } });
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('REDUNDANT', { timeout: 10_000 });
      const line = await page.locator('.cm-line').first().boundingBox();
      await page.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
      await expect.poll(async () => await page.evaluate(() => window.getSelection()?.toString())).toBe('REDUNDANT');

      await page.getByTestId('add-comment').click();
      await page.getByTestId('comment-suggest-toggle').click();
      // the second field says what it is, and the quote is struck through only once something replaces it
      await expect(page.getByTestId('comment-composer').getByLabel('Replace with')).toHaveValue('REDUNDANT');
      await expect(page.getByTestId('comment-quote')).not.toHaveClass(/composer__quote--replaced/);
      await expect(page.getByTestId('comment-submit'), 'an unchanged suggestion with no comment is nothing to send').toBeDisabled();
      // both fields start at two lines and grow with what is typed
      const suggestion = page.getByTestId('comment-suggestion');
      // the dialog grows to its size as it opens, and its fields with it
      await page.getByTestId('comment-composer').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {}));
      const h0 = (await suggestion.boundingBox())!.height;
      expect(Math.round(h0)).toBe(56);
      await expect(suggestion).toHaveCSS('resize', 'none');
      await suggestion.fill('one\ntwo\nthree\nfour');
      await expect.poll(async () => (await suggestion.boundingBox())!.height).toBeGreaterThan(h0);
      await expect(page.getByTestId('comment-quote')).toHaveClass(/composer__quote--replaced/);
      await page.getByTestId('comment-suggestion').fill('');
      await expect(page.getByTestId('comment-submit')).toContainText('Suggest deleting');
      await page.getByTestId('comment-submit').click();

      await expect(page.getByTestId('review-panel')).toContainText('(delete)', { timeout: 10_000 });
      await page.locator('[data-testid^="accept-"]').first().click();
      await expect(page.locator('.cm-content')).toContainText(' words stay.');
      await expect(page.locator('.cm-content')).not.toContainText('REDUNDANT');
    } finally {
      await cleanup(request, id);
    }
  });

  test('comment can be resolved and reopened', async ({ page, request }) => {
    const id = await createProject(request, 'Review Resolve');
    try {
      const c = await (await request.post(`/api/projects/${id}/comments`, {
        data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 5, quote: '\\docu' }, body: 'Check this' },
      })).json();
      await openProject(page, id);
      await page.getByTestId('tab-review').click();
      await expect(page.getByTestId(`comment-${c.id}`)).toContainText('Check this');
      await page.getByTestId(`resolve-${c.id}`).click();
      // resolved comments move under the "Resolved" divider
      await expect(page.getByTestId('review-panel')).toContainText('Resolved (1)', { timeout: 10_000 });
      // an edit right beside the text leaves it in place: the thread does not say it was changed
      const jump = page.getByTestId(`comment-${c.id}`).locator('.review__anchor');
      await expect(jump).toHaveAttribute('title', 'Jump to the commented text');
      const text = await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: text.replace('\\docu', '\\docu note ') } });
      await expect(page.locator('.cm-content')).toContainText('\\docu note ');
      await page.waitForTimeout(1000); // the editor places comments once the typing rests
      await expect(jump).toHaveAttribute('title', 'Jump to the commented text');
      await page.reload();
      await page.getByTestId('tab-review').click();
      await expect(jump).toHaveAttribute('title', 'Jump to the commented text', { timeout: 10_000 });
    } finally {
      await cleanup(request, id);
    }
  });
});

test('a half-written reply outlives a change of branch, and its thread being deleted', async ({ browser, page, request }) => {
  const id = await createProject(request, 'Kept Reply');
  const other = await browser.newContext();
  try {
    expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'draft' } })).ok()).toBeTruthy();
    const c = await (await request.post(`/api/projects/${id}/comments`, {
      data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 5, quote: '\\docu' }, body: 'Check this', author: 'Bea' },
    })).json();
    await openProject(page, id);
    await page.getByTestId('tab-review').click();
    const box = page.getByTestId(`reply-${c.id}`);
    const left = page.getByTestId(`reply-left-${c.id}`);
    const toBranch = async (name: string) => {
      await page.getByTestId('branch-menu').click();
      await page.getByTestId(`branch-${name}`).click();
      await expect(page.getByTestId('branch-menu')).toContainText(name);
    };
    await box.fill('Half a thought');
    await expect(left).toHaveCount(0);
    await toBranch('draft');
    await expect(left).toContainText('Your reply to Bea is not sent. Go back to main to finish it:');
    await expect(left).toContainText('Half a thought');
    await expect(box).toHaveCount(0);
    // and a reload
    await page.reload();
    if (!await page.getByTestId('review-panel').isVisible()) await page.getByTestId('tab-review').click();
    await toBranch('draft');
    await expect(left).toContainText('Half a thought');
    await toBranch('main');
    await expect(box).toHaveValue('Half a thought');
    await expect(left).toHaveCount(0);

    // sent from here, and the branch changed while it is on its way: it is not kept as unsent, what followed it is
    let go = () => {};
    const held = new Promise<void>((r) => { go = r; });
    await page.route('**/reply', async (route) => { await held; await route.continue(); });
    await box.press('End');
    await box.press('Enter');
    await box.pressSequentially(' and more');
    await toBranch('draft');
    await expect(page.getByTestId('review-empty')).toBeVisible();
    await expect(left).toHaveCount(0);
    go();
    await expect(left).toContainText('and more');
    await expect(left).not.toContainText('Half a thought');
    await toBranch('main');
    await expect(box).toHaveValue('and more');
    await expect(page.getByTestId(`comment-${c.id}`).locator('.review__reply')).toContainText(['Half a thought']);

    // ---- a co-author deletes the thread ----
    const bea = await other.newPage();
    await openProject(bea, id);
    await bea.getByTestId('tab-review').click();
    await bea.getByTestId(`thread-more-${c.id}`).click();
    await bea.getByTestId(`delete-${c.id}`).click();
    await bea.getByTestId('dialog-confirm').click();
    await expect(left).toContainText('The thread by Bea was deleted. Your reply was not sent:');
    await expect(left).toContainText('and more');
    await page.getByTestId(`reply-left-discard-${c.id}`).click();
    await expect(left).toHaveCount(0);
    await expect(page.getByTestId('review-panel')).toBeFocused();
  } finally {
    await other.close();
    await cleanup(request, id);
  }
});

test('a reload while a reply is on its way neither sends it twice nor loses it', async ({ page, request }) => {
  const id = await createProject(request, 'Reply Reload');
  try {
    const c = await (await request.post(`/api/projects/${id}/comments`, {
      data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 5, quote: '\\docu' }, body: 'Check this', author: 'Bea' },
    })).json();
    const replies = async () => (await (await request.get(`/api/projects/${id}/comments?branch=main`)).json())[0].replies.map((r: { body: string }) => r.body);
    await openProject(page, id);
    await page.getByTestId('tab-review').click();
    const box = page.getByTestId(`reply-${c.id}`), card = page.getByTestId(`comment-${c.id}`);
    const reload = async () => {
      await page.reload();
      await expect(page.locator('.cm-content')).toContainText('documentclass', { timeout: 15_000 });
      if (!await page.getByTestId('review-panel').isVisible()) await page.getByTestId('tab-review').click();
      await expect(card).toBeVisible();
    };

    // it arrives, the answer does not
    await page.route('**/reply', async (route) => { await route.fetch(); await new Promise(() => {}); });
    await box.fill('Done.');
    await box.press('Enter');
    await expect.poll(replies).toEqual(['Done.']);
    await reload();
    await expect(card.locator('.review__reply')).toContainText(['Done.']);
    await expect(box).toHaveValue('');
    expect(await replies()).toEqual(['Done.']);

    // the same words again, and this time it never arrives
    await page.unroute('**/reply');
    let asked = 0;
    await page.route('**/reply', async () => { asked++; await new Promise(() => {}); });
    await box.fill('Done.');
    await box.press('Enter');
    await expect.poll(() => asked).toBe(1);
    await reload();
    await expect(box).toHaveValue('Done.');
    await page.waitForTimeout(500);
    await expect(box).toHaveValue('Done.');
    expect(await replies()).toEqual(['Done.']);
  } finally { await cleanup(request, id); }
});

test('what was typed around a reply on its way is kept without it, and a deleted branch is named', async ({ page, request }) => {
  const id = await createProject(request, 'Reply Rest');
  try {
    expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'draft' } })).ok()).toBeTruthy();
    const thread = async (branch: string) => (await (await request.post(`/api/projects/${id}/comments`, {
      data: { branch, file: 'main.tex', anchor: { from: 0, to: 5, quote: '\\docu' }, body: 'Check this', author: 'Bea' },
    })).json()).id as string;
    const c = await thread('draft');
    const [first, second] = [await thread('main'), await thread('main')];
    await openProject(page, id);
    await page.getByTestId('tab-review').click();
    const toBranch = async (name: string) => {
      await page.getByTestId('branch-menu').click();
      await page.getByTestId(`branch-${name}`).click();
      await expect(page.getByTestId('branch-menu')).toContainText(name);
    };
    await toBranch('draft');
    const box = page.getByTestId(`reply-${c}`);
    const go: Array<() => void> = [];
    await page.route('**/reply', async (route) => { await new Promise<void>((r) => { go.push(r); }); await route.continue(); });
    const sending = async (text: string) => {
      await box.fill(text);
      await box.press('Enter');
      await expect.poll(() => go.length).toBe(1);
    };
    await sending('the sent part');
    await box.fill('Also this: the sent part');
    go.pop()!();
    await expect(box).toHaveValue('Also this:');
    await sending('the second one');
    await box.fill('the other one');
    go.pop()!();
    await expect(page.getByTestId(`reply-sent-${c}`)).toContainText('Your reply was sent.');
    await expect(box).toHaveValue('the other one');
    await box.fill('Half a thought');
    await expect(page.getByTestId(`reply-sent-${c}`)).toHaveCount(0);

    // ---- its branch is deleted by someone else ----
    await toBranch('main');
    const left = page.getByTestId(`reply-left-${c}`);
    await expect(left).toContainText('Your reply to Bea is not sent. Go back to draft to finish it:');
    expect((await request.delete(`/api/projects/${id}/branches?name=draft`)).ok()).toBeTruthy();
    await page.getByTestId('tab-files').click();
    await page.getByTestId('tab-review').click();
    await expect(left).toContainText('The branch draft was deleted. Your reply to Bea was not sent:');
    await expect(left).toContainText('Half a thought');

    // ---- Discard from the keyboard: on to the next card ----
    const discard = page.getByTestId(`reply-left-discard-${c}`);
    await discard.focus();
    await page.keyboard.press('Enter');
    await expect(left).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.closest('[data-comment-card]')?.getAttribute('data-comment-card'))).toMatch(new RegExp(`^(${first}|${second})$`));
  } finally { await cleanup(request, id); }
});

test.describe('real-time review', () => {
  test('a comment added in one browser appears live in another', async ({ browser, request }) => {
    const id = await createProject(request, 'Live Review');
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'Shared review document here.\n' } });
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();
      await a.goto(`/p/${id}`); await b.goto(`/p/${id}`);
      for (const p of [a, b]) {
        await expect(p.locator('.cm-content')).toContainText('Shared', { timeout: 10_000 });
      }
      await b.getByTestId('tab-review').click();
      await expect(b.getByTestId('review-panel')).toBeVisible();

      // A selects the word "Shared" and adds a comment through the composer
      const line = await a.locator('.cm-line').first().boundingBox();
      await a.mouse.dblclick(line!.x + 20, line!.y + line!.height / 2);
      await a.getByTestId('add-comment').click();
      await a.getByTestId('comment-body').fill('LIVE-COMMENT-XYZ');
      await a.getByTestId('comment-submit').click();
      await expect(a.getByTestId('review-panel')).toContainText('LIVE-COMMENT-XYZ', { timeout: 10_000 });

      // B, without reloading, receives the signal and re-fetches → sees the comment live
      await expect(b.getByTestId('review-panel')).toContainText('LIVE-COMMENT-XYZ', { timeout: 10_000 });
    } finally {
      await ctxA.close(); await ctxB.close();
      await cleanup(request, id);
    }
  });
});

test.describe('comment re-anchoring (QA regression)', () => {
  test('a comment highlight tracks its text after edits shift its offset', async ({ page, request }) => {
    const id = await createProject(request, 'Reanchor');
    try {
      // seed a file and anchor a comment on ANCHOR_ME at offset 0 via the API
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'ANCHOR_ME here.\nmore lines\n' } });
      const c = await request.post(`/api/projects/${id}/comments`, {
        data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 9, quote: 'ANCHOR_ME' }, body: 'anchor test', author: 'QA' },
      });
      expect(c.ok()).toBeTruthy();
      // now shift ANCHOR_ME down by prepending text — the stored offset (0) is stale
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'PREPENDED LINE ONE\nPREPENDED LINE TWO\n' + 'ANCHOR_ME here.\nmore lines\n' } });
      // open fresh: the client must re-anchor the comment to ANCHOR_ME by its quote,
      // not leave the highlight on the (now different) text at offset 0
      await openProject(page, id);
      await expect(page.locator('.cm-comment-range')).toContainText('ANCHOR_ME', { timeout: 10_000 });
      await expect(page.locator('.cm-comment-range')).not.toContainText('PREPENDED');
    } finally {
      await cleanup(request, id);
    }
  });

  test('clicking a thread in Review opens its file and selects its text, after edits moved it', async ({ page, request }) => {
    const id = await createProject(request, 'Review Jump');
    try {
      const body = 'line one\nline two\nJUMP_HERE and more\n';
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'other.tex', content: body } });
      const from = body.indexOf('JUMP_HERE');
      const c = await (await request.post(`/api/projects/${id}/comments`, {
        data: { branch: 'main', file: 'other.tex', anchor: { from, to: from + 9, quote: 'JUMP_HERE' }, body: 'jump test' },
      })).json();
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'other.tex', content: `inserted above\n${body}` } });

      await openProject(page, id);
      await expect(page.getByTestId('active-file')).toHaveText('main.tex');
      await page.getByTestId('tab-review').click();
      await page.getByTestId(`comment-${c.id}`).locator('.review__anchor').click();
      await expect(page.getByTestId('active-file')).toHaveText('other.tex');
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('JUMP_HERE');
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('comments that do not get lost', () => {
  test('a comment or reply the server refuses stays in its box for another try, and long comments save whole', async ({ page, request }) => {
    const id = await createProject(request, 'Review Keep');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'KEEPSAKE text to review.\n' } });
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('KEEPSAKE', { timeout: 10_000 });
      const line = await page.locator('.cm-line').first().boundingBox();
      await page.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('KEEPSAKE');

      // past 5,000 characters, and the first save fails
      const long = `LONG-START ${'careful review words '.repeat(400)}LONG-END`;
      let refuse = true;
      await page.route(`**/api/projects/${id}/comments`, (route) => (refuse && route.request().method() === 'POST'
        ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The server is busy' }) })
        : route.fallback()));
      await page.getByTestId('add-comment').click();
      await page.getByTestId('comment-body').fill(long);
      await page.getByTestId('comment-submit').click();
      await expect(page.locator('.toast', { hasText: 'Could not save the comment: The server is busy' })).toBeVisible();
      await expect(page.getByTestId('comment-composer'), 'the composer stays open').toBeVisible();
      await expect(page.getByTestId('comment-body')).toHaveValue(long);
      refuse = false;
      await page.getByTestId('comment-submit').click();
      await expect(page.getByTestId('comment-composer')).toHaveCount(0);
      await expect(page.getByTestId('review-panel')).toContainText('LONG-END', { timeout: 10_000 });
      const saved = (await (await request.get(`/api/projects/${id}/comments?branch=main`)).json())[0];
      expect(saved.body).toBe(long);

      // a reply: Enter sends it, a refusal keeps it, Reply sends it again
      let refuseReply = true;
      await page.route(`**/api/projects/${id}/comments/${saved.id}/reply`, (route) => (refuseReply
        ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The server is busy' }) })
        : route.fallback()));
      const reply = page.getByTestId(`reply-${saved.id}`);
      await reply.fill('A REPLY WORTH KEEPING');
      await reply.press('Enter');
      await expect(page.locator('.toast', { hasText: 'Could not save the reply: The server is busy' })).toBeVisible();
      await expect(reply).toHaveValue('A REPLY WORTH KEEPING');
      refuseReply = false;
      await page.getByTestId(`reply-send-${saved.id}`).click();
      await expect(page.getByTestId(`comment-${saved.id}`).locator('.review__reply')).toContainText('A REPLY WORTH KEEPING');
      await expect(reply).toHaveValue('');

      // resolving that fails says so
      await page.route(`**/api/projects/${id}/comments/${saved.id}/resolve`, (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'The server is busy' }) }));
      await page.getByTestId(`resolve-${saved.id}`).click();
      await expect(page.locator('.toast', { hasText: 'Could not resolve the comment: The server is busy' })).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('near the limit the composer counts, and past it waits instead of cutting the text', async ({ page, request }) => {
    const id = await createProject(request, 'Review Limit');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'LIMITED text.\n' } });
      await openProject(page, id);
      const line = await page.locator('.cm-line').first().boundingBox();
      await page.mouse.dblclick(line!.x + 25, line!.y + line!.height / 2);
      await page.getByTestId('add-comment').click();
      await page.getByTestId('comment-body').fill('x'.repeat(19_000));
      await expect(page.getByTestId('comment-count')).toHaveText('19,000 of 20,000 characters');
      await expect(page.getByTestId('comment-submit')).toBeEnabled();
      await page.getByTestId('comment-body').fill('x'.repeat(20_001));
      await expect(page.getByTestId('comment-count')).toHaveText('20,001 of 20,000 characters: shorten it to post it');
      await expect(page.getByTestId('comment-submit')).toBeDisabled();
      await expect(page.getByTestId('comment-body')).toHaveValue('x'.repeat(20_001));
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('commented text', () => {
  test('shows its comment on hover and at the caret, opens it in Review, and Review follows the document', async ({ page, request }) => {
    const id = await createProject(request, 'Review Read');
    try {
      const main = '\\documentclass{article}\n\\begin{document}\nFIRST-SPOT starts here.\n\\input{intro}\nLATER-SPOT ends it.\n\\end{document}\n';
      const intro = 'INTRO-SPOT in the included file.\n';
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: main } });
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'intro.tex', content: intro } });
      const add = async (file: string, text: string, quote: string, body: string) => (await (await request.post(`/api/projects/${id}/comments`, {
        data: { branch: 'main', file, anchor: { from: text.indexOf(quote), to: text.indexOf(quote) + quote.length, quote }, body, author: 'Grace' },
      })).json()).id as string;
      // started in the opposite order to the text
      const intoIntro = await add('intro.tex', intro, 'INTRO-SPOT', 'Check the included file.');
      const later = await add('main.tex', main, 'LATER-SPOT', 'Tighten the ending.');
      const first = await add('main.tex', main, 'FIRST-SPOT', 'Say what starts here.');

      await openProject(page, id);
      await page.getByTestId('tab-review').click();
      const cards = page.locator('[data-testid="review-panel"] [data-comment-card]');
      await expect(cards).toHaveCount(3);
      await expect.poll(() => cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-comment-card')))).toEqual([first, later, intoIntro]);

      // hover: the comment, without moving the caret
      await page.getByTestId('tab-files').click();
      await page.locator(`.cm-comment-range[data-comment-id="${later}"]`).hover();
      await expect(page.getByTestId('comment-hover')).toContainText('Tighten the ending.');
      await expect(page.getByTestId('comment-hover')).toContainText('Grace');
      await page.mouse.move(5, 5);
      await expect(page.getByTestId('comment-hover'), 'it goes with the pointer').toHaveCount(0);

      // a click puts the caret in it: the card stays while it is there
      await page.locator(`.cm-comment-range[data-comment-id="${first}"]`).click();
      await expect(page.getByTestId('comment-tip')).toContainText('Say what starts here.');
      await page.getByTestId('comment-tip').getByTestId('comment-tip-open').click();
      await expect(page.getByTestId('review-panel')).toBeVisible();
      await expect(page.getByTestId(`comment-${first}`)).toHaveClass(/review__item--active/);

      // typing in the text puts the card away; the text is the typed text, nothing more
      await page.keyboard.type('Z');
      await expect(page.getByTestId('comment-tip')).toHaveCount(0);
      await expect(page.locator('.cm-line', { hasText: 'starts here' })).toContainText('Z');
      // Escape puts it away too
      await page.locator(`.cm-comment-range[data-comment-id="${later}"]`).click();
      await expect(page.getByTestId('comment-tip')).toContainText('Tighten the ending.');
      await expect(page.getByTestId(`comment-${later}`)).toHaveClass(/review__item--active/);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('comment-tip')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a comment also scrolls the preview to its text, from the panel and from a link', async ({ page, request }) => {
    const id = await createProject(request, 'Review Jump PDF');
    try {
      const filler = Array.from({ length: 6 }, (_, i) => `Paragraph ${i} of the first page.\\par`).join('\n');
      const body = `\\documentclass{article}\n\\begin{document}\n${filler}\n\\newpage\nSecond page opener.\\par\nTARGETWORDS on page two.\n\\end{document}\n`;
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: body } });
      const from = body.indexOf('TARGETWORDS');
      const c = await (await request.post(`/api/projects/${id}/comments`, {
        data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + 11, quote: 'TARGETWORDS' }, body: 'page two' },
      })).json();

      const pane = page.getByTestId('pdf-pane');
      /** Where the second page's top sits in the pane, as a fraction of its height. */
      const pageTwoTop = () => pane.evaluate((el) => {
        const view = el.getBoundingClientRect();
        const second = el.querySelectorAll('canvas.pdf-page')[1]?.getBoundingClientRect();
        return second ? (second.top - view.top) / view.height : null;
      });
      // the text is at the top of page two: the jump puts it a third down the pane
      const onPageTwo = () => expect.poll(pageTwoTop, { timeout: 10_000 }).toBeLessThan(0.5);

      await openProject(page, id);
      await expectTypesetOk(page);
      await page.getByTestId('tab-review').click();
      expect(await pageTwoTop()).toBeGreaterThan(0.6);
      await page.getByTestId(`comment-${c.id}`).locator('.review__anchor').click();
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('TARGETWORDS');
      await expect(page.locator('.pdf-flash')).toBeVisible({ timeout: 10_000 });
      await onPageTwo();
      // the editor keeps the keyboard: the preview only scrolled
      await expect(page.locator('.cm-content')).toBeFocused();

      // the link from a mention mail: the pages arrive after the editor jumped
      await page.goto(`/p/${id}?comment=${c.id}`);
      await expect.poll(() => page.evaluate(() => window.getSelection()?.toString()), { timeout: 15_000 }).toBe('TARGETWORDS');
      await expectTypesetOk(page);
      await onPageTwo();
    } finally {
      await cleanup(request, id);
    }
  });
});

test('Accept with text in the reply box sends the reply first, and leaves the suggestion open when that fails', async ({ page, request }) => {
  const id = await createProject(request, 'Reply And Accept');
  try {
    const text = 'The wells in the north are deep.\n';
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: text } });
    const from = text.indexOf('north');
    const c = await (await request.post(`/api/projects/${id}/comments`, {
      data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + 5, quote: 'north' }, body: 'Other side', suggestion: 'east', author: 'Bea' },
    })).json();
    const stored = async () => (await (await request.get(`/api/projects/${id}/comments?branch=main`)).json())[0];
    await openProject(page, id);
    await page.getByTestId('tab-review').click();
    const box = page.getByTestId(`reply-${c.id}`), accept = page.getByTestId(`accept-${c.id}`);
    await expect(accept).toHaveText('Accept');
    await box.fill('Right, thank you.');
    await expect(accept).toHaveText('Reply and accept');

    await page.route('**/reply', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"The server is busy"}' }));
    await accept.click();
    await expect(page.locator('.toast', { hasText: 'Could not save the reply' })).toBeVisible();
    await expect(box).toHaveValue('Right, thank you.');
    expect((await stored()).resolved).toBeFalsy();
    await expect(page.locator('.cm-content')).toContainText('north');

    await page.unroute('**/reply');
    await accept.click();
    await expect(page.locator('.cm-content')).toContainText('The wells in the east are deep.');
    await expect(page.getByTestId('review-panel')).toContainText('Resolved (1)');
    await expect(box).toHaveCount(0);
    const now = await stored();
    expect([now.resolved, now.replies.map((r: { body: string }) => r.body)]).toEqual([true, ['Right, thank you.']]);
  } finally { await cleanup(request, id); }
});

test('Accept on the card in the text does not leave a begun reply behind', async ({ page, request }) => {
  const id = await createProject(request, 'Reply And Accept In Text');
  try {
    await page.addInitScript(() => localStorage.setItem('aldine.editorMode', 'visual'));
    const text = 'The wells in the north are deep.\n';
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: text } });
    const from = text.indexOf('north');
    const c = await (await request.post(`/api/projects/${id}/comments`, {
      data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + 5, quote: 'north' }, body: 'Other side', suggestion: 'east', author: 'Bea' },
    })).json();
    await openProject(page, id);
    await page.getByTestId('tab-review').click();
    await page.getByTestId(`reply-${c.id}`).fill('Not sent');
    await page.evaluate((cid) => window.dispatchEvent(new CustomEvent('aldine:suggestion', { detail: { id: cid, action: 'accept' } })), c.id);
    await expect(page.locator('.toast', { hasText: 'Send it or clear the box, then accept the suggestion.' })).toBeVisible();
    await expect(page.getByTestId(`reply-${c.id}`)).toHaveValue('Not sent');
    expect(await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toBe(text);
  } finally { await cleanup(request, id); }
});

test('Reopen shows the card where it is among the open ones', async ({ page, request }) => {
  const id = await createProject(request, 'Reopen Far Down');
  try {
    const text = Array.from({ length: 30 }, (_, i) => `Sentence number ${i + 10} of it.`).join('\n\n');
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: text } });
    const ids: string[] = [];
    for (let i = 0; i < 30; i++) {
      const quote = `number ${i + 10}`, from = text.indexOf(quote);
      ids.push((await (await request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + quote.length, quote }, body: `About ${quote}`, author: 'Bea' } })).json()).id);
    }
    await request.post(`/api/projects/${id}/comments/${ids[0]}/resolve`, { data: { resolved: true } });
    await openProject(page, id);
    await page.getByTestId('tab-review').click();
    await expect(page.getByTestId('review-panel')).toContainText('Resolved (1)');
    const card = page.getByTestId(`comment-${ids[0]}`);
    await page.getByTestId(`resolve-${ids[0]}`).click(); // the last card of the list
    await expect(page.getByTestId(`resolve-${ids[0]}`)).toHaveText('Resolve');
    await expect(card).toBeFocused();
    await expect(card).toBeInViewport({ ratio: 0.9 });
  } finally { await cleanup(request, id); }
});

test('a suggestion rewritten while the reply goes out is not accepted unread', async ({ page, request, baseURL }) => {
  const id = await createProject(request, 'Rewritten Suggestion');
  const assistant = new Client({ name: 'aldine-e2e', version: '0.0.0' });
  try {
    const text = 'The wells in the north are deep.\n';
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: text } });
    await assistant.connect(new StreamableHTTPClientTransport(new URL('/mcp', baseURL), { requestInit: { headers: { authorization: `Bearer ${process.env.ALDINE_MCP_TOKEN || 'aldine-e2e-mcp'}` } } }));
    const call = async (name: string, args: object) => {
      const res = await assistant.callTool({ name, arguments: { project: id, ...args } });
      expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
    };
    await call('add_comment', { path: 'main.tex', quote: 'in the north', body: 'Other side', suggestion: 'in the east' });
    const [c] = await (await request.get(`/api/projects/${id}/comments?branch=main`)).json();
    await openProject(page, id);
    await page.getByTestId('tab-review').click();
    await page.getByTestId(`reply-${c.id}`).fill('Fine.');
    // the assistant rewrites its suggestion while the reply is on its way
    await page.route('**/reply', async (route) => {
      await call('edit_comment', { comment_id: c.id, suggestion: 'in the far west' });
      await route.continue();
    });
    await page.getByTestId(`accept-${c.id}`).click();
    await expect(page.locator('.toast', { hasText: 'The suggestion was rewritten since you saw it' })).toBeVisible();
    await expect(page.getByTestId(`comment-${c.id}`)).toContainText('far west');
    await expect(page.getByTestId(`accept-${c.id}`)).toHaveText('Accept');
    expect(await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toBe(text);
    await page.getByTestId(`accept-${c.id}`).click();
    await expect(page.locator('.cm-content')).toContainText('The wells in the far west are deep.');
  } finally { await assistant.close(); await cleanup(request, id); }
});
