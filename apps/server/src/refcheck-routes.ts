import type { FastifyInstance } from 'fastify';
import * as store from './store.js';
import * as gitops from './gitops.js';
import type * as auth from './auth.js';
import { BRANCH_RE } from './util.js';
import { refCheckLimiter, clientKey } from './ratelimit.js';
import { attesterOf } from './attestation-read.js';
import { checkView, startCheck, markVerified, suggestReplacement, lookupsEnabled, RefCheckError } from './refcheck-run.js';

/**
 * The reference check's routes (docs/REFERENCE_CHECK.md). Reading the last
 * result is open to everyone who can read the project, access tokens
 * included. Running a check, consenting, marking and suggesting are POSTs
 * outside TOKEN_PROJECT_WRITES and GUEST_ROUTES, so only a signed-in person
 * with edit access reaches them: an assistant can never start the lookups.
 */
export function registerReferenceCheckRoutes(app: FastifyInstance, deps: {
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
  const personName = (req: any) => reqUser(req)?.name || reqUser(req)?.email || 'Someone';
  const fail = (reply: any, err: unknown) => {
    if (err instanceof RefCheckError) return reply.code(err.status).send({ error: err.message });
    throw err;
  };

  app.get<{ Params: { id: string }; Querystring: { branch?: string } }>('/api/projects/:id/references/check', async (req, reply) => {
    const branch = await branchOf(req, reply, req.query.branch);
    if (!branch) return;
    return checkView(req.params.id, branch);
  });

  app.post<{ Params: { id: string }; Body: { branch?: string } }>('/api/projects/:id/references/check', async (req, reply) => {
    if (!personOnly(req, reply)) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    const meta = await store.readMeta(req.params.id);
    let lookups = lookupsEnabled() && !meta.referenceCheck?.off;
    if (lookups && !meta.referenceCheck?.consentedAt) {
      // Consent covers sending titles and DOIs; with nothing to send, the local checks run without asking.
      if ((await checkView(req.params.id, branch)).pending > 0) {
        return reply.code(409).send({ error: 'Agree to the lookups for this project first', code: 'consent' });
      }
      lookups = false;
    }
    if (!(await refCheckLimiter.take(clientKey(req, reqUser(req)?.id)))) {
      return reply.code(429).send({ error: 'You started several checks in a row; wait a few minutes before the next one' });
    }
    const r = startCheck(req.params.id, branch, personName(req), lookups, { person: reqUser(req)?.id ?? clientKey(req, undefined) });
    if (!r.started) {
      if (r.reason === 'running') return reply.code(409).send({ error: 'A check of this branch is running already', code: 'running' });
      if (r.reason === 'project') return reply.code(409).send({ error: 'A check of another branch of this project is running; try again when it is done' });
      if (r.reason === 'person') return reply.code(409).send({ error: 'Your check of another project is still running; try again when it is done' });
      return reply.code(503).send({ error: 'Other reference checks are running on this server; try again in a minute' });
    }
    return reply.code(202).send({ started: true });
  });

  app.post<{ Params: { id: string }; Body: { consent?: boolean; off?: boolean } }>('/api/projects/:id/references/check/consent', async (req, reply) => {
    if (!personOnly(req, reply)) return;
    if (req.body?.consent !== true && typeof req.body?.off !== 'boolean') return reply.code(400).send({ error: 'Send consent: true or off: true/false' });
    const { referenceCheck: rc = {} } = await store.updateMeta(req.params.id, (m) => {
      const next = { ...(m.referenceCheck ?? {}) };
      if (req.body?.consent === true) { next.consentedAt = new Date().toISOString(); next.consentedBy = personName(req); next.off = false; }
      if (typeof req.body?.off === 'boolean') next.off = req.body.off;
      return { ...m, referenceCheck: next };
    });
    return { consented: !!rc.consentedAt, off: !!rc.off };
  });

  app.post<{ Params: { id: string }; Body: { branch?: string; key?: string } }>('/api/projects/:id/references/check/verify', async (req, reply) => {
    if (!personOnly(req, reply)) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (!key || key.length > 200 || /[\s\t]/.test(key)) return reply.code(400).send({ error: 'key required' });
    const attester = attesterOf(req, reqUser);
    if (!attester) return reply.code(403).send({ error: 'Only a person signed in to Aldine can do this' });
    // without sign-in there is no account to commit as: the line and the commit name "Someone"
    const author = commitAuthor(req) ?? personName(req);
    try { return await markVerified(req.params.id, branch, key, author, attester); } catch (err) { return fail(reply, err); }
  });

  app.post<{ Params: { id: string }; Body: { branch?: string; key?: string } }>('/api/projects/:id/references/check/suggest', async (req, reply) => {
    if (!personOnly(req, reply)) return;
    const branch = await branchOf(req, reply, req.body?.branch);
    if (!branch) return;
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (!key) return reply.code(400).send({ error: 'key required' });
    const u = reqUser(req);
    try { return await suggestReplacement(req.params.id, branch, key, { name: personName(req), ...(u ? { id: u.id } : {}) }); } catch (err) { return fail(reply, err); }
  });
}
