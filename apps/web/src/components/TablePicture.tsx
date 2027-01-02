import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccessibleTable } from '../api';
import { drawnCells, heardText, hiddenTold, isName, partShown, sameNames, shownOf, widthOf, type Head } from '../access/tables';

interface Props {
  table: AccessibleTable;
  /** With what the picture does not show. */
  head: Head;
  name: string;
  /** Says beside it what the ticks do. */
  isHinted?: boolean;
  busy?: boolean;
  /** Gets the ticks of the picture; without it there are none to set. */
  onTicks?(next: Head): void;
}

export const TICK_HINT = 'Tick above each column that names the rows, and beside each row that names the columns.';

/** The first rows of a table, with what is told as a name marked, and how one of its cells is heard. */
export default function TablePicture({ table, head, name, isHinted = false, busy = false, onTicks }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = box.current!;
    const seen = new ResizeObserver(() => setScrolls(el.scrollWidth > el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const isAsked = !!onTicks;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const same = useMemo(() => (isAsked ? sameNames(table, head) : ''), [table, isAsked, `${head.rows}|${head.columns}`]);
  const [warned, setWarned] = useState(false);
  if (same && !warned) setWarned(true);
  const grid = drawnCells(table);
  const ticks = shownOf(table, head);
  const width = widthOf(table);
  const tick = (what: 'rows' | 'columns', n: number) => {
    const own = ticks[what];
    onTicks?.({ ...ticks, [what]: own.includes(n) ? own.filter((x) => x !== n) : [...own, n].sort((a, b) => a - b) });
  };
  const check = (what: 'rows' | 'columns', n: number) => {
    const line = (what === 'rows' ? grid[n - 1] : grid.map((r) => r[n - 1])).filter((x) => x.text);
    // a cell that reaches in from the line before is no name for this one
    const words = (line.find((x) => (what === 'rows' ? x.row : x.column) === n - 1) ?? line[0])?.text;
    const [one, others] = what === 'rows' ? ['Row', 'columns'] : ['Column', 'rows'];
    return (
      <label className="access__tick">
        <input
          type="checkbox" checked={ticks[what].includes(n)} disabled={busy} onChange={() => tick(what, n)}
          aria-label={`${one} ${n}${words ? `, ${words},` : ''} names the ${others}`} data-testid={`accessible-tick-${one.toLowerCase()}-${n}`}
        />
      </label>
    );
  };
  const [part, rest] = [partShown(table), hiddenTold(table, head)];
  const notes = [part && `${part}.`, rest, rest && onTicks ? 'Saving keeps that.' : ''].filter(Boolean);
  return (
    <div className="access__picture" data-testid="accessible-table-picture">
      {isHinted && onTicks && <p className="access__note">{TICK_HINT}</p>}
      <div ref={box} className="access__grid-box" role="group" aria-label={`First rows of ${name}`} tabIndex={scrolls ? 0 : undefined} data-testid="accessible-table-box">
        <table className="access__grid">
          <tbody>
            {onTicks && (
              <tr>
                <td className="access__side" />
                {Array.from({ length: width }, (_, i) => <td key={i} className="access__top">{check('columns', i + 1)}</td>)}
              </tr>
            )}
            {grid.map((r, i) => (
              <tr key={i}>
                {onTicks && <td className="access__side">{check('rows', i + 1)}</td>}
                {r.map((cell, k) => {
                  if (cell.row !== i || cell.column !== k) return null;
                  const named = isName(grid, cell, head);
                  const span = { rowSpan: cell.rows, colSpan: cell.columns };
                  return named
                    ? <th key={k} {...span} scope={named === 'row' ? (cell.rows > 1 ? 'rowgroup' : 'row') : cell.columns > 1 ? 'colgroup' : 'col'}><span>{cell.text}</span></th>
                    : <td key={k} {...span}><span>{cell.text}</span></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {notes.length > 0 && <p className="access__note" data-testid="accessible-table-part">{notes.join(' ')}</p>}
      <p className="access__heard" aria-live="polite" data-testid="accessible-table-heard">{heardText(table, head)}</p>
      {onTicks && (
        <div aria-live="polite" data-testid="accessible-table-same">
          {same ? <p className="access__same">{same}</p> : warned && <p className="visually-hidden">No hint about cells with the same names any more.</p>}
        </div>
      )}
    </div>
  );
}
