/**
 * "Check references" in the Cite panel (docs/REFERENCE_CHECK.md): the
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
  let pollTimer = null;
  let loadSeq = 0;
  // who is looking: a guest sees no section, someone who cannot edit sees no actions
  let access = { guest: false, canEdit: true };
  let accessRead = false;

  const muted = { color: 'var(--text-2)', fontSize: '12px', margin: 0 };
  const small = { color: 'var(--text-2)', fontSize: '11px', margin: 0 };
  const root = h('div', { dataset: { testid: 'refcheck' }, style: { display: 'flex', flexDirection: 'column', gap: '8px' } });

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

  async function load() {
    const seq = ++loadSeq;
    await readAccess();
    if (access.guest) { view = null; draw(); return; }
    try {
      const res = await aldine.fetch(`${base()}?branch=${encodeURIComponent(branch())}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const next = await res.json();
      if (seq !== loadSeq) return;
      view = next;
      if (view.running) { phase = 'running'; schedulePoll(); }
      else if (phase === 'running' || phase === 'starting') phase = 'idle';
    } catch (err) {
      if (seq !== loadSeq) return;
      error = `Could not read the reference check: ${err.message}`;
    }
    draw();
  }

  function schedulePoll() {
    if (pollTimer) return;
    pollTimer = setTimeout(() => { pollTimer = null; load(); }, 2000);
  }

  /** "Check references": the consent line first when this project's lookups have none yet. */
  async function start() {
    error = '';
    if (!view) await load();
    if (!view || !access.canEdit || phase === 'running' || phase === 'starting') return;
    const lookups = view.enabled && !view.project.off;
    if (lookups && !view.project.consented && view.pending > 0) { phase = 'consent'; draw(); return; }
    await run();
  }

  async function run() {
    phase = 'starting'; draw();
    const r = await post(base(), { branch: branch() });
    if (r.ok) { phase = 'running'; schedulePoll(); draw(); return; }
    if (r.data?.code === 'consent') { phase = 'consent'; draw(); return; }
    if (r.data?.code === 'running') { phase = 'running'; schedulePoll(); draw(); return; }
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
    return h('div', {
      dataset: { testid: `refcheck-flag-${f.key}` },
      style: { flex: 'none', display: 'flex', flexDirection: 'column', gap: '4px', padding: '6px 8px', border: '1px solid var(--hairline)', borderRadius: '6px' },
    },
      h('div', { style: { display: 'flex', gap: '6px', alignItems: 'baseline', minWidth: 0 } },
        h('span', { style: { fontWeight: '600', fontSize: '12.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, f.key),
        h('span', { dataset: { testid: `refcheck-class-${f.key}` }, style: { fontSize: '11px', color: tone, whiteSpace: 'nowrap' } }, f.cls),
      ),
      h('p', { style: muted }, [f.entry.title || '(no title)', f.entry.author, f.entry.year].filter(Boolean).join(' · ')),
      ...f.reasons.map((r) => h('p', { style: { fontSize: '12px', margin: 0 } }, r)),
      m ? h('p', { style: { fontSize: '12px', margin: 0 }, dataset: { testid: `refcheck-match-${f.key}` } },
        'Found on ', m.source, ': ',
        webLink(m.url)
          ? h('a', { href: webLink(m.url), target: '_blank', rel: 'noopener noreferrer', dataset: { testid: `refcheck-match-link-${f.key}` } }, m.title || m.url)
          : h('span', { dataset: { testid: `refcheck-match-link-${f.key}` } }, m.title),
        [m.authors, m.year, m.venue].filter(Boolean).length ? ` · ${[m.authors, m.year, m.venue].filter(Boolean).join(' · ')}` : '') : null,
      f.trail.length ? h('p', { style: small, dataset: { testid: `refcheck-trail-${f.key}` } }, `Searched: ${trailText(f.trail)}`) : null,
      h('p', { style: small, dataset: { testid: `refcheck-added-by-${f.key}` } }, f.addedBy ? `Added by ${f.addedBy}` : f.addedBy === '' ? 'Added in a commit that names nobody' : 'Not committed yet', ` · ${f.file}, line ${f.line}`),
      f.changed ? h('p', { style: { ...small, color: 'var(--warn-text)' }, dataset: { testid: `refcheck-changed-${f.key}` } }, 'The entry changed since this check; run it again.') : null,
      f.replacementNote ? h('p', { style: small, dataset: { testid: `refcheck-replacement-note-${f.key}` } }, f.replacementNote) : null,
      !access.canEdit ? null : h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        f.replacement && !f.changed ? h('button', { class: 'btn btn--small', dataset: { testid: `refcheck-replace-${f.key}` }, title: 'Add a review suggestion that replaces the entry; the .bib changes only when it is accepted', onclick: () => replace(f) }, 'Replace with the matched record') : null,
        h('button', { class: 'btn btn--small btn--ghost', dataset: { testid: `refcheck-verify-${f.key}` }, title: 'Record in references.verified that you checked this entry yourself', onclick: () => verify(f) }, 'Verified by hand'),
      ),
    );
  }

  function section(testid, title, items) {
    if (!items.length) return null;
    return h('div', { dataset: { testid }, style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
      h('p', { style: { fontSize: '12px', fontWeight: '600', margin: 0 } }, title),
      ...items.map((t) => h('p', { style: muted }, t)));
  }

  function resultBlock(r) {
    const c = r.counts;
    const when = new Date(r.finishedAt).toLocaleString();
    const parts = [`${c.ok} ok`, `${c.cannotCheck} cannot be checked`];
    if (c.notChecked) parts.push(`${c.notChecked} not checked`);
    if (r.verified.length) parts.push(`${r.verified.length} verified by hand`);
    parts.push(plural(r.flags.length, 'flagged', 'flagged'));
    return h('div', { dataset: { testid: 'refcheck-result' }, style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
      h('p', { style: muted, dataset: { testid: 'refcheck-summary' } }, `${plural(c.checked, 'cited entry', 'cited entries')} checked ${when}: ${parts.join(', ')}.`),
      r.lookups.message ? h('p', { style: { ...muted, color: r.lookups.state === 'failed' || r.lookups.state === 'partial' ? 'var(--warn-text)' : 'var(--text-2)' }, dataset: { testid: 'refcheck-lookups-message' } }, r.lookups.message) : null,
      section('refcheck-parse-errors', 'Cannot read', r.parseErrors.map((e) => `${e.file}, line ${e.line}: ${e.message}`)),
      section('refcheck-missing', 'Cited but not in the bibliography', r.missingKeys.map((m) => `${m.key} (${m.file}, line ${m.line})`)),
      ...(r.flags.length
        ? [h('div', { dataset: { testid: 'refcheck-flags' }, style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, ...r.flags.map(flagRow))]
        : [h('p', { style: muted, dataset: { testid: 'refcheck-no-flags' } }, 'No entry is flagged.')]),
      section('refcheck-duplicates', 'Duplicates', r.duplicates.map((d) => `${listNames(d.keys)}: ${d.reason}`)),
      r.uncited ? section('refcheck-uncited', 'Never cited', [r.uncited.map((u) => u.key).join(', ')].filter(Boolean)) : null,
      section('refcheck-not-loaded', 'Not loaded, not checked', [...r.files.notLoaded, ...r.files.missing.map((f) => `${f} (named, but missing)`)]),
    );
  }

  function draw() {
    root.style.display = access.guest ? 'none' : 'flex';
    if (access.guest) { root.replaceChildren(); return; }
    const kids = [];
    const running = phase === 'running' || phase === 'starting';
    if (access.canEdit) kids.push(h('button', {
      class: 'btn',
      style: { width: '100%', justifyContent: 'center', flex: 'none' },
      dataset: { testid: 'refcheck-run' },
      disabled: running || phase === 'consent' ? '' : null,
      title: 'Compare the cited entries of the .bib files the paper loads with Crossref, OpenAlex, DBLP and arXiv',
      onclick: start,
    }, running ? 'Checking…' : 'Check references'));
    if (phase === 'consent' && view) {
      kids.push(h('div', { dataset: { testid: 'refcheck-consent' }, style: { display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px', border: '1px solid var(--hairline)', borderRadius: '6px' } },
        h('p', { style: { fontSize: '12px', margin: 0 }, dataset: { testid: 'refcheck-consent-text' } },
          `This sends ${plural(view.pending, 'title or DOI', 'titles and DOIs')} to Crossref, OpenAlex, DBLP and doi.org, and arXiv ids to arXiv. Run?`),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
          h('button', { class: 'btn btn--primary btn--small', dataset: { testid: 'refcheck-consent-run' }, onclick: () => consent(true) }, 'Run check'),
          h('button', { class: 'btn btn--small', dataset: { testid: 'refcheck-consent-off' }, onclick: () => consent(false) }, 'Don’t check this project'),
          h('button', { class: 'btn btn--small btn--ghost', dataset: { testid: 'refcheck-consent-cancel' }, onclick: () => { phase = 'idle'; draw(); } }, 'Cancel'),
        )));
    }
    if (view && !view.enabled) kids.push(h('p', { style: small, dataset: { testid: 'refcheck-instance-off' } }, 'Lookups are switched off on this server; the check runs only the local checks.'));
    else if (view?.project.off) {
      kids.push(h('p', { style: small, dataset: { testid: 'refcheck-project-off' } }, 'Lookups are off for this project; the check runs only the local checks. ',
        access.canEdit ? h('button', { class: 'link-button', style: { fontSize: '11px' }, dataset: { testid: 'refcheck-allow' }, onclick: allowLookups }, 'Allow lookups') : null));
    }
    if (running && view?.running) kids.push(h('p', { style: muted, dataset: { testid: 'refcheck-progress' } }, `Checking ${view.running.done} of ${view.running.total}…`));
    if (error) kids.push(h('p', { style: { ...muted, color: 'var(--error)' }, dataset: { testid: 'refcheck-error' } }, error));
    if (view?.result && !running) kids.push(resultBlock(view.result));
    root.replaceChildren(...kids);
  }

  draw();
  return { element: root, start, reload: load };
}
