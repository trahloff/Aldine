/**
 * The accessible web page: one HTML file, written from the same elements as
 * the tagged PDF. Everything in it comes from an untrusted document: words
 * are escaped, links lead only to http, https and mail addresses, pictures
 * are data the page cannot run, and the page's own policy forbids scripts
 * and everything that is not in the file.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { baseName } = require('./fonts.js');
const { escape } = require('./mathml.js');
const { pageMath } = require('./pagemath.js');
const { mathFont } = require('./mathfont.js');
const { pictures: drawPictures } = require('./pictures.js');
const { byScript } = require('./passages.js');
const { Targets } = require('./targets.js');
const { letters } = require('./source.js');
const { isText, isInline: standsInLine, piecesOf, textPieces, firstText, textOf, each, find } = require('./elements.js');
const { maxOf, minOf } = require('./lists.js');
const { wordOf } = require('./speech.js');
const { PAGE, inTongue, pageWords } = require('./tongue.js');

const MAX_BYTES = 80 * 1024 * 1024;
/** What is wider than this many letters' height may not fit a phone: it scrolls by itself, and the keyboard reaches it. */
const NARROW = 12;
const CODE_COLUMNS = 20;
/** The contents list leaves out the deepest headings until it has no more entries than this. */
const MAX_CONTENTS = 40;
const MAX_BACK = 30;
/** A paragraph of more characters than this is no line by itself. */
const LONG = 120;

const SIGN = /^[^\p{L}\p{N}\s]$/u;
/** Bullets and what stands for them: the same one before each entry says no more than that there is an entry. */
const ORNAMENT = /^[•◦∘○●·⋅∙⋄–—−‐∗*⋆★☆■□▪▫▸▹►▻▶▷‣◆◇♦♢❖△▲✦✱➢➤➔➜☞-]$/u;
/** As marks of entries, for the ear; the others by their names in formulas. */
const MARKS = { '-': 'dash', '–': 'dash', '—': 'dash', '!': 'exclamation mark', '×': 'cross', '◦': 'circle', '∘': 'circle', '∗': 'asterisk', '*': 'asterisk' };
const RIGHT_TO_LEFT = /^(ar|fa|he|ur|und-Arab)\b/;
const languageAttribute = (tag) => ` lang="${escape(tag)}"${RIGHT_TO_LEFT.test(tag) ? ' dir="rtl"' : ''}`;
/** Elements that have an attribute of their own when they are in one language. */
const LANGUAGE_BLOCK = /^(P|H\d|Caption|LI|TD|TH)$/;
/** What has no place in a page: control characters, and those that turn the direction of the words after them. */
const FORBIDDEN = /[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ufffe\uffff\u202a-\u202e\u2066-\u2069]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const clean = (s) => s.replace(FORBIDDEN, '').replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC'));
const text = (s) => escape(clean(s));

const BOLD = /bold|black|heavy|demi|-medi|cmbx|cmb\d|cmssbx|sfbx|sfsx|-bd|[a-z]bx\d|-b$|Lin(?:Libertine|Biolinum)M?T[BZ]/i;
const ITALIC = /ital|obli|slant|cmti|cmsl|cmbxti|cmmi|cmitt|sfti|sfsl|sfbi|-it$|-sl$|Lin(?:Libertine|Biolinum)M?T[BZ]?[IO]/i;
const MONO = /mono|typewriter|courier|consol|cmtt|cmsltt|cmitt|sftt|nimbusmon|txtt|inconsolata|zi4|menlo/i;

const isInline = (x) => standsInLine(x) || x.role === 'Reference';
const median = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1];

/** A part of a formula without the numbers at its end, null when nothing else is in it, and those numbers. */
function endApart(x) {
  if (x?.number) return [null, [x.text.trim()]];
  if (x?.type !== 'mrow') return [x, []];
  const at = x.kids.findLastIndex((k) => !k.number) + 1;
  return [at === x.kids.length ? x : at === 1 ? x.kids[0] : { ...x, kids: x.kids.slice(0, at) }, x.kids.slice(at).map((k) => k.text.trim())];
}
/** A display without its number, which stands beside it, and the number. The lines of multline have one, in the last of them; where lines have their own, those stay. */
function numberApart(x) {
  const [rest, numbers] = endApart(x);
  if (numbers.length || rest?.type !== 'mtable') return [rest || { type: 'mrow', kids: [] }, numbers.join(' ')];
  const ends = rest.rows.map((row) => endApart(row.at(-1)));
  if (ends.filter(([, n]) => n.length).length !== 1 || !ends.at(-1)[1].length) return [x, ''];
  const [cell, last] = ends.at(-1);
  return [{ ...rest, rows: [...rest.rows.slice(0, -1), [...rest.rows.at(-1).slice(0, -1), cell]] }, last.join(' ')];
}

class Page {
  /** `made`: what tag() returns for it; `pictures`: figure -> picture. */
  constructor({ doc, title, language, source, pdf, pages }, pictures) {
    Object.assign(this, { doc, title, language, pictures });
    this.says = pageWords(language);
    this.isTold = this.says !== PAGE;
    this.english = this.isTold || language.startsWith('en') ? '' : ' lang="en"';
    this.targets = new Targets(pdf, pages, doc);
    this.styles = new Map();
    this.ids = new Map();
    this.counts = {};
    this.references = { linked: 0, lost: 0 };
    this.drawn = { svg: 0, png: 0, jpeg: 0, missing: 0 };
    /** Notes with a mark in the text, in the order of the marks. */
    this.notes = [];
    this.marked = new Set();
    /** Element -> ids of the links to it. */
    this.cited = new Map();
    /** Notes to be put behind the block they were made in. */
    /** Affiliations whose marks are not all written yet. */
    this.later = [];
    this.waiting = [];
    this.raised = new Map();
    /** Block -> its language, and character -> the language of the words it is in: '=' for that of its block. */
    this.blockLanguages = new Map();
    this.spoken = new Map();
    this.readLanguages(doc, '', '');
    each(doc, (x) => { if (x.role === 'Reference') for (const note of x.notes || [x.note]) { this.marked.add(note); if (note.role !== 'Note') this.idOf(note, 'note'); } });
    this.resolveLinks();
    /** Levels the headings go down by, for the title to be the only one of the first: the parts of a book are as high as it. */
    /** What names the page: the title, or in a paper without one the only heading of the first level, where nothing else stands above it. */
    const tops = doc.filter((x) => x.role === 'H1' && textOf(x));
    this.top = title.element || (tops.length === 1 && doc.find((x) => /^H\d$/.test(x.role) && textOf(x)) === tops[0] ? tops[0] : null);
    this.deeper = !this.top || find(doc, (x) => x.role === 'H1' && x !== this.top && textOf(x)) ? 1 : 0;
  }

  /** `around`: the language of the elements around `list`; `block`: that of the nearest block with an attribute of its own. */
  readLanguages(list, around, block) {
    for (const x of list) {
      if (x.pieces) { if (around) for (const p of x.pieces) this.spoken.set(p, around === block ? '=' : around); continue; }
      if (x.role === 'Formula') continue;
      const language = x.language || around;
      const own = language && language !== block && LANGUAGE_BLOCK.test(x.role) && x.kids.length;
      if (own) this.blockLanguages.set(x, language);
      this.readLanguages(x.kids, language, own ? language : block);
    }
  }

  newId(kind) { this.counts[kind] = (this.counts[kind] || 0) + 1; return `${kind}${this.counts[kind]}`; }
  /** The id of an element something in the page leads to. */
  idOf(x, kind = 'x') {
    if (!this.ids.has(x)) this.ids.set(x, this.newId(kind));
    return this.ids.get(x);
  }
  idAttribute(x) { return this.ids.has(x) ? ` id="${this.ids.get(x)}"` : ''; }
  languageAttribute(x) { return this.blockLanguages.has(x) ? languageAttribute(this.blockLanguages.get(x)) : ''; }
  /** For words of this page itself in a block. */
  ownIn(x) { return this.blockLanguages.has(x) ? this.isTold ? languageAttribute(this.language) : ' lang="en"' : this.english; }
  /** For the words of formulas and drawings, where they are not in the language around them. */
  wordsAttribute(x) { return x.language && x.language.slice(0, 2) !== this.language.slice(0, 2) ? languageAttribute(x.language) : ''; }

  resolveLinks() {
    // the address a note begins with takes its number into the link
    const inMark = new Set();
    // a citation in the table of contents is not shown on the page (TOC renders to nothing there),
    // so it is no place a reference can send the reader back to — it gets no back-link.
    const inContents = new Set();
    each(this.doc, (x) => { if (x.role === 'TOC' && !x.isSlide) each(x.kids, (y) => inContents.add(y)); });
    each(this.doc, (x) => {
      if (x.role === 'Note') for (const k of x.kids) if (k.role === 'Lbl') each(k.kids, (y) => inMark.add(y));
      if (x.role !== 'Link' || inMark.has(x)) return;
      x.to = this.targets.of(x.links[0].annotation);
      if (!x.to) { this.references.lost++; return; }
      this.references.linked++;
      const { element: to, cites } = x.to;
      if (!to) return;
      this.idOf(to, cites ? 'ref' : 'to');
      if (!cites || inContents.has(x)) return;
      if (!this.cited.has(to)) this.cited.set(to, []);
      x.id = this.newId('cite');
      this.cited.get(to).push(x.id);
    });
  }

  // ---- words

  /** What a character looks like: '' or letters of b, i, t. */
  styleOf(p) {
    const font = p.pdfFont?.dict;
    if (!font) return '';
    if (!this.styles.has(font)) {
      const known = baseName(font);
      this.styles.set(font, `${BOLD.test(known) ? 'b' : ''}${ITALIC.test(known) ? 'i' : ''}${MONO.test(known) ? 't' : ''}`);
    }
    return this.styles.get(font);
  }

  /** Finds the small characters over and under the line of a block: piece -> sup or sub. */
  findRaised(x) {
    const list = textPieces(x).filter((p) => p.y !== undefined && p.text.trim());
    if (!list.length) return;
    const size = median(list.map((p) => p.size));
    const normal = (p) => p.size > 0.88 * size;
    const beside = (p, q) => q && normal(q) && p.stream === q.stream && Math.abs(p.y - q.y) < 0.8 * size;
    let last = null;
    list.forEach((p, i) => {
      if (normal(p)) { last = p; return; }
      let next = i + 1;
      while (list[next] && !normal(list[next])) next++;
      const line = beside(p, last) ? last : beside(p, list[next]) ? list[next] : null;
      if (!line) return;
      if (p.y - line.y > 0.15 * size) this.raised.set(p, 'sup');
      else if (line.y - p.y > 0.08 * size) this.raised.set(p, 'sub');
    });
  }

  /** Characters as HTML; `state.begun`: whether something stands before them in their block. */
  words(pieces, state) {
    const runs = [];
    for (const p of pieces) {
      if (!isText(p)) continue;
      const words = p.soft ? '' : clean(p.text);
      const space = p.space && state.begun;
      if (space) state.space = true;
      if (!words) continue;
      const look = this.styleOf(p);
      const style = [
        state.plain ? look.replace('b', '') : look,
        this.raised.get(p) || '',
        this.spoken.get(p) || '',
      ].join('|');
      const last = runs[runs.length - 1];
      // French sets these signs apart, and none of them may begin a line
      const joined = !state.code && (/^[:;!?»]/.test(words) || state.opened);
      const blank = state.space ? (joined ? '\u00a0' : ' ') : '';
      state.space = false;
      state.begun = true;
      state.opened = words.endsWith('«');
      if (last && last.style === style) last.words += blank + words;
      else runs.push({ style, blank, words });
    }
    return runs.map(({ style, blank, words }) => {
      const [look, raised, language] = style.split('|');
      let html = language === '=' ? escape(words) : language ? this.inLanguage(escape(words), language) : this.byWords(words);
      if (look.includes('t') && !state.code) html = `<code>${html}</code>`;
      if (look.includes('i')) html = `<i>${html}</i>`;
      if (look.includes('b')) html = `<strong>${html}</strong>`;
      if (raised) html = `<${raised}>${html}</${raised}>`;
      return blank + html;
    }).join('');
  }

  inLanguage(html, tag) { return `<span${languageAttribute(tag)}>${html}</span>`; }

  /** Words in other scripts marked with their language. */
  byWords(words) {
    if (/^[\p{Script=Latin}\p{Script=Common}]*$/u.test(words)) return escape(words);
    const parts = [];
    const list = words.split(/(?<= )/).map((word) => ({ word, tag: byScript(word, this.language) }));
    // a number or a sign belongs to the words on both sides, or on its only one
    const near = (i, step) => { while (list[i] && list[i].tag === undefined) i += step; return list[i]?.tag; };
    for (const [i, { word, tag: own }] of list.entries()) {
      const [before, after] = own === undefined ? [near(i, -1), near(i, 1)] : [];
      const tag = own ?? (before === undefined || after === undefined || before === after ? before ?? after : null) ?? null;
      const last = parts[parts.length - 1];
      if (last && last.tag === tag) last.words += word;
      else parts.push({ tag, words: word });
    }
    return parts.map(({ tag, words: w }) => {
      if (!tag) return escape(w);
      if (parts.length === 1) return this.inLanguage(escape(w), tag);
      // quotes and stops around it are the sentence's, but for those only Arabic has
      const [, before, inner, after] = /^([^\p{L}\p{M}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}\u060c\u061b\u061f\u06d4]*)$/su.exec(w);
      return escape(before) + this.inLanguage(escape(inner), tag) + escape(after);
    }).join('');
  }

  /** The blank before an element in a line. */
  blank(x, state) {
    const first = firstText(x);
    const out = state.begun && (state.space || first?.space) ? ' ' : '';
    state.space = false;
    state.begun = true;
    return out;
  }

  /** Parts of a line. */
  inline(kids, state) {
    let html = '';
    kids.forEach((x, i) => {
      if (x.pieces) { html += this.words(x.pieces, state); return; }
      if (i && state.begun && (x.block || kids[i - 1].block) && !isInline(x)) state.space = true;
      switch (x.role) {
        case 'Formula': html += this.blank(x, state) + this.formula(x); break;
        case 'Figure': html += this.blank(x, state) + this.figure(x, true); break;
        case 'Note': this.note(x); break;
        case 'Reference': html += this.reference(x, state); break;
        case 'Link': html += this.link(x, state); break;
        case 'Code': html += this.blank(x, state) + `<code>${this.inline(x.kids, { ...state, begun: false, code: true })}</code>`; break;
        case 'Span':
          // the page shows it bold
          if (x.isStruck && !x.alt) html += `${this.blank(x, state)}<del>${this.inline(x.kids, { ...state, begun: false })}</del>`;
          // the sign a note begins with
          else if (x.isShown) html += `${this.blank(x, state)}<span role="img" aria-label="${text(x.alt)}"${this.wordsAttribute(x)}>${this.inline(x.kids, { ...state, begun: false })}</span>`;
          else if (x.alt && !x.isNumberInLook) { html += `${state.begun || x.isOfMark ? ' ' : ''}<span class="desc"${this.wordsAttribute(x)}>${text(x.alt)}</span>`; state.begun = true; state.space = false; } else html += x.alt ? this.looked(x, state) : this.inline(x.kids, state);
          break;
        default: html += this.inline(x.kids, state);
      }
    });
    return html;
  }

  /** "bold 0.21" where the author says what bold means: the word is for the ear where the page shows it, and for the eye too where it is a colour. */
  looked(x, state) {
    const blank = this.blank(x, state);
    const inner = this.inline(x.kids, { ...state, begun: false, space: false });
    const shown = x.isStruck ? `<del>${inner}</del>` : x.isUnderlined ? `<u>${inner}</u>` : inner;
    const [alt, own] = [x.alt, x.kids.length === 1 && x.kids[0].role === 'Formula' ? x.kids[0].alt : textOf(x)].map((s) => clean(s).replace(/\s+/g, ' ').trim());
    const isShown = x.isSeen || x.isStruck;
    // out of the line, a blank at the edge is lost
    const say = (words) => `<span class="${isShown ? 'words' : 'desc'}"${this.wordsAttribute(x)}>${text(isShown ? words.replace(/^ | $/g, '\u00a0') : words)}</span>`;
    if (!own || !inner) return blank + shown;
    if (alt === own) return blank + shown;
    if (alt.endsWith(own)) return `${blank}${say(alt.slice(0, -own.length))}${shown}`;
    if (alt.startsWith(own)) return `${blank}${shown}${say(alt.slice(own.length))}`;
    const at = alt.indexOf(own);
    if (at > 0) return `${blank}${say(alt.slice(0, at))}${shown}${say(alt.slice(at + own.length))}`;
    return `${blank}<span class="words"${this.wordsAttribute(x)}>${text(alt)}</span><span aria-hidden="true">${shown}</span>`;
  }

  /** The words for something that holds formulas only, which give it no name; '' for anything else. */
  nameOf(x, html) {
    if (html.replace(/<math[^]*?<\/math>/g, '').replace(/<(?!img)[^>]*>/g, '').trim() || !html.includes('<math')) return '';
    const names = [];
    each([x], (y) => { if (y.role === 'Formula') names.push(y.alt); });
    return text(names.join(' '));
  }

  /** For the name nameOf() gives. */
  namesAttribute(x) { const other = find([x], (y) => y.role === 'Formula' && this.wordsAttribute(y)); return other ? this.wordsAttribute(other) : ''; }

  link(x, state) {
    // a note's mark has its own link, with the way back
    if (!x.to || state.linked || find(x.kids, (y) => y.role === 'Reference')) return this.inline(x.kids, state);
    const blank = this.blank(x, state);
    const inner = this.inline(x.kids, Object.assign(Object.create(state), { begun: false, linked: true, space: false }));
    if (!inner) return blank;
    const { address, element: to } = x.to;
    const words = this.nameOf(x, inner);
    const name = words && `${this.namesAttribute(x)} aria-label="${words}"`;
    if (address) return `${blank}<a href="${escape(address)}" rel="noopener noreferrer"${name}>${inner}</a>`;
    return `${blank}<a href="#${this.idOf(to)}"${x.id ? ` id="${x.id}"` : ''}${name}>${inner}</a>`;
  }

  reference(x, state) {
    // 1,2 with a link for each
    if (x.parts && !state.linked) return x.parts.map((part) => (part.role === 'Reference' ? this.reference(part, state) : this.inline([part], { begun: false, linked: true }))).join('');
    const blank = this.blank(x, state);
    const inner = this.inline(x.kids, { begun: false, linked: true });
    if (state.linked) return blank + inner;
    const id = this.idOf(x, 'mark');
    // an item of the list behind a table and an affiliation stand where they are
    if (x.note.role === 'Note') this.note(x.note);
    const mark = /^<sup>/.test(inner) ? inner : `<sup>${inner}</sup>`;
    return `${blank}<a href="#${this.idOf(x.note, 'note')}" id="${id}" role="doc-noteref"${this.isTold && this.blockLanguages.size ? languageAttribute(this.language) : this.english} aria-label="${text(x.alt || `${x.note.role === 'P' ? this.says.mark : this.says.note} ${textOf(x)}`)}">${mark}</a>`;
  }

  note(x) {
    if (!this.marked.has(x)) { this.waiting.push(x); return; }
    if (!this.notes.includes(x)) this.notes.push(x);
  }

  // ---- formulas

  /** How wide some pieces are, in heights of their letters. */
  breadth(pieces) {
    const list = pieces.filter((p) => isText(p) && p.x !== undefined);
    if (!list.length) return 0;
    const size = median(list.map((p) => p.size));
    let [from, to] = [Infinity, -Infinity];
    for (const p of list) { from = Math.min(from, p.x); to = Math.max(to, p.x2 ?? p.x); }
    // over the end of a line or into the next column: at least one line of it
    return (to - from) / size;
  }

  /** A formula and the drawings in it, which its words only name. */
  formula(x) {
    const seen = ((x.tree && x.drawings) || []).filter((y) => this.pictures.has(y));
    const images = seen.map((y) => this.figure({ ...y, alt: '' }, !x.display, this.pictures.get(y))).join('');
    return this.formulaAlone(x) + (images && x.display ? `<span class="eq"${seen.length > 1 ? ` role="group" tabindex="0"${this.english} aria-label="${this.says.formula}"` : ''}>${images}</span>` : images);
  }
  formulaAlone(x) {
    const spoken = text(x.alt);
    if (!x.tree && this.pictures.has(x)) return `<span class="eq"${this.idAttribute(x)}>${this.figure(x, false)}</span>`;
    if (!x.tree) return `<span role="math"${this.idAttribute(x)}${this.wordsAttribute(x)} aria-label="${spoken}">${this.inline(x.kids, { begun: false })}</span>`;
    const show = (tree) => clean(pageMath(tree, x.display, `${this.wordsAttribute(x)} alttext="${spoken}"`));
    // how wide a drawing in it is its letters do not say, nor the words that stand for a sign
    const isWide = (pieces, beside = 0) => !!x.drawings?.length || this.breadth(pieces) + 0.45 * wordsFor(x.tree) + beside > NARROW;
    if (!x.display) return isWide(piecesOf(x)) ? `<span class="wide" role="group" tabindex="0"${this.english} aria-label="${this.says.formula}">${show(x.tree)}</span>` : show(x.tree);
    const [tree, number] = numberApart(x.tree);
    const math = show(tree).replace(/^(<math[^>]*>(?:<mrow>)?<mtable)(?=[ >])/, `$1 class="lines${hasSignColumn(tree) ? ' signs' : ''}"`);
    const wide = isWide(number ? this.withoutNumber(piecesOf(x), number) : piecesOf(x), number ? 2 : 0) ? ` role="group" tabindex="0"${this.english} aria-label="${this.says.formula}${number ? ` ${number}` : ''}"` : '';
    return `<span class="eq"${this.idAttribute(x)}${wide}>${math}${number ? `<span class="no">${number}</span>` : ''}</span>`;
  }

  /** The pieces of a formula without those that spell its number. */
  withoutNumber(pieces, number) {
    const sign = number.replace(/\s/g, '');
    const list = pieces.filter(isText);
    for (let i = list.length - 1; i >= 0; i--) {
      let [n, spelled] = [i, ''];
      while (n < list.length && spelled.length < sign.length) spelled += list[n++].text.trim();
      if (spelled === sign) return list.filter((p, k) => k < i || k >= n);
    }
    return list;
  }

  // ---- pictures

  figure(x, inText, picture = this.pictures.get(x)) {
    const alt = text(x.alt || '');
    const id = x.role === 'Figure' ? this.idAttribute(x) : '';
    if (!picture) { this.drawn.missing++; return `<span class="desc"${id}${this.wordsAttribute(x)}>${alt}</span>`; }
    this.drawn[{ 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpeg' }[picture.type]]++;
    const data = typeof picture.data === 'string'
      ? `data:image/svg+xml,${picture.data.replace(/[%#<>"&]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`
      : `data:${picture.type};base64,${picture.data.toString('base64')}`;
    return `<img${id}${inText ? ' class="in"' : ''} src="${data}" width="${Math.ceil(picture.width)}" height="${Math.ceil(picture.height)}" alt="${alt}"${this.wordsAttribute(x)}>`;
  }

  /** The author's description for everybody, behind a line that opens it. */
  descriptions(figures) {
    return figures.filter((x) => x.described || x.float?.descriptions.some(({ words }) => x.alt === words))
      .map((x) => `<details class="desc"><summary${this.english}>${this.says.description}</summary><p>${text(x.alt)}</p></details>`).join('');
  }

  // ---- blocks

  /** Blocks one after the other; what stands in a line by itself becomes a paragraph. */
  blocks(kids) {
    const out = [];
    const waiting = this.waiting;
    this.waiting = [];
    const flush = () => { const list = this.waiting; this.waiting = []; for (const n of list) out.push(this.aside(n)); };
    for (let i = 0; i < kids.length; i++) {
      const x = kids[i];
      const run = (is) => { let j = i; while (kids[j + 1] && is(kids[j + 1])) j++; const list = kids.slice(i, j + 1); i = j; return list; };
      if (x.pieces || (isInline(x) && x.role !== 'Note')) out.push(this.paragraph({ kids: run((y) => isInline(y) && y.role !== 'Note') }));
      else if (isCode(x)) out.push(this.code(run(isCode)));
      else if (x.role === 'Figure') {
        const figures = run((y) => y.role === 'Figure' && y.block);
        out.push(`<div class="pics">${figures.map((y) => this.figure(y, false)).join('')}</div>${this.descriptions(figures)}`);
      } else out.push(this.block(x));
      flush();
    }
    this.waiting = waiting;
    return out.filter(Boolean).join('\n');
  }

  block(x) {
    switch (x.role) {
      case 'P': return this.paragraph(x);
      case 'Caption': return `<p class="caption"${this.idAttribute(x)}${this.languageAttribute(x)}>${this.line(x)}</p>`;
      case 'L': return this.list(x);
      case 'Table': return this.table(x);
      case 'Sect': return x.float ? this.float(x) : this.blocks(x.kids);
      case 'Note': this.note(x); return '';
      // that of slides is a slide like others, and the only place that names the sections
      case 'TOC': return x.isSlide ? `<ul>\n${x.kids.map((entry) => `<li>${this.line({ ...entry, kids: entry.kids.flatMap((k) => k.kids || [k]) })}</li>`).join('\n')}\n</ul>` : '';
      case 'BlockQuote': return `<blockquote>\n${this.blocks(x.kids)}\n</blockquote>`;
      case 'Span': return x.alt && !x.isNumberInLook ? `<p class="desc"${this.wordsAttribute(x)}>${text(x.alt)}</p>` : x.alt ? `<p>${this.looked(x, { begun: false })}</p>` : this.blocks(x.kids);
      default: return /^H\d$/.test(x.role) ? this.heading(x) : this.blocks(x.kids);
    }
  }

  /** The words of a block as one line. */
  line(x, more = {}) {
    this.findRaised(x);
    const list = textPieces(x);
    // a whole paragraph in bold stresses nothing
    const plain = list.length > LONG && list.filter((p) => this.styleOf(p).includes('b')).length > 0.7 * list.length;
    return together(this.inline(x.kids, { begun: false, space: false, plain, ...more }));
  }

  paragraph(x) {
    if (x.kids.every((k) => isInline(k))) {
      const inner = this.line(x);
      return inner.trim() ? `<p${this.idAttribute(x)}${this.languageAttribute(x)}>${inner}${this.backLinks(x)}</p>` : '';
    }
    return `<div${this.idAttribute(x)}${this.languageAttribute(x)}>${this.blocks(x.kids)}</div>`;
  }

  heading(x) {
    const level = Number(x.role[1]) + (x === this.top ? 0 : this.deeper);
    const tag = `h${Math.min(6, level)}`;
    return `<${tag} id="${this.idOf(x, 'part')}"${level > 6 ? ` aria-level="${level}"` : ''}${this.languageAttribute(x)}>${this.line(x, { plain: true })}</${tag}>`;
  }

  code(list) {
    const pieces = list.flatMap(textPieces);
    const wide = pieces.filter((p) => p.x2 > p.x && p.text.length === 1).map((p) => p.x2 - p.x);
    const width = median(wide.length ? wide : [5]);
    // a listing that goes on in the next column or page has a new left edge there
    const edges = new Map();
    let part = [];
    for (const [i, p] of pieces.entries()) {
      const above = pieces[i - 1];
      if (above && (p.stream !== above.stream || p.y > above.y + 2 * p.size)) part = [];
      part.push(p);
      edges.set(p, part);
    }
    const lefts = new Map([...new Set(edges.values())].map((ps) => [ps, minOf(ps.map((p) => p.x ?? Infinity))]));
    const lines = [];
    /** Line -> the ids of what begins there. */
    const ids = new Map();
    // what a voice says of the level of a line, "indent 2, ", which the page shows by its blanks
    const levels = new Map();
    each(list, (x) => { if (x.indents && x.alt?.endsWith(x.indents.word)) levels.set(textPieces(x)[0], `<span class="words"${this.wordsAttribute(x)}>${escape(x.alt.slice(0, -x.indents.word.length))}</span>`); });
    /** Line -> the level told in it, and before which letter. */
    const told = new Map();
    let last = null;
    for (const x of list) {
      let first = true;
      if (this.ids.has(x)) ids.set(lines.length, `${ids.get(lines.length) || ''}<span${this.idAttribute(x)}></span>`);
      for (const p of textPieces(x)) {
        if (first || p.newline) lines.push(' '.repeat(Math.max(0, Math.min(80, Math.round((p.x === undefined ? 0 : p.x - lefts.get(edges.get(p))) / width)))));
        else if (p.space) lines[lines.length - 1] += ' '.repeat(Math.max(1, Math.min(80, Math.round((p.x - last.x2) / width) || 1)));
        if (levels.has(p)) told.set(lines.length - 1, { at: lines.at(-1).length, level: levels.get(p) });
        if (!p.soft) lines[lines.length - 1] += clean(p.text);
        first = false;
        last = p;
      }
    }
    if (!lines.length) return '';
    const long = maxOf(lines.map((l) => l.length)) > CODE_COLUMNS;
    return `<pre${long ? ` role="group" tabindex="0"${this.english} aria-label="${this.says.code}"` : ''}><code>${lines.map((l, i) => { const { at = 0, level = '' } = told.get(i) || {}; return `${ids.get(i) || ''}${escape(l.slice(0, at))}${level}${escape(l.slice(at))}`; }).join('\n')}</code></pre>`;
  }

  /**
   * A list with the marks of the paper: numbers, words, signs, none. Bullets that are all
   * alike are for the eye alone, as the list tells its entries; so is a • among other marks.
   */
  list(x) {
    const items = x.kids.filter((k) => k.role === 'LI');
    const label = (item) => item.kids.find((k) => k.role === 'Lbl');
    const marks = items.map((item) => (label(item) ? textOf(label(item)).trim() : item.isMarkDrawn ? '•' : ''));
    const areAlike = ORNAMENT.test(marks[0]) && marks.every((mark) => mark === marks[0]);
    const areSigns = marks.every((mark) => !mark || SIGN.test(mark));
    // the reader's own bullets do
    const arePlain = areAlike && marks[0] === '•';
    const html = items.map((item, i) => {
      const rest = item.kids.filter((k) => k !== label(item)).flatMap((k) => (k.role === 'LBody' ? k.kids : [k]));
      const lead = !marks[i] || arePlain ? '' : `<span class="lbl"${areAlike || marks[i] === '•' ? ' aria-hidden="true"' : this.nameOfMark(label(item), marks.includes('+') && /^[–-]$/.test(marks[i]) ? '−' : marks[i])}>${label(item) ? this.line(label(item), { plain: true }) : '•'}</span> `;
      return `<li${this.idAttribute(item)}${this.languageAttribute(item)}>${this.inItem(rest, lead)}${this.backLinks(item)}</li>`;
    });
    if (arePlain) return `<ul>\n${html.join('\n')}\n</ul>`;
    const tag = areSigns ? 'ul' : 'ol';
    return `<${tag} class="labelled${areSigns && marks.some(Boolean) ? ' marked' : ''}" role="list">\n${html.join('\n')}\n</${tag}>`;
  }

  /** A ✗ or ! before an entry by its name: many screen readers pass over such a sign. A formula names itself. */
  nameOfMark(label, mark) {
    if (!SIGN.test(mark) || find([label], (y) => y.role === 'Formula' || !!y.alt)) return '';
    const words = MARKS[mark] || wordOf(mark);
    if (words === mark) return '';
    const own = this.language.slice(0, 2) === 'en' ? words : inTongue(words, this.language);
    return ` role="img" aria-label="${text(own ?? words)}"${own === null ? this.english : ''}`;
  }

  /** What an item or a cell holds: a first paragraph stands in it by itself. */
  inItem(kids, lead = '') {
    if (kids.length && kids.every((k) => isInline(k) && k.role !== 'Note')) return lead + this.line({ kids });
    const [first, ...rest] = kids;
    if (first?.role === 'P' && !isCode(first) && !this.ids.has(first) && !this.blockLanguages.has(first) && first.kids.every((k) => isInline(k))) {
      const waiting = this.waiting;
      this.waiting = [];
      const line = this.line(first);
      const notes = this.waiting.map((n) => this.aside(n)).join('');
      this.waiting = waiting;
      return lead + line + notes + (rest.length ? `\n${this.blocks(rest)}` : '');
    }
    return lead + this.blocks(kids);
  }

  /** From an entry of the references, or an affiliation, back to where it is called for. Only when all is written it is known which of these places the page has: this holds the place of the links. */
  backLinks(item) {
    return this.cited.has(item) || this.marked.has(item) ? `\x01${this.later.push(item) - 1}\x01` : '';
  }
  backFrom(item, from, cited) {
    if (!from.length) return '';
    const link = (id, i) => `<a href="#${id}" aria-label="${cited ? cited(i + 1, from.length) : this.backName(i, from)}">${from.length > 1 ? i + 1 : '↩'}</a>`;
    return ` <span class="back"${this.ownIn(item)}>${from.length > 1 ? '<span aria-hidden="true">↩</span> ' : ''}${from.slice(0, MAX_BACK).map(link).join(' ')}</span>`;
  }

  /** Several ways back from one note have names of their own. */
  backName(i, from) { return from.length > 1 ? `${this.says.back} (${i + 1})` : this.says.back; }

  aside(x) {
    const label = x.kids.find((k) => k.role === 'Lbl');
    const rest = x.kids.filter((k) => k !== label);
    return `<div class="note" role="note"${this.idAttribute(x)}>${this.inItem(rest, label ? `<span class="lbl">${this.line(label, { plain: true })}</span> ` : '')}</div>`;
  }

  float(x) {
    const captions = [];
    each(x.kids, (k) => { if (k.role === 'Caption') captions.push(k); });
    for (const c of captions) this.idOf(c, 'caption');
    const outer = this.caption;
    this.caption = captions.length ? this.idOf(captions[0]) : null;
    const outerNumber = this.number;
    /** Table 3, of Table 3: Sacks of each mill. */
    this.number = captions.length ? /^\p{L}[\p{L}.]*\s+(?:[A-Z]+\.?)?[\dIVXLC]+(?:\.\d+)*(?![\p{L}\d])/u.exec(textOf(captions[0]).trim())?.[0].replace(/\s+/g, ' ') || '' : '';
    let html;
    if (captions.length === 1 && x.kids.includes(captions[0])) {
      const [caption] = captions;
      const at = x.kids.indexOf(caption);
      const words = `<figcaption id="${this.idOf(caption)}"${this.languageAttribute(caption)}>${this.line(caption)}</figcaption>`;
      const inside = this.blocks(x.kids.filter((k) => k !== caption));
      const above = !x.kids.slice(0, at).some((k) => k.kids && (firstText(k) || find([k], (y) => y.role === 'Figure')));
      html = `<figure${this.idAttribute(x)}>\n${above ? `${words}\n${inside}` : `${inside}\n${words}`}\n</figure>`;
    } else html = `<div class="float"${this.idAttribute(x)}>\n${this.blocks(x.kids)}\n</div>`;
    this.caption = outer;
    this.number = outerNumber;
    return html;
  }

  // ---- tables

  /** For each column how its cells stand under each other: '' (left), r or c. */
  alignments(rows) {
    const columns = [];
    for (const cells of rows) {
      for (const { cell, column } of cells) {
        if (cell.columns > 1) continue;
        const list = textPieces(cell).filter((p) => p.x !== undefined);
        if (!list.length) continue;
        (columns[column] ??= []).push([minOf(list.map((p) => p.x)), maxOf(list.map((p) => p.x2 ?? p.x))]);
      }
    }
    return Array.from(columns, (list) => {
      if (!list || list.length < 2) return '';
      const spread = (of) => { const v = list.map(of).sort((a, b) => a - b); return v[Math.floor(0.9 * (v.length - 1))] - v[Math.floor(0.1 * v.length)]; };
      const [left, middle, right] = [spread(([a]) => a), spread(([a, b]) => (a + b) / 2), spread(([, b]) => b)];
      if (left <= 1 || left <= Math.min(middle, right)) return '';
      return right < middle ? 'r' : 'c';
    });
  }

  table(x) {
    const taken = [];
    const rows = x.kids.filter((r) => r.role === 'TR').map((r) => {
      let column = 0;
      return r.kids.filter((c) => c.role === 'TD' || c.role === 'TH').map((cell) => {
        while (taken[column] > 0) column++;
        const at = { cell, column };
        for (let i = 0; i < (cell.columns || 1); i++) taken[column + i] = cell.rows || 1;
        column += cell.columns || 1;
        return at;
      }).concat(((taken.forEach((n, i) => { if (n > 0) taken[i]--; })), []));
    });
    const aligned = this.alignments(rows);
    const isHead = (cells) => cells.some(({ cell }) => cell.role === 'TH' && cell.scope === 'Column') && cells.every(({ cell }) => cell.role === 'TH' || !firstText(cell));
    let heads = 0;
    while (heads < rows.length - 1 && isHead(rows[heads])) heads++;
    // a cell may not reach from the head into the body
    if (rows.slice(0, heads).some((cells, i) => cells.some(({ cell }) => i + (cell.rows || 1) > heads))) heads = 0;
    const row = (cells) => `<tr>${cells.map(({ cell, column }) => {
      const has = firstText(cell) || find(cell.kids, (y) => y.role === 'Figure');
      const name = cell.role === 'TH' && has ? 'th' : 'td';
      const look = cell.columns > 1 ? (heads && cell.scope === 'Column' ? 'c' : '') : aligned[column] || '';
      let inner = this.inItem(cell.kids);
      // the head of a column is read with each cell, by its text
      const words = name === 'th' && this.nameOf(cell, inner);
      if (words) inner = `<span class="words"${this.namesAttribute(cell)}>${words}</span>${inner.replace(/<math/g, '<math aria-hidden="true"')}`;
      return `<${name}${name === 'th' ? ` scope="${cell.scope === 'Row' ? 'row' : 'col'}"` : ''}${cell.columns > 1 ? ` colspan="${cell.columns}"` : ''}${cell.rows > 1 ? ` rowspan="${cell.rows}"` : ''}${look && ` class="${look}"`}${this.languageAttribute(cell)}>${inner}</${name}>`;
    }).join('')}</tr>`;
    const head = rows.slice(0, heads).map(row).join('\n');
    const body = rows.slice(heads).map(row).join('\n');
    const called = this.caption ? ` aria-labelledby="${this.caption}"` : `${this.english} aria-label="${this.says.table}"`;
    const wide = this.breadth(piecesOf(x)) + (rows[0]?.length || 0) > NARROW;
    const summary = x.summary ? `<p class="desc">${text(x.summary)}</p>\n` : '';
    return `${summary}<div class="scroll"${this.idAttribute(x)}${wide ? ` role="group" tabindex="0"${this.english} aria-label="${text(this.says.scrolls(this.number || this.says.table))}"` : ''}><table${this.caption ? called : ''}>${head ? `<thead>\n${head}\n</thead>\n` : ''}<tbody>\n${body}\n</tbody></table></div>`;
  }

  // ---- the page

  contents() {
    let list = [];
    each(this.doc, (x) => { if (/^H\d$/.test(x.role) && x !== this.top && textOf(x)) list.push({ x, level: Number(x.role[1]) }); });
    for (let deepest = 6; list.length > MAX_CONTENTS && deepest > 2; deepest--) if (list.some((h) => h.level < deepest)) list = list.filter((h) => h.level < deepest);
    if (list.length < 3) return '';
    let html = '';
    const open = [];
    for (const { x, level } of list) {
      while (open.length > 1 && open[open.length - 1] > level) { html += '</li></ul>'; open.pop(); }
      if (!open.length || open[open.length - 1] < level) { html += '<ul>'; open.push(level); } else html += '</li>';
      html += `<li><a href="#${this.idOf(x, 'part')}">${this.byWords(clean(textOf(x)))}</a>`;
    }
    html += '</li></ul>'.repeat(open.length);
    return `<nav aria-labelledby="contents"><details open><summary id="contents"${this.english}>${this.says.contents}</summary>${html}</details></nav>`;
  }

  write(font) {
    const { doc, title, language } = this;
    // the list stands behind the title and what goes with it
    let start = doc.findIndex((x) => /^H\d$/.test(x.role) && x !== this.top);
    if (start < 0 || start > 15) start = this.top ? doc.indexOf(this.top) + 1 : 0;
    const contents = this.contents();
    const front = this.blocks(doc.slice(0, start));
    const rest = this.blocks(doc.slice(start));
    const written = [];
    // a note may hold the mark of another
    for (let i = 0; i < this.notes.length; i++) written.push(this.endNote(this.notes[i]));
    const notes = written.length ? `<section role="doc-endnotes" aria-labelledby="notes"><h2 id="notes"${this.english}>${this.says.notes}</h2>\n<ol class="labelled" role="list">\n${written.join('\n')}\n</ol></section>` : '';
    // the PDF is named after its first heading then, which follows by itself
    const isFirst = !!title.text && letters(title.text) === letters(textOf(doc.find((x) => /^H\d$/.test(x.role) && textOf(x)) || { kids: [] }));
    const heading = this.top ? '' : title.text && !isFirst ? `<h1>${text(title.text)}</h1>\n` : `<h1${this.english}>${text(this.says.untitled)}</h1>\n`;
    const places = new Set([front, rest, notes].flatMap((html) => [...html.matchAll(/ id="([^"]*)"/g)].map(([, id]) => id)));
    const wayBack = (item) => { const cited = this.cited.get(item); return this.backFrom(item, (cited || this.marksOf(item)).filter((id) => places.has(id)), cited && this.says.cited); };
    const body = `${heading}${front}\n${contents}\n<div id="text">\n${rest}\n</div>\n${notes}`.replace(/\x01(\d+)\x01/g, (_, i) => wayBack(this.later[i]));

    let style = fs.readFileSync(path.join(__dirname, 'web.css'), 'utf8').trim();
    const signs = [...body.matchAll(/<math[^]*?<\/math>/g)].map(([m]) => m.replace(/<[^>]*>/g, '').replace(/&(amp|lt|gt|quot);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"' }[e]))).join('');
    if (signs && font) {
      try { style = `@font-face{font-family:"Page Math";src:url(data:font/woff;base64,${mathFont(fs.readFileSync(font), `${signs}√`).toString('base64')}) format("woff")}\n${style}`; } catch { /* the reader's own font shows the formulas */ }
    }
    const hash = crypto.createHash('sha256').update(style).digest('base64');
    const html = `<!DOCTYPE html>
<html${languageAttribute(language)}>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${text(title.text || this.says.untitled)}</title>
<style>${style}</style>
</head>
<body${contents ? ' class="side"' : ''}>
<a class="skip" href="#text"${this.english}>${this.says.skip}</a>
<main>
${body}
</main>
</body>
</html>
`;
    return html;
  }

  /** The names of the marks that call for a note. */
  marksOf(note) {
    return [...this.ids].filter(([r]) => r.role === 'Reference' && r.note === note).map(([, id]) => id);
  }

  endNote(x) {
    const label = x.kids.find((k) => k.role === 'Lbl');
    const marks = this.marksOf(x);
    const back = marks.slice(0, MAX_BACK).map((id, i) => `<a href="#${id}" role="doc-backlink" aria-label="${this.backName(i, marks)}">↩</a>`).join(' ');
    return `<li id="${this.idOf(x, 'note')}">${this.inItem(x.kids.filter((k) => k !== label), label ? `<span class="lbl">${this.line(label, { plain: true })}</span> ` : '')} <span class="back"${this.english}>${back}</span></li>`;
  }
}

/** Keeps a formula in the text on one line with the bracket before it and the stop behind it. */
const together = (html) => html.replace(/([([{“‘]{0,4})(<math (?!display)[^]*?<\/math>)([)\]},.;:!?”’%]{0,4})/g, (all, before, math, after) => (before || after ? `<span class="as-one">${all}</span>` : all));

/** How many letters the page shows in a formula where words stand for a sign or a drawing. */
function wordsFor(tree) {
  let n = 0;
  const seen = new Set();
  const visit = (x) => {
    if (!x || typeof x !== 'object' || seen.has(x)) return;
    seen.add(x);
    if (Array.isArray(x)) { x.forEach(visit); return; }
    if (typeof x.type === 'string' && typeof x.text === 'string' && x.text.length > 8) n += x.text.length;
    for (const k of ['kids', 'rows', 'base', 'script', 'low', 'high', 'top', 'bottom', 'to']) visit(x[k]);
  };
  visit(tree);
  return n;
}

/** Whether the lines of a display have their signs in a column between two others, as those of an eqnarray. */
function hasSignColumn(tree) {
  const rows = (tree.kids ? tree.kids[0] : tree)?.rows || [];
  const only = (x) => (x?.kids && x.kids.length < 2 ? only(x.kids[0]) : x);
  const signs = rows.map((r) => only(r[1])).filter(Boolean);
  return signs.length > 0 && signs.every((x) => x.type === 'mo') && rows.some((r) => only(r[2]));
}

const isCode = (x) => x.role === 'P' && x.kids.length > 0 && x.kids.every((k) => k.role === 'Code');

/**
 * `made`: tag()'s `web`; `font`: a font with a MATH table, or null; `left()`:
 * milliseconds until the deadline. Returns { html, report }.
 */
async function webPage(made, font, left) {
  const figures = [];
  // a diagram that is a formula has words and no MathML: its place in the page takes a picture
  each(made.doc, (x) => { if (x.role === 'Figure' || (x.role === 'Formula' && x.display && !x.tree)) figures.push(x); if (x.tree && x.drawings) figures.push(...x.drawings); });
  const page = new Page(made, await drawPictures(made.pdf, made.placed, made.fonts, figures, left));
  const html = page.write(font);
  if (html.length > MAX_BYTES) throw new RangeError('the page is too large');
  return { html, report: { error: null, bytes: Buffer.byteLength(html), pictures: page.drawn, references: page.references } };
}

module.exports = { webPage, Page };
