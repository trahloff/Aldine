/**
 * Export-for-submission jobs (submission.ts): who gets an export that is
 * already running or finished, and that nothing outlives a forgotten job.
 * The jobs here fail at once (no such project), which is all the
 * bookkeeping needs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-subjobs-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.ALDINE_DATASTORE = 'json';
process.env.ALDINE_SUBMISSION_JOB_TTL_MS = '200';
const { initDb } = await import('../src/db/index.ts');
await initDb();
const { startSubmission, currentSubmission, submissionJob, submissionMemory } = await import('../src/submission.ts');

const opts = { shrinkImages: false };
const job = startSubmission('nosuchproject', 'main', opts, 'agent-1');
eq(currentSubmission('agent-1', 'nosuchproject', 'main', opts)?.id, job.id, 'a running export is joined');
check(currentSubmission('agent-2', 'nosuchproject', 'main', opts) === null, 'by its owner only');
check(currentSubmission('agent-1', 'nosuchproject', 'main', { shrinkImages: true }) === null, 'with the same options only');
await job.done;
eq(job.state, 'failed', 'the job fails: no such project');
check(currentSubmission('agent-1', 'nosuchproject', 'main', opts, true) === null, 'a finished export nobody is waiting for is not handed out again: edits since would be missing');
job.awaitingPickup = true;
eq(currentSubmission('agent-1', 'nosuchproject', 'main', opts, true)?.id, job.id, 'an agent told to call again gets the end of that export');
check(currentSubmission('agent-1', 'nosuchproject', 'main', opts, true) === null, 'once');
check(submissionJob('nosuchproject', job.id, 'agent-2') === null, 'another owner cannot follow it');
eq(submissionJob('nosuchproject', job.id, 'agent-1')?.id, job.id, 'its owner can');

await new Promise((r) => setTimeout(r, 300));
eq(submissionMemory(), { jobs: 0, latest: 0, liveFiles: 0 }, 'a forgotten job leaves nothing behind');
check(submissionJob('nosuchproject', job.id, 'agent-1') === null, 'and is no longer known');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('submission jobs: ok');
