import type { FastifyInstance } from 'fastify';
import * as gitops from './gitops.js';
import type * as auth from './auth.js';
import { BRANCH_RE } from './util.js';
import { presubmissionView, markItem, signOff, PresubmissionError, type Attester } from './presubmission.js';
import { queueCheck, modeOf } from './pdfcheck.js';
import * as store from './store.js';
import { attesterOf } from './attestation-read.js';
import { presubmissionLimiter, clientKey } from './ratelimit.js';

/**
 * "Check before submission" (docs/PRESUBMISSION.md). Reading is open to
 * everyone who can read the project; access tokens are rate-limited, since
 * a view scans the whole branch. Marking, dismissing and signing off are
 * POSTs outside TOKEN_PROJECT_WRITES and GUEST_ROUTES, refused here to
 * tokens and guests as well: only these routes write the attestation that
 * makes a mark or a sign-off count. Checking the typeset PDF is refused to
 * them the same way. Each answers with the new view.
 */
export function registerPresubmissionRoutes(app: FastifyInstance, deps: {
  reqUser: (req: any) => auth.PublicUser | null;
  commitAuthor: (req: any) => gitops.CommitAuthor | undefined;
}): void {
  const { reqUser, commitAuthor } = deps;

  const branchOf = async (req: any, reply: any, raw: unknown): Promise<string | null> => {
    const branch = typeof raw === 'string' && raw ? raw : 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) { reply.code(400).send({ error: 'invalid branch name' }); return null; }
    try { await gitops.ensureWorktree(req.params.id, branch); } catch { reply.code(404).send({ error: 'Branch not found' }); return null; }
    return branch;
  };
  /** The person attesting, or null after refusing: tokens, guests and requests without an account cannot. */
  const attester = (req: any, reply: any): Attester | null => {
    const id = attesterOf(req, reqUser);
    if (!id) { reply.code(403).send({ error: 'Only a person signed in to Aldine can do this' }); return null; }
    // without sign-in there is no account to commit as: the line and the commit name "Someone"
    return { id, author: commitAuthor(req) ?? (reqUser(req)?.name || reqUser(req)?.email || 'Someone') };
  };
  const fail = (reply: any, err: unknown) => {
    if (err instanceof PresubmissionError) return reply.code(err.status).send({ error: err.message });
    throw err;
  };

  app.get<{ Params: { id: string }; Querystring: { branch?: string } }>('/api/projects/:id/presubmission', async (req, reply) => {
    if ((req as any)._tokenScope && !(await presubmissionLimiter.take(clientKey(req, reqUser(req)?.id)))) {
      return reply.code(429).send({ error: 'Too many checks in a row; wait a minute' });
    }
    const branch = await branchOf(req, reply, req.query.branch);
    if (!branch) return;
    return presubmissionView(req.params.id, branch);
  });

  app.post<{ Params: { id: string }; Body: { branch?: string; id?: string; action?: string; reason?: string } }>('/api/projects/:id/presubmission/mark', async (req, reply) => {
    const who = attester(req, reply);
    if (!who) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const action = req.body?.action;
    if (!/^[0-9a-f]{16}$/.test(id)) return reply.code(400).send({ error: 'id required' });
    if (action !== 'checked' && action !== 'dismissed' && action !== 'reopen') return reply.code(400).send({ error: 'action must be checked, dismissed or reopen' });
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    try { await markItem(req.params.id, branch, id, action, reason, who); } catch (err) { return fail(reply, err); }
    return presubmissionView(req.params.id, branch);
  });

  // Checks the typeset PDF now (pdfcheck.ts), a person's request only: a token, a guest or an
  // assistant reads the stored result through the view and never starts a check.
  app.post<{ Params: { id: string }; Body: { branch?: string } }>('/api/projects/:id/presubmission/pdf-check', async (req, reply) => {
    const who = attester(req, reply);
    if (!who) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    if (modeOf(await store.readMeta(req.params.id)) === 'off') return reply.code(409).send({ error: 'The typeset-PDF check is off on this server' });
    // queued, not awaited: the panel looks again while the view says "running"
    queueCheck(req.params.id, branch, true);
    return reply.code(202).send(await presubmissionView(req.params.id, branch));
  });

  app.post<{ Params: { id: string }; Body: { branch?: string; venue?: string } }>('/api/projects/:id/presubmission/signoff', async (req, reply) => {
    const who = attester(req, reply);
    if (!who) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    const venue = typeof req.body?.venue === 'string' ? req.body.venue : '';
    try { await signOff(req.params.id, branch, venue, who); } catch (err) { return fail(reply, err); }
    return presubmissionView(req.params.id, branch);
  });
}
