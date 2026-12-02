import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// stylelint (aldine/no-unknown-custom-properties) checks the stylesheets; the
// CodeMirror themes and inline styles read custom properties from script.
const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === '__tests__' ? [] : files(p);
    return /\.(css|tsx?)$/.test(e.name) ? [p] : [];
  });
}

describe('custom properties read from script', () => {
  const all = files(SRC);
  const defined = new Set<string>();
  for (const f of all) {
    const text = readFileSync(f, 'utf8');
    // a stylesheet's declaration (not a BEM modifier such as .btn--danger:hover),
    // or a script's write: setProperty('--x', …) or a style object's '--x': key
    const defs = f.endsWith('.css')
      ? [/(?<![\w-])(--[\w-]+)\s*:/g]
      : [/setProperty\(\s*['"`](--[\w-]+)['"`]/g, /['"`](--[\w-]+)['"`]\s*:/g];
    for (const def of defs) for (const m of text.matchAll(def)) defined.add(m[1]);
  }

  it('are all defined', () => {
    const missing: string[] = [];
    for (const f of all.filter((p) => !p.endsWith('.css'))) {
      for (const m of readFileSync(f, 'utf8').matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
        if (!m[2] && !defined.has(m[1])) missing.push(`${f.slice(SRC.length + 1)}: ${m[1]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
