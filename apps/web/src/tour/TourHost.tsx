import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../components/Auth';
import { onStartTour, readTour, resumePending, type TourActions, type TourContext, type TourPart } from './state';

/** The engine, the card and the stops: one chunk, fetched when the offer or the tour first shows. */
const Tour = lazy(() => import('./Tour'));

/** A tour that fails (a chunk that will not load, a bug) goes away and takes nothing with it. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

/**
 * The tour's place on a page: decides whether to offer it (first run, an
 * offer and never an auto-start) or to carry on with the editor part the
 * Home part promised, and starts it when the palette, a menu or Settings
 * asks. The rest, recording the answer among it, is in the tour's chunk.
 * `ready`: the page has what `ctx` describes (the project, its files).
 */
export default function TourHost({ part, ready, ctx, actions }: { part: TourPart; ready: boolean; ctx: TourContext; actions?: TourActions }) {
  const { user, guest, tourOn } = useAuth();
  const asGuest = !!guest && !user;
  const [shown, setShown] = useState<{ mode: 'offer' | 'run'; n: number } | null>(null);
  const decided = useRef(false);

  useEffect(() => {
    if (!tourOn || !ready || decided.current) return;
    decided.current = true;
    if (asGuest) return;
    const rec = readTour(user, false);
    if (part === 'editor' && (resumePending() || (rec?.home === 'done' && !rec.editor))) setShown({ mode: 'run', n: 0 });
    // a phone's editor has no corner to spare: the … menu has the tour
    else if (!rec && (part === 'home' || ctx.layout !== 'phone')) setShown({ mode: 'offer', n: 0 });
  }, [tourOn, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => (tourOn ? onStartTour(() => setShown((s) => ({ mode: 'run', n: (s?.n ?? 0) + 1 }))) : undefined), [tourOn]);

  if (!tourOn || !shown) return null;

  return (
    <Quiet>
      <Suspense fallback={null}>
        <Tour key={shown.n} mode={shown.mode} part={part} ctx={ctx} actions={actions} onClose={() => setShown(null)} />
      </Suspense>
    </Quiet>
  );
}
