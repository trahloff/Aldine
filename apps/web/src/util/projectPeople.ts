import { useEffect, useRef, useState } from 'react';
import { api, type Comment, type Person } from '../api';

interface Present { name: string; isAgent?: boolean }

/** Who the comments and the people on the page name and `people` does not:
 *  accounts by id, someone present by name (presence carries no id). */
export function unknownPeople(people: readonly Person[], comments: readonly Comment[], present: readonly Present[]): string[] {
  const ids = new Set(people.map((p) => p.id)), names = new Set(people.map((p) => p.name));
  const out = new Set<string>();
  const id = (x: string | undefined) => { if (x && !ids.has(x)) out.add(`id:${x}`); };
  for (const c of comments) {
    id(c.authorId);
    id(c.assignee?.id);
    c.mentions?.forEach(id);
    for (const r of c.replies) { id(r.authorId); r.mentions?.forEach(id); }
  }
  for (const u of present) if (!u.isAgent && u.name && !names.has(u.name)) out.add(`name:${u.name}`);
  return [...out];
}

/** The project's people, for the signed-in `me`; read again when someone
 *  unknown turns up, once for each: a guest or someone who left stays unknown. */
export function useProjectPeople(projectId: string, me: string | undefined, comments: readonly Comment[], ...present: (readonly Present[])[]): Person[] {
  const key = me ? `${projectId}::${me}` : '';
  const [got, setGot] = useState<{ key: string; people: Person[] } | null>(null);
  const asked = useRef({ key: '', who: new Set<string>() });
  const now = useRef(key);
  now.current = key;
  const read = (failed: () => void) => {
    api.people(projectId).then((people) => { if (now.current === key) setGot({ key, people }); }, () => { if (now.current === key) failed(); });
  };
  useEffect(() => {
    asked.current = { key, who: new Set() };
    if (key) read(() => setGot({ key, people: [] }));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const people = got?.key === key ? got.people : null;
  const unknown = people ? JSON.stringify(unknownPeople(people, comments, present.flat())) : '[]';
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
