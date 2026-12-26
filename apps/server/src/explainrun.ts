import fs from 'node:fs';
import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { CompileError } from './compile.js';
import { explain, generalHints, type RawError } from './texcause.js';

/** `ms` counts from when the thread is up: on a busy server the start alone can take longer. */
export const EXPLAIN_LIMITS = { ms: 1000, startMs: 3000, heapMb: 256 };

/**
 * The rows of a run with what its sources say about them (texcause.ts). The
 * sources are anyone's text, and this process carries everybody's live
 * editing, so they are read in a thread of its own that is ended at a limit;
 * the rows then come with the hints their messages alone allow. Never rejects:
 * an explanation is no reason for a typeset to fail.
 */
export function explained(dir: string, rootFile: string, errors: RawError[]): Promise<CompileError[]> {
  return new Promise((resolve) => {
    // run from source, a worker finds the modules beside it only with tsx's loader, which it does not inherit
    const start = import.meta.url.endsWith('.ts')
      ? { code: `import(${JSON.stringify(import.meta.resolve('tsx/esm/api'))}).then((t) => { t.register(); return import(${JSON.stringify(import.meta.url)}); })`, eval: true }
      : { code: new URL(import.meta.url), eval: false };
    const failed = (why: string) => console.error(`[compile] could not explain the errors: ${why}`);
    let worker: Worker;
    try {
      worker = new Worker(start.code, { eval: start.eval, workerData: { kind: 'aldine-explain', dir, rootFile, errors }, resourceLimits: { maxOldGenerationSizeMb: EXPLAIN_LIMITS.heapMb } });
    } catch (err) {
      // no thread to be had (a container's process limit) throws here and sends no 'error'
      failed((err as Error).message);
      resolve(generalHints(errors));
      return;
    }
    let settled = false;
    const finish = (rows: CompileError[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(rows);
    };
    const without = (why: string) => {
      if (!settled) failed(why);
      finish(generalHints(errors));
    };
    let timer = setTimeout(() => without('the thread did not start in time'), EXPLAIN_LIMITS.startMs);
    worker.on('message', (r: 'ready' | CompileError[]) => {
      if (r !== 'ready') return finish(r);
      if (settled) return;
      clearTimeout(timer);
      timer = setTimeout(() => without(`it took more than ${EXPLAIN_LIMITS.ms} ms`), EXPLAIN_LIMITS.ms);
    });
    worker.once('error', (err: Error) => without(err.message));
    worker.once('exit', (code) => without(`the thread ended with code ${code}`));
  });
}

/** A larger file is data, not writing. */
const MAX_BYTES = 24_000_000;

/** The project's files as a typeset sees them. Without util.ts: it loads the
 *  configuration, which would repeat its warnings on every typeset. */
function filesOf(dir: string) {
  const base = fs.realpathSync(dir);
  const read = (rel: string): string | null => {
    const abs = path.join(base, rel);
    try {
      // a link, or a path that leaves the project, is none of its files
      if (!abs.startsWith(base + path.sep) || fs.realpathSync(abs) !== abs) return null;
      const st = fs.statSync(abs);
      return st.isFile() && st.size <= MAX_BYTES ? fs.readFileSync(abs, 'utf8') : null;
    } catch { return null; }
  };
  const list = (): string[] => {
    const out: string[] = [];
    const walk = (rel: string) => {
      for (const e of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
        // the names store.listFiles leaves out (isHiddenName)
        if (/^\.(?:git[. ]*$|papyr-out[. ]*$|aldine)/i.test(e.name)) continue;
        if (e.isDirectory()) walk(`${rel}${e.name}/`);
        else if (e.isFile() && /\.(?:tex|bib)$/i.test(e.name)) out.push(rel + e.name);
      }
    };
    walk('');
    return out.sort((a, b) => a.localeCompare(b));
  };
  return { read, list };
}

if (!isMainThread && workerData?.kind === 'aldine-explain') {
  parentPort?.postMessage('ready');
  const { read, list } = filesOf(workerData.dir);
  parentPort?.postMessage(explain(workerData.errors, workerData.rootFile, read, list));
}
