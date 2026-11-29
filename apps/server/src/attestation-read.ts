import * as gitops from './gitops.js';
import * as auth from './auth.js';
import { verifyTrailers, parseTrailers, ANONYMOUS_ATTESTER, type Trailer } from './attestation.js';

/** Who git and the attestation trailer say wrote a line. */
export interface LineWitness {
  committed: boolean;
  /** The commit that last changed the line was an assistant's. */
  agent: boolean;
  /** The person whose attestation trailer covers the line as it is now, by current display name; null without a valid one. */
  attester: { id: string; name: string } | null;
  /** A trailer is there but signed with a key this server no longer has. */
  staleKey?: true;
  /** The server could not read its attestation key: nothing counts. */
  keyError?: true;
  hash: string;
  /** Committer time of that commit, in seconds; Infinity for an uncommitted line. */
  time: number;
}

const ANONYMOUS_NAME = 'Someone';
/** Lines longer than this are not verified (a marks line is far shorter). */
const MAX_LINE = 2000;

/** An account's display name now. */
export function attesterName(id: string): Promise<string> {
  if (id === ANONYMOUS_ATTESTER) return Promise.resolve(ANONYMOUS_NAME);
  return auth.getUser(id).then((u) => u?.name || u?.email || 'a deleted account', () => 'an unknown account');
}

/**
 * Reads `file`'s blame once (-w -M), the commits it names once each (their
 * trailers parsed once, at most eight), and answers for the 1-based
 * `lines` asked whether that line carries a valid attestation. Read-only.
 */
export async function attestedLines(projectId: string, branch: string, file: string, text: string, lines: number[]): Promise<(line: number) => LineWitness | undefined> {
  const all = text.split('\n');
  const blame = await gitops.blameFile(projectId, branch, file, all.length, { ignoreMoves: true });
  const wanted = [...new Set(lines)].filter((n) => n >= 1 && n <= all.length && blame[n - 1]);
  const details = await gitops.commitDetails(projectId, wanted.map((n) => blame[n - 1]).filter((b) => b.committed).map((b) => b.hash));
  const trailers = new Map<string, Trailer[]>();
  for (const [hash, d] of details) trailers.set(hash, parseTrailers(d.message));
  const nameCache = new Map<string, Promise<string>>();
  const nameOf = (id: string) => { let p = nameCache.get(id); if (!p) { p = attesterName(id); nameCache.set(id, p); } return p; };
  const resolved = new Map<number, LineWitness>();
  for (const n of wanted) {
    const b = blame[n - 1];
    if (!b.committed) { resolved.set(n, { committed: false, agent: false, attester: null, hash: '', time: Infinity }); continue; }
    const d = details.get(b.hash);
    const content = all[n - 1].replace(/\r$/, '');
    let v: ReturnType<typeof verifyTrailers> = null;
    let keyError = false;
    try {
      if (d && content.trim() && content.length <= MAX_LINE) v = verifyTrailers(trailers.get(b.hash) ?? [], { projectId, file, line: content, tree: d.tree, parent: d.parent });
    } catch (err) {
      // fail closed: a key that cannot be read attests nothing, and the view still answers
      keyError = true;
      console.error('[attestation] the key could not be read:', (err as Error)?.message || err);
    }
    const id = v && 'userId' in v ? v.userId : null;
    resolved.set(n, {
      committed: true, agent: gitops.isAgentAuthor(b.author), attester: id ? { id, name: await nameOf(id) } : null,
      ...(v && 'stale' in v ? { staleKey: true as const } : {}), ...(keyError ? { keyError: true as const } : {}), hash: b.hash, time: d?.time ?? 0,
    });
  }
  return (n) => resolved.get(n);
}

/** The attester id of a request that may attest: a signed-in person, not a guest and not a token; without sign-in, the anonymous person. */
export function attesterOf(req: any, reqUser: (req: any) => auth.PublicUser | null): string | null {
  if (req._tokenScope) return null;
  if (!auth.AUTH_ENABLED) return ANONYMOUS_ATTESTER;
  const u = reqUser(req);
  if (!u || u.guest) return null;
  return u.id;
}
