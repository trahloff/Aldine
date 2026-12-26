import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { useDialogs } from '../components/Dialogs';
import type * as Y from 'yjs';
import { dialogIsOpen, onDialogs } from '../util/dialogs';
import { goneSentence, whereIs } from './movedFiles';
import { forgetUnsent, offeredTexts, serverHasFileOf, undeliveredDocs, unsavedTexts, unsentTexts, waitingDocs, type WaitingDoc } from './docCache';

const RETRY_MS = 3000;
const RETRY_MAX_MS = 30_000;
/** After so many tries without an answer for a file the person is told, and may take its text. */
const SILENT_AFTER = 3;

/** Resolves once no dialog is open, so that a question replaces none. */
const noDialog = () => new Promise<void>((resolve) => {
  const look = () => { if (!dialogIsOpen()) { off(); resolve(); } };
  const off = onDialogs(look);
  setTimeout(look);
});

export function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/**
 * Delivers the edits of files left while the connection was down. The server
 * is asked first whether each file is still there, and still the same one: a
 * doc that just connected would write a deleted file back, or its text into
 * another file of that name. Edits with nowhere to go are offered as a
 * download once, and again on `ask()`; until then `stuck` holds and they stay
 * in the tab. A file the server lists but does not open is tried on and on;
 * `stuck` holds then too, and `ask()` offers its text. `paused`: signed out, so nothing is asked. `otherAccount`: whether
 * someone else is signed in by now (null: unknown); they get to see none of it.
 * `answered`: after the person answered an offer that came up by itself.
 */
export function useUnsentDocs(id: string, paused: boolean, otherAccount: () => Promise<boolean | null>, answered: () => void): { stuck: boolean; ask(): void; retry(): void; giveUp(why: string, of?: (name: string) => boolean): Promise<boolean> } {
  const dialogs = useDialogs();
  const [stuck, setStuck] = useState(false);
  /** Asked about and left for later. */
  const later = useRef(new WeakSet<Y.Text>());
  /** How often in a row the server gave no answer about a file it lists. */
  const unanswered = useRef(new WeakMap<Y.Text, number>());
  const isSilent = (d: WaitingDoc) => (unanswered.current.get(d.ytext) ?? 0) + d.failed >= SILENT_AFTER;
  const tickRef = useRef(() => {});
  const givingUp = useRef<Promise<boolean> | null>(null);
  const answeredRef = useRef(answered);
  answeredRef.current = answered;

  /** Offers one file's text; whether the person took or discarded it. `tried`:
   *  the server may still take it, so a download is a copy and gives nothing up. */
  const offer = useCallback(async (name: string, ytext: Y.Text, why: string, tried = false): Promise<boolean> => {
    const path = name.split('::').slice(2).join('::');
    let discard = false;
    if (!tried) offeredTexts.add(ytext);
    // Otherwise the server had it all and could not put it on its disk: the edits can be anyone's.
    const mine = unsentTexts().some((d) => d.ytext === ytext);
    const keep = await dialogs.confirm({
      title: mine ? `Your last edits to ${path} could not be saved` : `The latest edits to ${path} could not be saved`,
      body: mine ? `${why} Your version is only in this tab. Download it to keep your edits.` : `${why} This tab may have the only copy. Download it to keep the edits.`,
      confirmLabel: mine ? 'Download my version' : 'Download this version',
      cancelLabel: 'Discard',
      onCancelButton: () => { discard = true; },
      unasked: true,
    });
    if (keep) download(path.slice(path.lastIndexOf('/') + 1), ytext.toString());
    if (!keep && !discard) { later.current.add(ytext); return false; }
    if (keep && tried) return true;
    // Looked up first: a forgotten text is not among the undelivered ones.
    const doc = undeliveredDocs().find((d) => d.ytext === ytext);
    forgetUnsent(ytext);
    doc?.discard();
    return true;
  }, [dialogs]);

  useEffect(() => {
    if (paused) return;
    let live = true;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Rounds in a row that got no answer. */
    let fails = 0;
    const someLater = () => [...unsentTexts(), ...undeliveredDocs()].some((d) => later.current.has(d.ytext)) || undeliveredDocs().some(isSilent);
    /** Why the edits have nowhere to go, null when they may be sent; undefined: no file list, false: no answer about this file. */
    const problem = async (d: WaitingDoc, lists: Map<string, ReturnType<typeof api.listFiles>>): Promise<string | null | undefined | false> => {
      const [, branch, ...rest] = d.name.split('::');
      if (d.refused) return 'You can no longer edit this project.';
      try {
        if (!lists.has(branch)) lists.set(branch, api.listFiles(id, branch));
        const files = await lists.get(branch)!;
        if (!files.some((f) => f.type === 'file' && f.path === rest.join('::'))) {
          const went = await whereIs(id, branch, rest.join('::'), d.ytext.doc);
          if (!went.now) return goneSentence(rest.join('::'), branch, went);
          d.rename(`${id}::${branch}::${went.now}`);
        }
      } catch (err) {
        // Only the server's own answer counts, not a proxy's page while it restarts.
        if (!(err instanceof ApiError) || typeof err.body?.error !== 'string') return undefined;
        if (err.status === 403) return 'You no longer have access to this project.';
        return err.status === 404 ? `The branch ${branch} is gone.` : undefined;
      }
      let same = await serverHasFileOf(d);
      if (same === false) {
        // Renamed, and its old name given to another file.
        const path = d.name.split('::').slice(2).join('::');
        const went = await whereIs(id, branch, path, d.ytext.doc).catch(() => null);
        if (went === null) return false;
        if (went.now && went.now !== path) {
          d.rename(`${id}::${branch}::${went.now}`);
          same = await serverHasFileOf(d);
        }
      }
      if (same === null) return false;
      return same ? null : `${branch} now has another file with the same name, or its text was replaced.`;
    };
    /** false: the server gave no answer. */
    const round = async (): Promise<boolean> => {
      const other = await otherAccount();
      if (other !== false) return other !== null;
      const lists = new Map<string, ReturnType<typeof api.listFiles>>();
      let answered = true;
      for (const d of waitingDocs()) {
        if (later.current.has(d.ytext)) continue;
        const why = await problem(d, lists);
        if (!live || givingUp.current) return true;
        if (why === undefined) return false;
        if (why === false) { unanswered.current.set(d.ytext, (unanswered.current.get(d.ytext) ?? 0) + 1); answered = false; continue; }
        unanswered.current.delete(d.ytext);
        if (why === null) { d.deliver(); continue; }
        setStuck(true);
        if (dialogIsOpen()) return true;
        await offer(d.name, d.ytext, why);
        if (!live || givingUp.current) return true;
        answeredRef.current();
        lists.clear(); // the answer may have taken minutes
      }
      setStuck(someLater());
      return answered;
    };
    const tick = async () => {
      if (busy || !live) return;
      clearTimeout(timer);
      busy = true;
      if (!waitingDocs().length) { fails = 0; setStuck(someLater()); }
      else fails = (await round().catch(() => false)) ? 0 : fails + 1;
      busy = false;
      if (live) timer = setTimeout(tick, fails ? Math.min(RETRY_MAX_MS, 500 * 2 ** fails) : RETRY_MS);
    };
    const now = () => { fails = 0; void tick(); };
    tickRef.current = now;
    timer = setTimeout(tick, RETRY_MS);
    window.addEventListener('online', now);
    return () => { live = false; clearTimeout(timer); window.removeEventListener('online', now); };
  }, [id, paused, offer, otherAccount]);

  return {
    stuck,
    ask: useCallback(() => {
      later.current = new WeakSet();
      void (async () => {
        for (const d of undeliveredDocs().filter(isSilent)) {
          if (dialogIsOpen()) return;
          await offer(d.name, d.ytext, 'The server does not open this file at the moment.', true);
          later.current.delete(d.ytext); // tried on, whatever the answer
        }
        tickRef.current();
      })();
    }, [offer]),
    /** The connection is back: no need to wait out the pause. */
    retry: useCallback(() => tickRef.current(), []),
    /** Before the page is left because the project is out of reach: offers
     *  every text that is not saved, the open file's included. false: some were kept.
     *  `of`: only those documents. */
    giveUp: useCallback((why: string, of: (name: string) => boolean = () => true) => {
      givingUp.current ??= (async () => {
        let all = true;
        for (const { name, ytext } of unsavedTexts().filter((d) => of(d.name))) {
          await noDialog();
          if (!unsavedTexts().some((d) => d.ytext === ytext)) continue; // answered meanwhile
          all = !later.current.has(ytext) && (await offer(name, ytext, why)) && all;
        }
        if (!all) setStuck(true);
        return all;
      })().finally(() => { givingUp.current = null; });
      return givingUp.current;
    }, [offer]),
  };
}
