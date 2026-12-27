import { contentBeyond, isAgain, loads, meaningOf, movedBy, namesIn, passagesOf, scan, setsUp, takeBack, undoParts, type Names, type Part, type TakenBack } from './takeback.js';

/** A place a revert left as it is. `why`: `edited` its words were changed since, `near` its paragraph was;
 *  `together` it is part of a change that stays; `needed` what stays uses what it defines; `moved` its words are somewhere
 *  else now; `not-back` words it would put back were moved, taken out or written again since;
 *  `file-changed`, `file-gone`, `file-taken` and `file-moved` say it of the whole file. */
export interface LeftPlace {
  file: string;
  line: number;
  /** What stands there now, cut short; '' where the revert did not put `back` back. */
  text: string;
  back: string;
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
  const taken = new Map<string, { now: string; stays: string; r: TakenBack }>();

  /** One thing the revert does or leaves: `gone` is what it takes out, `back` what it puts back. */
  interface Step { key: string; change: string; file: string; whole: boolean; gone: string; back: string }
  interface Left extends Step { why: LeftPlace['why']; from: number; to: number }

  type Stays = Map<string, 'together' | 'needed' | 'not-back'>;
  const run = async (stays: Stays) => {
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
        const r = last && last.stays === keep && last.now === now ? last.r : takeBack(is, parts, now, (i) => stays.has(`${c.key}\0${i}`));
        taken.set(c.key, { now, stays: keep, r });
        for (const l of left) if (l.file === path && !l.whole) { l.from = movedBy(r.edits, l.from); l.to = movedBy(r.edits, l.to); }
        const part = (i: number): Step => ({ key: `${c.key}\0${i}`, change: c.key, file: path, whole: false, gone: is.slice(parts[i].from, parts[i].to), back: parts[i].insert });
        for (const i of r.done) done.push(part(i));
        for (const i of r.cut) cut.push(part(i));
        for (const l of r.left) left.push({ ...part(l.part), from: l.from, to: l.to, why: l.moved ? 'moved' : stays.get(`${c.key}\0${l.part}`) ?? (l.near ? 'near' : 'edited') });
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
  interface Facts { added: Set<string>; removed: Set<string>; meant: string[][]; gone: Names; back: Names }
  const facts = new Map<string, Facts>();
  const factsOf = (s: Step): Facts => {
    let f = facts.get(s.key);
    if (!f) facts.set(s.key, f = { added: contentBeyond(s.gone, s.back), removed: contentBeyond(s.back, s.gone), meant: passagesOf(s.back), gone: namesIn(s.gone), back: namesIn(s.back) });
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
  const read = new Map<string, { names: Names | null; words: Counts }>();
  /** The names and words of a project. */
  const readAll = async (files: Map<string, Draft>) => {
    const all = { defines: new Map() as Counts, uses: new Map() as Counts, words: new Map() as Counts, loaded: '' };
    for (const [p, d] of files) {
      const named = WITH_NAMES.test(p);
      if (!named && !BY_WORDS.test(p)) continue;
      const text = await textOf(d);
      if (!text) continue;
      const key = `${named} ${text}`;
      let n = read.get(key);
      if (!n) read.set(key, n = { names: named ? namesIn(text) : null, words: meaningOf(text) });
      add(all.words, n.words);
      if (!n.names) continue;
      add(all.defines, n.names.defines);
      add(all.uses, n.names.uses);
      all.loaded += n.names.loads;
    }
    return all;
  };
  const today = await readAll(head), before = await readAll(found);
  const has = (c: Counts, x: string) => (c.get(x) ?? 0) > 0;
  const more = (c: Counts, x: string, ...than: Counts[]) => than.every((t) => (c.get(x) ?? 0) > (t.get(x) ?? 0));

  /** Adds to `stays` what must stay because of what `r` left, and because of what that adds. */
  const settle = async (r: { files: Map<string, Draft>; left: Left[]; done: Step[]; cut: Step[] }, stays: Stays): Promise<boolean> => {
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
      add(then.words, meaningOf(s.gone)); add(then.words, meaningOf(s.back), -1);
    };
    // words somebody took out do not come back where the change had them from
    for (const c of r.cut) for (const w of factsOf(c).added) for (const s of removing.get(w) ?? []) stay(s, 'not-back');
    for (;;) {
      for (let l = queue.pop(); l; l = queue.pop()) {
        const f = factsOf(l);
        // words that would then stand twice, or nowhere
        for (const w of f.added) for (const s of removing.get(w) ?? []) stay(s, 'together');
        for (const w of f.removed) for (const s of adding.get(w) ?? []) stay(s, 'together');
        const own = l.whole && !byKey.get(l.change)!.before;
        if (l.whole || files) for (const s of [...open]) if ((own && s.file === l.file) || loadsOther(l, s)) stay(s, 'together');
      }
      const lost = new Set([...then.uses.keys()].filter((x) => has(then.uses, x) && !has(then.defines, x) && known(x)));
      const twice = new Set([...then.defines.keys()].filter((x) => then.defines.get(x)! > 1 && more(then.defines, x, today.defines, before.defines)));
      // a command nobody used before may come from a package the change loads
      const unknown = [...then.uses.keys()].some((x) => has(then.uses, x) && !has(before.uses, x) && !has(then.defines, x));
      const was = open.size;
      for (const s of [...open]) {
        const { gone, back, meant } = factsOf(s);
        const some = (of: Counts, not: Counts, among: Set<string>) => among.size > 0 && [...of.keys()].some((x) => among.has(x) && more(of, x, not));
        if (some(gone.defines, back.defines, lost) || some(back.uses, gone.uses, lost) || (unknown && setsUp(s.gone))
          || (s.whole && !byKey.get(s.change)!.before && loads(then.loaded, s.file) && !loads(before.loaded, s.file))) stay(s, 'needed');
        else if (some(back.defines, gone.defines, twice) || isAgain(meant, (w) => factsOf(s).removed.has(w) && more(then.words, w, today.words, before.words))) stay(s, 'not-back');
      }
      if (open.size === was) return open.size < r.done.length;
    }
  };

  const stays: Stays = new Map();
  let r = await run(stays);
  for (let round = 0; await settle(r, stays); round++) {
    if (round === TOGETHER_ROUNDS) throw new Error('too many changes hang together');
    r = await run(stays);
  }
  // added words that were cut out or written over here and stand in another file now
  const written: Left[] = [];
  for (const l of r.left) {
    if (l.whole || l.why !== 'edited' || !l.gone.trim()) continue;
    const here = meaningOf((await textOf(r.files.get(l.file)!) ?? '').slice(l.from, l.to));
    if (!passagesOf(l.gone).flat().some((w) => here.has(w))) written.push(l);
  }
  for (const c of [...r.cut, ...written]) {
    const added = factsOf(c).added, passages = passagesOf(c.gone);
    const stands = (among: (w: string) => boolean) => {
      const there = (w: string) => added.has(w) && more(today.words, w, before.words) && among(w);
      // a word that was nowhere before is not there by chance
      return passages.flat().find((w) => there(w) && (!has(before.words, w) || isAgain(passages, there)));
    };
    if (!stands(() => true)) continue;
    for (const [file, d] of r.files) {
      const text = BY_WORDS.test(file) ? await textOf(d) : null;
      const found = text ? meaningOf(text) : null;
      const word = found && stands((w) => found.has(w));
      if (!text || !word) continue;
      const at = Math.max(0, text.toLowerCase().indexOf(word));
      const end = text.indexOf('\n', at);
      const place = { file, why: 'moved' as const, from: at, to: end < 0 ? text.length : end };
      if ('why' in c) Object.assign(c, place);
      else r.left.push({ ...c, whole: false, back: '', ...place });
      break;
    }
  }

  const files = new Map<string, Draft | null>();
  for (const p of head.keys()) if (!r.files.has(p)) files.set(p, null);
  for (const [p, d] of r.files) {
    const h = head.get(p);
    if (!h || h.mode !== d.mode || !(await same(d, h))) files.set(p, d);
  }
  const short = (s: string) => { const line = s.trim().split('\n')[0].trim(); return line.length > LEFT_TEXT_MAX ? line.slice(0, LEFT_TEXT_MAX) : line; };
  const left: LeftPlace[] = [];
  let last: Left | null = null;
  const own = new Set(r.left.filter(ownFile).map((l) => l.file));
  for (const l of r.left.filter((x) => x.whole || !own.has(x.file)).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.from - b.from || b.to - a.to))) {
    if (last && last.file === l.file && last.whole === l.whole && l.from <= last.to) { // two commits on one passage
      if (l.why === 'edited' || (l.why === 'near' && last.why !== 'edited')) left[left.length - 1].why = l.why;
      last.to = Math.max(last.to, l.to);
      continue;
    }
    const d = r.files.get(l.file);
    const text = !l.whole && d ? await textOf(d) ?? '' : '';
    const passage = text.slice(l.from, l.to);
    const from = l.from + (passage.trim() ? passage.length - passage.trimStart().length : 0);
    left.push({ file: l.file, line: text.slice(0, from).split('\n').length, text: short(passage), back: l.whole ? '' : short(l.back), why: l.why });
    last = { ...l };
  }
  return { files, left };
}
