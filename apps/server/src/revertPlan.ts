import { createHash } from 'node:crypto';
import { applied, contentBeyond, isSame, isShortSentence, loads, meaningOf, movedBy, namesIn, scan, sentencesOf, setsUp, takeBack, undoParts, type Names, type Part, type Sentence, type TakenBack } from './takeback.js';

/** A place a revert left as it is. `why`: `edited` its words were changed since, `near` its paragraph was;
 *  `together` it is part of a change that stays; `needed` what stays uses what it defines; `moved` its words are somewhere
 *  else now; `not-back` words it would put back, or a sentence much like them, were moved, taken out or written since;
 *  `file-changed`, `file-gone`, `file-taken` and `file-moved` say it of the whole file. */
export interface LeftPlace {
  file: string;
  line: number;
  /** What stands there now, cut short; '' where the revert did not put `back` back. */
  text: string;
  back: string;
  /** `text` or `back` goes on past what is shown. */
  cut?: { text?: true; back?: true };
  /** The project has no such file: it was deleted and is not put back. */
  missing?: true;
  why: 'edited' | 'near' | 'together' | 'needed' | 'moved' | 'not-back' | 'file-changed' | 'file-gone' | 'file-taken' | 'file-moved';
}

export interface Blob { mode: string; oid: string }
/** A file while a revert is worked out: a blob, or text no blob holds yet. */
export interface Draft { mode: string; oid: string | null; text?: string | null }
export interface FileChange { key: string; from: string | null; to: string | null; before: Blob | null; after: Blob | null }

/** Files whose text is read as LaTeX or prose; any other is one piece. */
const BY_WORDS = /\.(?:tex|ltx|bib|md|txt)$/i;
/** Files that define or use labels, macros and citation keys. */
const WITH_NAMES = /\.(?:tex|ltx|bib|bbl|sty|cls|tikz)$/i;
/** What a left place shows of its text. */
const LEFT_TEXT_MAX = 160;
/** Rounds of finding what must stay with what stays: each one works out most of it at once. */
const TOGETHER_ROUNDS = 20;

export interface RevertPlan { files: Map<string, Draft | null>; left: LeftPlace[] }
export interface RevertSource {
  /** The files as they are. */
  head: Map<string, Blob>;
  /** The files as the oldest of the commits found them. */
  found: Map<string, Blob>;
  /** Newest first. */
  commits: Array<{ hash: string; changes: FileChange[] }>;
  /** null: not text, or too much of it. */
  textOf(b: Draft): Promise<string | null>;
  /** Old name to new name of the files renamed since a commit. */
  renamedSince(hash: string): Promise<Map<string, string>>;
  whole(path: string): boolean;
}

/**
 * The files as they would be with the commits taken back, and the
 * places that stay because their words were edited since. A change that
 * belongs to one that stays (the other end of moved words, the label or macro
 * it uses, the file an \input names) stays as well.
 */
export async function planRevert({ head, found, commits, textOf, renamedSince, whole }: RevertSource): Promise<RevertPlan> {
  const same = async (d: Draft, b: Blob) => (d.oid ? d.oid === b.oid : d.text === await textOf(b));
  const cached = new Map<string, Part[] | null>();
  /** null: the file goes or stays whole. */
  const partsOf = async (c: FileChange): Promise<Part[] | null> => {
    let parts = cached.get(c.key);
    if (parts !== undefined) return parts;
    parts = null;
    if (c.before && c.after && c.before.oid !== c.after.oid && !whole(c.to!) && BY_WORDS.test(c.to!)) {
      const [was, is] = await Promise.all([textOf(c.before), textOf(c.after)]);
      if (was !== null && is !== null) parts = undoParts(is, was);
    }
    cached.set(c.key, parts);
    return parts;
  };
  /** What each change came to in the last round: most of them come to the same in the next. */
  const taken = new Map<string, { now: string; stays: string; r: Omit<TakenBack, 'text'> }>();
  /** Stands for a text, so that one per change is not kept. */
  const mark = (text: string) => createHash('sha1').update(text).digest('base64');

  /** One thing the revert does or leaves: `gone` is what it takes out, `back` what it puts back. */
  interface Step { key: string; change: string; file: string; whole: boolean; gone: string; back: string; /** Where `gone` stood in the change's own text. */ at?: { from: number; to: number } }
  interface Left extends Step { why: LeftPlace['why']; from: number; to: number }

  type Stays = Map<string, 'together' | 'needed' | 'not-back'>;
  interface Run { files: Map<string, Draft>; left: Left[]; done: Step[]; /** Taken out since by somebody. */ cut: Step[] }
  const run = async (stays: Stays): Promise<Run> => {
    const files = new Map<string, Draft>(head);
    let left: Left[] = [];
    const done: Step[] = [], cut: Step[] = [];
    const inTheWay = (p: string) => [...files.keys()].some((q) => q === p || q.startsWith(`${p}/`) || p.startsWith(`${q}/`));
    for (const { hash, changes } of commits) for (const c of changes) {
      const step = async (file: string): Promise<Step> => ({
        key: c.key, change: c.key, file, whole: true,
        gone: c.after ? await textOf(c.after) ?? '' : '', back: c.before ? await textOf(c.before) ?? '' : '',
      });
      /** Only the file's name. */
      const renamed = (file: string): Step => ({ key: `${c.key}\0name`, change: c.key, file, whole: true, gone: '', back: '' });
      const leave = async (file: string, why: LeftPlace['why']) => { left.push({ ...await step(file), why, from: 0, to: 0 }); };
      if (!c.after) {
        const at = files.get(c.from!);
        if (at && await same(at, c.before!)) continue;
        if (stays.has(c.key)) await leave(c.from!, stays.get(c.key)!);
        else if (inTheWay(c.from!)) await leave(c.from!, 'file-taken');
        else { files.set(c.from!, { ...c.before! }); done.push(await step(c.from!)); }
        continue;
      }
      let path = c.to!;
      if (!files.has(path)) path = (await renamedSince(hash)).get(path) ?? path;
      const file = files.get(path);
      if (!c.before) {
        // gone already, with what a newer commit changed in it
        if (!file) { left = left.filter((l) => l.file !== path || l.why !== 'file-gone'); cut.push(await step(path)); continue; }
        if (stays.has(c.key)) await leave(path, stays.get(c.key)!);
        else if (!(await same(file, c.after))) await leave(path, 'file-changed');
        else { files.delete(path); done.push(await step(path)); }
        continue;
      }
      if (!file) { await leave(path, 'file-gone'); continue; }
      const parts = await partsOf(c);
      const now = parts && await textOf(file);
      let next: Draft = file;
      if (parts && typeof now === 'string') {
        const is = (await textOf(c.after))!;
        if (now !== is && !scan(now)) { await leave(path, 'file-changed'); continue; }
        const keep = parts.flatMap((_, i) => (stays.has(`${c.key}\0${i}`) ? [i] : [])).join();
        const last = taken.get(c.key);
        const id = mark(now);
        const r = last && last.stays === keep && last.now === id ? { ...last.r, text: applied(now, last.r.edits) } : takeBack(is, parts, now, (i) => stays.has(`${c.key}\0${i}`));
        const { text: _, ...rest } = r;
        taken.set(c.key, { now: id, stays: keep, r: rest });
        for (const l of left) if (l.file === path && !l.whole) { l.from = movedBy(r.edits, l.from); l.to = movedBy(r.edits, l.to); }
        const part = (i: number): Step => ({ key: `${c.key}\0${i}`, change: c.key, file: path, whole: false, gone: is.slice(parts[i].from, parts[i].to), back: parts[i].insert, at: { from: parts[i].from, to: parts[i].to } });
        for (const i of r.done) done.push(part(i));
        for (const i of r.cut) cut.push(part(i));
        for (const l of r.left) left.push({ ...part(l.part), from: l.from, to: l.to, why: stays.get(`${c.key}\0${l.part}`) ?? (l.near ? 'near' : 'edited') });
        if (r.edits.length) next = { mode: file.mode, oid: null, text: r.text };
      } else if (c.before.oid !== c.after.oid && !(await same(file, c.before))) {
        if (stays.has(c.key)) { await leave(path, stays.get(c.key)!); continue; }
        if (!(await same(file, c.after))) { await leave(path, 'file-changed'); continue; }
        next = { ...file, oid: c.before.oid, text: undefined };
        done.push(await step(path));
      }
      if (file.mode === c.after.mode) next = { ...next, mode: c.before.mode };
      files.set(path, next);
      if (c.from === c.to || path === c.from) continue;
      const leaveName = (why: LeftPlace['why']) => left.push({ ...renamed(path), why, from: 0, to: 0 });
      if (path !== c.to) leaveName('file-moved');
      else if (stays.has(renamed(path).key)) leaveName(stays.get(renamed(path).key)!);
      else if (inTheWay(c.from!)) leaveName('file-taken');
      else {
        files.delete(path);
        files.set(c.from!, next);
        for (const s of [...left, ...done]) if (s.file === path) s.file = c.from!;
        done.push(renamed(c.from!));
      }
    }
    return { files, left, done, cut };
  };

  const byKey = new Map(commits.flatMap(({ changes }) => changes.map((c) => [c.key, c] as const)));
  const names = (s: Step) => { const c = byKey.get(s.change)!; return [c.from, c.to].filter((p): p is string => !!p); };
  /** A file one of the commits added, which stays: with everything in it. */
  const ownFile = (l: Left) => l.whole && !byKey.get(l.change)!.before;
  interface Facts { added: Set<string>; removed: Set<string>; gone: Names; back: Names }
  const facts = new Map<string, Facts>();
  const factsOf = (s: Step): Facts => {
    let f = facts.get(s.key);
    if (!f) facts.set(s.key, f = { added: contentBeyond(s.gone, s.back), removed: contentBeyond(s.back, s.gone), gone: namesIn(s.gone), back: namesIn(s.back) });
    return f;
  };
  /** Whether one of two steps is about the file and the other loads it or no longer does. */
  const loadsOther = (l: Step, s: Step): boolean => {
    if (l.whole === s.whole) return false;
    const [file, words] = l.whole ? [l, s] : [s, l];
    return names(file).some((p) => loads(words.gone, p) !== loads(words.back, p));
  };

  type Counts = Map<string, number>;
  const add = (to: Counts, from: Counts, sign = 1) => { for (const [x, n] of from) to.set(x, (to.get(x) ?? 0) + sign * n); };
  const read = new Map<string, Names>();
  /** The names of a project. */
  const readAll = async (files: Map<string, Draft>) => {
    const all = { defines: new Map() as Counts, uses: new Map() as Counts, loaded: '' };
    for (const [p, d] of files) {
      const text = WITH_NAMES.test(p) ? await textOf(d) : null;
      if (!text) continue;
      let n = read.get(text);
      if (!n) read.set(text, n = namesIn(text));
      add(all.defines, n.defines);
      add(all.uses, n.uses);
      all.loaded += n.loads;
    }
    return all;
  };
  const wordsIn = async (files: Map<string, Draft>): Promise<Counts> => {
    const all: Counts = new Map();
    for (const [p, d] of files) { const text = BY_WORDS.test(p) ? await textOf(d) : null; if (text) add(all, meaningOf(text)); }
    return all;
  };
  const today = { ...await readAll(head), words: await wordsIn(head) }, before = { ...await readAll(found), words: await wordsIn(found) };
  const has = (c: Counts, x: string) => (c.get(x) ?? 0) > 0;
  const more = (c: Counts, x: string, ...than: Counts[]) => than.every((t) => (c.get(x) ?? 0) > (t.get(x) ?? 0));

  /** From this many words on, what stands between two full stops counts as a sentence whatever it looks like. */
  const WHOLE = 4;
  const isWhole = (text: string, s: Sentence) => s.words.length >= WHOLE || isShortSentence(text, s);
  const wholeOf = (text: string) => sentencesOf(text).filter((s) => isWhole(text, s));
  const parted = new Map<string, { all: string[]; whole: string[] }>();
  /** The sentences of each paragraph, read once: from commit to commit nearly all of them stay. */
  const readParagraphs = (text: string) => text.split(/\n(?:[^\S\n]{0,99}\n)+/).map((x) => {
    let s = parted.get(x);
    if (!s) parted.set(x, s = { all: sentencesOf(x).map((q) => q.words.join(' ')), whole: wholeOf(x).map((q) => q.words.join(' ')) });
    return s;
  });
  const paragraphs = (text: string): string[][] => readParagraphs(text).map((s) => s.all);
  /** How often each whole sentence stands in some files. */
  const tally = async (files: Map<string, Draft>, only?: Set<string>): Promise<Counts> => {
    const n: Counts = new Map();
    for (const [p, d] of files) {
      const text = BY_WORDS.test(p) ? await textOf(d) : null;
      if (text) for (const s of readParagraphs(text)) for (const w of s.whole) if (!only || only.has(w)) n.set(w, (n.get(w) ?? 0) + 1);
    }
    return n;
  };
  const standing = await tally(head);
  /** The sentences that stand more often in `files` than today and than at any time before one of the commits, and by how much. */
  const doubled = async (files: Map<string, Draft>): Promise<Counts> => {
    const then = await tally(files);
    const extra: Counts = new Map();
    for (const [w, n] of then) if (n > 1 && n > (standing.get(w) ?? 0)) extra.set(w, n);
    if (!extra.size) return extra;
    const most: Counts = new Map(standing), only = new Set(extra.keys());
    const state = new Map<string, Draft>(found);
    for (const { changes } of [...commits].reverse()) {
      for (const c of changes) if (c.before) state.set(c.from!, c.before);
      for (const [w, n] of await tally(state, only)) most.set(w, Math.max(n, most.get(w) ?? 0));
      for (const c of changes) { if (c.from) state.delete(c.from); if (c.after) state.set(c.to!, c.after); }
    }
    for (const [w, n] of extra) { const more = n - (most.get(w) ?? 0); if (more > 0) extra.set(w, more); else extra.delete(w); }
    return extra;
  };
  let first: Set<string> | null = null;
  /** The sentences that stood somewhere before the oldest of the commits. */
  const sentencesFirst = async (): Promise<Set<string>> => {
    if (first) return first;
    first = new Set();
    for (const [p, d] of found) { const text = BY_WORDS.test(p) ? await textOf(d) : null; if (text) for (const s of paragraphs(text)) for (const w of s) first.add(w); }
    return first;
  };
  const inBlob = new Map<Blob | null, Set<string>>();
  /** The sentences of a file before or after a change. */
  const sentencesIn = async (b: Blob | null): Promise<Set<string>> => {
    let s = inBlob.get(b);
    if (!s) inBlob.set(b, s = new Set(b ? paragraphs(await textOf(b) ?? '').flat() : []));
    return s;
  };
  const sentencesBefore = (key: string) => sentencesIn(byKey.get(key)!.before);
  /** The sentences that did not stand before the oldest of the commits, by the words in them. */
  const freshIn = async (now: Counts): Promise<Map<string, string[][]>> => {
    const old = await sentencesFirst();
    const by = new Map<string, string[][]>();
    for (const w of now.keys()) {
      if (old.has(w)) continue;
      const words = w.split(' ');
      for (const x of meaningOf(w).keys()) { const l = by.get(x); if (l) l.push(words); else by.set(x, [words]); }
    }
    return by;
  };
  /** Words of a text that are among `some`, sentence by sentence. */
  const among = (text: string, some: Set<string>) => sentencesOf(text).map((s) => s.words.filter((w) => some.has(w))).filter((w) => w.length);

  const split = new Map<string, Sentence[]>();
  const sentences = (text: string): Sentence[] => { let s = split.get(text); if (!s) split.set(text, s = sentencesOf(text)); return s; };
  /** Finds added words that were cut out or written over and stand somewhere else now, in their own sentence. */
  const locate = async (r: Run) => {
    const written = r.left.filter((l) => !l.whole && l.why === 'edited' && l.gone.trim());
    const cut: Step[] = [];
    for (const c of [...r.cut, ...written]) {
      const { added } = factsOf(c), change = byKey.get(c.change)!;
      const after = added.size && change.after ? await textOf(change.after) ?? '' : '';
      const own = sentences(after).filter((s) => (!c.at || (s.from < c.at.to && s.to > c.at.from)) && s.words.some((w) => added.has(w)));
      const cutOut = !('why' in c);
      const pieces = sentencesOf(c.gone).filter((s) => s.words.length >= WHOLE).map((s) => s.words.join(' '));
      // a phrase, by the words that carry its meaning; a single word only where the paper did not have it
      const telling = [...meaningOf(c.gone).keys()], phrase = cutOut && !pieces.length && (telling.length > 1 || (telling.length === 1 && !has(before.words, telling[0]))) ? telling.join(' ') : '';
      const holds = (w: string) => !!phrase && ` ${[...meaningOf(w).keys()].join(' ')} `.includes(` ${phrase} `);
      let place: { file: string; from: number; to: number } | null = null;
      // edited where it stood
      const l = 'why' in c ? c as Left : null;
      const stands = l && sentences(await textOf(r.files.get(l.file)!) ?? '').some((s) => s.from < l.to && s.to > l.from && own.some((o) => isSame(o.words, s.words)));
      if (own.length && !stands) {
        const old = await sentencesFirst(), was = await sentencesBefore(c.change);
        const left = await sentencesIn(change.after), mine = new Set(own.map((o) => o.words.join(' ')));
        /** Stood there with the change, beside its own. */
        const beside = (w: string) => left.has(w) && !mine.has(w);
        let had: string[][] | null = null;
        /** The phrase stands in a sentence that did not have it before. */
        const came = (q: Sentence) => holds(q.words.join(' ')) && !(had ??= [...old, ...was, ...[...left].filter(beside)].filter(holds).map((w) => w.split(' '))).some((w) => isSame(w, q.words));
        for (const [file, d] of r.files) {
          const text = BY_WORDS.test(file) ? await textOf(d) : null;
          const s = text ? sentences(text).find((q) => {
            const w = q.words.join(' ');
            return q.words.some((x) => added.has(x)) && !old.has(w) && !was.has(w) && !beside(w) && (own.some((o) => isSame(o.words, q.words)) || pieces.some((x) => ` ${w} `.includes(` ${x} `)) || came(q));
          }) : null;
          if (s) { place = { file, from: s.from, to: s.to }; break; }
        }
      }
      if (place && 'why' in c) Object.assign(c, place, { why: 'moved' });
      else if (place) r.left.push({ ...c, whole: false, back: '', ...place, why: 'moved' });
      else if (!('why' in c)) cut.push(c);
    }
    r.cut = cut;
  };

  /** Adds to `stays` what must stay because of what `r` left, and because of what that adds. */
  const settle = async (r: Run, stays: Stays): Promise<boolean> => {
    const then = await readAll(r.files);
    const open = new Set(r.done);
    const index = (of: (f: Facts) => Iterable<string>) => {
      const m = new Map<string, Step[]>();
      for (const s of r.done) for (const x of of(factsOf(s))) { const l = m.get(x); if (l) l.push(s); else m.set(x, [s]); }
      return m;
    };
    const adding = index((f) => f.added), removing = index((f) => f.removed);
    const defining = index((f) => f.gone.defines.keys());
    const known = (x: string) => has(today.defines, x) || has(before.defines, x) || defining.has(x);
    const files = r.done.some((s) => s.whole);
    const queue: Step[] = [...r.left];
    const stay = (s: Step, why: 'together' | 'needed' | 'not-back') => {
      if (!open.delete(s)) return;
      stays.set(s.key, why);
      queue.push(s);
      const { gone, back } = factsOf(s);
      add(then.defines, gone.defines); add(then.defines, back.defines, -1);
      add(then.uses, gone.uses); add(then.uses, back.uses, -1);
    };
    // words somebody took out do not come back where the change had them from
    for (const c of r.cut) {
      const { added } = factsOf(c);
      const cut = among(c.gone, added);
      for (const s of new Set([...added].flatMap((w) => removing.get(w) ?? []))) {
        const { removed } = factsOf(s);
        if (open.has(s) && ([...added].some((w) => removed.has(w) && !today.words.has(w) && (before.words.get(w) ?? 0) < 2) || among(s.back, removed).some((b) => cut.some((g) => isSame(b, g))))) stay(s, 'not-back');
      }
    }
    // a sentence somebody wrote again; of two that would come back the later text wins
    const extra = await doubled(r.files);
    if (extra.size) for (const s of [...r.done].reverse()) {
      const back = sentencesOf(s.back).map((x) => x.words.join(' '));
      for (const [w, n] of extra) {
        if (n <= 0 || !back.some((b) => b === w || (` ${w} `.includes(` ${b} `) && meaningOf(b).size > 0))) continue;
        extra.set(w, n - 1);
        stay(s, 'not-back');
      }
    }
    const now = await tally(r.files), fresh = await freshIn(now);
    const holding = new Map<string, string[]>();
    if (fresh.size) for (const t of now.keys()) if (!standing.has(t)) for (const x of meaningOf(t).keys()) { const l = holding.get(x); if (l) l.push(t); else holding.set(x, [t]); }
    if (fresh.size) for (const s of r.done) {
      if (!open.has(s)) continue;
      const had = new Set(wholeOf(s.gone).map((x) => x.words.join(' '))), was = await sentencesBefore(s.change);
      const again = (b: Sentence) => {
        const w = b.words.join(' ');
        if (had.has(w)) return false;
        const near = (words: string[], own: string) => [...new Set([...meaningOf(words.join(' ')).keys()].flatMap((x) => fresh.get(x) ?? []))]
          .filter((q) => isSame(words, q)).map((q) => q.join(' ')).filter((t) => t !== own && !was.has(t));
        // the sentence it is a part of
        const [key] = meaningOf(w).keys();
        if (key && holding.get(key)?.some((t) => ` ${t} `.includes(` ${w} `) && near(t.split(' '), t).some((q) => standing.has(q)))) return true;
        if (!isWhole(s.back, b)) return false;
        const like = near(b.words, w);
        // one that is not there today may be this very sentence, with what else changes in it
        const own = like.filter((t) => !standing.has(t));
        return like.length > own.length || own.some((t) => near(t.split(' '), t).some((q) => standing.has(q)))
          || own.filter((t) => !` ${t} `.includes(` ${w} `)).length > (now.has(w) ? 0 : 1);
      };
      if (sentencesOf(s.back).some(again)) stay(s, 'not-back');
    }
    /** What the changes that stay define. */
    const kept = new Set<string>();
    for (;;) {
      for (let l = queue.pop(); l; l = queue.pop()) {
        const f = factsOf(l);
        for (const x of f.gone.defines.keys()) kept.add(x);
        // words that would then stand twice, or nowhere
        for (const w of f.added) for (const s of removing.get(w) ?? []) stay(s, 'together');
        for (const w of f.removed) for (const s of adding.get(w) ?? []) stay(s, 'together');
        const own = l.whole && !byKey.get(l.change)!.before;
        if (l.whole || files) for (const s of [...open]) if ((own && s.file === l.file) || loadsOther(l, s)) stay(s, 'together');
      }
      const lost = new Set([...then.uses.keys()].filter((x) => has(then.uses, x) && !has(then.defines, x) && known(x)));
      const isTwice = (x: string) => then.defines.get(x)! > 1 && more(then.defines, x, today.defines, before.defines);
      // a command nobody used before may come from a package the change loads
      const unknown = [...then.uses.keys()].some((x) => has(then.uses, x) && !has(before.uses, x) && !has(then.defines, x));
      const was = open.size;
      for (const s of [...open].reverse()) {
        const { gone, back } = factsOf(s);
        const some = (of: Counts, not: Counts, among: Set<string>) => among.size > 0 && [...of.keys()].some((x) => among.has(x) && more(of, x, not));
        if (some(gone.defines, back.defines, lost) || some(back.uses, gone.uses, lost) || (unknown && setsUp(s.gone))
          || (s.whole && !byKey.get(s.change)!.before && loads(then.loaded, s.file) && !loads(before.loaded, s.file))) stay(s, 'needed');
        else {
          const twice = [...back.defines.keys()].filter((x) => more(back.defines, x, gone.defines) && isTwice(x));
          if (twice.length) stay(s, twice.some((x) => kept.has(x)) ? 'together' : 'not-back');
        }
      }
      if (open.size === was) return open.size < r.done.length;
    }
  };

  const stays: Stays = new Map();
  let r = await run(stays);
  await locate(r);
  for (let round = 0; await settle(r, stays); round++) {
    if (round === TOGETHER_ROUNDS) throw new Error('too many changes hang together');
    r = await run(stays);
    await locate(r);
  }
  // what a change stayed with may have turned out to be gone
  for (const l of r.left) {
    if (l.why !== 'together' || l.whole) continue;
    const { added, removed } = factsOf(l);
    const shares = (s: Step) => s.key !== l.key && (s.whole || [...factsOf(s).added].some((w) => removed.has(w)) || [...factsOf(s).removed].some((w) => added.has(w)));
    if (!r.left.some(shares) && r.cut.some(shares)) l.why = 'not-back';
  }
  const files = new Map<string, Draft | null>();
  for (const p of head.keys()) if (!r.files.has(p)) files.set(p, null);
  for (const [p, d] of r.files) {
    const h = head.get(p);
    if (!h || h.mode !== d.mode || !(await same(d, h))) files.set(p, d);
  }
  const short = (s: string) => { const line = s.trim().split('\n')[0].trim(); return line.length > LEFT_TEXT_MAX ? line.slice(0, LEFT_TEXT_MAX) : line; };
  /** `s` as shown, and whether that is not all of it. */
  const goesOn = (s: string) => short(s) !== s.trim();
  const left: LeftPlace[] = [];
  let last: Left | null = null;
  const own = new Set(r.left.filter(ownFile).map((l) => l.file));
  for (const l of r.left.filter((x) => x.whole || !own.has(x.file)).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.from - b.from || b.to - a.to))) {
    if (last && last.file === l.file && last.whole === l.whole && l.from <= last.to) { // two commits on one passage
      if (l.why === 'edited' || (l.why === 'near' && last.why !== 'edited') || (last.why === 'together' && l.why !== 'moved')) last.why = l.why;
      if (last.why !== left[left.length - 1].why) left[left.length - 1].why = last.why;
      const back = short(l.back), had = left[left.length - 1];
      if (!l.whole && back && !had.back.includes(back)) {
        const both = back.includes(had.back) ? back : `${had.back} … ${back}`;
        if (goesOn(l.back) || goesOn(both)) had.cut = { ...had.cut, back: true };
        had.back = short(both);
      }
      last.to = Math.max(last.to, l.to);
      continue;
    }
    const d = r.files.get(l.file);
    const text = !l.whole && d ? await textOf(d) ?? '' : '';
    const passage = text.slice(l.from, l.to);
    const from = l.from + (passage.trim() ? passage.length - passage.trimStart().length : 0);
    const cut = { ...(goesOn(passage) ? { text: true as const } : {}), ...(!l.whole && goesOn(l.back) ? { back: true as const } : {}) };
    left.push({ file: l.file, line: text.slice(0, from).split('\n').length, text: short(passage), back: l.whole ? '' : short(l.back), ...(Object.keys(cut).length ? { cut } : {}), ...(d ? {} : { missing: true as const }), why: l.why });
    last = { ...l };
  }
  return { files, left };
}
