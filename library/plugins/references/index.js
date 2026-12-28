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
      title: 'References',
      // references typed into an open .bib since the last file-list change
      onShow: () => { reload(); refcheck?.reload(); },
      render(root, head) {
        let busy = false;
        let query = '';
        // The server connects to outside services (ALDINE_OUTSIDE_SERVICES): without, there is nothing to search or look up.
        let outside = true;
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
          let entries = null;
          try {
            const res = await aldine.fetch(`/api/projects/${aldine.project.id}/bib?branch=${encodeURIComponent(aldine.project.branch)}`);
            if (res.ok) entries = await res.json();
          } catch { /* told apart from an empty bibliography below */ }
          if (seq !== bibSeq) return;
          // a reload that failed deletes nothing: the list, and focus in it, stay
          if (!entries && bibLoaded) return;
          entries ??= [];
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

        const label = (text) => h('div', { class: 'label-group panel__label' }, text);
        const twoLines = (attrs, title, sub) => h('button', { class: 'panel__item', ...attrs },
          h('span', { class: 'panel__item-title' }, title),
          h('span', { class: 'panel__item-sub' }, sub));

        // Inputs are built once and kept: redrawing only the lists keeps focus
        // and the caret in the field the user is typing in.
        const bibFilter = h('input', {
          class: 'input',
          placeholder: 'Filter by key, author, title…',
          'aria-label': 'Filter the project’s references',
          dataset: { testid: 'cite-bib-filter' },
          oninput: (e) => { filter = e.target.value; drawBib(); },
        });
        const bibList = h('div', { class: 'panel__list', dataset: { testid: 'cite-bib-list' } });
        const searchInput = h('input', {
          class: 'input',
          placeholder: 'Title, author, keywords…',
          'aria-label': 'Search papers',
          dataset: { testid: 'reference-search' },
          oninput: (e) => onSearchInput(e.target.value),
        });
        // rows carry flex: none; in a height-capped flex column they would shrink and clip instead of scrolling
        const hits = h('div', { class: 'panel__list panel__list--capped', dataset: { testid: 'reference-hits' } });
        const queryInput = h('input', {
          class: 'input',
          placeholder: '10.1145/… · arXiv:2401.01234',
          'aria-label': 'DOI or arXiv id',
          dataset: { testid: 'reference-query' },
          oninput: (e) => { query = e.target.value; },
          onkeydown: (e) => { if (e.key === 'Enter') add(); },
        });
        const addButton = h('button', {
          class: 'btn btn--tinted',
          dataset: { testid: 'reference-add' },
          onclick: add,
        });

        // the focused row is drawn anew with the rest: focus goes on to the one that replaces it,
        // or, when its reference is gone, to the next one, then to the field beside the list
        const redraw = (list, rows) => {
          const buttons = () => [...list.querySelectorAll('button')];
          const was = buttons();
          const at = was.indexOf(document.activeElement);
          list.replaceChildren(...rows);
          if (at < 0) return;
          const now = buttons();
          const again = (b) => now.find((n) => n.dataset.testid === b.dataset.testid);
          const next = was.slice(at).map(again).find(Boolean) ?? now[now.length - 1]
            ?? (bibFilter.style.display === 'none' ? searchInput : bibFilter);
          next.focus({ preventScroll: true });
        };

        function drawBib() {
          const q = filter.trim().toLowerCase();
          const matches = bib.filter((e) => !q || [e.key, e.author, e.title, e.year].some((v) => String(v || '').toLowerCase().includes(q)));
          const rows = matches.slice(0, 50).map((e) => twoLines(
            { dataset: { testid: `cite-bib-${e.key}` }, title: `Insert \\cite{${e.key}}`, onclick: () => insertKey(e.key) },
            e.title || e.key,
            [e.key, e.author, e.year].filter(Boolean).join(' · '),
          ));
          if (!bibLoaded) rows.push(h('div', { class: 'spinner', style: { margin: '6px auto' } }));
          else if (!bib.length) {
            rows.push(h('p', { class: 'panel__empty', dataset: { testid: 'cite-bib-empty' } },
              ...(outside ? ['No entries in this project’s .bib files yet. Search below to add one, or ',
                h('button', { class: 'link-button', dataset: { testid: 'cite-import-zotero' }, onclick: () => aldine.ui.showPanel('zotero') }, 'import from Zotero'),
                '.'] : ['No entries in this project’s .bib files yet.'])));
          }
          else if (!matches.length) rows.push(h('p', { class: 'panel__empty' }, 'No matches.'));
          else if (matches.length > 50) rows.push(h('p', { class: 'panel__empty' }, `${matches.length - 50} more; narrow the filter.`));
          bibFilter.style.display = bib.length > 8 ? '' : 'none';
          redraw(bibList, rows);
        }

        function draw() {
          hits.replaceChildren(...(searching ? [h('div', { class: 'spinner', style: { margin: '6px auto' } })] : []),
            ...(searchStatus ? [h('p', { class: 'panel__empty', dataset: { testid: 'reference-search-status' } }, searchStatus)] : []),
            ...results.slice(0, 12).map((hit) => twoLines(
              { dataset: { testid: `search-hit-${hit.id}` }, title: `Insert \\cite for “${hit.title}”`, onclick: () => cite(hit) },
              hit.title,
              [hit.authors, hit.year, hit.venue].filter(Boolean).join(' · '),
            )));
          hits.style.display = searching || results.length || searchStatus ? 'flex' : 'none';
          queryInput.value = query;
          addButton.disabled = busy;
          addButton.textContent = busy ? 'Fetching…' : 'Add & cite';
        }

        refcheck = createReferenceCheck(aldine, h);
        // "Check references" is the panel's own action, in its head
        if (head?.actions) head.actions.append(refcheck.runButton);
        // The project's entries scroll; search and add stay pinned below them.
        const find = h('div', { class: 'panel__split-foot panel__stack', dataset: { testid: 'cite-find' } },
          h('div', { class: 'panel__stack panel__stack--tight' }, label('Search papers'), searchInput, hits),
          h('div', { class: 'panel__stack panel__stack--tight' }, label('Or add by identifier'), queryInput, addButton),
        );
        aldine.fetch('/api/references/status').then((r) => (r.ok ? r.json() : null)).then((s) => {
          if (s?.outside !== false) return;
          outside = false;
          find.replaceChildren(h('p', { class: 'panel__note', dataset: { testid: 'cite-find-off' } }, 'This server does not connect to outside services, so papers are not searched or looked up here. Add entries to a .bib file.'));
          drawBib();
        }).catch(() => {});
        root.replaceChildren(h('div', { class: 'panel-list panel__split', dataset: { testid: 'references-panel' } },
          h('div', { class: 'panel__split-main panel__stack', dataset: { testid: 'cite-project' } },
            head?.actions ? null : refcheck.runButton,
            refcheck.element,
            h('div', { class: 'panel__stack panel__stack--tight' }, label('In this project'), bibFilter, bibList),
          ),
          find,
        ));
        draw();
        drawBib();
        loadBib();
        refcheck.reload().then(() => { if (startWhenRendered) { startWhenRendered = false; refcheck.start(); } });
      },
    });
  },
};
