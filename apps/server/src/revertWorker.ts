import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { planRevert, type Draft, type RevertPlan, type RevertSource } from './revertPlan.js';

/** `ms` counts from when the thread is up: on a busy server the start alone can take longer. */
export const REVERT_LIMITS = { ms: 15_000, startMs: 15_000, heapMb: 1024 };

/** The comparison was ended at a limit. The message goes on from "later edits overlap it, and comparing them ". */
export class RevertLimitError extends Error {}

type Ask = { id: number; draft?: Draft; renamed?: string };

/**
 * planRevert in a thread of its own, ended at a limit: the texts are anyone's
 * and may be large, and this process carries everybody's live editing. The
 * thread asks for one text at a time, so none of them holds this one up either.
 */
export function planRevertInWorker({ textOf, renamedSince, whole, ...data }: RevertSource): Promise<RevertPlan> {
  const marks = [...new Set(data.commits.flatMap((c) => c.changes.flatMap((x) => (x.to && whole(x.to) ? [x.to] : []))))];
  return new Promise((resolve, reject) => {
    // run from source, a worker finds the modules beside it only with tsx's loader, which it does not inherit
    const start = import.meta.url.endsWith('.ts')
      ? { code: `import(${JSON.stringify(import.meta.resolve('tsx/esm/api'))}).then((t) => { t.register(); return import(${JSON.stringify(import.meta.url)}); })`, eval: true }
      : { code: new URL(import.meta.url), eval: false };
    const worker = new Worker(start.code, { eval: start.eval, workerData: { kind: 'aldine-revert', ...data, marks }, resourceLimits: { maxOldGenerationSizeMb: REVERT_LIMITS.heapMb } });
    const finish = (settle: () => void) => { clearTimeout(timer); void worker.terminate(); settle(); };
    const tooLong = () => finish(() => reject(new RevertLimitError('took too long')));
    let timer = setTimeout(tooLong, REVERT_LIMITS.startMs);
    worker.on('message', (m: 'ready' | Ask | { plan: RevertPlan } | { failed: string }) => {
      if (m === 'ready') { clearTimeout(timer); timer = setTimeout(tooLong, REVERT_LIMITS.ms); return; }
      if ('plan' in m) { finish(() => resolve(m.plan)); return; }
      if ('failed' in m) { finish(() => reject(new Error(m.failed))); return; }
      (m.draft ? textOf(m.draft) : renamedSince(m.renamed!)).then((answer) => worker.postMessage({ id: m.id, answer }), (err) => finish(() => reject(err)));
    });
    worker.once('error', (err: Error & { code?: string }) => finish(() => reject(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new RevertLimitError('took too much memory') : err)));
    worker.once('exit', (code) => finish(() => reject(new Error(`the comparison ended with code ${code}`))));
  });
}

if (!isMainThread && workerData?.kind === 'aldine-revert') {
  const port = parentPort!;
  const waiting = new Map<number, (answer: any) => void>();
  let ids = 0;
  const ask = <T>(q: Omit<Ask, 'id'>): Promise<T> => new Promise((resolve) => { waiting.set(++ids, resolve); port.postMessage({ id: ids, ...q }); });
  port.on('message', ({ id, answer }) => { waiting.get(id)?.(answer); waiting.delete(id); });
  const texts = new Map<string, Promise<string | null>>();
  const { head, found, commits, marks } = workerData;
  port.postMessage('ready');
  planRevert({
    head, found, commits,
    textOf: (d) => {
      if (d.text !== undefined) return Promise.resolve(d.text);
      if (!d.oid) return Promise.resolve(null);
      const key = `${d.mode} ${d.oid}`;
      let t = texts.get(key);
      if (!t) texts.set(key, t = ask({ draft: d }));
      return t;
    },
    renamedSince: (hash) => ask({ renamed: hash }),
    whole: (p) => marks.includes(p),
  }).then((plan) => port.postMessage({ plan }), (err) => port.postMessage({ failed: String(err?.message ?? err) }));
}
