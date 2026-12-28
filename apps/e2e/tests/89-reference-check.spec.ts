import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, openPluginTab, openSidebarTab } from './helpers';

/**
 * Reference check (docs/REFERENCE_CHECK.md) against the mock indexes in
 * mock-refcheck.mjs: Crossref under /crossref, arXiv, OpenAlex, DBLP.
 */

const TEX = String.raw`\documentclass{article}
\usepackage{biblatex}
\addbibresource{refs.bib}
\begin{document}
\cite{fabricated2023} \parencite{wrongauthor2020} \textcite{datebib}
\autocite{oldarxiv} \cite{webpage,accented} \cite{missingkey}
\footcite{verifyme} \cite{busy429}
\printbibliography
\end{document}
`;

const BIB = String.raw`@article{fabricated2023,
  author = {Fake, Ann},
  title = {Quantum Gradient Folding in Large Language Models},
  journal = {Journal of Imaginary Results},
  year = {2023},
  doi = {10.5555/fake.404},
}

@article{wrongauthor2020,
  author = {Smith, John},
  title = {Robust Estimation of Real Things},
  journal = {Journal of Real Results},
  year = {2020},
  doi = {10.5555/real.200},
}

@article{datebib,
  author = {Okafor, Ngozi},
  title = {Dates in Bibliographies},
  journaltitle = {Journal of Dates},
  date = {2019-05},
  doi = {10.5555/date.2019},
}

@misc{oldarxiv,
  author = {Maldacena, Juan},
  title = {The Large {N} Limit of Superconformal Field Theories},
  year = {1999},
  eprint = {hep-th/9901001},
  archiveprefix = {arXiv},
}

@online{webpage,
  title = {Project home page},
  url = {https://example.org/project},
}

@article{accented,
  author = {M{\"u}ller, J{\"o}rg},
  title = {{\"U}ber die Struktur der Ger{\"a}uschmessung},
  journal = {Zeitschrift f{\"u}r Akustik},
  year = {2010},
}

@article{verifyme,
  author = {Quiet, Quentin},
  title = {A Paper Only Its Author Knows About},
  journal = {Small Local Bulletin},
  year = {2001},
}

@article{busy429,
  author = {Patel, Ravi},
  title = {A Paper Behind a Rate Limit},
  journal = {Patience Letters},
  year = {2018},
  doi = {10.5555/busy.429},
}

@article{neverused,
  author = {Nobody, N.},
  title = {Never Cited Anywhere},
  year = {2000},
}
`;

async function seed(request: any, id: string) {
  for (const [path, content] of [['main.tex', TEX], ['refs.bib', BIB], ['library-export.bib', '@article{other, title = {Not loaded}}\n']]) {
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
  }
  // committed as Ada, so the check can say who added each entry
  expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Bibliography', author: 'Ada Lovelace' } })).ok()).toBeTruthy();
}

test.describe('Reference check', () => {
  test('flags only the entries that match no real record, and offers the fixes', async ({ page, request }) => {
    test.setTimeout(120_000);
    const id = await createProject(request, 'Reference Check');
    try {
      await seed(request, id);
      await openProject(page, id);
      await openPluginTab(page, 'references');

      // consent before the first lookups in a project
      await page.getByTestId('refcheck-run').click();
      await expect(page.getByTestId('refcheck-consent-text')).toHaveText('This sends 7 titles and DOIs to Crossref, OpenAlex, DBLP and doi.org, and arXiv ids to arXiv. Run?');
      await page.getByTestId('refcheck-consent-run').click();
      await expect(page.getByTestId('refcheck-result')).toBeVisible({ timeout: 60_000 });

      // the fabricated entry: its DOI is registered nowhere
      await expect(page.getByTestId('refcheck-class-fabricated2023')).toHaveText('not found');
      await expect(page.getByTestId('refcheck-trail-fabricated2023')).toHaveText('Searched: Crossref by DOI: not registered → OpenAlex by DOI: not registered → doi.org by DOI: not registered');
      await expect(page.getByTestId('refcheck-added-by-fabricated2023')).toContainText('Added by Ada Lovelace');
      // the DOI is real, the first author is not
      await expect(page.getByTestId('refcheck-class-wrongauthor2020')).toHaveText('author mismatch');
      await expect(page.getByTestId('refcheck-match-link-wrongauthor2020')).toHaveText('Robust Estimation of Real Things');
      await expect(page.getByTestId('refcheck-match-link-wrongauthor2020')).toHaveAttribute('href', 'https://doi.org/10.5555/real.200');
      await expect(page.getByTestId('refcheck-flag-wrongauthor2020')).toContainText('Maria Garcia');
      // biblatex date read as the year
      await expect(page.getByTestId('refcheck-class-datebib')).toHaveText('year or venue differs');
      await expect(page.getByTestId('refcheck-flag-datebib')).toContainText('The year differs: 2019 in the entry, 2021 in the record.');
      // an old-style arXiv id, an accented title and an entry behind a 429 all match: not listed
      for (const key of ['oldarxiv', 'accented', 'busy429', 'webpage']) await expect(page.getByTestId(`refcheck-flag-${key}`)).toHaveCount(0);
      await expect(page.getByTestId('refcheck-flag-verifyme')).toBeVisible();
      // @online without an identifier is a count, not a flag
      await expect(page.getByTestId('refcheck-summary')).toContainText('8 cited entries checked');
      await expect(page.getByTestId('refcheck-summary')).toContainText('3 ok, 1 cannot be checked');
      await expect(page.getByTestId('refcheck-lookups-message')).toHaveCount(0);
      // local checks
      await expect(page.getByTestId('refcheck-missing')).toContainText('missingkey');
      await expect(page.getByTestId('refcheck-uncited')).toContainText('neverused');
      await expect(page.getByTestId('refcheck-not-loaded')).toContainText('library-export.bib');

      const bib = async () => (await request.get(`/api/projects/${id}/file?branch=main&path=refs.bib`)).text();
      expect(await bib()).toBe(BIB);

      // "Replace with the matched record" is a review suggestion; the .bib stays as it is
      await page.getByTestId('refcheck-replace-wrongauthor2020').click();
      await expect(page.locator('.toast', { hasText: 'Suggested the matched record for wrongauthor2020' })).toBeVisible();
      const threads = await (await request.get(`/api/projects/${id}/comments?branch=main`)).json();
      expect(threads).toHaveLength(1);
      expect(threads[0].file).toBe('refs.bib');
      expect(threads[0].anchor.quote.startsWith('@article{wrongauthor2020,')).toBe(true);
      expect(threads[0].suggestion).toContain('{Garcia, Maria and Chen, Li}');
      expect(await bib()).toBe(BIB);

      // "Verified by hand" writes references.verified, committed as the person, and the flag goes
      await page.getByTestId('refcheck-verify-verifyme').click();
      await expect(page.getByTestId('refcheck-flag-verifyme')).toHaveCount(0);
      await expect(page.getByTestId('refcheck-summary')).toContainText('1 verified by hand');
      const marks = await (await request.get(`/api/projects/${id}/file?branch=main&path=references.verified`)).text();
      expect(marks).toMatch(/^verifyme\t[0-9a-f]{16}\t/m);
      expect(await bib()).toBe(BIB);
      const log = await (await request.get(`/api/projects/${id}/log?branch=main`)).json();
      expect(log[0].message).toBe('Mark verifyme as verified by hand');

      // the consent is the project's: a second run from the palette asks nothing
      await page.reload();
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await page.getByTestId('palette-open').click();
      await page.keyboard.type('Check references');
      // plugins load after the editor: Enter only once their command is the one chosen
      await expect(page.getByTestId('palette-item-plugin-check-references')).toHaveAttribute('data-sel', 'true');
      // the lookups are cached by now, so the run can finish before "Checking…" is ever drawn: wait for the run itself
      const started = page.waitForResponse((r) => r.request().method() === 'POST' && /\/references\/check$/.test(new URL(r.url()).pathname));
      await page.keyboard.press('Enter');
      expect((await started).status()).toBe(202);
      await expect(page.getByTestId('refcheck-consent')).toHaveCount(0);
      await expect(page.getByTestId('refcheck-class-fabricated2023')).toHaveText('not found', { timeout: 60_000 });
      await expect(page.getByTestId('refcheck-flag-verifyme')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('"Don\'t check this project" keeps lookups off and still runs the local checks', async ({ page, request }) => {
    const id = await createProject(request, 'Reference Check Off');
    try {
      await seed(request, id);
      await openProject(page, id);
      await openPluginTab(page, 'references');
      await page.getByTestId('refcheck-run').click();
      await page.getByTestId('refcheck-consent-off').click();
      await expect(page.getByTestId('refcheck-project-off')).toBeVisible();
      await page.getByTestId('refcheck-run').click();
      await expect(page.getByTestId('refcheck-consent')).toHaveCount(0);
      await expect(page.getByTestId('refcheck-lookups-message')).toHaveText('Lookups are off for this project, so only the local checks ran.', { timeout: 30_000 });
      await expect(page.getByTestId('refcheck-missing')).toContainText('missingkey');
      await expect(page.getByTestId('refcheck-no-flags')).toBeVisible();
      // an assistant reads the stored result through the API and starts nothing
      const view = await (await request.get(`/api/projects/${id}/references/check?branch=main`)).json();
      expect(view.project).toEqual({ consented: false, off: true });
      expect(view.result.lookups.state).toBe('project-off');
    } finally {
      await cleanup(request, id);
    }
  });

  test('a check that could not be read says so until the panel, shown again, reads it', async ({ page, request }) => {
    const id = await createProject(request, 'Reference Check Unread');
    try {
      await page.route('**/references/check?*', (route) => route.fulfill({ status: 503, json: { error: 'The server is not ready' } }));
      await openProject(page, id);
      await openPluginTab(page, 'references');
      await expect(page.getByTestId('refcheck-error')).toHaveText('Could not read the reference check: The server is not ready');
      await page.unroute('**/references/check?*');
      await openSidebarTab(page, 'files');
      await openPluginTab(page, 'references');
      await expect(page.getByTestId('refcheck-error')).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test('a running check whose progress cannot be read for a moment still shows its result', async ({ page, request }) => {
    const id = await createProject(request, 'Reference Check Gap');
    try {
      await seed(request, id);
      expect((await request.post(`/api/projects/${id}/references/check/consent`, { data: { consent: true } })).ok()).toBeTruthy();
      await openProject(page, id);
      await openPluginTab(page, 'references');
      await expect(page.getByTestId('refcheck-start')).toBeVisible();
      // not ready, then too many requests with a time to wait: asked again after both, and not before the time is up
      const asked: number[] = [];
      await page.route(/\/references\/check\?/, (route) => {
        asked.push(Date.now());
        if (asked.length === 1) return route.fulfill({ status: 503, json: { error: 'The server is not ready' } });
        if (asked.length === 2) return route.fulfill({ status: 429, headers: { 'retry-after': '5' }, json: { error: 'Too many requests' } });
        return route.continue();
      });
      await page.getByTestId('refcheck-start').click();
      await expect(page.getByTestId('refcheck-error')).toHaveText('Could not read the reference check: The server is not ready');
      await expect(page.getByTestId('refcheck-error')).toHaveText('Could not read the reference check: Too many requests');
      await expect(page.getByTestId('refcheck-result')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('refcheck-error')).toHaveCount(0);
      expect(asked[2] - asked[1]).toBeGreaterThanOrEqual(4900);
    } finally {
      await cleanup(request, id);
    }
  });

  test('the palette starts a check while the panel is still reading the last one', async ({ page, request }) => {
    const id = await createProject(request, 'Reference Check Race');
    try {
      await seed(request, id);
      expect((await request.post(`/api/projects/${id}/references/check/consent`, { data: { consent: true } })).ok()).toBeTruthy();
      // every read answers late, so Enter lands before the panel knows the project,
      // and showing the panel starts a second read that replaces the first
      await page.route(/\/references\/check\?/, async (route) => {
        if (route.request().method() === 'GET') await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      await openProject(page, id);
      await page.getByTestId('palette-open').click();
      await page.keyboard.type('Check references');
      await expect(page.getByTestId('palette-item-plugin-check-references')).toHaveAttribute('data-sel', 'true');
      const started = page.waitForResponse((r) => r.request().method() === 'POST' && /\/references\/check$/.test(new URL(r.url()).pathname), { timeout: 15_000 });
      await page.keyboard.press('Enter');
      expect((await started).status()).toBe(202);
      await expect(page.getByTestId('refcheck-result')).toBeVisible({ timeout: 60_000 });
    } finally {
      await cleanup(request, id);
    }
  });
});
