/**
 * AI error-fix plugin. On a failed typeset, sends the errors + source to the
 * server's AI route (which proxies an LLM with a server-held key) and renders a
 * plain-English explanation plus one-click fixes applied as exact find/replace.
 */

const lineCount = (fix) => Math.max(fix.find.split('\n').length, fix.replace.split('\n').length);
const isLong = (fix) => lineCount(fix) > 8 || fix.find.length > 400 || fix.replace.length > 400;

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
        let errorsChanged = false; // a typeset since the diagnosis found errors it did not answer
        let seenKeys = '';         // the error set the cards were last checked against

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

        diagnose = async () => {
          if (busy) return;
          const compile = aldine.project.lastCompile();
          if (!compile) { aldine.toast('Typeset the document first to check for errors.', 'info'); return; }
          if (compile.ok) { aldine.toast('Your document compiles cleanly — no errors to fix.', 'ok'); return; }
          busy = true; error = ''; result = null; errorsChanged = false;
          diagnosed = new Set(errorKeys(compile)); seenKeys = errorKeys(compile).join('\0'); draw();
          try {
            result = await jfetch(`/api/projects/${aldine.project.id}/ai/fix`, {
              method: 'POST',
              body: JSON.stringify({ branch: aldine.project.branch, errors: compile.errors, log: compile.log }),
            });
          } catch (err) {
            error = err.message;
          }
          busy = false; draw();
        };

        // A card stays while its target text is still in the file; one whose
        // text is gone says so instead of disappearing.
        const markGone = (file, content) => {
          for (const f of result?.fixes || []) if (f.file === file && !f._applied) f._gone = !content.includes(f.find);
        };

        const recheckFixes = async () => {
          const r = result;
          const files = [...new Set((r?.fixes || []).filter((f) => !f._applied).map((f) => f.file))];
          for (const file of files) {
            try {
              const res = await aldine.fetch(`/api/projects/${aldine.project.id}/file?branch=${encodeURIComponent(aldine.project.branch)}&path=${encodeURIComponent(file)}`);
              if (!res.ok) continue;
              const content = await res.text();
              if (result !== r) return;
              markGone(file, content);
            } catch { /* a card keeps its state; Apply checks again */ }
          }
          if (result === r) draw();
        };

        const applyFix = async (fix) => {
          try {
            const res = await aldine.fetch(`/api/projects/${aldine.project.id}/file?branch=${encodeURIComponent(aldine.project.branch)}&path=${encodeURIComponent(fix.file)}`);
            if (!res.ok) throw new Error(`could not read ${fix.file}`);
            const content = await res.text();
            if (!content.includes(fix.find)) throw new Error('the target text has changed — re-run diagnosis');
            const updated = content.replace(fix.find, () => fix.replace); // literal replace (LaTeX $$/$& are not patterns)
            const put = await aldine.fetch(`/api/projects/${aldine.project.id}/file`, {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ branch: aldine.project.branch, path: fix.file, content: updated }),
            });
            if (!put.ok) throw new Error('could not save the fix');
            aldine.toast(`Applied fix to ${fix.file}`, 'ok');
            fix._applied = true;
            markGone(fix.file, updated);
            draw();
            aldine.compile();
          } catch (err) {
            aldine.toast(`Could not apply: ${err.message}`, 'error');
          }
        };

        function draw() {
          // The panel's body is inset and scrolls; the panel__* classes are the app's.
          const wrap = h('div', { class: 'panel-list panel__stack', dataset: { testid: 'aifix-panel' } });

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
            'When a typeset you ask for fails, the diagnosis runs on its own.'));

          if (error) wrap.append(h('p', { class: 'panel__note panel__note--error' }, error));

          if (result && errorsChanged) {
            wrap.append(h('div', { class: 'panel__card panel__card--warn', dataset: { testid: 'aifix-stale' } },
              h('p', { class: 'panel__text' }, 'The errors changed after your fix. The fixes below still apply where their text is in the file; diagnose again for the new errors.'),
              h('button', { class: 'btn btn--small btn--tinted', dataset: { testid: 'aifix-rediagnose' }, onclick: diagnose }, 'Diagnose again'),
            ));
          }

          if (result) {
            wrap.append(
              h('div', { class: 'panel__card panel__text', dataset: { testid: 'aifix-explanation' } },
                result.explanation || 'No explanation.'),
            );
            if (!result.fixes || !result.fixes.length) {
              wrap.append(h('p', { class: 'panel__note' }, 'No automatic fix proposed — check the explanation.'));
            }
            for (let i = 0; i < (result.fixes || []).length; i++) {
              const fix = result.fixes[i];
              wrap.append(h('div', { class: 'panel__card' },
                h('p', { class: 'panel__note' }, `${fix.file}${fix.note ? ' · ' + fix.note : ''}`),
                // the whole change, never a cut: Apply writes all of it
                h('pre', { class: 'panel__code panel__code--del panel__code--capped', tabindex: '0', dataset: { testid: `aifix-del-${i}` } }, '- ' + fix.find),
                h('pre', { class: 'panel__code panel__code--ins panel__code--capped', tabindex: '0', dataset: { testid: `aifix-ins-${i}` } }, '+ ' + fix.replace),
                isLong(fix) ? h('p', { class: 'panel__note', dataset: { testid: `aifix-long-${i}` } },
                  `${lineCount(fix) > 1 ? `This change is ${lineCount(fix)} lines long.` : `This change is ${Math.max(fix.find.length, fix.replace.length)} characters long.`} Scroll the boxes to read all of it before you apply it.`) : null,
                fix._gone && !fix._applied ? h('p', { class: 'panel__note panel__note--warn', dataset: { testid: `aifix-gone-${i}` } },
                  'This fix no longer applies: the text it replaces is not in the file any more.') : null,
                h('div', { class: 'panel__actions-row' },
                  h('button', {
                    class: 'btn btn--small btn--tinted',
                    dataset: { testid: `aifix-apply-${i}` },
                    disabled: fix._applied || fix._gone ? '' : null,
                    onclick: () => applyFix(fix),
                  }, fix._applied ? 'Applied ✓' : fix._gone ? 'No longer applies' : 'Apply fix'),
                ),
              ));
            }
          }

          root.replaceChildren(wrap);
        }

        draw();
        checkConfig();

        // keep the hint fresh as the user typesets, and drop a result once the
        // errors it answered are gone, fixed here or by hand
        let lastHadErrors = null;
        const poll = setInterval(() => {
          if (!root.isConnected) { clearInterval(poll); return; }
          const c = aldine.project.lastCompile();
          const has = !!(c && !c.ok);
          if (busy) return;
          const keys = errorKeys(c);
          // a clean typeset leaves nothing to fix; changed errors keep the
          // cards, each rechecked against the file, under a note that says so
          let stale = !!((result || error) && !has);
          if (stale) { result = null; error = ''; diagnosed = new Set(); errorsChanged = false; }
          if (error && has && diagnosed.size > 0 && !keys.some((k) => diagnosed.has(k))) { error = ''; diagnosed = new Set(); stale = true; }
          const sig = keys.join('\0');
          if (result && has && sig !== seenKeys) {
            seenKeys = sig;
            if (keys.some((k) => !diagnosed.has(k))) errorsChanged = true;
            stale = true;
            recheckFixes();
          }
          // Once per new error of a typeset someone asked for: auto-typeset
          // fails on every half-typed command, and each diagnosis is a model
          // call. The tab is selected only in a sidebar already showing.
          if (autoFix && configured && c && c.explicit && keys.some((k) => !diagnosed.has(k))) {
            lastHadErrors = has;
            aldine.ui.showPanel('aifix', { reveal: false });
            diagnose();
            return;
          }
          if (has !== lastHadErrors || stale) { lastHadErrors = has; draw(); }
        }, 1500);
      },
    });
  },
};
