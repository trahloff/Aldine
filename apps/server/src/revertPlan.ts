import { contentBeyond, loads, movedBy, namesIn, setsUp, scan, takeBack, undoParts, type Names, type Part } from './takeback.js';

/** A place a revert left as it is. `why`: `edited` its words were changed since;
 *  `together` it is part of a change that stays; `needed` what stays uses what it defines; `moved` its words are somewhere
 *  else now; `file-changed`, `file-gone`, `file-taken` and `file-moved` say it of the whole file. */
export interface LeftPlace {
  file: string;
  line: number;
  /** What stands there now, cut short; '' where the revert did not put `back` back. */
  text: string;
  back: string;
  why: 'edited' | 'together' | 'needed' | 'moved' | 'file-changed' | 'file-gone' | 'file-taken' | 'file-moved';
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
/** Rounds of finding what must stay with what stays. */
const TOGETHER_ROUNDS = 50;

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
  const partsOf = new Map<string, Part[]>();
  for (const { changes } of commits) for (const c of changes) {
    if (!c.before || !c.after || c.before.oid === c.after.oid || whole(c.to!)) continue;
    const [was, is] = await Promise.all([textOf(c.before), textOf(c.after)]);
    const parts = was !== null && is !== null && BY_WORDS.test(c.to!) ? undoParts(is, was) : null;
    if (parts) partsOf.set(c.key, parts);
  }

  /** One thing the revert does or leaves: `gone` is what it takes out, `back` what it puts back. */
  interface Step { key: string; change: string; file: string; whole: boolean; gone: string; back: string }
  interface Left extends Step { why: LeftPlace['why']; from: number; to: number }

  const run = async (stays: Map<string, 'together' | 'needed'>) => {
    const files = new Map<string, Draft>(head);
    let left: Left[] = [];
    const done: Step[] = [];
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
        if (!file) { left = left.filter((l) => l.file !== path || l.why !== 'file-gone'); continue; }
        if (stays.has(c.key)) await leave(path, stays.get(c.key)!);
        else if (!(await same(file, c.after))) await leave(path, 'file-changed');
        else { files.delete(path); done.push(await step(path)); }
        continue;
      }
      if (!file) { await leave(path, 'file-gone'); continue; }
      const parts = partsOf.get(c.key);
      const now = parts && await textOf(file);
      let next: Draft = file;
      if (parts && typeof now === 'string') {
        const is = (await textOf(c.after))!;
        if (now !== is && !scan(now)) { await leave(path, 'file-changed'); continue; }
        const r = takeBack(is, parts, now, (i) => stays.has(`${c.key}\0${i}`));
        for (const l of left) if (l.file === path && !l.whole) { l.from = movedBy(r.edits, l.from); l.to = movedBy(r.edits, l.to); }
        const part = (i: number): Step => ({ key: `${c.key}\0${i}`, change: c.key, file: path, whole: false, gone: is.slice(parts[i].from, parts[i].to), back: parts[i].insert });
        for (const i of r.done) done.push(part(i));
        for (const l of r.left) left.push({ ...part(l.part), from: l.from, to: l.to, why: l.moved ? 'moved' : stays.get(`${c.key}\0${l.part}`) ?? 'edited' });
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
    return { files, left, done };
  };

  const byKey = new Map(commits.flatMap(({ changes }) => changes.map((c) => [c.key, c] as const)));
  const names = (s: Step) => { const c = byKey.get(s.change)!; return [c.from, c.to].filter((p): p is string => !!p); };
  /** A file one of the commits added, which stays: with everything in it. */
  const ownFile = (l: Left) => l.whole && !byKey.get(l.change)!.before;
  const words = new Map<string, { added: Set<string>; removed: Set<string> }>();
  const beyond = (s: Step) => {
    let w = words.get(s.key);
    if (!w) words.set(s.key, w = { added: contentBeyond(s.gone, s.back), removed: contentBeyond(s.back, s.gone) });
    return w;
  };
  const shares = (a: Set<string>, b: Set<string>) => [...a].some((w) => b.has(w));
  /** Whether `s` must stay because `l` does. */
  const together = (l: Left, s: Step): boolean => {
    if (ownFile(l) && s.file === l.file) return true;
    // words that would then stand twice, or nowhere
    if (shares(beyond(l).added, beyond(s).removed) || shares(beyond(l).removed, beyond(s).added)) return true;
    if (s.whole && !l.whole) return names(s).some((p) => loads(l.gone, p) !== loads(l.back, p));
    if (l.whole && !s.whole) return names(l).some((p) => loads(s.gone, p) !== loads(s.back, p));
    return false;
  };

  const namesOf = new Map<string, Names>();
  const namesAmong = async (files: Map<string, Draft>) => {
    const defines = new Map<string, number>(), uses = new Set<string>();
    let loaded = '';
    for (const [p, d] of files) {
      if (!WITH_NAMES.test(p)) continue;
      const text = await textOf(d);
      if (!text) continue;
      let n = namesOf.get(text);
      if (!n) namesOf.set(text, n = namesIn(text));
      for (const x of n.defines) defines.set(x, (defines.get(x) ?? 0) + 1);
      for (const x of n.uses) uses.add(x);
      loaded += n.loads;
    }
    return { defines, uses, loaded };
  };
  const today = await namesAmong(head);
  const before = await namesAmong(found);
  /** Steps that would leave a label, key, macro or environment used but not defined, or defined twice. */
  const needed = async (files: Map<string, Draft>, done: Step[]): Promise<Step[]> => {
    const then = await namesAmong(files);
    const lost = new Set([...then.uses].filter((x) => !then.defines.has(x) && (today.defines.has(x) || before.defines.has(x))));
    const twice = new Set([...then.defines].filter(([x, n]) => n > 1 && n > (today.defines.get(x) ?? 0) && n > (before.defines.get(x) ?? 0)).map(([x]) => x));
    // a command nobody used before may come from a package the change loads
    const unknown = [...then.uses].some((x) => !before.uses.has(x) && !then.defines.has(x));
    return done.filter((s) => {
      if (s.whole && !byKey.get(s.change)!.before && loads(then.loaded, s.file) && !loads(before.loaded, s.file)) return true;
      const gone = namesIn(s.gone), back = namesIn(s.back);
      return [...lost].some((x) => (gone.defines.has(x) && !back.defines.has(x)) || (back.uses.has(x) && !gone.uses.has(x)))
        || [...twice].some((x) => back.defines.has(x) && !gone.defines.has(x))
        || (unknown && setsUp(s.gone));
    });
  };

  const stays = new Map<string, 'together' | 'needed'>();
  let r = await run(stays);
  for (let round = 0; ; round++) {
    const more = r.done.filter((s) => r.left.some((l) => together(l, s)));
    for (const s of more) stays.set(s.key, 'together');
    const uses = more.length ? [] : await needed(r.files, r.done);
    for (const s of uses) stays.set(s.key, 'needed');
    if (!more.length && !uses.length) break;
    if (round === TOGETHER_ROUNDS) throw new Error('too many changes hang together');
    r = await run(stays);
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
      if (l.why === 'edited') left[left.length - 1].why = 'edited';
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
