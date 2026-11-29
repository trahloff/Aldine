import crypto from 'node:crypto';
import { subkey } from './output-signing.js';

/**
 * The trailer that makes a line in references.verified, submission.checked
 * or a DECISIONS.md sign-off count (docs/PRESUBMISSION.md). Only the
 * person-only mark and sign-off routes write it, and every other commit
 * message has it stripped (gitops.cleanMessage), so a token, an assistant or
 * a pasted message cannot produce one. The HMAC covers who, which project,
 * file and line, and the tree and parent of the commit itself: copied onto
 * any other commit (a revert, a squash, a pulled forgery) it does not verify.
 */

export const ATTEST_TRAILER = 'Aldine-Attested-by';
/** Without sign-in there is no account: the instance's one anonymous person. */
export const ANONYMOUS_ATTESTER = 'anonymous';

const TRAILER_LINE = /^[ \t]*aldine-attested-by[ \t]*:.*$/gim;
const ID_RE = /^[A-Za-z0-9_.@:-]{1,128}$/;

/** `message` without any attestation trailer line, however spelled. */
export function stripAttestation(message: string): string {
  if (!/aldine-attested-by/i.test(message)) return message;
  return message.replace(TRAILER_LINE, '').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
}

export interface AttestedLine { projectId: string; file: string; line: string; tree: string; parent: string }

function mac(userId: string, a: AttestedLine): string {
  return crypto.createHmac('sha256', subkey('attestation'))
    .update(JSON.stringify(['v1', userId, a.projectId, a.file, a.line.replace(/\r$/, ''), a.tree, a.parent]))
    .digest('hex');
}

/** The trailer line for one attested line of a commit with this tree and parent. */
export function attestationTrailer(userId: string, a: AttestedLine): string {
  if (!ID_RE.test(userId)) throw new Error('attester id has characters a trailer cannot carry');
  return `${ATTEST_TRAILER}: ${userId} ${mac(userId, a)}`;
}

/** The user id of the trailer in `message` that attests this line, or null. */
export function verifyAttestation(message: string, a: AttestedLine): string | null {
  for (const m of message.matchAll(/^[ \t]*Aldine-Attested-by:[ \t]*(\S{1,128})[ \t]+([0-9a-f]{64})[ \t]*$/gm)) {
    const want = Buffer.from(mac(m[1], a), 'hex');
    const got = Buffer.from(m[2], 'hex');
    if (got.length === want.length && crypto.timingSafeEqual(got, want)) return m[1];
  }
  return null;
}
