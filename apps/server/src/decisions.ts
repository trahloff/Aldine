import type { Comment, Decision, DecisionAnswer } from './db/types.js';
import { addComment, getComment, updateThread, moveDecisions } from './comments.js';
import { betweenRewrites } from './rewriting.js';
import { docView, signalThread, flushBranchDocs, refreshBranchDocsFromDisk, scheduleCommit, signalCommitted } from './collab.js';
import { DECISIONS_FILE, withDecisionRow } from './decisions-file.js';
import { noteEdit } from './activity.js';
import * as gitops from './gitops.js';
import * as store from './store.js';

/**
 * Open decisions: review comments that ask a question with two to four
 * options. An assistant or a person asks; only a person signed in to the
 * browser, with edit access, decides (the route is closed to access tokens,
 * guests and reviewers). An assistant may withdraw what it asked while it is
 * open, nothing else: every tool that changes a thread goes through
 * assistantMay. Text from the asker is one plain line per field.
 *
 * A decision is the project's, whatever branch it was asked on: every branch
 * lists it (comments.threadsOn), a question is asked once, and MAX_OPEN counts
 * them all. `branch` is where its passage and its DECISIONS.md are; when that
 * branch is deleted, keepDecisions makes it main.
 */

export const LIMITS = { question: 200, why: 600, label: 80, consequence: 300, waiting: 80, answer: 500, reason: 500 } as const;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
export const MAX_WAITING = 5;
/** Open decisions one person's assistants may have in a project, on all its branches. */
export const MAX_OPEN = 5;
const MAX_EARLIER = 20;
/** A larger DECISIONS.md is left alone. */
const MAX_FILE = 2 * 1024 * 1024;
/** How long an answer waits for its row in DECISIONS.md, which a push or pull can hold up. */
const RECORD_WAIT_MS = 3000;

export class DecisionError extends Error {
  constructor(public status: number, message: string, public code?: 'decided' | 'closed' | 'already_asked' | 'too_many_open', public threads: Comment[] = []) { super(message); }
}

/** Characters that hide text or turn its reading order around. */
const UNSEEN = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\u{E0000}-\u{E007F}]/gu;
const oneLine = (v: unknown) => (typeof v === 'string' ? v.replace(UNSEEN, '').replace(/[\s\p{Cc}]+/gu, ' ').trim() : '');

function field(v: unknown, name: string, max: number): string {
  const s = oneLine(v);
  if (s.length > max) throw new DecisionError(400, `${name} is too long: ${s.length} of ${max} characters`);
  return s;
}

/** The decision a request asks for; throws a DecisionError that says what to change. */
export function readDecision(input: unknown): Decision {
  const d = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const question = field(d.question, 'The question', LIMITS.question);
  if (!question) throw new DecisionError(400, 'Ask a question');
  const why = field(d.why, 'Why it matters', LIMITS.why);
  const options = (Array.isArray(d.options) ? d.options : []).slice(0, MAX_OPTIONS + 1).map((o, i) => {
    const label = field(o?.label, `Option ${i + 1}`, LIMITS.label);
    if (!label) throw new DecisionError(400, `Option ${i + 1} is empty`);
    const consequence = field(o?.consequence, `The consequence of option ${i + 1}`, LIMITS.consequence);
    return { label, ...(consequence ? { consequence } : {}) };
  });
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) throw new DecisionError(400, `Give ${MIN_OPTIONS} to ${MAX_OPTIONS} options`);
  if (new Set(options.map((o) => o.label.toLowerCase())).size !== options.length) throw new DecisionError(400, 'Two options are the same');
  const { recommended } = d;
  if (recommended !== undefined && !(Number.isInteger(recommended) && (recommended as number) >= 0 && (recommended as number) < options.length)) throw new DecisionError(400, 'The recommended option is not one of the options');
  const waiting = (Array.isArray(d.waiting) ? d.waiting : []).map((w) => field(w, 'What waits on it', LIMITS.waiting)).filter(Boolean);
  if (waiting.length > MAX_WAITING) throw new DecisionError(400, `Name at most ${MAX_WAITING} things that wait`);
  return {
    question, options,
    ...(why ? { why } : {}),
    ...(recommended !== undefined ? { recommended: recommended as number } : {}),
    ...(waiting.length ? { waiting: [...new Set(waiting)] } : {}),
  };
}

/** The question in words: what a release without decisions, an email and the card over the text show. */
export function decisionBody(d: Decision): string {
  return [
    `Decision needed: ${d.question}`,
    ...(d.why ? [d.why] : []),
    d.options.map((o, i) => `${i + 1}. ${o.label}${o.consequence ? `: ${o.consequence}` : ''}${d.recommended === i ? ' (recommended)' : ''}`).join('\n'),
    ...(d.waiting ? [`Waiting on this: ${d.waiting.join('; ')}`] : []),
  ].join('\n\n');
}

export const isOpen = (c: Comment): boolean => !!c.decision && !c.decision.answer && !c.resolved;

/** Most blocking first: the one more things wait on, then the older. */
export const byBlocking = (a: Comment, b: Comment): number =>
  (b.decision?.waiting?.length ?? 0) - (a.decision?.waiting?.length ?? 0) || a.createdAt.localeCompare(b.createdAt);

const same = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

type Thread = Omit<Comment, 'id' | 'createdAt' | 'resolved' | 'replies' | 'body' | 'decision' | 'suggestion'>;

/** Asks. An assistant's question is refused when it was asked before in the project, or when MAX_OPEN of its person's are open. */
export function askDecision(projectId: string, thread: Thread, decision: Decision): Promise<Comment> {
  return addComment(projectId, { ...thread, body: decisionBody(decision), decision }, (list) => {
    if (!decision.assistant) return;
    const asked = list.filter((c) => c.decision && same(c.decision.question) === same(decision.question) && (isOpen(c) || c.decision.answer)).pop();
    if (asked) throw new DecisionError(409, 'This was asked before', 'already_asked', [asked]);
    const open = list.filter((c) => isOpen(c) && c.decision!.assistant && c.agentFor === thread.agentFor);
    if (open.length >= MAX_OPEN) throw new DecisionError(409, `${MAX_OPEN} decisions are open`, 'too_many_open', open);
  });
}

/** Why an assistant working for account `userId` (undefined without accounts) may not do this to thread `c`; null when it may. */
export function assistantMay(c: Comment, userId: string | undefined, act: 'withdraw' | 'reopen' | 'edit' | 'delete', replyIndex?: number): string | null {
  if (replyIndex !== undefined) return c.replies[replyIndex]?.answer ? 'That reply is a person\'s decision: only a person changes it, in Aldine.' : null;
  if (!c.decision) return null;
  if (c.decision.answer) return 'A person decided this: only a person changes or removes it, in Aldine. If something has changed since, say so with reply_comment.';
  if (act === 'edit') return 'A decision keeps the question it was asked with: withdraw it with resolve_comment and ask again.';
  if (act === 'reopen') return 'Only a person reopens a decision. Ask again with ask_decision if it is still needed.';
  if (!c.decision.assistant || c.agentFor !== userId) return `${c.author} asked for this decision: only they or a person with edit access can close it. Say what you know with reply_comment.`;
  return null;
}

export interface Choice { option?: unknown; text?: unknown; reason?: unknown; /** `at` of the answer this one replaces. */ replaces?: unknown }
export interface Decider { id?: string; name: string; author: gitops.CommitAuthor }

/**
 * A person's answer. The first of two at once stands; the other is told who
 * decided and what, and can replace that answer knowingly. The answer is
 * stored before DECISIONS.md is touched, and only the request that stored it
 * writes the row, so a row is written once and never holds up an answer.
 */
export async function decide(projectId: string, id: string, choice: Choice, who: Decider): Promise<Comment | null> {
  const reason = field(choice.reason, 'The reason', LIMITS.reason);
  const own = field(choice.text, 'The answer', LIMITS.answer);
  const thread = await getComment(projectId, id);
  // DECISIONS.md is looked for in the branch's files, which a branch not opened since a restore has yet to get
  if (thread) await gitops.ensureWorktree(projectId, thread.branch).catch(() => {});
  // git takes the file away for a moment while a pull replaces it
  const recorded = !!thread && await betweenRewrites(projectId, () => store.fileExists(projectId, thread.branch, DECISIONS_FILE));
  let previous: DecisionAnswer | undefined;
  let answer!: DecisionAnswer;
  const decided = await updateThread(projectId, id, (c) => {
    const d = c.decision;
    if (!d) throw new DecisionError(400, 'This comment asks for no decision');
    previous = d.answer;
    if (previous && choice.replaces !== previous.at) throw new DecisionError(409, `${previous.by} already decided this: “${previous.text}”.`, 'decided');
    if (!previous && c.resolved) throw new DecisionError(409, 'This was closed without a decision. Reopen it to decide.', 'closed');
    if (!previous && choice.replaces !== undefined) throw new DecisionError(409, 'This decision was opened again meanwhile. Look at it again.', 'closed');
    const option = choice.option === undefined || choice.option === null ? undefined : d.options[choice.option as number];
    if (choice.option !== undefined && choice.option !== null && !option) throw new DecisionError(400, 'That option does not exist');
    const text = option ? option.label : own;
    if (!text) throw new DecisionError(400, 'Choose an option or write your own answer');
    const now = Date.now();
    answer = {
      ...(option ? { option: choice.option as number } : {}), text, ...(reason ? { reason } : {}),
      by: who.name, ...(who.id ? { byId: who.id } : {}),
      at: new Date(previous ? Math.max(now, Date.parse(previous.at) + 1) : now).toISOString(),
      ...((c.branch === thread?.branch ? recorded : store.fileExists(projectId, c.branch, DECISIONS_FILE)) ? { record: 'pending' as const } : {}),
    };
    if (previous) d.earlier = [...(d.earlier ?? []), previous].slice(-MAX_EARLIER);
    d.answer = answer;
    c.resolved = true;
    c.replies.push({ author: who.name, ...(who.id ? { authorId: who.id } : {}), body: `Decided: ${text}${reason ? `\n\n${reason}` : ''}`, createdAt: answer.at, answer: true });
  });
  if (!decided) return null;
  if (!answer.record) return decided;
  const { at } = answer;
  const written = record(projectId, decided, answer, previous, who.author)
    .catch((err) => { console.error(`[aldine] a decision was not added to ${DECISIONS_FILE}: ${(err as Error)?.message || err}`); return 'failed' as const; })
    .then((state) => updateThread(projectId, id, (c) => {
      for (const a of [c.decision?.answer, ...(c.decision?.earlier ?? [])]) if (a?.at === at) a.record = state;
    }))
    .catch((err) => { console.error('[aldine] a decision\'s record state was not saved:', (err as Error)?.message || err); return null; });
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((r) => { timer = setTimeout(() => r(null), RECORD_WAIT_MS); });
  const done = await Promise.race([written, late]);
  clearTimeout(timer);
  if (!done) void written.then((c) => { if (c) signalThread(projectId, c); });
  return done ?? decided;
}

/** A table cell: no bare pipe, and no Markdown link, image or HTML out of
 *  someone's words. A backslash of theirs before punctuation would undo the
 *  one added here; before a letter (\beta) it is a backslash anyway. */
const cell = (s: string) => s.replace(/\\(?=[!-/:-@[-`{-~])|[|[<]/g, '\\$&');
const answered = (question: string, a: DecisionAnswer) => `${question} ${a.text}`;

/** `branch` is gone: its decisions stay with the project, on main. An answer's row counts as added only if main has it (it was merged). */
export async function keepDecisions(projectId: string, branch: string): Promise<void> {
  const file = await betweenRewrites(projectId, () => {
    try { return store.readFile(projectId, 'main', DECISIONS_FILE).toString('utf8'); } catch { return ''; /* main has none */ }
  });
  const moved = await moveDecisions(projectId, branch, 'main', (d) => {
    for (const a of [d.answer, ...(d.earlier ?? [])]) if (a?.record && !file.includes(cell(answered(d.question, a)))) delete a.record;
  });
  if (moved.length) signalThread(projectId, moved[0]);
}

const day = (at: string) => at.slice(0, 10);

async function record(projectId: string, c: Comment, a: DecisionAnswer, previous: DecisionAnswer | undefined, author: gitops.CommitAuthor): Promise<'added' | 'failed'> {
  const question = c.decision!.question;
  const why = [a.reason ?? '', previous ? `(replaces “${previous.text}” of ${day(previous.at)})` : ''].filter(Boolean).join(' ');
  return gitops.withRepoLock(projectId, async () => {
    // From here to the refresh in one tick: what people type in the file meanwhile stays.
    flushBranchDocs(projectId, c.branch);
    const before = store.readFile(projectId, c.branch, DECISIONS_FILE);
    if (before.length > MAX_FILE) return 'failed';
    let raw: string;
    try { raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(before); } catch { return 'failed'; }
    if (raw.includes('\0') || /^(<{7}|>{7}) /m.test(docView(raw).text)) return 'failed';
    const next = withDecisionRow(raw, { date: day(a.at), decision: cell(answered(question, a)), why: cell(why), by: cell(a.by), ...(why ? { withoutWhy: cell(`${answered(question, a)} (${why})`) } : {}) });
    if (!next) return 'failed';
    store.writeFile(projectId, c.branch, DECISIONS_FILE, next.text);
    refreshBranchDocsFromDisk(projectId, c.branch, [DECISIONS_FILE]);
    noteEdit(projectId, c.branch, a.byId ? { id: a.byId, name: a.by } : null);
    await gitops.commitWriteHeld(projectId, c.branch, [{ path: DECISIONS_FILE, before, after: next.text }], `Decide: ${question.length > 100 ? `${question.slice(0, 99)}…` : question}`, author)
      .then(() => signalCommitted(projectId, c.branch))
      .catch((err) => {
        // the row is in the file: the next autosave commits it, under the person's name
        console.error(`[aldine] the commit of ${DECISIONS_FILE} failed: ${(err as Error)?.message || err}`);
        const { email } = typeof author === 'string' ? { email: undefined } : author;
        if (a.byId) gitops.noteWriters(projectId, c.branch, [DECISIONS_FILE], { id: a.byId, name: a.by, ...(email ? { email } : {}) });
        scheduleCommit(projectId, c.branch);
      });
    return 'added';
  });
}
