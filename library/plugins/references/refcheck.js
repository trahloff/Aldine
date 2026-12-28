/**
 * "Check references" in the References panel (docs/REFERENCE_CHECK.md): the
 * consent line before a project's first lookups, the run, and the flagged
 * entries with what was found, how, and who added them.
 */

const CLASS_TONE = {
  'not found': 'var(--error)',
  'title mismatch': 'var(--error)',
  'author mismatch': 'var(--error)',
  retracted: 'var(--error)',
  'year or venue differs': 'var(--warn-text)',
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const listNames = (names) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** `h` is the panel's element helper. Returns the section's element and `start`, which the palette command calls. */
export function createReferenceCheck(aldine, h) {
  const base = () => `/api/projects/${aldine.project.id}/references/check`;
  const branch = () => aldine.project.branch;
  let view = null;
  let phase = 'idle'; // idle | consent | starting | running
  let error = '';
  // why the last read failed; the next one that gets through ends it
  let unread = '';
  let pollTimer = null;
  let loadSeq = 0;
  // the newest read: one that a later read replaced leaves `view` as it was
  let loading = Promise.resolve();
  // bumped when a check is found started: a read sent before that cannot know of it
  let runs = 0;
  // who is looking: a guest sees no section, someone who cannot edit sees no actions
  let access = { guest: false, canEdit: true };
  let accessRead = false;

  const root = h('div', { class: 'panel__stack panel__stack--tight', dataset: { testid: 'refcheck' } });
  // The panel's head holds it: a 24px glyph, its name in the tooltip.
  const svg = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h7M2.5 8h5M2.5 12h4"/><path d="m9.5 11 1.75 1.75L14 9.5"/></svg>';
  const runButton = h('button', {
    class: 'btn btn--ghost btn--small btn--icon',
    dataset: { testid: 'refcheck-run', tip: 'Check references: compare the cited entries with Crossref, OpenAlex, DBLP and arXiv' },
    'aria-label': 'Check references',
    // aria-disabled, not disabled: a button that takes the focus keeps it while a check runs
    onclick: () => { if (runButton.getAttribute('aria-disabled') !== 'true') start(); },
  });
  /** Set by a button that the next draw removes: the keyboard moves on instead of falling to the page. */
  let refocus = false;
  runButton.innerHTML = svg;

  const post = async (url, body) => {
    const res = await aldine.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  };

  async function readAccess() {
    if (accessRead) return;
    try {
      const res = await aldine.fetch(`/api/projects/${aldine.project.id}`);
      if (res.ok) {
        const p = await res.json();
        access = { guest: !!p.guest, canEdit: p.canEdit !== false };
      }
    } catch { /* keep the defaults: the server refuses what is not allowed */ }
    accessRead = true;
  }

  function load() {
    loading = read();
    return loading;
  }

  async function settled() {
    let p;
    do { p = loading; await p; } while (p !== loading);
  }

  async function read() {
    const seq = ++loadSeq;
    const runsWhenSent = runs;
    await readAccess();
    if (access.guest) { view = null; draw(); return; }
    let refused = false;
    let wait = 0; // seconds the server asks for
    try {
      const res = await aldine.fetch(`${base()}?branch=${encodeURIComponent(branch())}`);
      // too many requests or a slow one pass by themselves
      refused = res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408;
      wait = Number(res.headers.get('retry-after')) || 0;
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const next = await res.json();
      if (seq !== loadSeq) return;
      view = next;
      unread = '';
      if (view.running) { phase = 'running'; schedulePoll(); }
      else if (phase === 'running' && runsWhenSent !== runs) schedulePoll();
      else if (phase === 'running') phase = 'idle';
    } catch (err) {
      if (seq !== loadSeq) return;
      unread = `Could not read the reference check: ${err.message}`;
      // the check goes on without this answer: ask again, unless the server will not have it
      if (phase === 'running' && !refused) schedulePoll(wait);
    }
    draw();
  }

  function schedulePoll(wait = 0) {
    if (pollTimer) return;
    pollTimer = setTimeout(() => { pollTimer = null; load(); }, Math.min(Math.max(2, wait), 300) * 1000);
  }

  /** "Check references": the consent line first when this project's lookups have none yet. */
  async function start() {
    error = '';
    // the panel shown again starts a newer read, which would leave this one's answer unused
    if (!view) { load(); await settled(); }
    if (!view || !access.canEdit || phase === 'running' || phase === 'starting') return;
    const lookups = view.enabled && !view.project.off;
    if (lookups && !view.project.consented && view.pending > 0) { phase = 'consent'; draw(); return; }
    await run();
  }

  async function run() {
    phase = 'starting'; draw();
    const r = await post(base(), { branch: branch() });
    if (r.ok) { runs++; phase = 'running'; schedulePoll(); draw(); return; }
    if (r.data?.code === 'consent') { phase = 'consent'; draw(); return; }
    if (r.data?.code === 'running') { runs++; phase = 'running'; schedulePoll(); draw(); return; }
    phase = 'idle';
    error = r.data?.error || `The check could not start (HTTP ${r.status})`;
    draw();
  }

  async function consent(allow) {
    const r = await post(`${base()}/consent`, allow ? { consent: true } : { off: true });
    if (!r.ok) { error = r.data?.error || `HTTP ${r.status}`; phase = 'idle'; draw(); return; }
    view = { ...view, project: { consented: r.data.consented, off: r.data.off } };
    if (allow) await run();
    else { phase = 'idle'; aldine.toast('Lookups are off for this project; the check runs only the local checks.', 'info'); draw(); }
  }

  async function allowLookups() {
    const r = await post(`${base()}/consent`, { off: false });
    if (!r.ok) { aldine.toast(r.data?.error || `HTTP ${r.status}`, 'error'); return; }
    view = { ...view, project: { consented: r.data.consented, off: r.data.off } };
    draw();
  }

  async function replace(flag) {
    const r = await post(`${base()}/suggest`, { branch: branch(), key: flag.key });
    if (!r.ok) { aldine.toast(`Could not add the suggestion: ${r.data?.error || `HTTP ${r.status}`}`, 'error'); return; }
    aldine.toast(`Suggested the matched record for ${flag.key} in ${flag.file}. Accept it in the review comments to change the .bib.`, 'ok');
  }

  async function verify(flag) {
    const r = await post(`${base()}/verify`, { branch: branch(), key: flag.key });
    if (!r.ok) { aldine.toast(`Could not mark ${flag.key}: ${r.data?.error || `HTTP ${r.status}`}`, 'error'); return; }
    aldine.toast(`Marked ${flag.key} as verified by hand in references.verified.`, 'ok');
    await aldine.project.refreshFiles?.();
    await load();
  }

  const trailText = (trail) => trail.map((t) => `${t.service} by ${t.by}: ${t.outcome}`).join(' → ');
  const webLink = (url) => (/^https?:\/\//i.test(url || '') ? url : null);

  function flagRow(f) {
    const tone = CLASS_TONE[f.cls] || 'var(--text-2)';
    const m = f.match;
    return h('div', { class: 'panel__card', dataset: { testid: `refcheck-flag-${f.key}` } },
      h('div', { class: 'panel__card-head' },
        h('span', { class: 'panel__card-title' }, f.key),
        h('span', { class: 'panel__card-tag', dataset: { testid: `refcheck-class-${f.key}` }, style: { color: tone } }, f.cls),
      ),
      h('p', { class: 'panel__note' }, [f.entry.title || '(no title)', f.entry.author, f.entry.year].filter(Boolean).join(' · ')),
      ...f.reasons.map((r) => h('p', { class: 'panel__text' }, r)),
      m ? h('p', { class: 'panel__text', dataset: { testid: `refcheck-match-${f.key}` } },
        'Found on ', m.source, ': ',
        webLink(m.url)
          ? h('a', { href: webLink(m.url), target: '_blank', rel: 'noopener noreferrer', dataset: { testid: `refcheck-match-link-${f.key}` } }, m.title || m.url)
          : h('span', { dataset: { testid: `refcheck-match-link-${f.key}` } }, m.title),
        [m.authors, m.year, m.venue].filter(Boolean).length ? ` · ${[m.authors, m.year, m.venue].filter(Boolean).join(' · ')}` : '') : null,
      f.trail.length ? h('p', { class: 'panel__note', dataset: { testid: `refcheck-trail-${f.key}` } }, `Searched: ${trailText(f.trail)}`) : null,
      h('p', { class: 'panel__note', dataset: { testid: `refcheck-added-by-${f.key}` } }, f.addedBy ? `Added by ${f.addedBy}` : f.addedBy === '' ? 'Added in a commit that names nobody' : 'Not committed yet', ` · ${f.file}, line ${f.line}`),
      f.changed ? h('p', { class: 'panel__note panel__note--warn', dataset: { testid: `refcheck-changed-${f.key}` } }, 'The entry changed since this check; run it again.') : null,
      f.replacementNote ? h('p', { class: 'panel__note', dataset: { testid: `refcheck-replacement-note-${f.key}` } }, f.replacementNote) : null,
      !access.canEdit ? null : h('div', { class: 'panel__actions-row' },
        f.replacement && !f.changed ? h('button', { class: 'btn btn--small', dataset: { testid: `refcheck-replace-${f.key}`, tip: 'Add a review suggestion that replaces the entry; the .bib changes only when it is accepted' }, onclick: () => replace(f) }, 'Replace with the matched record') : null,
        h('button', { class: 'btn btn--small btn--text', dataset: { testid: `refcheck-verify-${f.key}`, tip: 'Record in references.verified that you checked this entry yourself' }, onclick: () => verify(f) }, 'Verified by hand'),
      ),
    );
  }

  function section(testid, title, items) {
    if (!items.length) return null;
    return h('div', { class: 'panel__stack panel__stack--tight', dataset: { testid } },
      h('p', { class: 'label-group panel__label' }, title),
      ...items.map((t) => h('p', { class: 'panel__note' }, t)));
  }

  function resultBlock(r) {
    const c = r.counts;
    const when = new Date(r.finishedAt).toLocaleString();
    const parts = [`${c.ok} ok`, `${c.cannotCheck} cannot be checked`];
    if (c.notChecked) parts.push(`${c.notChecked} not checked`);
    if (r.verified.length) parts.push(`${r.verified.length} verified by hand`);
    parts.push(plural(r.flags.length, 'flagged', 'flagged'));
    return h('div', { class: 'panel__stack', dataset: { testid: 'refcheck-result' } },
      h('p', { class: 'panel__note', dataset: { testid: 'refcheck-summary' } }, `${plural(c.checked, 'cited entry', 'cited entries')} checked ${when}: ${parts.join(', ')}.`),
      r.lookups.message ? h('p', { class: `panel__note${r.lookups.state === 'failed' || r.lookups.state === 'partial' ? ' panel__note--warn' : ''}`, dataset: { testid: 'refcheck-lookups-message' } }, r.lookups.message) : null,
      section('refcheck-parse-errors', 'Cannot read', r.parseErrors.map((e) => `${e.file}, line ${e.line}: ${e.message}`)),
      section('refcheck-missing', 'Cited but not in the bibliography', r.missingKeys.map((m) => `${m.key} (${m.file}, line ${m.line})`)),
      ...(r.flags.length
        ? [h('div', { class: 'panel__stack panel__stack--tight', dataset: { testid: 'refcheck-flags' } }, ...r.flags.map(flagRow))]
        : [h('p', { class: 'panel__note', dataset: { testid: 'refcheck-no-flags' } }, 'No entry is flagged.')]),
      section('refcheck-duplicates', 'Duplicates', r.duplicates.map((d) => `${listNames(d.keys)}: ${d.reason}`)),
      r.uncited ? section('refcheck-uncited', 'Never cited', [r.uncited.map((u) => u.key).join(', ')].filter(Boolean)) : null,
      section('refcheck-not-loaded', 'Not loaded, not checked', [...r.files.notLoaded, ...r.files.missing.map((f) => `${f} (named, but missing)`)]),
    );
  }

  function draw() {
    root.style.display = access.guest ? 'none' : 'flex';
    runButton.style.display = access.canEdit && !access.guest ? '' : 'none';
    if (access.guest) { root.replaceChildren(); return; }
    const kids = [];
    const running = phase === 'running' || phase === 'starting';
    if (running || phase === 'consent') runButton.setAttribute('aria-disabled', 'true'); else runButton.removeAttribute('aria-disabled');
    runButton.setAttribute('aria-label', running ? 'Checking references…' : 'Check references');
    if (running) runButton.setAttribute('aria-busy', 'true'); else runButton.removeAttribute('aria-busy');
    // until a first result exists, the action is named in the body too
    if (access.canEdit && !view?.result && !running && phase !== 'consent') {
      kids.push(h('button', { class: 'btn', dataset: { testid: 'refcheck-start' }, onclick: () => { refocus = true; start().finally(() => { refocus = false; }); } }, 'Check references'));
      kids.push(h('p', { class: 'panel__note' }, 'Compares the cited entries with Crossref, OpenAlex, DBLP and arXiv.'));
    }
    if (phase === 'consent' && view) {
      kids.push(h('div', { class: 'panel__card', dataset: { testid: 'refcheck-consent' } },
        h('p', { class: 'panel__text', dataset: { testid: 'refcheck-consent-text' } },
          `This sends ${plural(view.pending, 'title or DOI', 'titles and DOIs')} to Crossref, OpenAlex, DBLP and doi.org, and arXiv ids to arXiv. Run?`),
        h('div', { class: 'panel__actions-row' },
          h('button', { class: 'btn btn--tinted btn--small', dataset: { testid: 'refcheck-consent-run' }, onclick: () => { refocus = true; consent(true).finally(() => { refocus = false; }); } }, 'Run check'),
          h('button', { class: 'btn btn--small', dataset: { testid: 'refcheck-consent-off' }, onclick: () => { refocus = true; consent(false).finally(() => { refocus = false; }); } }, 'Don’t check this project'),
          h('button', { class: 'btn btn--small btn--ghost', dataset: { testid: 'refcheck-consent-cancel' }, onclick: () => { refocus = true; phase = 'idle'; draw(); } }, 'Cancel'),
        )));
    }
    if (view && !view.enabled) kids.push(h('p', { class: 'panel__note', dataset: { testid: 'refcheck-instance-off' } }, 'Lookups are switched off on this server; the check runs only the local checks.'));
    else if (view?.project.off) {
      kids.push(h('p', { class: 'panel__note', dataset: { testid: 'refcheck-project-off' } }, 'Lookups are off for this project; the check runs only the local checks. ',
        access.canEdit ? h('button', { class: 'link-button', dataset: { testid: 'refcheck-allow' }, onclick: allowLookups }, 'Allow lookups') : null));
    }
    if (running && view?.running) kids.push(h('p', { class: 'panel__note', dataset: { testid: 'refcheck-progress' } }, `Checking ${view.running.done} of ${view.running.total}…`));
    for (const why of [error, unread]) if (why) kids.push(h('p', { class: 'panel__note panel__note--error', dataset: { testid: 'refcheck-error' } }, why));
    if (view?.result && !running) kids.push(resultBlock(view.result));
    root.replaceChildren(...kids);
    if (refocus) {
      refocus = false;
      const next = root.querySelector('[data-testid="refcheck-consent-run"]') || root.querySelector('[data-testid="refcheck-start"]');
      (next || runButton).focus();
    }
    // an empty section takes no room in the panel's stack
    root.style.display = kids.length ? 'flex' : 'none';
  }

  draw();
  return { element: root, runButton, start, reload: load };
}
