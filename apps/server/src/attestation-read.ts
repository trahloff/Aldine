import * as gitops from './gitops.js';
import * as auth from './auth.js';
import { verifyAttestation, ANONYMOUS_ATTESTER } from './attestation.js';

/** Who git and the attestation trailer say wrote a line. */
export interface LineWitness {
  committed: boolean;
  /** The commit that last changed the line was an assistant's. */
  agent: boolean;
  /** The person whose attestation trailer covers the line as it is now, by current display name; null without a valid one. */
  attester: { id: string; name: string } | null;
  hash: string;
  /** Committer time of that commit, in seconds; Infinity for an uncommitted line. */
  time: number;
}

const ANONYMOUS_NAME = 'Someone';

/**
 * Reads `file`'s blame once (-w -M) and the commits it names, and answers,
 * per 1-based line, whether that line carries a valid attestation. Read-only.
 */
export async function attestedLines(projectId: string, branch: string, file: string, text: string): Promise<(line: number) => LineWitness | undefined> {
  const lines = text.split('\n');
  const blame = await gitops.blameFile(projectId, branch, file, lines.length, { ignoreMoves: true });
  const details = await gitops.commitDetails(projectId, blame.filter((b) => b.committed).map((b) => b.hash));
  const names = new Map<string, Promise<string>>();
  const nameOf = (id: string) => {
    if (id === ANONYMOUS_ATTESTER) return Promise.resolve(ANONYMOUS_NAME);
    let p = names.get(id);
    if (!p) { p = auth.getUser(id).then((u) => u?.name || u?.email || 'a deleted account', () => 'an unknown account'); names.set(id, p); }
    return p;
  };
  const resolved = new Map<number, LineWitness>();
  // names are looked up once per call; the answers below are synchronous
  for (let n = 1; n <= lines.length; n++) {
    const b = blame[n - 1];
    if (!b) continue;
    if (!b.committed) { resolved.set(n, { committed: false, agent: false, attester: null, hash: '', time: Infinity }); continue; }
    const d = details.get(b.hash);
    const content = lines[n - 1].replace(/\r$/, '');
    const id = d && content.trim() ? verifyAttestation(d.message, { projectId, file, line: content, tree: d.tree, parent: d.parent }) : null;
    resolved.set(n, { committed: true, agent: gitops.isAgentAuthor(b.author), attester: id ? { id, name: await nameOf(id) } : null, hash: b.hash, time: d?.time ?? 0 });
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
