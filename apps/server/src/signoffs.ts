import type { CompileError } from './compile.js';

/** TeX's own sign-off after a real error ("Emergency stop", "==> Fatal error
 *  occurred, no output PDF file produced!"): nothing to fix on its own line. */
const SIGN_OFF = /^(?:!\s*)?(?:Emergency stop|(?:==>\s*)?Fatal error occurred)/i;

export function isSignOff(message: string): boolean {
  return SIGN_OFF.test(message.trim());
}

/**
 * Drops each sign-off that follows a real error and marks that error with
 * what the sign-off said: TeX stopped there, and with "no output PDF file
 * produced" that there is no PDF. A sign-off with no real error before it
 * stays in the list, since it is then the only word on why the run failed.
 * Done once, on the run's result, so everything that counts errors (Home,
 * the editor, the MCP tools) counts the same rows. Relies on `errors` being
 * in log order, as the compiler reports them (apps/compiler/server.js
 * parseLog; a .blg's errors come after the log's).
 */
export function foldSignOffs(errors: CompileError[]): CompileError[] {
  const kept: CompileError[] = [];
  let last = -1;
  for (const e of errors) {
    if (e.type === 'error' && isSignOff(e.message)) {
      if (last >= 0) {
        const noPdf = /no output PDF/i.test(e.message) || kept[last].stopped === 'no-pdf';
        kept[last] = { ...kept[last], stopped: noPdf ? 'no-pdf' : 'here' };
        continue;
      }
    } else if (e.type === 'error') last = kept.length;
    kept.push(e);
  }
  return kept;
}
