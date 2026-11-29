import type { FastifyInstance } from 'fastify';
import * as gitops from './gitops.js';
import type * as auth from './auth.js';
import { BRANCH_RE } from './util.js';
import { presubmissionView, markItem, signOff, PresubmissionError } from './presubmission.js';

/**
 * "Check before submission" (docs/PRESUBMISSION.md). Reading is open to
 * everyone who can read the project, access tokens included. Marking,
 * dismissing and signing off are POSTs outside TOKEN_PROJECT_WRITES and
 * GUEST_ROUTES, refused to tokens here as well: what they write counts
 * only as a person's own commit.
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
  const personOnly = (req: any, reply: any): boolean => {
    if (req._tokenScope) { reply.code(403).send({ error: 'Only a person signed in to Aldine can do this' }); return false; }
    return true;
  };
  // without sign-in there is no account to commit as: the line and the commit name "Someone"
  const author = (req: any) => commitAuthor(req) ?? (reqUser(req)?.name || reqUser(req)?.email || 'Someone');
  const fail = (reply: any, err: unknown) => {
    if (err instanceof PresubmissionError) return reply.code(err.status).send({ error: err.message });
    throw err;
  };

  app.get<{ Params: { id: string }; Querystring: { branch?: string } }>('/api/projects/:id/presubmission', async (req, reply) => {
    const branch = await branchOf(req, reply, req.query.branch);
    if (!branch) return;
    return presubmissionView(req.params.id, branch);
  });

  app.post<{ Params: { id: string }; Body: { branch?: string; id?: string; action?: string; reason?: string } }>('/api/projects/:id/presubmission/mark', async (req, reply) => {
    if (!personOnly(req, reply)) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    const id = typeof req.body?.id === 'string' ? req.body.id : '';
    const action = req.body?.action;
    if (!/^[0-9a-f]{16}$/.test(id)) return reply.code(400).send({ error: 'id required' });
    if (action !== 'checked' && action !== 'dismissed' && action !== 'reopen') return reply.code(400).send({ error: 'action must be checked, dismissed or reopen' });
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    try { return await markItem(req.params.id, branch, id, action, reason, author(req)); } catch (err) { return fail(reply, err); }
  });

  app.post<{ Params: { id: string }; Body: { branch?: string; venue?: string } }>('/api/projects/:id/presubmission/signoff', async (req, reply) => {
    if (!personOnly(req, reply)) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    const venue = typeof req.body?.venue === 'string' ? req.body.venue : '';
    try { return await signOff(req.params.id, branch, venue, author(req)); } catch (err) { return fail(reply, err); }
  });
}
