import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Comment, type SinceVisit } from '../api';
import { noteMarking } from '../util/homeNews';
import { createSinceWatch, type SinceWatch } from '../util/sinceVisit';

const USES = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'scroll', 'touchstart'] as const;

/**
 * What others changed on this branch since the person last looked, and when
 * that mark may move (util/sinceVisit.ts). Off (`on` false) without accounts,
 * for guests and on a showcase: nobody's mark could be kept.
 * `firstLook` resolves once the first answer is known: the news that is
 * shown, or null. `on` null: not known yet. A page that opens in the
 * background asks when it is seen.
 */
export function useSinceVisit(id: string, branch: string, on: boolean | null) {
  const key = `${id}::${branch}`;
  const [state, setState] = useState<{ key: string; since: SinceVisit } | null>(null);
  const watch = useRef<SinceWatch | null>(null);
  const first = useRef<{ key: string; answer: Promise<SinceVisit | null>; settle(s: SinceVisit | null): void } | null>(null);
  if (first.current?.key !== key) {
    first.current?.settle(null);
    let settle!: (s: SinceVisit | null) => void;
    const answer = new Promise<SinceVisit | null>((ok) => { settle = ok; });
    first.current = { key, answer, settle };
  }

  useEffect(() => {
    if (on === false) first.current?.settle(null);
    if (!on) return;
    const mine = first.current;
    const w = createSinceWatch({
      ask: () => api.sinceVisit(id, branch),
      mark: (seen) => noteMarking(id, api.markSinceVisit(id, branch, seen)),
      show: (since) => setState(since && { key, since }),
      // not only the first look: another one may take over from it
      answered: (s) => mine?.settle(s),
    });
    watch.current = w;
    let used = 0;
    const present = () => document.visibilityState === 'visible' && document.hasFocus();
    const use = (back = false) => {
      if (!present()) return;
      used = Date.now();
      void w.use(back);
    };
    // moving a pointer fires all the time
    const often = () => { if (Date.now() - used > 1000) use(); };
    const back = () => use(true);
    use();
    const timer = setInterval(() => w.tick(), 60_000);
    for (const e of USES) window.addEventListener(e, often, { passive: true, capture: true });
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      w.stop();
      watch.current = null;
      clearInterval(timer);
      for (const e of USES) window.removeEventListener(e, often, { capture: true });
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
      setState(null);
    };
  }, [id, branch, key, on]);

  return {
    since: state?.key === key ? state.since : null,
    firstLook: useCallback(() => first.current!.answer, []),
    /** Whether the line tells of the assistant's edits so far; a line that is up is brought up to date for it. */
    tellsOfAssistant: useCallback(async (): Promise<boolean> => {
      await first.current!.answer;
      if (!watch.current?.up()) return false;
      // undefined: another look took over
      const s = await watch.current.refresh() ?? await watch.current?.refresh();
      return !!s?.assistants.length;
    }, []),
    /** The person read these commits of the assistant. */
    reviewed: useCallback(async (hashes: string[]) => {
      await watch.current?.reviewed(async () => (await noteMarking(id, api.markSinceReviewed(id, branch, hashes))).stored).catch(() => { /* the line tells of them again */ });
    }, [id, branch]),
    /** The person has this thread open. */
    readThread: useCallback(async (c: Comment) => {
      const look = first.current;
      await look?.answer;
      const w = watch.current;
      // Home waits for all of it, the question before the mark too
      if (w && first.current === look) await noteMarking(id, w.readThread(c).then((stored) => ({ stored }))).catch(() => { /* still new the next time */ });
    }, [id]),
    committed: useCallback(() => watch.current?.committed(), []),
    refresh: useCallback(async () => await watch.current?.refresh(), []),
    markLine: useCallback(async () => (await watch.current?.markLine()) ?? null, []),
    markSeen: useCallback(async (s: SinceVisit) => { await watch.current?.markSeen(s); }, []),
  };
}
