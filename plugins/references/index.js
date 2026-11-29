/** Add-a-reference-by-DOI/arXiv plugin. Proves a second plugin extends Aldine. */
import { createReferenceCheck } from './refcheck.js';

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
};

/** Cite `key` at the cursor; null when no TeX file is open to cite it in. */
const citeAtCursor = (aldine, key) => {
  if (aldine.editor.insertCitation) return aldine.editor.insertCitation(key) || null;
  aldine.editor.insertAtCursor(`\\cite{${key}}`);
  return 'inserted';
};

/** What a citation pick did, as the toast says it. */
const citedText = (key, result) => (result === 'added' ? `added ${key} to the citation`
  : result === 'present' ? `${key} is in this citation already`
  : `inserted \\cite{${key}}`);

export default {
  activate(aldine) {
    // set once the panel has rendered: what onShow re-reads
    let reload = () => {};
    // set once the panel has rendered; a palette run before that waits for it
    let refcheck = null;
    let startWhenRendered = false;
    aldine.ui.registerCommand?.({
      id: 'check-references', group: 'References', title: 'Check references', keywords: 'bibliography citations verify doi crossref fabricated hallucinated',
      run: () => {
        aldine.ui.showPanel('references');
        if (refcheck) refcheck.start();
        else startWhenRendered = true;
      },
    });
    aldine.ui.registerSidebarPanel({
      id: 'references',
      title: 'Cite',
      // references typed into an open .bib since the last file-list change
      onShow: () => { reload(); refcheck?.reload(); },
      render(root) {
        let busy = false;
        let query = '';
        let searchTerm = '';
        let results = [];
        let searching = false;
        let searchSeq = 0;
        // What the last search ended with, when it ended with nothing to show.
        let searchStatus = '';

        const addQuery = async (q, label) => {
          if (!q || busy) return;
          busy = true; draw();
          try {
            const res = await aldine.fetch(`/api/projects/${aldine.project.id}/references/add`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ query: q, branch: aldine.project.branch }),
            });
            const body = await res.json();
            if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
            await aldine.project.refreshFiles();
            loadBib();
            if (body.key) {
              const cited = citeAtCursor(aldine, body.key);
              const where = body.duplicate ? `${body.key} is in ${body.bibFile} already` : `Added ${body.key} to ${body.bibFile}`;
              // The paper reads no .bib this could go to: say which line makes it read this one.
              const unread = body.loaded === false ? ` ${body.rootFile || 'The paper'} doesn’t load it yet: add ${body.loadLine}.` : '';
              if (cited) aldine.toast(`${where}; ${citedText(body.key, cited)}.${unread}`, unread ? 'info' : 'ok');
              else aldine.toast(`${where}. Open a .tex file and put the cursor where \\cite{${body.key}} goes.${unread}`, 'info');
            }
          } catch (err) {
            aldine.toast(`${label || 'Lookup'} failed: ${err.message}`, 'error');
          }
          busy = false; draw();
        };

        const add = () => { const q = query.trim(); if (q) { query = ''; addQuery(q, 'Lookup'); } };

        let searchTimer = null;
        const runSearch = () => {
          const q = searchTerm.trim();
          if (q.length < 3) { results = []; searchStatus = ''; searching = false; draw(); return; }
          const seq = ++searchSeq;
          searching = true; searchStatus = ''; draw();
          aldine.fetch(`/api/references/search?q=${encodeURIComponent(q)}`)
            .then((r) => r.json().catch(() => null).then((body) => ({ ok: r.ok, body })))
            .then(({ ok, body }) => {
              if (seq !== searchSeq) return;
              if (ok && Array.isArray(body)) {
                results = body;
                // Nothing came back for a query the user typed: say so, instead
                // of leaving an empty box that looks like the search never ran.
                searchStatus = body.length ? '' : 'No papers match that search.';
              } else {
                // The server answers a failed search with an `error` field
                // (429 rate limit, 502 upstream failure): show its words.
                results = [];
                searchStatus = `Search failed: ${typeof body?.error === 'string' && body.error ? body.error : 'the search did not return results'}`;
              }
              searching = false; draw();
            })
            .catch(() => {
              if (seq !== searchSeq) return;
              // The request itself failed (offline, server down): the browser's
              // own wording ("Failed to fetch") names no remedy.
              results = [];
              searchStatus = 'Search failed: could not reach the server.';
              searching = false; draw();
            });
        };
        const onSearchInput = (v) => {
          searchTerm = v;
          if (searchTimer) clearTimeout(searchTimer);
          searchTimer = setTimeout(runSearch, 350);
        };

        const cite = (hit) => addQuery(hit.doi || `openalex:${hit.id}`, 'Add');

        // The project's own bibliography: every entry of every .bib file.
        let bib = [];
        let bibLoaded = false;
        let filter = '';
        let bibSeq = 0;
        const loadBib = async () => {
          const seq = ++bibSeq;
          let entries;
          try {
            const res = await aldine.fetch(`/api/projects/${aldine.project.id}/bib?branch=${encodeURIComponent(aldine.project.branch)}`);
            entries = res.ok ? await res.json() : [];
          } catch { entries = []; }
          if (seq !== bibSeq) return;
          // one row per key: LaTeX resolves a key once, whichever file holds it
          bib = [...new Map(entries.map((e) => [e.key, e])).values()];
          bibLoaded = true;
          drawBib();
        };
        // A Zotero import, an upload or a collaborator's new .bib adds entries.
        aldine.project.onFilesChanged?.(loadBib);
        reload = loadBib;
        const insertKey = (key) => {
          const cited = citeAtCursor(aldine, key);
          if (cited) aldine.toast(citedText(key, cited).replace(/^./, (c) => c.toUpperCase()), 'ok');
          else aldine.toast(`Open a .tex file and put the cursor where \\cite{${key}} goes`, 'error');
        };

        const line1 = { fontWeight: '600', fontSize: '12.5px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
        const line2 = { color: 'var(--text-2)', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
        const label = (text, top) => h('div', { class: 'menu__label', style: { padding: `${top ? 10 : 0}px 2px 0` } }, text);

        // Inputs are built once and kept: redrawing only the lists keeps focus
        // and the caret in the field the user is typing in.
        const bibFilter = h('input', {
          class: 'input',
          placeholder: 'Filter by key, author, title…',
          // an input in a scrolling flex column shrinks below its own height
          style: { width: '100%', flex: 'none' },
          dataset: { testid: 'cite-bib-filter' },
          oninput: (e) => { filter = e.target.value; drawBib(); },
        });
        const bibList = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '2px' }, dataset: { testid: 'cite-bib-list' } });
        const searchInput = h('input', {
          class: 'input',
          placeholder: 'Title, author, keywords…',
          style: { width: '100%' },
          dataset: { testid: 'reference-search' },
          oninput: (e) => onSearchInput(e.target.value),
        });
        // rows carry flex: none; in a height-capped flex column they would shrink and clip instead of scrolling
        const hits = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '220px', overflowY: 'auto' }, dataset: { testid: 'reference-hits' } });
        const queryInput = h('input', {
          class: 'input',
          placeholder: '10.1145/… · arXiv:2401.01234',
          style: { width: '100%' },
          dataset: { testid: 'reference-query' },
          oninput: (e) => { query = e.target.value; },
          onkeydown: (e) => { if (e.key === 'Enter') add(); },
        });
        const addButton = h('button', {
          class: 'btn btn--primary',
          style: { width: '100%', justifyContent: 'center' },
          dataset: { testid: 'reference-add' },
          onclick: add,
        });

        function drawBib() {
          const q = filter.trim().toLowerCase();
          const matches = bib.filter((e) => !q || [e.key, e.author, e.title, e.year].some((v) => String(v || '').toLowerCase().includes(q)));
          const rows = matches.slice(0, 50).map((e) => h('button', {
            class: 'tree__item',
            style: { height: 'auto', flex: 'none', padding: '5px 8px', display: 'block' },
            dataset: { testid: `cite-bib-${e.key}` },
            title: `Insert \\cite{${e.key}}`,
            onclick: () => insertKey(e.key),
          },
            h('div', { style: line1 }, e.title || e.key),
            h('div', { style: line2 }, [e.key, e.author, e.year].filter(Boolean).join(' · ')),
          ));
          if (!bibLoaded) rows.push(h('div', { class: 'spinner', style: { margin: '6px auto' } }));
          else if (!bib.length) {
            rows.push(h('p', { style: { color: 'var(--text-2)', fontSize: '12px', padding: '2px 4px', margin: 0 }, dataset: { testid: 'cite-bib-empty' } },
              'No entries in this project’s .bib files yet. Search below to add one, or ',
              h('button', { class: 'link-button', style: { fontSize: '12px' }, dataset: { testid: 'cite-import-zotero' }, onclick: () => aldine.ui.showPanel('zotero') }, 'import from Zotero'),
              '.'));
          }
          else if (!matches.length) rows.push(h('p', { style: { color: 'var(--text-2)', fontSize: '12px', padding: '2px 4px', margin: 0 } }, 'No matches.'));
          else if (matches.length > 50) rows.push(h('p', { style: { color: 'var(--text-2)', fontSize: '11px', padding: '2px 4px', margin: 0 } }, `${matches.length - 50} more; narrow the filter.`));
          bibFilter.style.display = bib.length > 8 ? '' : 'none';
          bibList.replaceChildren(...rows);
        }

        function draw() {
          hits.replaceChildren(...(searching ? [h('div', { class: 'spinner', style: { margin: '6px auto' } })] : []),
            ...(searchStatus ? [h('p', { style: { color: 'var(--text-2)', fontSize: '12px', padding: '2px 4px', margin: 0 }, dataset: { testid: 'reference-search-status' } }, searchStatus)] : []),
            ...results.slice(0, 12).map((hit) => h('button', {
              class: 'tree__item',
              style: { height: 'auto', flex: 'none', padding: '6px 8px', display: 'block' },
              dataset: { testid: `search-hit-${hit.id}` },
              title: `Insert \\cite for “${hit.title}”`,
              onclick: () => cite(hit),
            },
              h('div', { style: line1 }, hit.title),
              h('div', { style: line2 }, [hit.authors, hit.year, hit.venue].filter(Boolean).join(' · ')),
            )));
          hits.style.display = searching || results.length || searchStatus ? 'flex' : 'none';
          queryInput.value = query;
          addButton.disabled = busy;
          addButton.textContent = busy ? 'Fetching…' : 'Add & cite';
        }

        refcheck = createReferenceCheck(aldine, h);
        // The project's entries scroll; search and add stay pinned below them.
        root.replaceChildren(h('div', { class: 'panel-list', dataset: { testid: 'references-panel' }, style: { height: '100%', minHeight: '0' } },
          h('div', { dataset: { testid: 'cite-project' }, style: { flex: '1', minHeight: '0', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', padding: '8px 6px' } },
            refcheck.element,
            label('In this project', true), bibFilter, bibList,
          ),
          h('div', { dataset: { testid: 'cite-find' }, style: { flex: 'none', display: 'flex', flexDirection: 'column', gap: '10px', padding: '10px 6px 8px', borderTop: '1px solid var(--hairline)' } },
            label('Search papers'), searchInput, hits,
            label('Or add by identifier', true), queryInput, addButton,
          ),
        ));
        draw();
        drawBib();
        loadBib();
        refcheck.reload().then(() => { if (startWhenRendered) { startWhenRendered = false; refcheck.start(); } });
      },
    });
  },
};
