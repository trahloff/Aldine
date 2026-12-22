/**
 * AI error-fix plugin. On a failed typeset, sends the errors + source to the
 * server's AI route (which proxies an LLM with a server-held key) and renders a
 * plain-English explanation plus one-click fixes applied as exact find/replace.
 */

const lineCount = (fix) => Math.max(fix.find.split('\n').length, fix.replace.split('\n').length);
const sizeOf = (fix) => (lineCount(fix) > 1 ? `${lineCount(fix)} lines` : `${Math.max(fix.find.length, fix.replace.length)} characters`);

// Apply is allowed only on 'one': with several matches nothing says which
// place the diagnosis meant.
const matchState = (content, find) => {
  const at = content.indexOf(find);
  if (at < 0) return 'gone';
  return content.indexOf(find, at + 1) < 0 ? 'one' : 'many';
};
// The server's answer to a path that is not a readable project file. Anything
// else (offline, 5xx) says nothing about the file.
const isMissing = (res) => res.status === 400 || res.status === 403 || res.status === 404;
const BUTTON = { one: 'Apply fix', gone: 'Text not found', many: 'Found more than once', missing: 'File not found' };
const MISMATCH = {
  gone: (file) => `the text it replaces is not in ${file}`,
  many: (file) => `the text it replaces appears more than once in ${file}`,
  missing: (file) => (file ? `this project has no file ${file}` : 'it does not name a file'),
};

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

export default {
  activate(aldine) {
    // The panel and the errors list's "Diagnose with AI" share one diagnosis.
    let diagnose = async () => {};

    aldine.ui.registerErrorsAction({
      id: 'aifix-diagnose',
      label: 'Diagnose with AI',
      title: 'Explain the errors and propose fixes in the AI fix panel',
      run: () => { aldine.ui.showPanel('aifix'); diagnose(); },
    });

    aldine.ui.registerSidebarPanel({
      id: 'aifix',
      title: 'AI fix',
      render(root) {
        let busy = false;
        let result = null;   // { explanation, fixes: [...] }
        let configured = null; // null=unknown, true/false
        let autoFix = false;   // ALDINE_AI_AUTOFIX on the server
        let error = '';
        let diagnosed = new Set(); // the errors the result answers
        let staleNote = '';        // why the last typeset no longer fits the result
        let seenErrors = null;     // the compile result the cards were last checked against, by its errors array
        let appliedAt = 0;         // when the last fix was written
        let diagnoseSeq = 0;       // only the newest diagnosis may set the result
        // The branch all of the above belongs to. Requests use it, never
        // aldine.project: that follows a branch switch between two of them.
        const here = () => ({ id: aldine.project.id, branch: aldine.project.branch });
        let place = here();
        const isHere = (p) => p.id === aldine.project.id && p.branch === aldine.project.branch;
        let checkSeq = 0;          // only the newest check of the cards may write their state
        let checkedSeq = 0;        // the last check that finished

        // warnings and bad boxes stay after a fix, so only errors say whether a result still applies
        const errorKeys = (c) => (c && !c.ok ? c.errors.filter((e) => e.type === 'error').map((e) => `${e.file ?? ''}\n${e.message}`) : []);

        const jfetch = async (url, init) => {
          const res = await aldine.fetch(url, init ? { headers: { 'content-type': 'application/json' }, ...init } : undefined);
          const body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
          return body;
        };

        const checkConfig = async () => {
          try {
            const status = await jfetch('/api/ai/status');
            configured = status.configured;
            autoFix = !!status.autoFix;
          } catch { configured = false; }
          draw();
        };

        const clearResult = () => {
          result = null; error = ''; diagnosed = new Set(); staleNote = '';
          checkedSeq = ++checkSeq;
        };
        /** After a branch switch: drop what belongs to the branch left behind,
         *  a diagnosis still running included. */
        const followBranch = () => {
          if (isHere(place)) return;
          place = here();
          clearResult();
          diagnoseSeq++; busy = false; appliedAt = 0;
          draw();
        };

        const staleReason = (keys) => {
          if (keys.some((k) => !diagnosed.has(k))) return 'The last typeset found errors this diagnosis does not cover. Diagnose again for the new errors; that replaces the fixes below.';
          if (!keys.length && diagnosed.size) return 'The last typeset failed without naming an error, so this diagnosis may no longer fit. Diagnose again; that replaces the fixes below.';
          return '';
        };

        diagnose = async () => {
          followBranch();
          if (busy) return;
          const compile = aldine.project.lastCompile();
          if (!compile) { aldine.toast('Typeset the document first to check for errors.', 'info'); return; }
          if (compile.ok) { aldine.toast('Your document compiles cleanly — no errors to fix.', 'ok'); return; }
          busy = true; clearResult();
          const seq = ++diagnoseSeq;
          const at = place;
          diagnosed = new Set(errorKeys(compile)); seenErrors = compile.errors; draw();
          try {
            const answer = await jfetch(`/api/projects/${at.id}/ai/fix`, {
              method: 'POST',
              body: JSON.stringify({ branch: at.branch, errors: compile.errors, log: compile.log, rootFile: compile.rootFile }),
            });
            if (seq !== diagnoseSeq || !isHere(at)) { followBranch(); return; }
            // an empty find matches everywhere and would insert at the top of the file
            result = { ...answer, fixes: (answer.fixes || []).filter((f) => typeof f.find === 'string' && f.find !== '') };
          } catch (err) {
            if (seq !== diagnoseSeq || !isHere(at)) { followBranch(); return; }
            error = err.message;
          }
          busy = false; draw();
          if (result) recheckFixes();
        };

        const fileUrl = (at, file) => `/api/projects/${at.id}/file?branch=${encodeURIComponent(at.branch)}&path=${encodeURIComponent(file)}`;

        // A card whose text is gone or ambiguous stays, and says so. `content`
        // is null for a file that is not there.
        const markFixes = (file, content) => {
          let changed = false;
          for (const f of result?.fixes || []) {
            if (f.file !== file || f._applied) continue;
            const state = content === null ? 'missing' : matchState(content, f.find);
            if ((f._state || 'one') !== state) changed = true;
            f._state = state;
          }
          return changed;
        };

        const isOpen = (f) => !f._applied && (f._state || 'one') === 'one';

        const recheckFixes = async () => {
          const seq = ++checkSeq;
          const at = place;
          const files = [...new Set((result?.fixes || []).filter((f) => !f._applied).map((f) => f.file))];
          const contents = await Promise.all(files.map(async (file) => {
            try {
              const res = await aldine.fetch(fileUrl(at, file));
              return res.ok ? await res.text() : isMissing(res) ? null : undefined;
            } catch { return undefined; }
          }));
          if (seq !== checkSeq || !isHere(at)) return;
          checkedSeq = seq;
          let changed = false;
          // an unread file leaves its cards as they were; Apply checks again
          files.forEach((file, i) => { if (contents[i] !== undefined && markFixes(file, contents[i])) changed = true; });
          // a redraw loses the scroll position and focus inside the boxes
          if (changed) draw();
          autoDiagnose();
        };

        // Once per new error of a typeset someone asked for: auto-typeset
        // fails on every half-typed command, and each diagnosis is a model
        // call. Apply's own typeset counts as asked for, so fixes still open
        // hold it back: a diagnosis replaces them. The tab is selected only
        // in a sidebar already showing.
        const autoDiagnose = () => {
          // the app builds a new panel per branch; a request can outlive the old one
          if (!root.isConnected || !isHere(place) || busy || !autoFix || !configured || checkedSeq !== checkSeq) return;
          const c = aldine.project.lastCompile();
          // a typeset from before the last fix reports errors that fix may have removed
          if (!c || (c.startedAt || 0) < appliedAt) return;
          if (!c.explicit || !errorKeys(c).some((k) => !diagnosed.has(k))) return;
          if ((result?.fixes || []).some(isOpen)) return;
          aldine.ui.showPanel('aifix', { reveal: false });
          diagnose();
        };

        const applyFix = async (fix) => {
          followBranch();
          if (fix._applied || fix._applying || !result?.fixes.includes(fix)) return;
          fix._applying = true;
          const at = place;
          try {
            for (let attempt = 0; ; attempt++) {
              const res = await aldine.fetch(fileUrl(at, fix.file));
              if (!res.ok && !isMissing(res)) throw new Error(`could not read ${fix.file}`);
              const version = res.headers.get('x-aldine-content-version');
              const content = res.ok ? await res.text() : null;
              const state = content === null ? 'missing' : matchState(content, fix.find);
              if (state !== 'one') {
                if (isHere(at) && result?.fixes.includes(fix)) {
                  checkedSeq = ++checkSeq;
                  markFixes(fix.file, content);
                  draw();
                }
                throw new Error(MISMATCH[state](fix.file));
              }
              const updated = content.replace(fix.find, () => fix.replace); // literal replace (LaTeX $$/$& are not patterns)
              const put = await aldine.fetch(`/api/projects/${at.id}/file`, {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ branch: at.branch, path: fix.file, content: updated, ...(version ? { baseVersion: Number(version) } : {}) }),
              });
              // 409: the file changed after the read, and nothing was written
              if (put.status === 409 && attempt === 0) continue;
              if (put.status === 409) throw new Error(`${fix.file} is being edited right now. Try again in a moment.`);
              if (!put.ok) throw new Error('could not save the fix');
              fix._applied = true;
              if (!isHere(at)) {
                aldine.toast(`Applied fix to ${fix.file} on ${at.branch}`, 'ok');
                return;
              }
              appliedAt = Date.now();
              checkedSeq = ++checkSeq;
              markFixes(fix.file, updated);
              break;
            }
            aldine.toast(`Applied fix to ${fix.file}`, 'ok');
            draw();
            aldine.compile();
          } catch (err) {
            aldine.toast(`Could not apply: ${err.message}`, 'error');
          } finally {
            fix._applying = false;
          }
        };

        // Each card's boxes and the note under them. Whether a box scrolls
        // depends on the panel's width, so it is measured, not computed.
        let boxes = [];
        const measure = () => {
          for (const { fix, pres, note } of boxes) {
            let scrolling = 0;
            for (const pre of pres) {
              const scrolls = pre.scrollHeight > pre.clientHeight;
              if (scrolls) { scrolling++; pre.setAttribute('tabindex', '0'); } else pre.removeAttribute('tabindex');
            }
            note.hidden = !scrolling;
            note.textContent = scrolling ? `This change is ${sizeOf(fix)} long. Scroll the ${scrolling > 1 ? 'boxes' : 'box'} to read all of it before you apply it.` : '';
          }
        };
        // next frame: measuring changes the panel's height, which would
        // re-enter the observer
        const resized = new ResizeObserver(() => requestAnimationFrame(measure));
        resized.observe(root);

        // A redraw replaces every element, so focus moves to the new copy of
        // the one that had it. A card that can no longer be applied passes it
        // to the next that can, then to the diagnosis, then to the panel. The
        // card gets it, never its button: a second Enter must not apply it.
        const refocus = (testid) => {
          const find = (id) => root.querySelector(`[data-testid="${id}"]:not(:disabled)`);
          const [, n] = /^aifix-apply-(\d+)$/.exec(testid) || [];
          const count = result?.fixes.length || 0;
          const others = n === undefined ? [] : Array.from({ length: count }, (_, k) => (Number(n) + k) % count)
            .filter((k) => isOpen(result.fixes[k])).map((k) => `aifix-card-${k}`);
          for (const id of [testid, ...others, 'aifix-explanation', 'aifix-panel']) {
            const el = find(id);
            if (!el) continue;
            el.focus({ preventScroll: id === testid || id === 'aifix-panel' });
            if (document.activeElement === el) return;
          }
        };

        function draw() {
          const focused = root.contains(document.activeElement) ? document.activeElement.dataset.testid || 'aifix-panel' : null;
          // The panel's body is inset and scrolls; the panel__* classes are the app's.
          boxes = [];
          const wrap = h('div', { class: 'panel-list panel__stack', tabindex: '-1', dataset: { testid: 'aifix-panel' } });

          // The tab is hidden on a server without a key; this is a status
          // request that failed.
          if (configured === false) {
            wrap.append(
              h('p', { class: 'panel__note' },
                'AI fixes aren’t available right now. If this keeps happening, ask whoever runs this server whether an AI key is set up.'),
            );
            root.replaceChildren(wrap);
            return;
          }

          const compile = aldine.project.lastCompile();
          const hasErrors = compile && !compile.ok;
          const hint = hasErrors ? 'Diagnose the current compile errors and apply fixes.'
            : compile && compile.ok ? 'Your document compiles cleanly — nothing to fix right now. This tool fixes compile errors, not warnings.'
            : 'Typeset the document; if it fails, come back here to diagnose and fix.';

          wrap.append(h('p', { class: 'panel__note' }, hint));
          // after a clean typeset there is nothing to diagnose
          if (!(compile && compile.ok) || busy) {
            wrap.append(h('button', {
              class: 'btn btn--tinted',
              dataset: { testid: 'aifix-diagnose' },
              disabled: busy ? '' : null,
              onclick: diagnose,
            }, busy ? 'Diagnosing…' : 'Diagnose & fix'));
          }

          if (autoFix) wrap.append(h('p', { class: 'panel__note', dataset: { testid: 'aifix-auto' } },
            'When a typeset you ask for fails, the diagnosis runs on its own, unless fixes you can still apply are listed here.'));

          if (error) wrap.append(h('p', { class: 'panel__note panel__note--error' }, error));

          if (result && staleNote) {
            wrap.append(h('div', { class: 'panel__card panel__card--warn', dataset: { testid: 'aifix-stale' } },
              h('p', { class: 'panel__text' }, staleNote),
              h('button', { class: 'btn btn--small btn--tinted', dataset: { testid: 'aifix-rediagnose' }, onclick: diagnose }, 'Diagnose again'),
            ));
          }

          if (result) {
            wrap.append(
              h('div', { class: 'panel__card panel__text', tabindex: '-1', dataset: { testid: 'aifix-explanation' } },
                result.explanation || 'No explanation.'),
            );
            if (!result.fixes || !result.fixes.length) {
              wrap.append(h('p', { class: 'panel__note' }, 'No automatic fix proposed — check the explanation.'));
            }
            for (let i = 0; i < (result.fixes || []).length; i++) {
              const fix = result.fixes[i];
              const state = fix._state || 'one';
              const box = (kind, label, text) => h('pre', {
                class: `panel__code panel__code--${kind} panel__code--capped`, role: 'group', 'aria-label': label, dataset: { testid: `aifix-${kind}-${i}` },
              }, text);
              const pres = [
                box('del', `Fix ${i + 1}: text removed from ${fix.file}`, '- ' + fix.find),
                box('ins', `Fix ${i + 1}: text added to ${fix.file}`, '+ ' + fix.replace),
              ];
              const note = h('p', { class: 'panel__note', hidden: '', dataset: { testid: `aifix-long-${i}` } });
              boxes.push({ fix, pres, note });
              wrap.append(h('div', {
                class: 'panel__card', tabindex: '-1', role: 'group', 'aria-label': `Fix ${i + 1}: ${fix.note || 'change'} in ${fix.file || 'an unnamed file'}`, dataset: { testid: `aifix-card-${i}` },
              },
                h('p', { class: 'panel__note' }, `${fix.file}${fix.note ? ' · ' + fix.note : ''}`),
                // the whole change, never a cut: Apply writes all of it
                pres,
                note,
                state !== 'one' && !fix._applied ? h('p', { class: 'panel__note panel__note--warn', dataset: { testid: `aifix-${state}-${i}` } },
                  `This fix cannot be applied: ${MISMATCH[state](fix.file)}.`) : null,
                h('div', { class: 'panel__actions-row' },
                  h('button', {
                    class: 'btn btn--small btn--tinted',
                    dataset: { testid: `aifix-apply-${i}` },
                    disabled: isOpen(fix) ? null : '',
                    onclick: () => applyFix(fix),
                  }, fix._applied ? 'Applied ✓' : BUTTON[state]),
                ),
              ));
            }
          }

          // the notes measure() shows change the height, which moves the scroll
          const top = root.scrollTop;
          root.replaceChildren(wrap);
          measure();
          root.scrollTop = top;
          if (focused) refocus(focused);
        }

        draw();
        checkConfig();

        // keep the hint fresh as the user typesets, and drop a result once the
        // errors it answered are gone, fixed here or by hand
        let lastHadErrors = null;
        const poll = setInterval(() => {
          if (!root.isConnected) { clearInterval(poll); resized.disconnect(); return; }
          followBranch();
          const c = aldine.project.lastCompile();
          const has = !!(c && !c.ok);
          if (busy) return;
          const keys = errorKeys(c);
          // a clean typeset leaves nothing to fix; changed errors keep the
          // cards, each rechecked against the file, under a note that says so
          let stale = !!((result || error) && !has);
          if (stale) clearResult();
          if (error && has && diagnosed.size > 0 && !keys.some((k) => diagnosed.has(k))) { error = ''; diagnosed = new Set(); stale = true; }
          // every typeset, not only one with other errors: the file can have
          // changed and changed back under the same errors
          if (result && c.errors !== seenErrors) {
            seenErrors = c.errors;
            const reason = staleReason(keys);
            if (reason !== staleNote) { staleNote = reason; stale = true; }
            recheckFixes();
          }
          if (has !== lastHadErrors || stale) { lastHadErrors = has; draw(); }
          autoDiagnose();
        }, 1500);
      },
    });
  },
};
