import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type ForMeRow } from '../../api';
import { useAuth } from '../Auth';
import { friendlyDate } from '../../util/dates';
import { excerpt } from '../../util/excerpt';
import { Initial } from './Initial';

/** Open review threads that wait on the signed-in account: decisions it may take, assigned to it, or @mentioning it. */
export function useForYou(refresh: number): ForMeRow[] {
  const { user } = useAuth();
  const [items, setItems] = useState<ForMeRow[]>([]);
  useEffect(() => {
    if (!user) { setItems([]); return; }
    let cancelled = false;
    api.forMe().then((list) => { if (!cancelled) setItems(list); }).catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, [user?.id, refresh]);
  return items;
}

/** Those threads' rows in Needs your attention. Each opens the project at the thread. */
export default function ForYouRows({ items }: { items: ForMeRow[] }) {
  // each kind has its five rows: neither hides the other
  const decisions = items.filter((r) => r.reason === 'decision');
  const [all, setAll] = useState(false);
  const max = all ? Infinity : 5;
  const shown = [...decisions.slice(0, max), ...items.filter((r) => r.reason !== 'decision').slice(0, max)];
  const list = useRef<HTMLUListElement>(null);
  // the button goes with the click: focus moves on to the first row it brought
  const known = useRef<string[]>([]);
  useEffect(() => {
    if (all) [...(list.current?.querySelectorAll<HTMLElement>('a') ?? [])].find((a) => !known.current.includes(a.getAttribute('href')!))?.focus();
  }, [all]);
  const href = (r: ForMeRow) => `/p/${encodeURIComponent(r.project.id)}?${r.comment.branch !== 'main' ? `branch=${encodeURIComponent(r.comment.branch)}&` : ''}comment=${encodeURIComponent(r.comment.id)}`;
  return (
    <>
      <ul ref={list} role="list" className="attention__list" aria-label={`For you (${items.length})`} data-testid="home-for-you">
        {shown.map((r) => (
          <li key={`${r.project.id}/${r.comment.id}`} className="attention__row" data-testid="home-for-you-item" data-reason={r.reason}>
            <Initial name={r.mentionedBy ?? r.comment.author} />
            <Link className="attention__main for-you__link" to={href(r)}>
              <span className="for-you__what">
                {r.reason === 'decision' ? `${r.comment.author} needs your decision` : r.reason === 'assigned' ? 'Assigned to you' : `${r.mentionedBy ?? r.comment.author} mentioned you`} in <strong className="attention__project">{r.project.name}</strong>
              </span>
              {r.decision ? (
                <>
                  <span className="for-you__question">{r.decision.question}</span>
                  {r.decision.waiting.length > 0 && <span className="for-you__quote">Waiting on this: {r.decision.waiting.join(', ')}</span>}
                </>
              ) : <span className="for-you__quote">“{excerpt(r.comment.quote, 80)}”</span>}
            </Link>
            <span className="attention__when">{friendlyDate(r.at)}</span>
          </li>
        ))}
      </ul>
      {items.length > shown.length && <p className="attention__more"><button type="button" className="link-button" onClick={() => { known.current = shown.map(href); setAll(true); }} data-testid="home-for-you-more">Show {items.length - shown.length} more</button></p>}
    </>
  );
}
