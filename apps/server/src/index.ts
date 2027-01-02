import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { instance } from './instance.js';
import { buildApp, isCollabUpgrade, isLiveUpgrade } from './app.js';
import { dropRevertFolders, finishDeletes } from './gitops.js';
import { finishPulls } from './pull.js';
import { unlessShut } from './rewriting.js';
import { hocuspocus, shutdownFlushSet, closeProjectConnections, closeUserConnections, onAutoCommit, recoverTyped, finishSaves, settleForShutdown, unstoredDocs, closeExpiredLinkSessions, closeSignedOutConnections, SIGNED_OUT_CHECK_MS } from './collab.js';
import { watchLive } from './live.js';
import { pruneAllMarks } from './since.js';
import { scheduleAutopush, setPullFirstHandler } from './autopush.js';
import { pullNow, startAutopull, stopAutopull } from './autopull.js';
import { checkProvisioning, deprovisionProject } from './provision.js';
import { TRASH_DAYS } from './trash.js';
import { initProjectEvents } from './events.js';
import { autosave } from './gitops.js';
import { sweepKeptDocs } from './keptDocs.js';
import { sweepMoved } from './movedFiles.js';
import { accessibleOffer, sweepAccessibleWork } from './accessible.js';
import * as store from './store.js';
import { captureError } from './observability.js';
import { db, initDb, closeDb } from './db/index.js';
import { initRateLimit } from './ratelimit.js';
import { ensureSigningSecret } from './output-signing.js';
import { AUTH_ENABLED, authBootLines, signupConfigWarnings } from './auth.js';
import { IMPORT_LIMIT, IMPORT_DEFAULT_MB, proxyBodyMb } from './importlimit.js';
import { registrationConfigWarnings } from './oauth/registration.js';
import { sessionConfigWarnings } from './sessions.js';
import { backfillMissingLastEdits, flushActivity } from './activity.js';
import { sweepAnsweredInvitations } from './account.js';
import { discover, oidcBootLine, oidcConfig, oidcConfigWarnings, oidcLogoutWarning } from './oidc.js';
import { ldapBootLine, ldapConfigWarnings } from './ldap.js';
import { identityProvider, samlBootLine, samlConfig, samlConfigWarnings, samlServiceProvider } from './saml.js';
import { startTemplatePreviews } from './templatepreviews.js';
import { outsideBootLines } from './outside.js';
import { logRunnerReadiness } from './runner.js';
import { originConfigWarnings, upgradeAllowed } from './requestguard.js';
import { dangerousFlagWarnings, defaultCredentialWarnings } from './deploywarnings.js';
import { signInLogWarnings } from './signinlog.js';
import { cspBootLine, cspWarnings } from './csp.js';

// Never let a stray rejection take down the collaboration server.
process.on('unhandledRejection', (reason) => { console.error('[aldine] unhandledRejection', reason); captureError(reason); });

// Select and connect the datastore (SQLite by default, JSON files or Postgres) before anything uses it.
await initDb();
// Connect Redis for cross-node rate limiting if REDIS_URL is set (else in-memory).
await initRateLimit();
// The PDF-link signer: a weak ALDINE_SIGNING_SECRET must not reach the first compile.
ensureSigningSecret();
// Cross-node revocation: when a peer node changes a project's access, or
// disables or deletes an account, close our local collab sockets for it so
// clients re-authenticate. No-op without Redis.
initProjectEvents({ onAccessChanged: closeProjectConnections, onAccountEnded: closeUserConnections });

dropRevertFolders();
await finishDeletes(); // first: recoverTyped passes over a branch without a folder
await finishPulls(async (id, run) => {
  if ((await db().claimProject?.(id)) === false) return;
  try { await run(); } finally { await db().releaseProject?.(id); }
}); // before recoverTyped, which merges typing into the files
recoverTyped();
finishSaves();
const app = await buildApp();

await app.listen({ port: config.port, host: '0.0.0.0' });
// asks the compiler now what it can do, so that the first page is told
accessibleOffer();
// After listen: reading the shipped previews and hashing checkouts never delays it.
startTemplatePreviews();
void logRunnerReadiness();

// Yjs collaboration over WebSocket at <basePath>/collab
const wss = new WebSocketServer({ noServer: true });
const liveWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
let shuttingDown = false;
// A connection stays open for the keep-alive time after its answer, and a stop
// would wait for that. Not closeIdleConnections(): to Node a connection is idle
// while a large answer is still being sent.
app.server.on('request', (req, res) => { res.once('finish', () => { if (shuttingDown) req.socket.end(); }); });
app.server.on('upgrade', (request, socket, head) => {
  // A WebSocket is not bound by the same-origin policy: any page could open
  // one with the visitor's cookie.
  if (isCollabUpgrade(request.url) && !upgradeAllowed(request.headers)) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  if (isLiveUpgrade(request.url) && !shuttingDown) {
    liveWss.handleUpgrade(request, socket, head, (ws) => { void watchLive(ws, request); });
  } else if (isCollabUpgrade(request.url) && !shuttingDown) {
    wss.handleUpgrade(request, socket, head, (ws) => {
      hocuspocus.handleConnection(ws, request);
    });
  } else {
    socket.destroy();
  }
});

console.log(`[aldine] server on :${config.port}${config.basePath} — data=${config.dataDir} compiler=${config.compilerUrl}`);
{
  const { info, warning } = authBootLines(process.env, AUTH_ENABLED);
  console.log(info);
  if (warning) console.warn(warning);
}
for (const warning of signupConfigWarnings()) console.warn(warning);
if (IMPORT_LIMIT.warning) console.warn(IMPORT_LIMIT.warning);
if (IMPORT_LIMIT.mb !== IMPORT_DEFAULT_MB) console.log(`[aldine] ZIP import up to ${IMPORT_LIMIT.mb} MB; a reverse proxy in front has to allow ${proxyBodyMb()} MB bodies`);
for (const warning of sessionConfigWarnings()) console.warn(warning);
for (const warning of registrationConfigWarnings()) console.warn(warning);
for (const warning of originConfigWarnings()) console.warn(warning);
for (const line of [...outsideBootLines(), cspBootLine()]) console.log(line);
for (const warning of instance.warnings) console.warn(warning);
for (const warning of [...dangerousFlagWarnings(), ...defaultCredentialWarnings(), ...signInLogWarnings(), ...cspWarnings()]) console.warn(warning);
if (AUTH_ENABLED) {
  for (const warning of oidcConfigWarnings()) console.warn(warning);
  const line = oidcBootLine();
  if (line) {
    console.log(line);
    // Warms the discovery cache; an unreachable IdP is logged, never fatal.
    const c = oidcConfig()!;
    discover(c.issuer).then((d) => {
      const warning = oidcLogoutWarning(d);
      if (warning) console.warn(warning);
    }, (err) => console.warn(`[aldine] OIDC discovery failed (sign-in will retry): ${err.message}`));
  }
  for (const warning of [...ldapConfigWarnings(), ...samlConfigWarnings()]) console.warn(warning);
  const directory = ldapBootLine();
  if (directory) console.log(directory);
  const samlLine = samlBootLine();
  if (samlLine) {
    console.log(samlLine);
    identityProvider(samlConfig()!).catch((err) => console.warn(`[aldine] SAML: ${err.message} (sign-in will retry)`));
  } else {
    const sp = samlServiceProvider();
    if (sp) console.log(`[aldine] SAML: this server's metadata for the identity provider is at ${sp.metadataUrl}`);
  }
}

// Trash purge: hard-delete soft-deleted projects after ALDINE_TRASH_DAYS
// (default 30). Swept on boot and daily; errors are logged, never fatal.
// Every autosave that landed on main is pushed to the linked remote (when the
// project has autopush on); provisioned GitLab projects are removed with the
// purge in case the trash-time deletion failed.
onAutoCommit((projectId, branch, push) => { if (push && branch === 'main') scheduleAutopush(projectId); });
setPullFirstHandler(async (projectId) => (await store.readMeta(projectId)).autopull === true && pullNow(projectId));
startAutopull();
void checkProvisioning();
const sweepTrash = () => store.purgeExpiredTrash(TRASH_DAYS, async (meta) => { await deprovisionProject(meta); })
  .then((ids) => { if (ids.length) console.log(`[aldine] trash purge: removed ${ids.length} project(s) older than ${TRASH_DAYS}d`); })
  .catch((err) => console.error('[aldine] trash purge failed', err));
sweepTrash();
setInterval(sweepTrash, 24 * 60 * 60 * 1000).unref();
// A share link that expired reaches no route: the "last looked" marks of the
// people it let in go with the next of these.
const sweepMarks = () => pruneAllMarks().catch((err) => console.error('[aldine] mark sweep failed', err));
void sweepMarks();
setInterval(sweepMarks, 24 * 60 * 60 * 1000).unref();
// Answered invitations go on naming an address after its account is gone.
const sweepInvitations = () => sweepAnsweredInvitations().then((n) => { if (n) console.log(`[aldine] dropped ${n} answered invitation(s) to addresses without an account`); })
  .catch((err) => console.error('[aldine] invitation sweep failed', err));
void sweepInvitations();
setInterval(sweepInvitations, 24 * 60 * 60 * 1000).unref();
// Kept doc states of removed files (keptDocs.ts) expire after a day.
const sweepKept = () => { try { sweepKeptDocs(); sweepMoved(); } catch (err) { console.error('[aldine] kept doc sweep failed', err); } };
sweepKept();
setInterval(sweepKept, 60 * 60 * 1000).unref();
// Copies of accessible PDF runs a killed server left. One that shares the folder with others leaves theirs.
const sweepAccessible = (old: boolean) => { try { sweepAccessibleWork({ old }); } catch (err) { console.error('[aldine] accessible PDF sweep failed', err); } };
sweepAccessible(!!process.env.REDIS_URL);
setInterval(() => sweepAccessible(true), 60 * 60 * 1000).unref();
// A share link's expiry reaches the sockets it let in within this interval;
// REST requests are refused from the moment it passes.
setInterval(() => { closeExpiredLinkSessions(); }, 15_000).unref();
setInterval(() => { closeSignedOutConnections().catch((err) => console.error('[aldine] collab credential check failed', err)); }, SIGNED_OUT_CHECK_MS).unref();
// Projects from before last edits were recorded get one from their history,
// in the background; the project list asks for any this misses.
backfillMissingLastEdits().catch((err) => console.error('[aldine] last-edit backfill failed', err));

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[aldine] ${signal} — flushing ${hocuspocus.documents.size} open documents…`);
  try {
    // commit only the branches that had open docs or pending agent work
    // (typically a handful), not every project — avoids a SIGTERM fan-out of
    // hundreds of git processes. autosave, not commitAll: pending agent work
    // must land under its author before the anonymous sweep, exactly as the
    // debounce would have done.
    stopAutopull();
    await settleForShutdown();
    const dirty = shutdownFlushSet();
    // In the same tick as the flush, so no edit is taken in after it: a tab
    // sends what it has again once it reconnects. app.close() below would wait
    // for these sockets until the supervisor kills the process.
    for (const ws of [...wss.clients, ...liveWss.clients]) ws.terminate();
    await Promise.allSettled(dirty.map((d) => unlessShut(d.projectId, autosave(d.projectId, d.branch, 'aldine: autosave on shutdown'))));
    if (unstoredDocs()) console.error(`[aldine] ${unstoredDocs()} document(s) could not be stored; their text is only in the tabs that have them open`);
    console.log(`[aldine] flushed ${dirty.length} project/branch(es); exiting`);
  } catch (err) {
    console.error('[aldine] shutdown flush error', err);
  }
  await flushActivity().catch((err) => console.error('[aldine] could not record the last edits and typesets', err));
  try { await app.close(); await closeDb(); } catch { /* noop */ }
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
