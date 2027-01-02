import type { AccessibleEngines, AccessiblePlace, AccessibleReport, FigureGroup, OpenFigure } from '../api';
import { safeStorage } from '../util/safeStorage';

export const ACCESSIBLE_FLAG = 'aldine.experimental.accessiblePdf';
/** On unless someone switched it off in this browser. */
export const accessibleOn = (): boolean => safeStorage.get(ACCESSIBLE_FLAG) !== '0';
/**
 * Whether it is offered for a project. `server` has the engines its compiler can
 * do it with (GET /api/auth/me). Who only fetches, a guest or anyone in a
 * showcase, needs one that is `made`, not a compiler for it.
 */
export const offersAccessible = (server: AccessibleEngines | null, project: { engine?: string } | null, onlyFetches: boolean, made: boolean): boolean =>
  accessibleOn() && !!server && !!project && (onlyFetches ? made : server[(project.engine || 'pdf') as keyof AccessibleEngines] === true);
/** Why it cannot be made now, in place of the entry's second line. */
export const ACCESSIBLE_NO_TEX = 'There is no .tex file to make it from';
/** The entry, as the Download menu and the Share dialog show it. */
export const ACCESSIBLE_ENTRY = { label: 'Accessible PDF…', badge: 'Beta', detail: 'For screen readers, following PDF/UA' };

/** Something to do or to know, with its place in the source when there is one, else with its page when the sentence does not name it. */
export interface ReportLine extends AccessiblePlace { text: string; places?: AccessiblePlace[] }

const join = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
export const pagesText = (pages: number[]): string => {
  const all = [...new Set(pages)].sort((a, b) => a - b);
  const shown = all.length > 6 ? [...all.slice(0, 5).map(String), `${all.length - 5} more`] : all.map(String);
  return `${all.length === 1 ? 'page' : 'pages'} ${join(shown)}`;
};
/** A long list by its first names. */
const few = (names: string[]) => join(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names);
const figures = (n: number) => `${n} ${n === 1 ? 'figure still needs' : 'figures still need'} a description`;
const nowhere: AccessiblePlace = { file: null, line: null, page: null };

/** The figure's name for people: its number and caption, else its file, or the author's command that draws it again and again. */
export function figureName(f: OpenFigure): string {
  if (f.command) return `\\${f.command}, drawn ${f.times} times`;
  const label = f.label ?? (f.kind === 'includegraphics' && f.graphic ? f.graphic.split('/').pop()! : f.kind === 'drawing' ? 'Drawing' : 'Figure');
  return f.parts > 1 ? `${label}, picture ${f.part} of ${f.parts}` : label;
}

/** What the dialog asks for at once: a picture, or a figure with several of them. */
export interface Asked { figure: OpenFigure; pictures: OpenFigure[]; group: FigureGroup | null }
/** The same in the next report. */
export const groupKey = (g: FigureGroup): string => JSON.stringify([g.file, g.label, g.caption ?? g.source]);
/** `apart`: the figures whose pictures the author describes one by one. */
export function askedFor(r: AccessibleReport, apart: string[] = []): Asked[] {
  const groups = new Map((r.groups ?? []).filter((g) => g.source && !apart.includes(groupKey(g))).map((g) => [g.group, g]));
  return r.figures.flatMap((f, i): Asked[] => {
    const group = groups.get(f.group ?? 0);
    if (!group) return [{ figure: f, pictures: [f], group: null }];
    const pictures = r.figures.filter((x) => x.group === group.group);
    if (r.figures.findIndex((x) => x.group === group.group) !== i) return [];
    const { file, line, page, source, twin, caption } = group;
    const label = `${group.label ?? 'Figure'}, ${pictures.length} pictures`;
    return [{ figure: { ...f, file, line, page: page ?? f.page, source, twin, caption, label, kind: 'other', graphic: null, part: 1, parts: 1, nth: 0, command: null }, pictures, group }];
  });
}

/** The same sign is named with its font. */
const saidByFont = (r: AccessibleReport, n: AccessibleReport['notes'][number]) => r.symbols.length > 0 && /^A formula holds a sign that nobody can name/.test(n.text);

/** The compiler gives what is wrong and what to do about it without their last stops. */
const sentences = (...parts: string[]) => parts.filter(Boolean).map((s) => (/[.!?…]$/.test(s) ? s : `${s}.`)).join(' ');

/** What is open besides the figures. */
export function openLines(r: AccessibleReport): ReportLine[] {
  const out: ReportLine[] = r.notes.filter((n) => n.open && !saidByFont(r, n)).map((n) => {
    // the place is the link behind the sentence
    const own = n.file && n.line ? n.text.replace(` (${n.file}, line ${n.line})`, '') : n.text;
    return { text: sentences(own, n.mend), file: n.file, line: n.line, page: n.file || !/\bpage \d/.test(n.text) ? n.page : null, ...(n.places.length > 1 && { places: n.places }) };
  });
  for (const f of r.fonts) {
    if (f.standIn) continue;
    const at = f.pages.length ? ` on ${pagesText(f.pages)}` : '';
    out.push({ ...nowhere, text: `${f.graphic ? `The picture ${f.graphic}` : 'A figure'}${at} uses the font ${f.name} but does not contain it. Export it again with its fonts embedded.` });
  }
  const signs = new Map<string, AccessibleReport['symbols']>();
  for (const s of r.symbols) signs.set(s.font, [...(signs.get(s.font) ?? []), s]);
  for (const [font, all] of signs) {
    const pages = all.map((s) => s.page).filter((p): p is number => p !== null);
    out.push({ file: all[0].file, line: all[0].line, page: all[0].file ? all[0].page : null, text: `${all.length === 1 ? 'A sign' : `${all.length} signs`} from the font ${font}${pages.length ? ` on ${pagesText(pages)}` : ''} cannot be read aloud, because the font does not say what ${all.length === 1 ? 'it means' : 'they mean'}. Look whether ${all.length === 1 ? 'it is' : 'they are'} on the page at all, and say in the text what ${all.length === 1 ? 'it stands' : 'they stand'} for.` });
  }
  if (r.untagged.length) {
    const pages = r.untagged.map((u) => u.page).filter((p): p is number => p !== null);
    const words = r.untagged[0].text;
    out.push({ ...nowhere, text: `Some words${pages.length ? ` on ${pagesText(pages)}` : ''} could not be placed in the reading order${words ? `, for example “${words.length > 60 ? `${words.slice(0, 60)}…` : words}”` : ''}.` });
  }
  return out;
}

/** What is no task, but good to know. */
export function knownLines(r: AccessibleReport): string[] {
  const out: string[] = [];
  const { total, equal } = r.pages;
  if (total) out.push(equal >= total ? `${total === 1 ? 'The page looks' : `All ${total} pages look`} exactly like your usual PDF.` : `${equal} of ${total} pages look exactly like your usual PDF.`);
  const stand = r.fonts.filter((f) => f.standIn);
  if (stand.length) out.push(`${stand.length === 1 ? 'A figure uses a font' : 'Figures use fonts'} that ${stand.length === 1 ? 'it does' : 'they do'} not contain (${few([...new Set(stand.map((f) => f.name))])}). A similar one is in its place${r.pages.standIn.length ? `, so ${pagesText(r.pages.standIn)} may look slightly different` : ''}.`);
  if (r.described) out.push(`${r.described} ${r.described === 1 ? 'figure has' : 'figures have'} a description.`);
  if (r.decorative) out.push(`${r.decorative} ${r.decorative === 1 ? 'picture is' : 'pictures are'} marked as decoration and left out for screen readers.`);
  if (r.named.length) {
    const shown = r.named.slice(0, 6).map(({ text, times }, i) => `${times}${i ? '' : times === 1 ? ' small picture is read' : ' small pictures are read'} as “${text}”`);
    const more = r.named.slice(6).reduce((sum, n) => sum + n.times, 0);
    out.push(`${join(more ? [...shown, `${more} as something else`] : shown)}.`);
  }
  for (const n of r.notes) {
    // of several places the words of the note name the tables
    const at = n.file && n.line && n.places.length < 2 ? ` (${n.file}, line ${n.line})` : '';
    if (!n.open) out.push(sentences(`${n.text.replace(/\.$/, '')}${at}`, n.mend));
  }
  if (r.webError) out.push(r.webError === 'limit' ? 'There is no web page this time: this paper is too large for one, or it took too long.' : 'The web page could not be made this time. That is a fault in Aldine, not in your source.');
  return out;
}

export type Verdict = 'ready' | 'open' | 'none';
const MADE = 'Your accessible PDF is made';

/** `left`: figures still without a description, `added`: descriptions written since this PDF was made. `asked`: questions nobody answered, an offer that leaves the state as it is; `answered`: answers written since, `tables`: those for tables nobody asked about. */
export function verdict(r: AccessibleReport, hasPdf: boolean, left: number, added: number, asked = 0, answered = 0, tables = 0): { state: Verdict; text: string } {
  const offer = asked ? ` ${asked} ${asked === 1 ? 'question' : 'questions'} could make it read better.` : '';
  if (!hasPdf) {
    const bad = r.pages.different;
    return { state: 'none', text: `There is no accessible PDF of this paper yet: ${bad.length ? `${pagesText(bad)} would not look` : 'its pages would not look'} like your usual PDF. The fault is in Aldine, not in your source.` };
  }
  const other = openLines(r).length;
  const answers = answered + tables;
  const done = [...(answered ? [`${answered} ${answered === 1 ? 'question' : 'questions'}`] : []), ...(tables ? [`${tables} ${tables === 1 ? 'table' : 'tables'}`] : [])];
  if (added) {
    const many = added + answers;
    const did = `${join([`${added} ${added === 1 ? 'figure' : 'figures'}`, ...done])} ${many === 1 ? 'is' : 'are'} done in the source.`;
    return { state: 'open', text: `${did}${left ? ` ${figures(left)}.` : ''} Make the PDF again to put ${many === 1 ? 'it' : 'them'} in.${offer}` };
  }
  const more = `${answers ? ` ${join(done)} ${answers === 1 ? 'is' : 'are'} done in the source. Make the PDF again to use the ${answers === 1 ? 'answer' : 'answers'}.` : ''}${offer}`;
  if ((r.passed || r.notes.some((n) => !n.open)) && !r.figures.length && !other) {
    const listen = ' Listen to it before you share it.';
    return { state: 'ready', text: more ? `${MADE}.${more}${answers ? '' : listen}` : `${MADE}, and Aldine’s check found nothing open.${listen}` };
  }
  const what = [left ? figures(left) : '', other ? `${other} ${left ? 'other ' : ''}${other === 1 ? 'thing needs' : 'things need'} a look` : ''].filter(Boolean);
  return { state: 'open', text: `${MADE}${what.length ? `. ${join(what)}` : ', but Aldine’s check did not pass it and could not say why'}.${more}` };
}
