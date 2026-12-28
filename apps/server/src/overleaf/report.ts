import fs from 'node:fs';
import path from 'node:path';
import { WHAT, type Compared } from './compare.js';
import type { ProjectState, Result } from './move.js';
import type { People } from './people.js';
import type { Note } from './project.js';
import type { OverleafSource } from './source.js';

/** The report an IT department files: one page to read or print, the same in JSON, and lists as CSV. */

export interface Line { overleafId: string; name: string; owner: string; result: Result; compared?: Compared }

export interface Report {
  title: string;
  at: string;
  dry: boolean;
  source: OverleafSource;
  people: People;
  signIn: 'sso' | 'password';
  lines: Line[];
  seconds: number;
  /** Sentences for the top of the page. */
  summary: string[];
}

/** Projects written out on the page. */
const LISTED = 2000;

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** A cell that starts like a formula would be run by a spreadsheet. */
const cell = (v: unknown) => { const s = String(v ?? '').replace(/[\r\n]+/g, ' '); return `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
export const csv = (rows: unknown[][]) => `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;

/** What no project keeps, whatever is in it. */
export const NEVER = [
  'Passwords. Overleaf stores them as bcrypt hashes, Aldine as scrypt; copying the old ones would keep a second, older kind of hash in use for years. They are not read. Each person signs in with your sign-on or sets a new password.',
  'Links to Overleaf: old project addresses and share links do not lead here. links.csv has the new link for each old one.',
  'Projects and accounts deleted in Overleaf. They stay in the database dump.',
  'Colours of tags, spelling languages, personal dictionaries, editor settings, and the choice of a TeX Live version for each project.',
  'Administrators. Aldine takes them from its ALDINE_ADMIN_EMAILS setting; Overleaf\'s are named above.',
  'Published templates, groups, and access tokens for Git. The project behind a template does come over.',
  'Connections to GitHub, Dropbox, Mendeley or Zotero. Each person connects those again.',
  'When a member of a share link joined. Aldine shows the time of the project\'s last change in Overleaf.',
];

const totals = (r: Report) => WHAT.map((what) => {
  const rows = r.lines.flatMap((l) => l.compared?.rows.filter((x) => x.what === what) ?? []);
  return { what, overleaf: rows.reduce((n, x) => n + x.overleaf, 0), aldine: rows.reduce((n, x) => n + x.aldine, 0), differing: rows.filter((x) => x.differ.length).length };
});

export function writeReport(dir: string, r: Report): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const put = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text, { mode: 0o600 });
  const accounts = [...r.people.accounts.values()];
  const state = (l: Line): ProjectState | undefined => l.result.state;
  const notes = (l: Line): Note[] => state(l)?.notes ?? [];
  const count = (o: Result['outcome']) => r.lines.filter((l) => l.result.outcome === o).length;
  const all = totals(r);
  const outcomes = r.dry
    ? { 'would move': count('moved'), 'cannot move': count('not moved'), 'moved before': count('unchanged') + count('updated') }
    : { moved: count('moved'), updated: count('updated'), unchanged: count('unchanged'), 'not moved': count('not moved') };

  put('report.json', JSON.stringify({
    title: r.title, at: r.at, dryRun: r.dry, source: r.source.id, dump: r.source.dump.files, seconds: Math.round(r.seconds), outcomes, totals: all,
    collections: Object.fromEntries(r.source.dump.counts), neverMoved: NEVER,
    projects: r.lines.map((l) => {
      const s = state(l);
      return {
        overleafId: l.overleafId, aldineId: s?.id, name: l.name, owner: l.owner, outcome: l.result.outcome, why: l.result.why, branch: s?.branch, commit: s?.head,
        history: s?.history, seconds: s?.seconds, notes: notes(l), kept: s?.kept, changedHereSince: l.compared?.worked, compared: l.compared?.rows,
      };
    }),
  }, null, 1));
  put('people.csv', csv([['Email', 'Name', 'Account', 'Administrator in Overleaf', 'Suspended in Overleaf', 'Further addresses', 'Note'],
    ...accounts.map((a) => [
      a.overleaf.email, a.name, a.state === 'unusable' ? 'none' : a.made ? 'made' : a.state === 'new' ? 'to be made' : 'was there',
      a.overleaf.admin ? 'yes' : '', a.overleaf.suspended ? 'yes' : '', a.overleaf.further.map((f) => `${f.email}${f.confirmed ? '' : ' (not confirmed)'}`).join(' '), a.note ?? '',
    ])]));
  put('projects.csv', csv([['Project', 'Owner', 'Result', 'Why', 'Overleaf id', 'Aldine id', 'Files', 'Overleaf versions', 'Commits', 'Comments', 'Tracked changes', 'Kept aside', 'Seconds', 'Differs in'],
    ...r.lines.map((l) => {
      const s = state(l);
      return [
        l.name, l.owner, l.result.outcome, l.result.why ?? '', l.overleafId, s?.id ?? '', s?.counts.files ?? '', s?.history.version ?? '', s?.history.commits ?? '',
        s?.counts.comments ?? '', s ? s.counts.insertions + s.counts.deletions : '', s?.kept ?? '', s ? s.seconds.toFixed(2) : '',
        l.compared?.rows.filter((x) => x.differ.length).map((x) => x.what).join('; ') ?? '',
      ];
    })]));
  if (!r.dry) put('links.csv', csv([['Project', 'Owner', 'Old link in Overleaf', 'New link', 'Allows'], ...r.lines.flatMap((l) => (state(l)?.links ?? []).map((k) => [l.name, l.owner, k.old || '(sharing link)', k.link, k.role]))]));

  const table = (head: string[], rows: unknown[][]) => {
    const line = (kind: string, cells: unknown[]) => `<tr>${cells.map((c) => `<${kind}>${c}</${kind}>`).join('')}</tr>`;
    return `<table><thead>${line('th', head.map(esc))}</thead><tbody>${rows.map((x) => line('td', x)).join('')}</tbody></table>`;
  };
  const some = <T>(list: T[], show: (x: T) => string, max = 20) => `<ul>${list.slice(0, max).map((x) => `<li>${show(x)}</li>`).join('')}${list.length > max ? `<li>and ${list.length - max} more, in report.json</li>` : ''}</ul>`;
  const listed = r.lines.filter((l) => l.result.outcome === 'not moved' || notes(l).some((n) => n.kind !== 'info') || l.compared?.rows.some((x) => x.differ.length));
  const admins = accounts.filter((a) => a.overleaf.admin);
  const none = accounts.filter((a) => a.state === 'unusable');
  const others = accounts.filter((a) => a.otherName);
  const problem = (l: Line) => {
    const s = state(l);
    const where = s?.id && !r.dry ? `, here <code>${esc(s.id)}</code>` : '';
    const lines = [
      ...(l.result.why ? [l.result.why] : []),
      ...notes(l).filter((n) => n.kind !== 'info').map((n) => n.text),
      ...(l.compared?.rows.filter((x) => x.differ.length) ?? []).map((x) => `${x.what} differ: ${x.differ.slice(0, 5).join('; ')}${x.differ.length > 5 ? ` and ${x.differ.length - 5} more` : ''}`),
    ];
    return `<h3>${esc(l.name)}</h3><p>${esc(l.owner)}, <code>${esc(l.overleafId)}</code>${where}${l.compared?.worked ? ', changed here since the move' : ''}</p>${some(lines, esc)}`;
  };
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(r.title)}</title><style>
body{font:15px/1.5 system-ui,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a}
h1{font-size:1.6rem}
h2{font-size:1.2rem;margin-top:2rem}
h3{font-size:1rem;margin:1.2rem 0 .3rem}
table{border-collapse:collapse;margin:.5rem 0}
td,th{border-bottom:1px solid #ccc;padding:.25rem .8rem .25rem 0;text-align:left;vertical-align:top}
ul{margin:.3rem 0;padding-left:1.2rem}
code{font-size:.9em;overflow-wrap:anywhere}</style></head><body>
<h1>${esc(r.title)}</h1><p>${esc(r.at)}. ${r.dry ? 'Nothing was changed, in Overleaf or in Aldine.' : 'Overleaf was only read.'}</p>
<ul>${r.summary.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
<h2>Projects</h2>${table(['Result', 'Projects'], Object.entries(outcomes).map(([k, n]) => [esc(k), n]))}
${r.dry ? '' : `<h2>Both sides compared</h2><p>Counted again after the move: Overleaf from the dump and its files, Aldine from what it stores now.</p>${table(['', 'Overleaf', 'Aldine', 'Projects that differ'], all.map((t) => [esc(t.what), t.overleaf, t.aldine, t.differing]))}`}
<h2>People</h2><p>${accounts.length} accounts in Overleaf: ${accounts.filter((a) => a.state === 'existing' && !a.made).length} were in Aldine, ${accounts.filter((a) => a.made || a.state === 'new').length} ${r.dry ? 'would be' : 'were'} made, ${none.length} cannot be used. ${r.signIn === 'sso' ? 'New accounts have no password. The first sign-in with your sign-on and the same address opens the account.' : 'New accounts have no password. Each person asks for a reset link with “Forgot password”, which goes to their address.'}</p>
${none.length ? some(none, (a) => `${esc(a.overleaf.email || a.name)}: ${esc(a.note)}`, 200) : ''}${others.length ? `<h3>Is it the same person?</h3><p>These accounts were in Aldine and have an address that somebody with another name has in Overleaf. They get that person's projects and comments.</p>${some(others, (a) => `${esc(a.overleaf.email)}: ${esc(a.note)}`, 1000)}` : ''}
${admins.length ? `<p>Administrators in Overleaf: ${admins.map((a) => esc(a.overleaf.email)).join(', ')}.</p>` : ''}
<h2>What to look at</h2>${listed.slice(0, LISTED).map(problem).join('') || '<p>Nothing.</p>'}${listed.length > LISTED ? `<p>And ${listed.length - LISTED} more projects. All are in report.json and projects.csv.</p>` : ''}
<h2>What does not come over</h2>${some(NEVER, esc, 50)}<p>What a single project had and Aldine has no place for, such as its chat, is in the folder “kept” beside this report's folder, one file for each project.</p>
<h2>The way back</h2><p>The move writes nothing to Overleaf. To go back, start Overleaf again: it is as it was when it was stopped. Keep its data folder and the dump until nobody needs them. Of the work done in Aldine, only the files can go back: <code>node dist/cli/overleaf-export.js --to &lt;folder&gt;</code> writes each project as a ZIP that Overleaf takes by upload, with lists of what stays behind, such as history, comments and rights.</p>
<h2>What was read</h2>${table(['File', 'Bytes', 'SHA-256'], r.source.dump.files.slice(0, 100).map((f) => [esc(f.name), f.bytes, `<code>${f.sha256}</code>`]))}</body></html>`;
  put('report.html', html);
  return path.join(dir, 'report.html');
}
