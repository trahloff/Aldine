import type * as Y from 'yjs';
import { api, ApiError, type Whereabouts } from '../api';

/** What became of a file that is no longer listed. `ydoc`: this tab's copy of
 *  its document, which tells it from other files of that name. Rejects when
 *  there is no answer. */
export async function whereIs(id: string, branch: string, path: string, ydoc?: Y.Doc | null): Promise<Whereabouts> {
  try {
    const r = await api.fileMoved(id, branch, path, ydoc ? someClients(ydoc) : []);
    return { ...r, now: typeof r.now === 'string' ? r.now : null };
  } catch (err) {
    // An older server does not know the question, and refuses a guest what it
    // does not know. Whether the project is still open to them, the file list says.
    if (err instanceof ApiError && (err.status === 404 || err.status === 403)) return { known: false, now: null };
    throw err;
  }
}

/** Any one the server's document shares proves it the same; this tab's own
 *  may not have arrived there. 1 stands for no one client (server: LATE_BEGINNING). */
function someClients(ydoc: Y.Doc): number[] {
  return [...ydoc.store.clients.keys()].filter((c) => c !== ydoc.clientID && c !== 1).slice(0, 50);
}

const who = (w: Whereabouts): string | null => (w.by ? (w.token ? `An assistant or script of ${w.by}` : w.by) : null);
const folder = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** The same account can be signed in on several computers, and nothing says which one it was. */
const ELSEWHERE = 'in another window or on another device';

/** "Ada renamed a.tex to b.tex" */
export function movedSentence(from: string, to: string, w: Whereabouts, mine: boolean): string {
  const verb = folder(from) === folder(to) ? 'renamed' : 'moved';
  if (mine && !w.token) return `${from} was ${verb} to ${to} ${ELSEWHERE}`;
  const by = who(w);
  return by ? `${by} ${verb} ${from} to ${to}` : `${from} was ${verb} to ${to}`;
}

/** "Ada deleted a.tex." */
export function goneSentence(path: string, branch: string, w: Whereabouts, mine = false): string {
  if (!w.known) return `${path} is no longer on ${branch}: it was deleted or renamed.`;
  if ((mine || w.mine) && !w.token) return `${path} was deleted ${ELSEWHERE}.`;
  const by = who(w);
  return by ? `${by} deleted ${path}.` : `${path} was deleted.`;
}
