import { useEffect, useRef, useState } from 'react';
import { api, type Comment, type Person } from '../api';

interface Present { name: string; isAgent?: boolean }

const count = (list: readonly { name: string }[]): Map<string, number> => {
  const out = new Map<string, number>();
  for (const { name } of list) out.set(name, (out.get(name) ?? 0) + 1);
  return out;
};

/** Who the comments and the people on the page name and `people` does not:
 *  accounts by id, someone present by name (presence carries no id), so more
 *  present under a name than `people` has count as one unknown. `present`: one
 *  list per source, as each may show the same person. */
export function unknownPeople(people: readonly Person[], comments: readonly Comment[], present: readonly (readonly Present[])[]): string[] {
  const ids = new Set(people.map((p) => p.id)), known = count(people);
  const out = new Set<string>();
  const id = (x: string | undefined) => { if (x && !ids.has(x)) out.add(`id:${x}`); };
  for (const c of comments) {
    id(c.authorId);
    id(c.assignee?.id);
    c.mentions?.forEach(id);
    for (const r of c.replies) { id(r.authorId); r.mentions?.forEach(id); }
  }
  for (const list of present) {
    for (const [name, n] of count(list.filter((u) => !u.isAgent && u.name))) if (n > (known.get(name) ?? 0)) out.add(`name:${n}:${name}`);
  }
  return [...out];
}

/** For reads that may overlap: call it as one starts, and what it returns as the
 *  answer comes: false when a later read has answered already. */
export function answersInOrder(): () => () => boolean {
  let started = 0, answered = 0;
  return () => {
    const n = ++started;
    return () => { if (n < answered) return false; answered = n; return true; };
  };
}

/** The project's people, for the signed-in `me`; read again when someone
 *  unknown turns up, once for each: a guest or someone who left stays unknown. */
export function useProjectPeople(projectId: string, me: string | undefined, comments: readonly Comment[], ...present: (readonly Present[])[]): Person[] {
  const key = me ? `${projectId}::${me}` : '';
  const [got, setGot] = useState<{ key: string; people: Person[] } | null>(null);
  const asked = useRef({ key: '', who: new Set<string>() });
  const now = useRef(key);
  now.current = key;
  const [begin] = useState(answersInOrder);
  const read = (failed: () => void) => {
    const inOrder = begin();
    api.people(projectId).then((people) => {
      if (now.current === key && inOrder()) setGot({ key, people });
    }, () => { if (now.current === key) failed(); });
  };
  useEffect(() => {
    asked.current = { key, who: new Set() };
    if (key) read(() => setGot((g) => (g?.key === key ? g : { key, people: [] })));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = got?.key === key ? got.people : null;
  const unknown = people ? JSON.stringify(unknownPeople(people, comments, present)) : '[]';
  useEffect(() => {
    const { who } = asked.current;
    const fresh = (JSON.parse(unknown) as string[]).filter((x) => !who.has(x));
    if (!fresh.length) return;
    fresh.forEach((x) => who.add(x));
    // not read: whoever comes up next asks for these too
    read(() => fresh.forEach((x) => who.delete(x)));
  }, [unknown]); // eslint-disable-line react-hooks/exhaustive-deps
  return people ?? NOBODY;
}
const NOBODY: Person[] = [];
