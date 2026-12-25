import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { APPEARANCES, parseAppearance, resolveTheme, THEME_COLOR, toggled, type Appearance, type Theme } from '../theme';

const INDEX = fileURLToPath(new URL('../../index.html', import.meta.url));

/** A localStorage holding `init`. `full` refuses writes, as at the quota. */
function fakeStorage(init: Record<string, string>, full = false) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { if (full) throw new Error('QuotaExceededError'); m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  };
}
type Fake = ReturnType<typeof fakeStorage>;

/** A page over `storage` (null: blocked, reading it throws) and a system setting. */
function fakePage(storage: Fake | null, systemDark: boolean | 'no-matchMedia') {
  const meta = { content: null as string | null, setAttribute(_: string, v: string) { this.content = v; } };
  const document = { documentElement: { dataset: {} as Record<string, string> }, querySelector: () => meta };
  const window = {
    get localStorage() { if (!storage) throw new Error('SecurityError'); return storage; },
    matchMedia: systemDark === 'no-matchMedia' ? undefined : () => ({ matches: systemDark }),
  };
  return { window, document, meta };
}

/** Run index.html's pre-paint script, then load theme.ts on the same page. */
async function visit(storage: Fake | null, systemDark: boolean | 'no-matchMedia') {
  const code = /<script data-prepaint>([\s\S]*?)<\/script>/.exec(readFileSync(INDEX, 'utf8'))?.[1];
  if (!code) throw new Error('index.html has no <script data-prepaint>');
  const { window, document, meta } = fakePage(storage, systemDark);
  new Function('window', 'document', code)(window, document);
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', document);
  vi.resetModules();
  const app = await import('../theme');
  return { painted: document.documentElement.dataset.theme, color: meta.content, theme: app.getTheme(), appearance: app.getAppearance() };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('appearance', () => {
  it('reads anything it does not know as dark', () => {
    expect(parseAppearance(null)).toBe('dark');
    expect(parseAppearance(undefined)).toBe('dark');
    expect(parseAppearance('sepia')).toBe('dark');
    expect(parseAppearance('light')).toBe('light');
    expect(parseAppearance('system')).toBe('system');
  });

  it('asks the system only for "Match system"', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('a light/dark switch makes the opposite of what is on screen explicit', () => {
    expect(toggled('dark')).toBe('light');
    expect(toggled('light')).toBe('dark');
  });

  it('offers the three choices in the order the menus show them', () => {
    expect(APPEARANCES.map((a) => a.label)).toEqual(['Match system', 'Light', 'Dark']);
  });
});

describe('the pre-paint script in index.html, and theme.ts after it', () => {
  const USED = { 'aldine.name': 'Writer 123' };
  const cases: [string, Record<string, string>, boolean, Appearance, Theme][] = [
    ['a new browser on a light system', {}, false, 'system', 'light'],
    ['a new browser on a dark system', {}, true, 'system', 'dark'],
    ["a browser holding only another app's keys", { theme: 'dark', 'my.aldine.x': '1' }, false, 'system', 'light'],
    ['a returning browser that never chose, light system', USED, false, 'dark', 'dark'],
    ['a returning browser that never chose, dark system', USED, true, 'dark', 'dark'],
    ['chosen light', { ...USED, 'aldine.theme': 'light' }, true, 'light', 'light'],
    ['chosen dark', { 'aldine.theme': 'dark' }, false, 'dark', 'dark'],
    ['chosen system, light', { ...USED, 'aldine.theme': 'system' }, false, 'system', 'light'],
    ['chosen system, dark', { ...USED, 'aldine.theme': 'system' }, true, 'system', 'dark'],
    ['an unknown stored value', { 'aldine.theme': 'bogus' }, false, 'dark', 'dark'],
  ];
  for (const [name, stored, systemDark, appearance, theme] of cases) {
    it(`${name}: ${appearance}, painted ${theme}`, async () => {
      expect(await visit(fakeStorage(stored), systemDark)).toEqual({ painted: theme, color: THEME_COLOR[theme], theme, appearance });
    });
  }

  it('settles the answer once: keys the app writes later do not flip it', async () => {
    const fresh = fakeStorage({});
    await visit(fresh, false);
    expect(fresh.getItem('aldine.theme')).toBe('system');
    fresh.setItem('aldine.name', 'Writer 123');
    expect((await visit(fresh, false)).painted).toBe('light');

    const used = fakeStorage(USED);
    await visit(used, false);
    expect(used.getItem('aldine.theme')).toBe('dark');
    used.removeItem('aldine.name');
    expect((await visit(used, false)).painted).toBe('dark');
  });

  it('follows the system when storage is blocked, and agrees with theme.ts', async () => {
    expect(await visit(null, false)).toMatchObject({ painted: 'light', theme: 'light', appearance: 'system' });
    expect(await visit(null, true)).toMatchObject({ painted: 'dark', theme: 'dark', appearance: 'system' });
  });

  it('decides the same when the answer cannot be written', async () => {
    expect(await visit(fakeStorage(USED, true), false)).toMatchObject({ painted: 'dark', theme: 'dark', appearance: 'dark' });
    expect(await visit(fakeStorage({}, true), false)).toMatchObject({ painted: 'light', theme: 'light', appearance: 'system' });
  });

  it('paints dark when the system cannot be asked', async () => {
    expect(await visit(fakeStorage({}), 'no-matchMedia')).toMatchObject({ painted: 'dark', theme: 'dark', appearance: 'system' });
  });

  it('keeps an open page as it is when another tab removes the choice, and follows one it makes', async () => {
    const { window, document } = fakePage(fakeStorage({ 'aldine.theme': 'light' }), true);
    const heard: Record<string, (e: { key: string; newValue: string | null }) => void> = {};
    const media = { matches: true, addEventListener: () => {} };
    vi.stubGlobal('window', Object.assign(window, { matchMedia: () => media, addEventListener: (type: string, f: (typeof heard)[string]) => { heard[type] = f; } }));
    vi.stubGlobal('document', document);
    vi.resetModules();
    const app = await import('../theme');
    app.startThemeSync();
    heard.storage({ key: 'aldine.theme', newValue: null });
    expect([app.getAppearance(), document.documentElement.dataset.theme]).toEqual(['light', 'light']);
    heard.storage({ key: 'aldine.theme', newValue: 'dark' });
    expect([app.getAppearance(), document.documentElement.dataset.theme]).toEqual(['dark', 'dark']);
  });
});
