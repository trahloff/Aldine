/**
 * Diagrams of tikz-cd and Xy-pic in words: what stands where from the
 * record, which arrows lead where from the source.
 */
const { withoutComment } = require('./source.js');

const MOST_ARROWS = 500;
/** A cell with more words than these is called by its place. */
const LONGEST_NAME = 13;
/** In a diagram of many arrows each cell is called often: there a shorter one is too long already. */
const LONGEST_OF_MANY = 6;
const MANY = 8;
/** So many plain arrows of a row are told as one. */
const LEAST_FOR_ALL = 3;
/** Of these more than two in a row are counted: nobody asks which. */
const IN_A_RUN = /^(?:empty|dot dot dot|(?:vertical|diagonal|rising diagonal) dots)$/;
/** Of cells that are alike a name so long is said with its place, and a longer one is not. */
const LONGEST_AGAIN = 4;
const STEP = { r: [0, 1], l: [0, -1], u: [-1, 0], d: [1, 0] };
/** How an arrow looks, by the option of tikz-cd or the tip of Xy-pic. */
const LOOKS = [
  [/^(equal|equals)$/, 'equal sign'], [/^phantom$|^draw *= *none$/, 'phantom'], [/^((densely |loosely )?dashed|dashrightarrow|dashleftarrow)$/, 'dashed'], [/^((densely |loosely )?dotted)$/, 'dotted'],
  [/^(hook'?|hookrightarrow|hookleftarrow)$/, 'hooked'], [/^(two heads|twoheadrightarrow|twoheadleftarrow)$/, 'two-headed'],
  [/^(tail|rightarrowtail|leftarrowtail|>->|<-<)$/, 'tailed'], [/^(Rightarrow|Leftarrow|double|Leftrightarrow|Mapsto|Mapsfrom)$/, 'double'], [/^(triple|scaling nfold *= *3)$/, 'triple'], [/^(leftrightarrow|Leftrightarrow|leftrightsquigarrow|<->|tail reversed)$/, 'two-way'],
  [/^(squiggly|squiggle|rightsquigarrow|leftsquigarrow|leftrightsquigarrow)$/, 'wavy'], [/^(no head|dash|-)$/, 'line'], [/^(maps to|mapsto|mapsfrom|Mapsto|Mapsfrom)$/, 'maps-to'],
];
/** Arrows of tikz-cd whose head is where they begin. */
const BACKWARDS = /^(leftarrow|Leftarrow|<-|<-<|leftsquigarrow|leftarrowtail|twoheadleftarrow|hookleftarrow|mapsfrom|Mapsfrom|longleftarrow|dashleftarrow|leftharpoonup|leftharpoondown)$/;

/**
 * An arrow of Xy-pic, @{tail stem head}, in the words of tikz-cd: @{<..} is
 * dotted and leads back, @{_{(}->} hooked, @{--} a dashed line.
 */
function looksOfXy(look) {
  // @2{->} has a stem of two lines, @0{->} is not drawn
  const [, lines, stem1] = /^@([023])(\{[\s\S]*\})$/.exec(look) || [];
  if (lines === '0') return ['phantom'];
  if (lines) { const looks = looksOfXy(`@${stem1}`); return lines === '3' ? [...looks, 'triple'] : looks.includes('no head') && !looks.includes('dashed') ? ['equals'] : ['double', ...looks]; }
  const [, typed] = /^@[\^_\d]?\{([\s\S]*)\}$/.exec(look) || [];
  // @/^1em/ bends it, @<2pt> moves it, @{=>} and the like have a letter less: @=
  if (typed === undefined) return /^@[=.~-]$/.test(look) ? looksOfXy(`@{${look.slice(1)}${look === '@=' ? '>' : ''}}`) : [];
  const text = typed.replace(/\s/g, '');
  if (!text) return ['phantom'];
  const at = text.search(/[-=.~:]/);
  // @{>>} has no stem typed and is drawn with one, the tips at its end
  if (at < 0) return /^[<>]+$/.test(text) ? [...(text.length > 1 ? ['two heads'] : []), ...(text[0] === '<' ? ['<-'] : [])] : /[<>]/.test(text) ? ['phantom'] : [];
  const [stem] = /^[-=.~:]+/.exec(text.slice(at));
  const [tail, head] = [text.slice(0, at), text.slice(at + stem.length)];
  const [isBack, isOn] = [/</.test(tail), />/.test(head)];
  const end = isBack && !isOn ? tail : head;
  const other = isBack && !isOn ? head : tail;
  const looks = [];
  if (stem === '=' && !isBack && !isOn) return ['equals'];
  if (/=|:/.test(stem)) looks.push('double');
  if (/^--/.test(stem)) looks.push('dashed');
  if (/\./.test(stem)) looks.push('dotted');
  if (/~/.test(stem)) looks.push('squiggly');
  if (!isBack && !isOn) return [...looks, 'no head'];
  if (isBack && isOn) return [...looks, '<->'];
  if (/>>|<</.test(end)) looks.push('two heads');
  if (/[()]/.test(other)) looks.push('hook');
  if (/[<>]/.test(other)) looks.push('tail');
  if (/\|/.test(other)) looks.push('maps to');
  if (isBack) looks.push('<-');
  return looks;
}
const LETTER = /[A-Za-z]/;

/** Reads a source from left to right: groups, commands, single signs. */
class Reader {
  constructor(text) { this.text = text; this.at = 0; }

  get next() { return this.text[this.at] || ''; }

  blanks() { while (/\s/.test(this.next)) this.at++; }

  /** Goes behind what `sticky` finds here. */
  pass(sticky) { sticky.lastIndex = this.at; if (sticky.test(this.text)) this.at = sticky.lastIndex; }

  /** What stands between the bracket that is next and its partner `shut`. */
  group(shut) {
    const from = this.at + 1;
    const quotes = shut === ']';
    let braces = 0;
    let quoted = false;
    for (let i = from; i < this.text.length; i++) {
      const c = this.text[i];
      if (c === '\\') { i++; continue; }
      if (c === shut && !braces && !quoted) { this.at = i + 1; return this.text.slice(from, i); }
      if (c === '{') braces++;
      else if (c === '}') braces--;
      else if (c === '"' && quotes) quoted = !quoted;
    }
    this.at = this.text.length;
    return '';
  }

  /** The next group, command or sign. */
  argument() {
    this.blanks();
    if (this.next === '{') return this.group('}');
    const from = this.at;
    if (this.text[this.at++] === '\\') { while (LETTER.test(this.next)) this.at++; if (this.at === from + 1) this.at++; }
    return this.text.slice(from, this.at);
  }
}

/** Goes behind the end of a matrix or an alignment whose \begin has just been read; whether it was one. */
function skipInner(reader) {
  const [, name] = /^\s*\{\s*((?:[bBpvV]?matrix|smallmatrix|array|tabular|aligned|alignedat|gathered|split|cases|substack)\*?)\s*\}/.exec(reader.text.slice(reader.at, reader.at + 40)) || [];
  if (!name) return false;
  const ends = /\\(begin|end)\s*\{\s*([A-Za-z]+\*?)\s*\}/g;
  ends.lastIndex = reader.at;
  let depth = 1;
  for (let m = ends.exec(reader.text); m; m = ends.exec(reader.text)) {
    if (m[2] !== name) continue;
    depth += m[1] === 'begin' ? 1 : -1;
    if (!depth) { reader.at = ends.lastIndex; return true; }
  }
  return false;
}

/** The options between commas that stand in no braces and no quotes. */
function optionsIn(text) {
  const out = [''];
  let depth = 0;
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    if (c === ',' && !depth && !quoted) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

const isLoop = ({ from, to }) => to === from || (!to.arrow && !from.arrow && to.row === from.row && to.column === from.column);
const isDirection = (s) => /^[rlud]+$/.test(s);
const towards = ({ row, column }, direction) => ({ row: row + [...direction].reduce((n, c) => n + STEP[c][0], 0), column: column + [...direction].reduce((n, c) => n + STEP[c][1], 0) });
/** The options at the begin of a diagram's body are no part of it: { body, looks }, how they make all arrows look. */
const partOptions = (text) => {
  const reader = new Reader(text);
  if (reader.next === '}') reader.at++;
  reader.blanks();
  if (reader.next !== '[') return { body: text, looks: [] };
  const looks = optionsIn(reader.group(']')).flatMap((option) => {
    const [, value] = /^(?:arrows|every arrow\/\.(?:append )?style)\s*=\s*([\s\S]*)$/.exec(option) || [];
    return value ? optionsIn(value.replace(/^\{([\s\S]*)\}$/, '$1')) : [];
  });
  return { body: text.slice(reader.at), looks };
};
/** The name of an arrow or a cell without the place at it: U of U.south. */
const withoutAnchor = (s) => s.trim().replace(/\.(?:(?:mid |base )?(?:north|south|east|west|center|mid|base)(?: east| west)?|-?\d+)$/, '');
const place = (s) => { const m = /^\{?(\d+)-(\d+)\}?/.exec(s); return m && { row: m[1] - 1, column: m[2] - 1 }; };

/** An arrow of tikz-cd: \arrow[r, "f"], \arrow["f", from=1-1, to=1-2], \arrow{r}{f}, \rar{f}. */
function cdArrow(reader, name, here) {
  const arrow = { from: here, to: null, labels: [], sides: [], looks: [], names: [] };
  if (name !== 'ar' && name !== 'arrow') arrow.to = towards(here, name.slice(0, -2));
  for (;;) {
    reader.blanks();
    if (reader.next === '[') {
      for (const option of optionsIn(reader.group(']'))) {
        const quoted = /^"([\s\S]*)"/.exec(option);
        const own = /(?:^|[{,\x27])\s*name\s*=\s*([^,{}]+)/.exec(quoted ? option.slice(quoted[0].length) : option);
        if (own) arrow.names.push(own[1].trim());
        const [, key, value] = /^(from|to)\s*=\s*([\s\S]*)$/.exec(option) || [];
        if (quoted) {
          arrow.labels.push(quoted[1].replace(/^\{([\s\S]*)\}$/, '$1'));
          const own = option.slice(quoted[0].length);
          arrow.sides.push(/description|marking/.test(own) ? 'on' : /^\s*'|\bswap\b/.test(own) ? 'right' : 'left');
        }
        else if (key) {
          // an arrow may lead from another one by its name
          arrow[key] = place(value) || (isDirection(value) ? towards(here, value) : { arrow: withoutAnchor(value) });
        } else if (isDirection(option)) arrow.to = towards(here, option);
        else arrow.looks.push(option);
      }
    } else if (reader.next === '{') {
      const s = reader.group('}').trim();
      if (!arrow.to && isDirection(s)) arrow.to = towards(here, s);
      else {
        arrow.labels.push(s);
        arrow.sides.push(arrow.looks.includes('description') ? 'on' : arrow.looks.includes('swap') ? 'right' : 'left');
      }
    } else break;
  }
  // a loop leads to its own cell
  if (!arrow.to && arrow.looks.some((l) => /^(loop|out *=)/.test(l))) arrow.to = arrow.from;
  // from=D alone: it ends where it is typed
  if (!arrow.to && arrow.from !== here) arrow.to = here;
  return arrow.to ? arrow : null;
}

const PARTNER = { '{': '}', '<': '>', '/': '/', '(': ')', '[': ']' };

/** The names given to what has just been read: ^f="a". */
function namesHere(reader) {
  const [typed, name] = /^\s*=\s*"([^"]+)"/.exec(reader.text.slice(reader.at, reader.at + 80)) || [];
  if (!typed) return [];
  reader.at += typed.length;
  return [name];
}

/** The way across the one that leads so many rows down and columns to the right, towards its right hand. */
const across = ({ from, to }) => ['up', '', 'down'][Math.sign(to.column - from.column) + 1] + ['right', '', 'left'][Math.sign(to.row - from.row) + 1].replace(/^(?=.)/, ' ');

/**
 * What a command of Xy-pic's 2cell draws, \rtwocell^f_g{\alpha}: an arrow on each side and a double
 * one between them; with `isUpper` or `isLower` only one of these, and the double one to what stands in the middle.
 */
function xyTwoCell(reader, direction, { isUpper, isLower }, here) {
  let to = towards(here, direction === 'x' ? '' : direction);
  if (direction === 'x') {
    reader.blanks();
    const s = reader.next === '[' ? reader.group(']').trim() : '';
    if (!isDirection(s)) return null;
    to = towards(here, s);
    reader.blanks();
    if (reader.next === '{') reader.group('}');
  }
  const label = { '^': '', _: '' };
  let isAlone = false;
  for (;;) {
    reader.blanks();
    if (label[reader.next] !== undefined) {
      const side = reader.next;
      reader.at++;
      const text = reader.argument().trim();
      label[side] = /^<\s*\\omit\s*>/.test(text) ? '' : text.replace(/^<[^<>]*>/, '');
    } else if (reader.next === '<') {
      const bend = reader.group('>').trim();
      if (bend === '\\omit') isAlone = true;
      // the other way round
      else if (!/^\+?[\d.]+$/.test(bend) && !(isLower && /^-[\d.]+$/.test(bend))) return null;
    } else if (/^\\omit(?![A-Za-z])/.test(reader.text.slice(reader.at, reader.at + 6))) { reader.at += 5; isAlone = true; } else break;
  }
  // another sort of line, or one with a bar
  if (reader.next === '~') return null;
  const [, sign, omitted, rest] = /^\s*(?:([\^_=\x27\x60"!])|(\\omit(?![A-Za-z])))?([\s\S]*)$/.exec(reader.next === '{' ? reader.group('}') : '');
  const inner = /^\s*<\s*\\omit\s*>/.test(rest) ? '' : rest.replace(/^\s*<[^<>]*>/, '');
  const curve = (side, looks) => ({ from: here, to, labels: [label[side]], looks, names: [], isStraight: false });
  const heads = { '\'': [[], ['<-']], '`': [['<-'], []], '"': [['<->'], ['<->']], '!': [['no head'], ['no head']] }[sign] || [[], []];
  const [high, low] = [!isLower && !isAlone && curve('^', heads[0]), !isUpper && !isAlone && curve('_', heads[1])];
  const middle = { from: here, to, labels: [inner], looks: ['phantom'], names: [], isStraight: false };
  if (!omitted && !/[\x27\x60"!]/.test(sign || '')) {
    const [one, other] = sign === '^' ? [low, high] : [high, low];
    const way = sign === '^' ? across({ from: to, to: here }) : across({ from: here, to });
    middle.sign = sign === '=' ? 'equal sign' : `double ${way.trim()} arrow`;
    if (!isAlone) Object.assign(middle, { ends: [one, other], drawn: sign === '=' ? ['equals'] : ['double'] });
  }
  return [high, low, middle].filter(Boolean);
}

/** A double arrow leads from one arrow to another where both are there; where the middle is empty it stands between two cells. */
function tieTwoCells(out) {
  for (const cell of out) {
    if (!cell.ends) continue;
    const isStraight = (a) => a.from.row === cell.from.row && a.from.column === cell.from.column && a.to.row === cell.to.row && a.to.column === cell.to.column && a.isStraight;
    const ends = cell.ends.map((end) => end || out.find(isStraight));
    if (ends.every(Boolean)) Object.assign(cell, { from: { arrow: ends[0] }, to: { arrow: ends[1] }, looks: cell.drawn, sign: undefined });
  }
}

/** An arrow of Xy-pic: \ar@{-->}@/^1em/[r]^f_-{g}|h, or with what stands at it before where it goes, \ar^f[r]. */
function xyArrow(reader, here) {
  const arrow = { from: here, to: null, labels: [], looks: [], names: [] };
  let loop = false;
  const goTo = (cell) => {
    // a little beside it, or at its side: []+R, [d]-<0pt,8pt>
    reader.pass(/(?:[-+!](?:[RLUDCE]{1,2}(?![A-Za-z])|0(?!\d))|\s*[-+!]\s*(?:<[^<>]*>|\/[^/]*\/))*\s*/y);
    // []+R;[r]: where it begins, and where it ends
    if (reader.next === ';') { reader.at++; arrow.from = cell; } else arrow.to = cell;
  };
  for (;;) {
    reader.blanks();
    const c = reader.next;
    if (c === '@') {
      const from = reader.at++;
      if (/[\^_\d]/.test(reader.next)) reader.at++;
      if (PARTNER[reader.next]) reader.group(PARTNER[reader.next]);
      else reader.at++;
      arrow.looks.push(reader.text.slice(from, reader.at));
      // \ar@(ul,ur)^f: a loop leads to its own cell
      if (/^@\([a-z ]+,/.test(arrow.looks.at(-1))) loop = true;
    } else if (c === '[' && !arrow.to) {
      const s = reader.group(']').trim();
      const step = /^(-?\d+)\s*,\s*(-?\d+)$/.exec(s);
      if (s && !step && !isDirection(s)) return null;
      goTo(step ? { row: here.row + Number(step[1]), column: here.column + Number(step[2]) } : towards(here, s));
    } else if (c === '"' && !arrow.to) {
      // "2,1": a cell by its row and column
      // "a": what has been given this name, ^f="a"
      const [typed, row, column, name] = /^"(?:\s*(\d+)\s*,\s*(\d+)\s*|([^"]+))"/.exec(reader.text.slice(reader.at, reader.at + 80)) || [];
      if (!typed) return null;
      reader.at += typed.length;
      goTo(name ? { arrow: name } : { row: row - 1, column: column - 1 });
    } else if (c && '^_|'.includes(c)) {
      reader.at++;
      while (/[-+<>\s]/.test(reader.next)) reader.at++;
      if (reader.next === '(') reader.group(')');
      // |!{[d];[r]}\hole: where another arrow crosses it
      if (reader.next === '!') { reader.at++; if (reader.next !== '{') return null; reader.group('}'); }
      // *+<4pt>[F]{f}: a label with a shape of its own
      if (reader.next === '*') reader.pass(/\*(?:[-+=!]|<[^<>]*>|\[[^\]]*\])*\s*(?=\{)/y);
      if (reader.next === '*') return null;
      const label = reader.argument();
      if (label && label !== '\\hole') arrow.labels.push(label);
      arrow.names.push(...namesHere(reader));
    } else break;
  }
  if (!arrow.to && loop) arrow.to = arrow.from;
  arrow.isStraight = !arrow.looks.some((l) => /^@(?:[/(<\x60]|\{\s*\}|0)/.test(l));
  return arrow.to ? arrow : null;
}

/** The arrows typed in the body of a diagram, in their order; null when one of them cannot be read. */
function arrowsOf(text, isXy) {
  const reader = new Reader(text.split('\n').map(withoutComment).join('\n'));
  const all = isXy ? { looks: [] } : partOptions(reader.text);
  if (!isXy) reader.text = all.body;
  const out = [];
  const cells = new Map();
  let here = { row: 0, column: 0 };
  while (reader.at < reader.text.length) {
    if (reader.next === '{') { reader.group('}'); continue; }
    const c = reader.text[reader.at++];
    if (c === '&') here = { ...here, column: here.column + 1 };
    // |[alias=X]| A
    if (c === '|' && !isXy && reader.next === '[') for (const option of optionsIn(reader.group(']'))) { const [, name] = /^(?:alias|name)\s*=\s*(.+)$/.exec(option) || []; if (name) cells.set(name.trim(), here); }
    if (c !== '\\') continue;
    let name = '';
    while (LETTER.test(reader.next)) name += reader.text[reader.at++];
    if (!name) {
      const sign = reader.text[reader.at++];
      if (sign === '\\') here = { row: here.row + 1, column: 0 };
      else if (sign === '&') here = { ...here, column: here.column + 1 };
      continue;
    }
    // the rows of a matrix in a cell are none of the diagram
    if (name === 'begin' && skipInner(reader)) continue;
    if (name === 'cr') here = { row: here.row + 1, column: 0 };
    const [, direction, half] = isXy && /^(x|[rlud]{1,4}?)(upper|lower)?twocell$/.exec(name) || [];
    if (direction) {
      const parts = xyTwoCell(reader, direction, { isUpper: /upper/.test(half), isLower: /lower/.test(half) }, here);
      if (!parts || out.length + parts.length > MOST_ARROWS) return null;
      for (const part of parts) part.labels = part.labels.filter((l) => l.trim());
      out.push(...parts);
      continue;
    }
    // two arrows that meet at a place of no cell
    if (isXy && /compositemap$/.test(name)) return null;
    if (!(isXy ? name === 'ar' : /^(ar|arrow|[rlud]{1,2}ar)$/.test(name))) continue;
    const arrow = isXy ? xyArrow(reader, here) : cdArrow(reader, name, here);
    if (!arrow || out.length === MOST_ARROWS) return null;
    arrow.looks.push(...all.looks);
    arrow.labels = arrow.labels.filter((l) => l.trim());
    out.push(arrow);
  }
  tieTwoCells(out);
  /** Those that begin or end at a name nothing here has. */
  const lost = new Set();
  for (const arrow of out) {
    // quiver writes an arrow back as one with a head at its begin and none at its end
    if (!isXy && [/^tail reversed$/, /^no head$/].every((is) => arrow.looks.some((l) => is.test(l)))) arrow.looks = [...arrow.looks.filter((l) => !/^(?:tail reversed|no head)$/.test(l)), '<-'];
    if (isXy) arrow.looks = arrow.looks.flatMap((l) => (l[0] === '@' ? looksOfXy(l) : [l]));
    if (arrow.looks.some((l) => BACKWARDS.test(l))) {
      [arrow.from, arrow.to] = [arrow.to, arrow.from];
      arrow.sides = arrow.sides?.map((side) => ({ left: 'right', right: 'left' }[side] || side));
    }
  }
  for (const arrow of out) {
    for (const end of ['from', 'to']) {
      const name = arrow[end].arrow;
      // above the first row or before the first column is nothing
      if (arrow[end].row < 0 || arrow[end].column < 0) lost.add(arrow);
      if (typeof name !== 'string') continue;
      arrow[end] = cells.get(name) || { arrow: out.find((x) => x.names?.includes(name)) };
      if (!arrow[end].arrow && arrow[end].row === undefined) lost.add(arrow);
    }
  }
  if (!lost.size) return out;
  // nor can one be told that leads to such an arrow
  for (let n = -1; n < lost.size;) { n = lost.size; for (const arrow of out) if (lost.has(arrow.from.arrow) || lost.has(arrow.to.arrow)) lost.add(arrow); }
  const rest = out.filter((arrow) => !lost.has(arrow));
  return rest.length ? Object.assign(rest, { isCut: true }) : null;
}

const CD_ARROW = { '>': 'to', ')': 'to', '<': 'back', '(': 'back', V: 'down', A: 'up', '=': 'equal', '|': 'equal', '.': null };
/**
 * The body of amscd's CD, whose arrows stand between the cells: @>f>g>. Gives
 * { arrows, isBetween }: for each row whether it holds only arrows down and up;
 * null when a row comes from a command.
 */
function arrowsOfCd(text) {
  const reader = new Reader(text.split('\n').map(withoutComment).join('\n').replace(/^\\begin\s*\{CD\}|\\end\s*\{CD\}?$/g, ''));
  const rows = [{ items: [], text: '' }];
  while (reader.at < reader.text.length) {
    const c = reader.next;
    const row = rows.at(-1);
    if (c === '{') { row.text += reader.group('}') || ' '; continue; }
    reader.at++;
    if (c === '\\') {
      if (reader.next === '\\') { reader.at++; rows.push({ items: [], text: '' }); continue; }
      row.text += c + reader.text[reader.at++];
      continue;
    }
    if (c !== '@') { row.text += c; continue; }
    let sign = reader.text[reader.at++];
    if (sign === '\\') { sign = '|'; while (LETTER.test(reader.next)) reader.at++; } // @\vert
    if (!(sign in CD_ARROW)) return null;
    const labels = [];
    if ('><()VA'.includes(sign)) {
      let label = '';
      while (labels.length < 2 && reader.at < reader.text.length) {
        if (reader.next === '{') { label += `{${reader.group('}')}}`; continue; }
        const d = reader.text[reader.at++];
        if (d === sign) { labels.push(label); label = ''; } else label += d;
      }
    }
    row.items.push({ way: CD_ARROW[sign], labels, before: !!row.text.trim() });
    row.text = '';
  }
  if (rows.length > 1 && !rows.at(-1).items.length && !rows.at(-1).text.trim()) rows.pop();
  const isBetween = rows.map((r) => r.items.length > 0 && !r.text.trim() && r.items.every((x) => !x.before));
  if (rows.some((r, i) => !r.items.length && !isBetween[i] && rows.length > 1 && /\\/.test(r.text))) return null;
  const arrows = [];
  let at = 0;
  rows.forEach((r, i) => {
    r.items.forEach(({ way, labels }, k) => {
      if (!way) return;
      const [a, b] = isBetween[i] ? [{ row: at - 1, column: k }, { row: at, column: k }] : [{ row: at, column: k }, { row: at, column: k + 1 }];
      const isBack = way === 'back' || way === 'up';
      arrows.push({ from: isBack ? b : a, to: isBack ? a : b, labels: labels.filter((l) => /[^\s{}]/.test(l)), looks: way === 'equal' ? ['equal'] : [] });
    });
    if (!isBetween[i]) at++;
  });
  return { arrows, isBetween };
}

/** The sign for an arrow that looks so: to the right, left, down, up. */
const ARROW_SIGNS = { '': '→←↓↑', tailed: '↣↢', 'two-headed': '↠↞↡↟', hooked: '↪↩', dashed: '⇢⇠⇣⇡', dotted: '⇢⇠⇣⇡', double: '⇒⇐⇓⇑', 'two-way': '↔↔↕↕', 'maps-to': '↦↤↧↥', 'equal sign': '==' };
const looksOf = (arrow) => LOOKS.filter(([is]) => arrow.looks.some((l) => is.test(l))).map(([, word]) => word).filter((word, _, all) => word !== 'double' || !all.includes('triple'));

/**
 * The arrow that a diagram of one between empty cells is, as authors make them for a line:
 * its `sign` and, for each label, whether it stands `above`; null for others. One
 * whose labels stand elsewhere than above and below is none, as a formula has no place for them.
 */
function loneArrow(cells, text) {
  if (cells.flat().some(Boolean)) return null;
  const [arrow, ...more] = arrowsOf(text, false) || [];
  if (!arrow || more.length || !arrow.to || arrow.to.arrow) return null;
  const [down, right] = [arrow.to.row - arrow.from.row, arrow.to.column - arrow.from.column];
  const sign = (down && right) || (!down && !right) ? '' : ARROW_SIGNS[looksOf(arrow).join()]?.[right ? +(right < 0) : 2 + (down < 0)];
  const { labels, sides } = arrow;
  if (!sign || (labels.length && (!right || sides.length !== labels.length || sides.includes('on') || new Set(sides).size < sides.length))) return null;
  return { sign, above: sides.map((side) => (side === 'left') === right > 0) };
}

/**
 * The diagram in words. `cells`: rows of what is said of each; `text`: the
 * body's source, or `arrows`, those in it; `labels`: lists of what may have been set as the arrows'
 * labels, in that order, the likeliest first; `words(tex)`: what is said of a
 * label when none of them has as many as the source. Null when the source tells no arrows.
 */
/** How far above or below the middle of its cell an arrow is typed to begin or end, by the height of small letters: end anchor={[yshift=-3.2ex]north west}. */
function besideCell(arrow, end) {
  let away = 0;
  for (const l of arrow.looks || []) {
    const [, options, anchor] = (end === 'to' ? /^end anchor\s*=\s*\{?\s*(?:\[([^\]]*)\])?\s*(north|south)?/ : /^start anchor\s*=\s*\{?\s*(?:\[([^\]]*)\])?\s*(north|south)?/).exec(l) || [];
    if (options === undefined && !anchor) continue;
    if (anchor) away += /^n/.test(anchor) ? 1 : -1;
    const [, by, unit] = /yshift\s*=\s*([-+]?[\d.]+)\s*(ex|em|pt|mm|cm)?/.exec(options || '') || [];
    if (by) away += by / { ex: 1, em: 0.45, pt: 4.3, mm: 1.5, cm: 0.15 }[unit || 'pt'];
  }
  return Math.abs(away);
}
/** So far beside dots, or a cell with nothing in it, an arrow ends in the open: it goes on to what is not drawn. */
const IN_THE_OPEN = 1.4;

function describeDiagram({ cells: given, text, isXy, arrows = arrowsOf(text, isXy), labels, words }) {
  if (!arrows?.length) return null;
  // the comma behind the last cell is that of the sentence
  // a ⟹ by itself in a square is the map between two maps
  // ● and its name are one cell, and a comma parts cells
  const all = given.map((r) => r.map((c) => (c ? c.replace(/\s*[.,;]?\s*$/, '').replace(/^([●○◯◦•∘]|bullet|circle), (?=\S)/u, '$1 ').replace(/^(?:implies|double arrow)$/, 'double arrow').replace(/^is implied by$/, 'double left arrow') : c)));
  // \\ behind the last row begins another, with nothing in it
  let rows = all.length;
  while (rows > 1 && all[rows - 1].every((c) => !c) && !arrows.some((a) => [a.from, a.to].some((end) => end.row >= rows - 1))) rows--;
  const cells = all.slice(0, rows);
  const typed = arrows.reduce((n, a) => n + a.labels.length, 0);
  const set = labels.find((l) => l.length === typed);
  let nth = 0;
  const names = arrows.map((a) => a.labels.map((l) => (set ? set[nth++] : words(l)).replace(/^[⌜⌝⌞⌟┌┐└┘]$/, 'corner sign').replace(/^wreath product$/, 'tilde').replace(/^union$/, 'cup').replace(/^intersection$/, 'cap')).filter(Boolean).join(' and '));
  const count = new Map();
  for (const c of cells.flat()) count.set(c, (count.get(c) || 0) + 1);
  const isDrawn = (a) => !a.looks?.includes('phantom') && !a.looks?.some((l) => /^draw *= *none$/.test(l));
  const nameOf = ({ row, column, arrow }) => {
    if (arrow) {
      const name = names[arrows.indexOf(arrow)];
      const isCells = !arrow.from.arrow && !arrow.to.arrow;
      if (!isDrawn(arrow)) return name || `a point between ${nameOf(arrow.from)} and ${nameOf(arrow.to)}`;
      if (name && (!isCells || arrows.every((a, i) => a === arrow || names[i] !== name))) return `the arrow labelled ${name}`;
      if (!isCells) return 'another arrow';
      const alike = arrows.filter((a) => isDrawn(a) && [a.from, a.to].every((end, i) => { const own = [arrow.from, arrow.to][i]; return !end.arrow && end.row === own.row && end.column === own.column; }));
      const nth = alike.length > 1 ? ['the first arrow from', 'the second arrow from', 'the third arrow from'][alike.indexOf(arrow)] : 'the arrow from';
      return !nth ? 'another arrow' : `${nth} ${nameOf(arrow.from)} to ${nameOf(arrow.to)}`;
    }
    const c = cells[row]?.[column];
    // a long formula is said once, in its row
    if (c && c.split(' ').length > (arrows.length > MANY ? LONGEST_OF_MANY : LONGEST_NAME)) return `${cells.length === 1 ? '' : `row ${row + 1} `}column ${column + 1}`;
    // D: in its row is D where an arrow goes from it
    const own = c?.replace(/:$/, '');
    if (c && count.get(c) === 1) return own;
    // of the place only what parts it from its like
    const where = cells.length === 1 ? `column ${column + 1}` : !c || own.split(' ').length > LONGEST_AGAIN ? `row ${row + 1} column ${column + 1}`
      : cells[row].filter((x) => x === c).length === 1 ? `row ${row + 1}` : cells.filter((x) => x[column] === c).length === 1 ? `column ${column + 1}` : `row ${row + 1} column ${column + 1}`;
    return c && own.split(' ').length <= LONGEST_AGAIN ? `${own} in ${where}` : where;
  };
  // the same arrow typed twice in a cell is drawn over itself
  const drawn = new Set();
  const isAgain = (arrow, i) => { if (arrow.from.arrow || arrow.to.arrow || (arrow.isStraight === false && !arrow.looks?.includes('phantom')) || (arrow.looks || []).some((l) => /shift|bend|curve|^out *=/.test(l))) return false; const key = JSON.stringify([arrow.from, arrow.to, (arrow.looks || []).filter((l) => l !== 'swap'), names[i] ? arrow.sides : '', names[i]]); return drawn.has(key) || !drawn.add(key); };
  // and once more for its label alone, \arrow[swap]{d} \arrow{d}[swap]{f}
  const isBent = (a) => a.isStraight === false || (a.looks || []).some((l) => /shift|bend|curve|^out *=|^in *=/.test(l));
  const isBare = (arrow, i) => !names[i] && !arrow.from.arrow && !arrow.to.arrow && !isBent(arrow) && !isLoop(arrow) && arrows.some((a, k) => k !== i && names[k] && !a.from.arrow && !a.to.arrow && !isBent(a)
    && ['from', 'to'].every((end) => a[end].row === arrow[end].row && a[end].column === arrow[end].column) && looksOf(a).join() === looksOf(arrow).join());
  /** The cells a straight line without heads runs through: a place on it, and none beside it. */
  const throughOf = (arrow) => {
    if (arrow.from.arrow || arrow.to.arrow || isBent(arrow) || !looksOf(arrow).includes('line')) return '';
    const [down, right] = [arrow.to.row - arrow.from.row, arrow.to.column - arrow.from.column];
    const n = Math.max(Math.abs(down), Math.abs(right));
    if (n < 2 || (down && right && Math.abs(down) !== Math.abs(right))) return '';
    const between = Array.from({ length: n - 1 }, (_, i) => ({ row: arrow.from.row + (i + 1) * Math.sign(down), column: arrow.from.column + (i + 1) * Math.sign(right) })).filter(({ row, column }) => cells[row]?.[column]);
    return between.length ? ` through ${between.map(nameOf).join(', ')}` : '';
  };
  // one that ends beside the dots of a row it does not lead to
  const open = [];
  const isOpen = (arrow) => ['from', 'to'].some((end) => !arrow[end].arrow && /^(?:dot dot dot|(?:vertical|diagonal|rising diagonal) dots)?$/.test(cells[arrow[end].row]?.[arrow[end].column] || '') && besideCell(arrow, end) > IN_THE_OPEN);
  // 0 → A → B → C → 0, and the same plain arrow from every cell to the one below: once for all
  const ofAll = new Map();
  const kindOf = (looks) => {
    let kind = [...looks, 'arrow'].join(' ');
    if (looks.includes('line')) kind = [...looks.filter((l) => l !== 'line'), 'line'].join(' ');
    if (looks.includes('equal sign')) kind = 'equal sign';
    // both heads stand at its end
    return kind === 'two-headed arrow' ? 'arrow with a double head' : kind;
  };
  const isPlain = (a, i) => isDrawn(a) && !names[i] && !a.sign && !a.from.arrow && !a.to.arrow && !isBent(a) && !isLoop(a) && !throughOf(a) && !looksOf(a).includes('phantom') && arrows.filter((b) => [[b.from, b.to], [b.to, b.from]].some(([one, other]) => !one.arrow && !other.arrow && one.row === a.from.row && one.column === a.from.column && other.row === a.to.row && other.column === a.to.column)).length === 1;
  const plain = Map.groupBy(arrows.filter((a, i) => isPlain(a, i) && Math.abs(a.to.row - a.from.row) + Math.abs(a.to.column - a.from.column) === 1), (a) => JSON.stringify([kindOf(looksOf(a)), a.to.row - a.from.row, a.to.column - a.from.column]));
  for (const [key, all] of plain) {
    const [kind, down, right] = JSON.parse(key);
    const at = (what, n) => Array.from({ length: what === 'row' ? Math.max(...cells.map((x) => x.length)) : cells.length }, (_, k) => (what === 'row' ? cells[n]?.[k] : cells[k]?.[n]) || '');
    const tell = (list, words) => { if (list.length >= LEAST_FOR_ALL && list.every((a) => !ofAll.has(a))) list.forEach((a, k) => ofAll.set(a, k ? '' : `${kind} ${words}`)); };
    for (const [what, other, isAlong] of [['row', 'column', right], ['column', 'row', down]]) for (const [n, list] of Map.groupBy(all, (a) => a.from[what])) {
      const filled = at(what, n).flatMap((c, k) => (c ? [k] : []));
      const from = new Set(list.map((a) => a.from[other]));
      if (isAlong) { if (filled.every((k, i) => !i || k === filled[i - 1] + 1) && from.size === list.length && list.length === filled.length - 1 && list.every((a) => filled.includes(a.from[other]) && filled.includes(a.to[other]))) tell(list, what === 'row' ? `from each cell of row ${n + 1} ${isAlong > 0 ? 'to the next' : 'to the one before'}` : `from each cell of column ${n + 1} ${isAlong > 0 ? 'to the one below' : 'to the one above'}`); }
      else if (what === 'row' && from.size === list.length && list.length === filled.length && filled.every((k) => from.has(k) && cells[n + down]?.[k])) tell(list, `from each cell of row ${n + 1} ${down > 0 ? 'to the one below' : 'to the one above'}`);
    }
  }
  const said = arrows.map((arrow, i) => {
    if (ofAll.has(arrow)) return ofAll.get(arrow);
    if (isDrawn(arrow) && looksOf(arrow).includes('line') && isOpen(arrow)) { open.push(arrow); return ''; }
    if (isAgain(arrow, i) || isBare(arrow, i)) return '';
    const looks = looksOf(arrow);
    const name = names[i];
    // the dots beside a real arrow, of which more stand to the next: they are the label of a line that is not drawn, pushed to one side
    const [down, right] = arrow.from.arrow || arrow.to.arrow ? [0, 0] : [arrow.to.row - arrow.from.row, arrow.to.column - arrow.from.column];
    const isSame = (a) => a !== arrow && !a.from.arrow && !a.to.arrow && [[a.from, a.to], [a.to, a.from]].some(([one, other]) => one.row === arrow.from.row && one.column === arrow.from.column && other.row === arrow.to.row && other.column === arrow.to.column);
    if (looks.includes('phantom') && /^(dot ){2}dot$/.test(name) && !down !== !right && arrows.some(isSame)) {
      const toLeft = arrow.looks.some((l) => /^shift right/.test(l)) || (arrow.sides[0] === 'right' && !arrow.looks.some((l) => /^shift left/.test(l)));
      const [line, step] = right ? [arrow.from.row, right > 0 === toLeft ? 1 : -1] : [arrow.from.column, down > 0 === toLeft ? -1 : 1];
      const [one, other] = [line, line + step].sort((a, b) => a - b);
      const [what, count] = right ? ['row', cells.length] : ['column', Math.max(...cells.map((r) => r.length))];
      if (one >= 0 && other < count) return `${name} between ${what} ${one + 1} and ${what} ${other + 1}`;
    }
    if (arrow.sign) return `${[arrow.sign, name].filter(Boolean).join(' ')} between ${nameOf(arrow.from)} and ${nameOf(arrow.to)}`;
    if (looks.includes('phantom')) return name && `${name} between ${nameOf(arrow.from)} and ${nameOf(arrow.to)}`;
    return `${kindOf(looks)} from ${nameOf(arrow.from)} to ${isLoop(arrow) ? 'itself' : nameOf(arrow.to)}${throughOf(arrow)}${name ? `, labelled ${/^1 minus 1$/.test(name) ? 'one-to-one' : name}` : ''}`;
  });
  // an arrow between two others behind these
  const order = [];
  const visit = (arrow) => {
    if (order.includes(arrow)) return;
    order.push(arrow);
    for (const next of waiting.get(arrow) || []) if ([next.from, next.to].every((end) => !end.arrow || order.includes(end.arrow))) visit(next);
  };
  const waiting = new Map();
  for (const arrow of arrows) for (const { arrow: end } of [arrow.from, arrow.to]) if (end) waiting.set(end, [...(waiting.get(end) || []), arrow]);
  for (const arrow of arrows) if (!arrow.from.arrow && !arrow.to.arrow) visit(arrow);
  const told = [...order, ...arrows.filter((a) => !order.includes(a))].map((a) => said[arrows.indexOf(a)]).filter(Boolean);
  if (open.length) told.push('other lines are not told');
  if (arrows.isCut) told.push('other arrows are not told');
  // frames and words that Xy-pic puts beside its cells
  if (isXy && /\\(?:save|drop|POS|connect)(?![A-Za-z])/.test(text)) told.push('other parts are not told');
  const ofRow = (row, i) => {
    // what is empty behind the last cell of a row is nothing to look for, unless an arrow goes there
    let end = row.length;
    while (end > 1 && !row[end - 1] && !arrows.some((a) => [a.from, a.to].some((x) => !x.arrow && x.row === i && x.column === end - 1))) end--;
    const list = [];
    for (const words of row.slice(0, end).map((c) => c || 'empty')) { if (list.at(-1)?.words === words) list.at(-1).count++; else list.push({ words, count: 1 }); }
    return list.flatMap(({ words, count }) => (count > 2 && IN_A_RUN.test(words) ? `${words} (${count} times)` : Array(count).fill(words)));
  };
  return `a diagram of ${cells.length} ${cells.length === 1 ? 'row' : 'rows'}; ${cells.map((r, i) => `row ${i + 1}: ${ofRow(r, i).join(', ').replace(/:, (?=empty)/g, ', ').replace(/:, /g, ': ')}`).join('; ')}; ${told.join('; ')}; end diagram`;
}

module.exports = { loneArrow, describeDiagram, arrowsOf, arrowsOfCd };
