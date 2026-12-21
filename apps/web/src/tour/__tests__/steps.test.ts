import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOPS, TEXT, fill, hiddenText, offerText, orList } from '../steps';
import { keepTour, readTour, type TourContext } from '../state';

const ALL_ON: TourContext = {
  layout: 'desktop', guest: false, authEnabled: true, canComment: true, canEdit: true, canManageSharing: true,
  memoryFiles: ['FINDINGS.md'], references: true, runner: true, assistant: true, remotes: ['GitHub'],
};
const TOKENS = new Set(['palette', 'typeset', 'comment', 'jump', 'remotes']);

const texts = (c: TourContext) => STOPS.flatMap((s) => [s.text, s.title, ...[...(s.desktop?.(c) ?? []), ...(s.phone?.(c) ?? [])].flatMap((t) => [t.text ?? '', t.title ?? ''])]);

describe('tour stops', () => {
  it('have one id each and a target on a desktop or a phone', () => {
    expect(new Set(STOPS.map((s) => s.id)).size).toBe(STOPS.length);
    for (const s of STOPS) expect(!!s.desktop || !!s.phone, s.id).toBe(true);
  });

  it('use only tokens the card fills in', () => {
    for (const t of [...texts(ALL_ON), ...Object.values(TEXT)]) {
      for (const [, k] of t.matchAll(/\{(\w+)\}/g)) expect(TOKENS.has(k) || ['n', 'total', 'title'].includes(k), `${k} in “${t}”`).toBe(true);
    }
  });

  it('give a phone at most six editor stops with every feature on', () => {
    const phone = { ...ALL_ON, layout: 'phone' as const };
    const stops = STOPS.filter((s) => s.part === 'editor' && s.phone && (!s.when || s.when(phone)) && s.phone(phone).length);
    expect(stops.length).toBeLessThanOrEqual(6);
  });

  it('give a guest only the guest version', () => {
    const guest = { ...ALL_ON, guest: true, canComment: false };
    const ids = STOPS.filter((s) => s.part === 'editor' && s.guest && (!s.when || s.when(guest))).map((s) => s.id);
    expect(ids).toEqual(['files', 'pdf', 'leave']);
  });

  const desktop = (c: TourContext) => STOPS.filter((s) => s.part === 'editor' && !s.guest === !s.guest && s.desktop && (!s.when || s.when(c)) && s.desktop(c).length);

  it('give a desktop at most ten editor stops with every feature on', () => {
    expect(desktop(ALL_ON).map((s) => s.id)).toEqual(['files', 'mode', 'typeset', 'pdf', 'comments', 'references', 'share', 'history', 'runner', 'settings']);
  });

  it('leave out the newer features where they are off, and fold the rest into their stops', () => {
    const off: TourContext = { ...ALL_ON, memoryFiles: [], references: false, runner: false, assistant: false };
    expect(desktop(off).map((s) => s.id)).toEqual(['files', 'mode', 'typeset', 'pdf', 'comments', 'share', 'history', 'settings']);
    const files = STOPS.find((s) => s.id === 'files')!;
    expect(files.desktop!(ALL_ON)[0].text).toContain('FINDINGS.md');
    expect(files.desktop!(off)[0].text).toBeUndefined();
    const history = STOPS.find((s) => s.id === 'history')!;
    expect(history.desktop!(ALL_ON)[0].text).toContain('Connect');
    expect(history.desktop!(off)[0].text).not.toContain('Connect');
    expect(STOPS.find((s) => s.id === 'typeset')!.text).toContain('Check before submission');
  });

  it('name no keyboard shortcut on a phone', () => {
    const phone = { ...ALL_ON, layout: 'phone' as const };
    for (const s of STOPS) for (const t of s.phone?.(phone) ?? []) expect(t.text ?? s.text, s.id).not.toMatch(/\{(palette|typeset|comment|jump)\}/);
  });

  it('point the hidden toast at what the layout shows', () => {
    expect(hiddenText({ layout: 'desktop', authEnabled: true }, 'editor')).toContain('{palette}');
    expect(hiddenText({ layout: 'phone', authEnabled: false }, 'editor')).toContain('… menu');
    expect(hiddenText({ layout: 'phone', authEnabled: true }, 'home')).toContain('account menu');
  });
});

describe('tour wording', () => {
  // the labels the app shows; a stop that names another sends people looking for it
  it('names the panels by the labels on screen, and promises nothing History lacks', () => {
    const all = texts(ALL_ON).join('\n');
    expect(all).not.toMatch(/\bReview\b/);
    expect(STOPS.find((s) => s.id === 'comments')!.text).toContain('Comments panel');
    expect(all).not.toMatch(/compare|earlier version|go back to it/i);
    const history = STOPS.find((s) => s.id === 'history')!;
    for (const assistant of [true, false]) {
      expect(history.desktop!({ ...ALL_ON, assistant })[0].text).toMatch(/undo/);
      // "Can view" and "Can review": their History has no Undo
      expect(history.desktop!({ ...ALL_ON, assistant, canEdit: false })[0].text ?? history.text).not.toMatch(/undo/i);
    }
  });

  it('offers on Home the two parts the tour has, and in a project only the editor', () => {
    for (const t of [TEXT.offerText, TEXT.offerTextPhone]) expect(t).toMatch(/^Two short parts: this page now, and the editor when you open a project/);
    expect(TEXT.offerTextEditor).not.toMatch(/two|this page/i);
    expect(TEXT.homeEnd).toMatch(/open a project/);
  });
});

describe('tour stops and what is on screen', () => {
  const at = (id: string, c: TourContext = ALL_ON) => STOPS.find((s) => s.id === id)!.desktop!(c);

  it('open the sidebar on the tab a stop describes', () => {
    for (const [id, tab] of [['files', 'files'], ['history', 'history'], ['runner', 'runner'], ['references', 'plugin:references']]) {
      for (const t of at(id)) expect(t.tab, id).toBe(tab);
    }
    expect(at('history', { ...ALL_ON, assistant: false, canEdit: false })[0].tab).toBe('history');
  });

  it('have a place for the PDF and comments where the toolbar and the PDF are folded away', () => {
    expect(at('pdf').map((t) => t.testId)).toEqual(['preview', 'pane-layout', 'toolbar-more']);
    expect(at('comments').map((t) => t.testId)).toEqual(['add-comment', 'tab-review']);
    expect(at('comments')[1].tab).toBe('review');
  });

  it('name starting points only where they are on screen', () => {
    const stop = STOPS.find((s) => s.id === 'home-projects')!;
    expect(stop.title).toBe('Projects');
    for (const layout of ['desktop', 'phone'] as const) {
      expect(stop[layout]!({ ...ALL_ON, layout }).map((t) => [t.testId, t.title])).toEqual([['projects-empty', 'Starting points'], ['shelf', undefined]]);
    }
  });

  it('say without accounts that Share has the address, not links to make', () => {
    const text = at('share', { ...ALL_ON, authEnabled: false })[0].text!;
    expect(text).toMatch(/address/);
    expect(text).not.toMatch(/link|invite/i);
  });

  it('offer comments only to someone who may comment', () => {
    expect(offerText({ layout: 'desktop', canComment: true }, 'editor')).toContain('comments');
    expect(offerText({ layout: 'desktop', canComment: false }, 'editor')).not.toContain('comments');
    expect(offerText({ layout: 'phone' }, 'home')).toBe(TEXT.offerTextPhone);
  });
});

describe('fill and orList', () => {
  it('fills known tokens and leaves the rest', () => {
    expect(fill('Press {palette}, then {other}.', { palette: '⌘K' })).toBe('Press ⌘K, then {other}.');
  });
  it('joins hosts with commas and “or”', () => {
    expect(orList([])).toBe('');
    expect(orList(['GitHub'])).toBe('GitHub');
    expect(orList(['GitHub', 'GitLab'])).toBe('GitHub or GitLab');
    expect(orList(['GitHub', 'GitLab', 'Gitea'])).toBe('GitHub, GitLab or Gitea');
  });
});

describe('readTour', () => {
  const rec = (at: string, home: 'done' | 'skipped' | null = 'done') => ({ version: 1, home, editor: null, at });
  const user = (tour?: ReturnType<typeof rec>) => ({ id: 'u', email: null, name: 'A', tour });
  beforeEach(() => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    vi.stubGlobal('window', { localStorage: store, sessionStorage: store });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('takes the account’s record without one in the browser', () => {
    expect(readTour(user(rec('2026-12-10T09:00:00.000Z')), false)).toEqual(rec('2026-12-10T09:00:00.000Z'));
    expect(readTour(null, false)).toBeNull();
  });

  it('compares the server’s stamps only: a device clock ahead of the server does not win', () => {
    const account = rec('2026-12-10T09:00:00.000Z', 'skipped');
    // an answer given here, on top of an older account record, stamped by a clock a day ahead
    keepTour({ ...rec('2026-12-11T09:00:00.000Z'), pending: true, base: '2026-12-09T09:00:00.000Z' }, false);
    expect(readTour(user(account), false)?.home).toBe('skipped');
    // on top of the account record that is there now: not yet saved, it holds
    keepTour({ ...rec('2026-12-01T09:00:00.000Z'), pending: true, base: account.at }, false);
    expect(readTour(user(account), false)?.home).toBe('done');
  });

  it('lets the account win a tie with the server’s own copy', () => {
    keepTour(rec('2026-12-10T09:00:00.000Z', 'skipped'), false);
    expect(readTour(user(rec('2026-12-10T09:00:00.000Z', 'done')), false)?.home).toBe('done');
  });
});
