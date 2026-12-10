import { config } from './config.js';

type TaskResult = { exitCode: number; stdOut: Buffer[]; stdErr: Buffer[] };

const warned = new Set<string>();

/** What to tell the operator when git refuses `dir` for its owner. */
export function dubiousOwnershipMessage(dir: string, uid = process.getuid?.() ?? 0): string {
  return `[git] git refuses ${dir}: its files belong to another user than the server's (uid ${uid}), so nothing in it is committed. ` +
    `Give the data back to uid ${uid}, e.g. \`docker compose exec -u 0 app chown -R ${uid}:0 ${config.dataDir}\` ` +
    '(deploy/README.md, "Unprivileged containers").';
}

/**
 * simple-git's `errors` option, with its default rule (a nonzero exit with
 * stderr fails, the message is stdout and stderr), that also logs git's
 * "dubious ownership" refusal once per repository. Autosave callers swallow
 * the failure, and without this line a volume left to root (a rollback, a
 * restore, a `docker compose exec` as root) stops committing without a word.
 */
export function gitErrors(dir: string, log: (line: string) => void = console.error) {
  return (error: Buffer | Error | undefined, result: TaskResult): Buffer | Error | undefined => {
    // simple-git may hand in the failure already made from stderr: look at
    // stderr itself either way.
    if (result.exitCode && !warned.has(dir) && Buffer.concat(result.stdErr).includes('dubious ownership')) {
      warned.add(dir);
      log(dubiousOwnershipMessage(dir));
    }
    if (error || !(result.exitCode && result.stdErr.length)) return error;
    return Buffer.concat([...result.stdOut, ...result.stdErr]);
  };
}
