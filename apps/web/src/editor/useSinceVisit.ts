import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type SinceVisit } from '../api';
import { createSinceWatch, hasNews, type SinceWatch } from '../util/sinceVisit';

const USES = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'scroll', 'touchstart'] as const;

/**
 * What others changed on this branch since the person last looked, and when
 * that mark may move (util/sinceVisit.ts). Off (`on` false) without accounts,
 * for guests and on a showcase: nobody's mark could be kept.
 * `firstLook` resolves once the first answer is known: the news that is
 * shown, or null. `inView`: the file whose text is on screen. `on` null: not known yet. A page that opens in the background asks when it is seen.
 */
export function useSinceVisit(id: string, branch: string, on: boolean | null, inView: string | null) {
  const view = useRef(inView);
  view.current = inView;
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
    const w = createSinceWatch({
      ask: () => api.sinceVisit(id, branch),
      mark: (seen) => api.markSinceVisit(id, branch, seen),
      inView: () => view.current,
      show: (since) => setState(since && { key, since }),
    });
    watch.current = w;
    const mine = first.current;
    let used = 0;
    const present = () => document.visibilityState === 'visible' && document.hasFocus();
    const use = () => {
      if (!present()) return;
      used = Date.now();
      void w.use()?.then((s) => { if (s !== undefined) mine?.settle(hasNews(s) ? s : null); });
    };
    // moving a pointer fires all the time
    const often = () => { if (Date.now() - used > 1000) use(); };
    const check = () => { if (present()) use(); else w.away(); };
    const leaving = () => w.away();
    use();
    const timer = setInterval(() => w.tick(), 60_000);
    for (const e of USES) window.addEventListener(e, often, { passive: true, capture: true });
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('blur', check);
    window.addEventListener('pagehide', leaving);
    return () => {
      w.away();
      w.stop();
      watch.current = null;
      clearInterval(timer);
      for (const e of USES) window.removeEventListener(e, often, { capture: true });
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('blur', check);
      window.removeEventListener('pagehide', leaving);
      setState(null);
    };
  }, [id, branch, key, on]);

  useEffect(() => { watch.current?.viewChanged(); }, [inView]);

  return {
    since: state?.key === key ? state.since : null,
    firstLook: useCallback(() => first.current!.answer, []),
    committed: useCallback(() => watch.current?.committed(), []),
    refresh: useCallback(async () => await watch.current?.refresh(), []),
    markLine: useCallback(async () => (await watch.current?.markLine()) ?? null, []),
    markSeen: useCallback(async (s: SinceVisit) => { await watch.current?.markSeen(s); }, []),
  };
}
