// Aldine's design scales as stylelint rules (theme.css holds the tokens).
// A value off a scale is either a token that is missing or a one-off that
// should not exist; a drawing that has to break a scale says so with a
// stylelint-disable comment and its reason.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import stylelint from 'stylelint';

const { createPlugin, utils: { report, ruleMessages } } = stylelint;
const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');

// Strip calc()/min()/max()/clamp()/env() and var() names: what is left are
// the literals written as such, a var() fallback among them.
const literalPart = (value) => {
  let out = '';
  const stack = [];
  for (let i = 0; i < value.length; i++) {
    const rest = value.slice(i);
    const m = /^(calc|min|max|clamp|env|var)\(/i.exec(rest);
    if (m) { stack.push(m[1].toLowerCase()); i += m[0].length - 1; continue; }
    if (stack.length && value[i] === '(') { stack.push('('); continue; }
    if (stack.length && value[i] === ')') { const top = stack.pop(); if (top === 'fallback') stack.pop(); continue; }
    const top = stack[stack.length - 1];
    if (top === 'var' && value[i] === ',') { stack.push('fallback'); continue; }
    if (!stack.length || top === 'fallback') out += value[i];
  }
  return out;
};
const pxIn = (value) => [...literalPart(value).matchAll(/(?<![\w.#-])-?(\d+(?:\.\d+)?)px\b/gi)].map((m) => Number(m[1]));
// rem and em lengths in spacing and radii hide an off-scale px value
const relIn = (value) => [...literalPart(value).matchAll(/(?<![\w.#-])-?(\d*\.?\d+)r?em\b/gi)].map((m) => m[0]).filter((v) => parseFloat(v) !== 0);

function rule(name, props, check, message) {
  const ruleName = `aldine/${name}`;
  const messages = ruleMessages(ruleName, { rejected: message });
  const fn = (enabled) => (root, result) => {
    if (!enabled) return;
    root.walkDecls((decl) => {
      if (!props.test(decl.prop)) return;
      const bad = check(decl.value.trim(), decl.prop, decl);
      if (bad) report({ ruleName, result, node: decl, message: messages.rejected(decl.prop, bad) });
    });
  };
  fn.ruleName = ruleName;
  fn.messages = messages;
  return createPlugin(ruleName, fn);
}

// 2 4 6 8 12 16 24 32 48 (theme.css --space-*), 1px for hairline offsets, and
// multiples of 8 from 32 up for page-level layout.
const onSpaceScale = (n) => [0, 1, 2, 4, 6, 8, 12, 16, 24, 32, 48].includes(n) || (n >= 32 && n % 8 === 0);
const spacing = rule(
  'spacing-scale',
  /^(margin|padding)(-(top|right|bottom|left|inline|block)(-(start|end))?)?$|^(row-|column-)?gap$/,
  (value) => { const rel = relIn(value); if (rel.length) return rel[0]; const off = pxIn(value).filter((n) => !onSpaceScale(n)); return off.length ? `${off[0]}px` : null; },
  (prop, v) => `${prop}: ${v} is off the spacing scale (2, 4, 6, 8, 12, 16, 24, 32, 48)`,
);

// 16px only on fields: iOS zooms into a focused field whose text is smaller.
const FIELD = /input|select|textarea|field|search|cm-textfield/i;
const fontSize = rule(
  'font-size-token',
  /^font-size$/,
  (value, prop, decl) => {
    if (/^var\(--text-[a-z0-9]+\)$|^(inherit|1em|100%)$/i.test(value)) return null;
    if (value === '16px' && FIELD.test(decl.parent?.selector ?? '')) return null;
    return value;
  },
  (prop, v) => `${prop}: ${v} is not a step of the type scale (var(--text-*); 16px only on fields, for iOS)`,
);

const fontShorthand = rule(
  'font-shorthand-token',
  /^font$/,
  (value) => {
    if (/^inherit$/i.test(value)) return null;
    if (!/^((400|500|600|italic|normal)\s+)*var\(--text-([a-z0-9]+)\)\/var\(--lh-([a-z0-9]+)\)\s/i.test(value)) return value;
    const [, , , size, lh] = /^((400|500|600|italic|normal)\s+)*var\(--text-([a-z0-9]+)\)\/var\(--lh-([a-z0-9]+)\)/i.exec(value);
    return size === lh || lh === 'row' || /^(xs|s)$/.test(lh) ? null : value;
  },
  (prop, v) => `${prop}: ${v} needs a weight of 400/500/600 and a size with its line height, var(--text-*)/var(--lh-*)`,
);

const lineHeight = rule(
  'line-height-token',
  /^line-height$/,
  (value) => (/^var\(--lh-[a-z0-9]+\)$|^(0|1|normal|inherit)$/.test(value) ? null : value),
  (prop, v) => `${prop}: ${v} is not a whole-pixel line height (var(--lh-*))`,
);

const radius = rule(
  'radius-scale',
  /^border(-(top|bottom|start|end)-(left|right|start|end))?-radius$/,
  (value) => { const rel = relIn(value); if (rel.length) return rel[0]; const off = pxIn(value).filter((n) => n > 1); return off.length ? `${off[0]}px` : null; },
  (prop, v) => `${prop}: ${v} is a raw radius (var(--radius-*), tied to the control's size)`,
);

const weight = rule(
  'font-weight-scale',
  /^font-weight$/,
  (value) => (/^(400|500|600|inherit|normal)$/.test(value) ? null : value),
  (prop, v) => `${prop}: ${v}: the interface uses 400, 500 and 600`,
);

const uppercase = rule(
  'no-uppercase',
  /^text-transform$/,
  (value) => (/uppercase/i.test(value) ? value : null),
  () => 'labels are sentence case: no text-transform: uppercase',
);

// Every custom property a stylesheet reads has to be defined in one, or set
// by a script (a style={{ '--x': … }} or setProperty('--x')). A fallback in
// var() counts as a definition.
let known = null;
function collectKnown() {
  const names = new Set();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); continue; }
      const text = fs.readFileSync(p, 'utf8');
      if (e.name.endsWith('.css')) {
        // a declaration, not a BEM modifier in a selector (.btn--danger:hover)
        for (const m of text.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)) names.add(m[1]);
      } else if (/\.(tsx?|mjs|js)$/.test(e.name)) {
        // writes only: setProperty('--x', …) and a style object's '--x': key
        for (const m of text.matchAll(/setProperty\(\s*['"`](--[\w-]+)['"`]/g)) names.add(m[1]);
        for (const m of text.matchAll(/['"`](--[\w-]+)['"`]\s*:/g)) names.add(m[1]);
      }
    }
  };
  walk(SRC);
  walk(path.resolve(SRC, '../../../library/plugins'));
  return names;
}
const unknownVarName = 'aldine/no-unknown-custom-properties';
const unknownMessages = ruleMessages(unknownVarName, { rejected: (name) => `${name} is defined nowhere (theme.css, a stylesheet or a script)` });
const unknownFn = (enabled) => (root, result) => {
  if (!enabled) return;
  known ??= collectKnown();
  root.walkDecls((decl) => {
    for (const m of decl.value.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
      if (!m[2] && !known.has(m[1])) report({ ruleName: unknownVarName, result, node: decl, message: unknownMessages.rejected(m[1]) });
    }
  });
};
unknownFn.ruleName = unknownVarName;
unknownFn.messages = unknownMessages;
const unknownVars = createPlugin(unknownVarName, unknownFn);

// Control heights: between the glyph sizes and the bars, a height is a step
// of the control scale (theme.css --control-*).
const height = rule(
  'height-scale',
  /^(min-|max-)?height$/,
  (value) => { const off = pxIn(value).filter((n) => n > 16 && n < 48 && ![20, 24, 28, 32, 36, 40, 44].includes(n)); return off.length ? `${off[0]}px` : null; },
  (prop, v) => `${prop}: ${v} is off the control sizes (24, 28, 32, 36; 44 for a finger)`,
);

export default [height, spacing, fontSize, fontShorthand, lineHeight, radius, weight, uppercase, unknownVars];
