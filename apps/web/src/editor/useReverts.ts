import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type LeftPlace } from '../api';
import { useToast, useToastDismiss } from '../components/Toast';
import { leftOf, places, revertLeft, type RevertLeft } from '../util/revertLeft';

export interface RevertResult { ok: boolean; hash?: string; author?: string | null; left?: LeftPlace[] }

/** A revert, and what is said of it. */
export interface RevertJob {
  branch: string;
  /** Newest first. */
  hashes: string[];
  message: string;
  author: string;
  /** Asks for the message of the edits still waiting; null: cancelled. */
  ask?: () => Promise<string | null | undefined>;
  /** It takes a revert back, so what it reverts returns. */
  back?: boolean;
  /** Its toast: a later one with this key replaces it. */
  key: string;
  testId: string;
  say: {
    /** "The assistant’s edits are reverted" */
    did: string;
    failed: string;
    done: (r: RevertResult) => string;
    nothing: string;
  };
  after: (changed: boolean) => void;
  /** How to take this revert back, once it is the commit `hash`. */
  undo?: { label: string; job: (hash: string) => RevertJob };
}

/** How long a revert runs before a toast says so, beside the button that started it. */
const SLOW_MS = 700;
const RUNNING = 'revert-running';

/**
 * Every revert of the page, one at a time. A page's revert may take half a
 * minute: its answer is shown on the branch it was made on, and named
 * after it elsewhere.
 */
export function useReverts(projectId: string, branch: string) {
  const toast = useToast();
  const dismissToast = useToastDismiss();
  /** What the running one is doing, as its button says it. */
  const [reverting, setReverting] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [open, setOpen] = useState<{ left: RevertLeft; action?: { label: string; job: RevertJob } } | null>(null);
  const busy = useRef(false);
  const here = useRef({ projectId, branch, on: true });
  here.current.projectId = projectId;
  here.current.branch = branch;
  useEffect(() => { here.current.on = true; return () => { here.current.on = false; }; }, []);
  useEffect(() => () => setOpen(null), [projectId, branch]);
  /** Toasts whose button runs a revert of this project. */
  const offered = useRef(new Set<string>());
  useEffect(() => () => { offered.current.forEach(dismissToast); offered.current.clear(); }, [projectId, dismissToast]);

  useEffect(() => {
    if (!reverting) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => { clearTimeout(t); setSlow(false); };
  }, [reverting]);
  useEffect(() => {
    if (!slow || !reverting) return;
    toast(reverting, 'info', { key: RUNNING, sticky: true });
    return () => dismissToast(RUNNING);
  }, [slow, reverting, toast, dismissToast]);

  const run = useCallback(async (job: RevertJob): Promise<RevertResult | null> => {
    const sameProject = () => here.current.on && here.current.projectId === projectId;
    /** A way back that failed stays on offer: its toast went with the press. */
    const again = (text: string, kind: 'error' | 'info') => {
      if (job.back) offered.current.add(job.key);
      toast(text, kind, job.back && sameProject()
      ? { label: 'Try again', key: job.key, testId: job.testId, sticky: true, onClick: () => { void run(job); } } : undefined);
    };
    if (busy.current) { if (job.back) again('Another revert is still running. Try again when it is done', 'info'); return null; }
    busy.current = true;
    try {
      const checkpoint = await job.ask?.();
      if (checkpoint === null) { if (job.back) again('Cancelled. Nothing was changed', 'info'); return null; }
      setReverting(job.back ? 'Bringing back…' : 'Reverting…');
      const seen = () => sameProject() && here.current.branch === job.branch;
      const there = () => `On ${job.branch}${sameProject() ? '' : ' of the project you left'}: `;
      try {
        const res: RevertResult = await api.revertCommits(projectId, job.branch, job.hashes, job.message, job.author, checkpoint, true);
        const undo = job.undo && res.hash ? { label: job.undo.label, job: job.undo.job(res.hash) } : undefined;
        const way = undo && sameProject() ? { label: undo.label, testId: undo.job.testId, key: undo.job.key, onClick: () => { void run(undo.job); } } : undefined;
        if (way) offered.current.add(way.key);
        if (job.back) dismissToast(job.key);
        if (!seen()) {
          const text = !res.ok ? job.say.nothing : res.left ? `${job.say.did}, except in ${places(res.left.length)} edited or moved since` : job.say.did;
          toast(there() + text, res.ok ? 'ok' : 'info', res.left ? { ...way, sticky: true } : way);
          return res;
        }
        if (res.left) setOpen({ left: revertLeft(res.left, { ...job.say, back: job.back }), action: undo && { label: 'Undo the revert', job: undo.job } });
        else if (job.back) setOpen(null);
        if (!res.left || !job.back) toast(res.ok ? job.say.done(res) : job.say.nothing, res.ok ? 'ok' : 'info', way);
        job.after(res.ok);
        return res;
      } catch (err) {
        const left = leftOf(err), said = err instanceof Error ? err.message : String(err);
        // the server's own message already opens with "Could not revert"
        const text = left ? `${job.say.failed}: ${places(left.length)} edited or moved since` : /^Could not revert/.test(said) ? said : `${job.say.failed}: ${said}`;
        if (!seen()) again(there() + text, 'error');
        else if (left) setOpen({ left: revertLeft(left, { failed: job.say.failed, back: job.back }), action: job.back ? { label: 'Try again', job } : undefined });
        else again(text, 'error');
        return null;
      }
    } finally {
      busy.current = false;
      setReverting(null);
    }
  }, [projectId, toast, dismissToast]);

  return { run, reverting, left: open?.left ?? null, action: open?.action ?? null, close: useCallback(() => setOpen(null), []) };
}
