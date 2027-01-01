/* SPDX-License-Identifier: GPL-2.0-or-later */
/*
 * The recording side of a pdfTeX that notes what it makes (../README.md, "The
 * record"). Compiled into pdfTeX; record.ch calls it from tex.web.
 *
 * Two tables beside `mem` hold for every node the moment it was made and where
 * TeX was reading then. No node, primitive or string is added and nothing is
 * redefined, so the formats of the unpatched engine load and the PDF is the
 * same. Nothing happens unless ALDINE_TAGS names the file to write.
 */
#include <stdlib.h>
#include <string.h>
#include <pdftexdir/record.h>

#define ALD_NULL (-268435455) /* TeX's null */
#define ALD_DRAWS(s) ((s) == 7 || (s) == 12 || (s) == 14) /* pdf_literal_node, pdf_refxform_node, pdf_refximage_node */
#define ALD_FILES 4096
#define ALD_DEPTH 4096
/* lists of a formula inside each other; the program's stack ends at some 40000 */
#define ALD_LISTS 1000
/* tex.web's |macro|: the kind of a token list whose |limit_field| is |param_start| */
#define ALD_MACRO 5
/* the flag beside a moment: a hyphen TeX has put in */
#define ALD_SOFT 0x40000000
#define ALD_MOMENT 0x3fffffff
/* a control sequence below this is a character of its own */
#define ALD_FIRST_NAME 514

/* fields of a node */
#define ALD_LINK(p) zmem[p].hh.v.RH
#define ALD_INFO(p) zmem[p].hh.v.LH
#define ALD_TYPE(p) zmem[p].hh.u.B0
#define ALD_SUBTYPE(p) zmem[p].hh.u.B1
/* a character, a ligature or a whatsit; the rules and the boxes of a strut say nothing */
#define ALD_SAYS(p) ((p) >= himemmin || ALD_TYPE(p) == 6 || ALD_TYPE(p) == 8)

static FILE *aldout;
static int aldasked;
/* by node: moment, and file << 48 | line << 24 | column */
static int *aldmoment;
static long long *aldplace;
static int aldnow;
/* while TeX makes a word anew to hyphenate it, its nodes keep where they came from */
static int aldheld, aldheldmoment;
static long long aldheldplace;

static int aldstart(void)
{
  char *file;
  if (aldasked) return aldmoment != NULL;
  aldasked = 1;
  file = getenv("ALDINE_TAGS");
  if (iniversion || !file || !*file || !(aldout = fopen(file, "w"))) return 0;
  aldmoment = calloc(memmax + 2, sizeof(int));
  aldplace = calloc(memmax + 2, sizeof(long long));
  if (!aldmoment || !aldplace) { aldmoment = NULL; return 0; }
  setvbuf(aldout, NULL, _IOFBF, 1 << 18);
  fputs("aldine-tags 1 pdftex\n", aldout);
  return 1;
}

static void aldbytes(const char *s, int n)
{
  int i;
  for (i = 0; i < n; i++) {
    unsigned char c = s[i];
    if (c < 32 || c == 127 || c == '\\') fprintf(aldout, "\\x%02x", c);
    else putc(c, aldout);
  }
}

static const char *aldstring(int s, int *length)
{
  if (s <= 0 || s >= strptr) { *length = 0; return ""; }
  *length = strstart[s + 1] - strstart[s];
  return (const char *)strpool + strstart[s];
}

static int aldsame(int s, const char *text)
{
  int n;
  const char *t = aldstring(s, &n);
  return n == (int)strlen(text) && !memcmp(t, text, n);
}

static void aldname(int cs)
{
  int n;
  const char *t = aldstring(hash[cs].v.RH, &n);
  if (!n) return;
  putc('\\', aldout);
  aldbytes(t, n);
  putc(' ', aldout);
}

/* the number of a file by its name; a new one is written down */
static int aldfile(int name)
{
  static char *names[ALD_FILES];
  static int count, last, lastname = -1;
  int n, i;
  const char *t = aldstring(name, &n);
#define ALD_IS(k) ((int)strlen(names[k]) == n && !memcmp(names[k], t, n))
  if (!n) return 0;
  if (name == lastname && ALD_IS(last)) return last;
  for (i = 1; i <= count && !ALD_IS(i); i++) ;
  if (i > count) {
    if (i >= ALD_FILES || !(names[i] = malloc(n + 1))) return 0;
    memcpy(names[i], t, n);
    names[i][n] = 0;
    count = i;
    fprintf(aldout, "N %d ", i);
    aldbytes(t, n);
    putc('\n', aldout);
  }
  lastname = name;
  return last = i;
}

/* where TeX reads in the innermost file, through all macros */
static long long aldhere(void)
{
  int i;
  for (i = inputptr; i >= 0; i--) {
    instaterecord *r = i == inputptr ? &curinput : &inputstack[i];
    if (r->statefield != 0 && r->namefield > 19) {
      int k = r->indexfield, at = k == inopen ? line : linestack[k + 1];
      return ((long long)aldfile(fullsourcefilenamestack[k]) << 48) | ((long long)(at & 0xffffff) << 24) | ((r->locfield - r->startfield) & 0xffffff);
    }
  }
  return 0;
}

static void aldputplace(long long p)
{
  fprintf(aldout, " %d %d %d", (int)(p >> 48), (int)((p >> 24) & 0xffffff), (int)(p & 0xffffff));
}

/* ---- nodes */

void aldtag(int p)
{
  if (!aldstart()) return;
  aldmoment[p] = aldheld ? aldheldmoment : aldnow;
  aldplace[p] = aldheld ? aldheldplace : aldhere();
}

/* the nodes \usebox is copying */
static int aldusing, aldcopies, aldroom, *aldcopied;

void aldcopy(int to, int from)
{
  if (!aldstart() || to == ALD_NULL || from == ALD_NULL) return;
  aldmoment[to] = aldmoment[from];
  aldplace[to] = aldplace[from];
  if (!aldusing) return;
  if (aldcopies >= aldroom) {
    int *more = realloc(aldcopied, (aldroom + 4096) * 2 * sizeof(int));
    if (!more) { aldusing = 0; return; }
    aldcopied = more;
    aldroom = (aldroom + 4096) * 2;
  }
  aldcopied[aldcopies++] = to;
}

void aldhold(int p)
{
  if (!aldstart() || p == ALD_NULL) return;
  aldheld = 1;
  aldheldmoment = aldmoment[p] & ALD_MOMENT;
  aldheldplace = aldplace[p];
}

void aldrelease(void) { aldheld = 0; }

void aldsoft(int p)
{
  if (aldstart() && p != ALD_NULL && p >= himemmin) aldmoment[p] |= ALD_SOFT;
}

/* ---- events */

static void aldbegin(int code, int argument)
{
  long long place = aldhere();
  fprintf(aldout, "E %d %c %d", ++aldnow, code, argument);
  aldputplace(place);
}

void aldev(int code, int argument)
{
  if (!aldstart()) return;
  aldbegin(code, argument);
  putc('\n', aldout);
}

/*
 * A box \sbox keeps is read where \usebox shows it: what happened while it was
 * made happens there again, under new moments, which its copy gets.
 */
#define ALD_BOXES 32768
#define ALD_REPEAT 1000000 /* moments at once: nested boxes double them each time */
#define ALD_NESTED 512
static int aldmade[ALD_BOXES]; /* by register: the moment before its content */
static int aldasks, aldasksat; /* \usebox was called at this moment, its \copy comes */
/* the boxes in the making, the outer ones first: one inside may go to the register of the one around it */
static struct { int box, now; } aldmaking[ALD_NESTED];
static int aldmakings;

void aldsetbox(int box)
{
  if (!aldstart() || aldmakings == ALD_NESTED) return;
  aldmaking[aldmakings].box = box;
  aldmaking[aldmakings++].now = aldnow;
}

/* a box is complete and goes to its register; what a mistake left without a box is forgotten */
void aldboxed(int box)
{
  int i = aldmakings;
  if (!aldstart()) return;
  while (i && aldmaking[i - 1].box != box) i--;
  if (!i) return;
  aldmakings = i - 1;
  if (box >= 0 && box < ALD_BOXES) aldmade[box] = aldmaking[aldmakings].now;
}

void aldusebox(int box, int done)
{
  int i, from, to, now;
  if (!aldstart()) return;
  if (!done) {
    aldusing = aldasks && box >= 0 && box < ALD_BOXES;
    aldasks = aldcopies = 0;
    return;
  }
  if (!aldusing) return;
  aldusing = 0;
  /* a cell that begins with \usebox: TeX expands it to see what comes, then copies the strut of the cell */
  for (i = 0; i < aldcopies && !ALD_SAYS(aldcopied[i]); i++) ;
  aldasks = i == aldcopies && aldnow - aldasksat < 3;
  if (!aldcopies) return;
  from = aldmade[box];
  for (to = i = 0; i < aldcopies; i++) {
    int moment = aldmoment[aldcopied[i]] & ALD_MOMENT;
    /* made before the box and put into it, unless it is a strut every box has a copy of */
    if (moment < from && ALD_SAYS(aldcopied[i])) from = moment;
    if (moment > to) to = moment;
  }
  if (to < from || to - from > ALD_REPEAT || aldnow > ALD_MOMENT - 2 * ALD_REPEAT) return;
  aldbegin('U', from);
  fprintf(aldout, " %d\n", to);
  now = aldnow;
  for (i = 0; i < aldcopies; i++) if ((aldmoment[aldcopied[i]] & ALD_MOMENT) >= from) aldmoment[aldcopied[i]] += now - from;
  aldnow = now + to - from;
}

/* one token as text; a macro's parameter as nothing */
static void aldtoken(int t)
{
  if (t >= 4095) {
    int cs = t - 4095;
    if (cs >= 1 && cs <= 256) aldbytes((char[]){ cs - 1 }, 1);
    else if (cs > 256 && cs <= 512) { putc('\\', aldout); aldbytes((char[]){ cs - 257 }, 1); }
    else if (cs > 512 && cs <= eqtbtop) aldname(cs);
  } else if ((t >> 8) <= 13) aldbytes((char[]){ t & 255 }, 1);
}

/* a definition's text, from the token behind the reference count and the end of its parameters */
static void aldtext(int definition)
{
  int q = zmem[definition].hh.v.RH, n = 0;
  while (q != ALD_NULL && n++ < 4000) {
    aldtoken(zmem[q].hh.v.LH);
    q = zmem[q].hh.v.RH;
  }
}

/* environments: the kernel's \begin defines \@currenvir in the group it opens */
static int aldlevels[ALD_DEPTH], aldnlevels;

void aldef(int cs, int definition)
{
  const char *what;
  int name;
  if (!aldstart() || cs < ALD_FIRST_NAME || cs > eqtbtop) return;
  name = hash[cs].v.RH;
  if (aldsame(name, "@currenvir")) {
    if (aldnlevels < ALD_DEPTH) aldlevels[aldnlevels++] = curlevel;
    aldbegin('V', 0);
    putc(' ', aldout);
  } else {
    what = aldsame(name, "@title") ? "title" : aldsame(name, "languagename") ? "lang" : NULL;
    if (!what) return;
    aldbegin('X', 0);
    fprintf(aldout, " %s ", what);
  }
  aldtext(definition);
  putc('\n', aldout);
}

void aldlevel(void)
{
  while (aldnlevels && aldlevels[aldnlevels - 1] > curlevel) { aldnlevels--; aldev('v', 0); }
}

/* the calls the writer knows, their names in the record, and how many arguments in braces belong to them */
static const struct { const char *cs, *name; int arguments; } aldcalls[] = {
  { "part", "H0", 1 }, { "chapter", "H1", 1 }, { "addchap", "H1", 1 }, { "section", "H2", 1 }, { "addsec", "H2", 1 },
  { "@IEEEappendixsavesection", "H2", 1 },
  { "subsection", "H3", 1 }, { "subsubsection", "H4", 1 }, { "paragraph", "H5", 1 }, { "minisec", "H5", 1 }, { "bmhead", "H5", 1 },
  { "subparagraph", "H6", 1 },
  { "caption", "K", 1 }, { "subcaption", "K", 1 }, { "LT@caption", "K", 1 }, { "captionof", "KO", 2 }, { "marginpar", "MP", 0 }, { "marginnote", "MP", 0 },
  { "@xmpar", "MP", 0 }, { "@ympar", "MP", 0 }, /* \marginpar under another name, as in \graffito */
  { "subfloat", "SF", 0 }, { "subfigure", "SF", 0 }, { "subcaptionbox", "SF", 0 },
  { "maketitle", "T", 0 }, { "list", "L", 0 }, { "item", "I", 0 }, { "bibitem", "B", 0 },
  { "includegraphics", "G", 1 }, { "multirow", "MR", 3 }, { "footnote", "FN", 0 }, { "thanks", "FN", 0 },
  { "Url@MathSetup", "URL", 0 }, { "underline ", "UL", 0 },
  { "adjincludegraphics", "G", 1 }, { "adjustimage", "GI", 2 },
  { NULL, NULL, 0 }
};

/* writes the arguments that follow a call in a macro or an argument: `want` groups, at most 3000 tokens */
static int aldwant, alddepth, aldbudget;

/* `parameters`: where those of the macro begin in paramstack, -1 outside a macro */
static void aldwalk(int q, int parameters, int nested)
{
  while (q >= himemmin && q <= memend && aldwant > 0 && aldbudget-- > 0) {
    int t = zmem[q].hh.v.LH, kind = t >> 8;
    q = zmem[q].hh.v.RH;
    if (t < 4095 && kind == 5) { /* #1 of the macro */
      int n = parameters + (t & 255) - 1;
      if (nested < 20 && parameters >= 0 && n >= parameters && n < paramptr) aldwalk(paramstack[n], -1, nested + 1);
      continue;
    }
    if (t < 4095 && kind > 12) continue;
    aldtoken(t);
    if (t >= 4095) continue;
    if (kind == 1) alddepth++;
    else if (kind == 2 && --alddepth <= 0) aldwant = alddepth < 0 ? 0 : aldwant - 1;
  }
}

static void aldarguments(int want)
{
  int i;
  aldwant = want;
  alddepth = 0;
  aldbudget = 3000;
  putc(' ', aldout);
  for (i = inputptr; i >= 0 && aldwant > 0; i--) {
    instaterecord *r = i == inputptr ? &curinput : &inputstack[i];
    if (r->statefield != 0) return; /* a file: the writer reads on there */
    aldwalk(r->locfield, r->indexfield == ALD_MACRO ? r->limitfield : -1, 0);
  }
}

void aldcall(int cs)
{
  static unsigned char *known; /* by control sequence: 0 not looked at, 1 of no interest, 255 \usebox, 254 \pgfpicture, else its call + 2 */
  int k;
  if (!aldstart() || cs < ALD_FIRST_NAME || cs > eqtbtop || scannerstatus != 0) return;
  if (!known && !(known = calloc(eqtbtop + 2, 1))) return;
  if (!known[cs]) {
    known[cs] = 1;
    for (k = 0; aldcalls[k].cs; k++) if (aldsame(hash[cs].v.RH, aldcalls[k].cs)) known[cs] = k + 2;
    /* the second name is what \protected@edef leaves of it, as for the authors of authblk */
    if (aldsame(hash[cs].v.RH, "usebox") || aldsame(hash[cs].v.RH, "usebox ")) known[cs] = 255;
    if (aldsame(hash[cs].v.RH, "pgfpicture")) known[cs] = 254;
  }
  if (known[cs] == 255) { aldasks = 1; aldasksat = aldnow; return; }
  if (known[cs] == 254) { /* \tikz and its like draw without an environment: the group that opens next is one */
    if (aldnlevels < ALD_DEPTH) aldlevels[aldnlevels++] = curlevel + 1;
    aldbegin('V', 0);
    fputs(" pgfpicture\n", aldout);
    return;
  }
  if (known[cs] < 2) return;
  k = known[cs] - 2;
  aldbegin('X', 0);
  fprintf(aldout, " %s", aldcalls[k].name);
  if (aldcalls[k].arguments && curinput.statefield == 0) aldarguments(aldcalls[k].arguments);
  putc('\n', aldout);
}

/* ---- pages: offsets count the bytes of the uncompressed stream */

static long long aldflushed, aldorigin;

void aldflush(void) { aldflushed += pdfptr; }

void aldstream(int page, int object)
{
  if (!aldstart()) return;
  aldorigin = aldflushed + pdfptr;
  fprintf(aldout, "B %d %d\n", page, object);
}

void aldship(int kind, int p, int a, int b)
{
  if (!aldstart()) return;
  fprintf(aldout, "%c %lld %d", kind, aldflushed + pdfptr - aldorigin, aldmoment[p] & ALD_MOMENT);
  if (kind == 'G') {
    aldputplace(aldplace[p]);
    fprintf(aldout, " %d %d %d", a, b, aldmoment[p] & ALD_SOFT ? 1 : 0);
  } else if (kind == 'W' || kind == 'L') fprintf(aldout, " %d", a);
  putc('\n', aldout);
}

/* ---- the math list, as TeX has it when every macro is expanded */

static int aldfonts, aldlength, aldnested;
static void aldlist(int p, int style);

static int aldfamily(int family, int style)
{
  return zeqtb[aldfonts + family + (style < 2 ? 0 : style == 2 ? 16 : 32)].hh.v.RH;
}

static void aldfield(const char *key, int f, int style)
{
  fprintf(aldout, ",\"%s\":", key);
  switch (ALD_LINK(f)) {
  case 1: case 4: /* math_char, math_text_char */
    fprintf(aldout, "{\"c\":%d,\"f\":%d,\"k\":%d}", ALD_SUBTYPE(f) & 255, aldfamily(ALD_TYPE(f), style), ALD_TYPE(f));
    break;
  case 2: { /* sub_box: the box alone, without what follows it */
    int box = ALD_INFO(f), after;
    fputs("{\"x\":", aldout);
    if (box == ALD_NULL) fputs("[]", aldout);
    else { after = ALD_LINK(box); ALD_LINK(box) = ALD_NULL; aldlist(box, style); ALD_LINK(box) = after; }
    putc('}', aldout);
    break;
  }
  case 3: /* sub_mlist */
    fputs("{\"m\":", aldout);
    aldlist(ALD_INFO(f), style);
    putc('}', aldout);
    break;
  default:
    fputs("null", aldout);
  }
}

static void alddelimiter(const char *key, int p)
{
  fourquarters d = zmem[p].qqqq;
  fprintf(aldout, ",\"%s\":", key);
  if (d.b0 || d.b1) fprintf(aldout, "{\"c\":%d,\"f\":%d,\"k\":%d}", d.b1 & 255, aldfamily(d.b0, 0), d.b0);
  else if (d.b2 || d.b3) fprintf(aldout, "{\"c\":%d,\"f\":%d,\"k\":%d,\"L\":1}", d.b3 & 255, aldfamily(d.b2, 0), d.b2);
  else fputs("null", aldout);
}

static void aldscripts(int p, int style)
{
  aldfield("u", p + 2, style >= 2 ? 3 : 2);
  aldfield("b", p + 3, style >= 2 ? 3 : 2);
}

static void alditem(int p, int *style)
{
  static const char *noads[] = { "ord", "op", "bin", "rel", "open", "close", "punct", "inner", 0, 0, "under", "over", 0, "vc" };
  int type = ALD_TYPE(p), s = *style;
#define ALD_KIND(name) fprintf(aldout, "{\"t\":\"%s\"", name)
  switch (type) {
  case 0: case 1: case 13: /* hlist, vlist, unset */
    ALD_KIND(type == 1 ? "vb" : "hb");
    fputs(",\"l\":", aldout);
    aldlist(ALD_LINK(p + 5), s);
    break;
  case 2: ALD_KIND("rule"); break;
  case 6: fprintf(aldout, "{\"c\":%d,\"f\":%d", ALD_SUBTYPE(p + 1) & 255, ALD_TYPE(p + 1)); break; /* ligature */
  case 7: ALD_KIND("disc"); break;
  case 9: ALD_KIND("$"); fprintf(aldout, ",\"s\":%d,\"n\":%d", ALD_SUBTYPE(p), aldmoment[p] & ALD_MOMENT); break;
  case 10: ALD_KIND("sp"); fprintf(aldout, ",\"w\":%d,\"s\":%d", (int)zmem[ALD_INFO(p + 1) + 1].cint, ALD_SUBTYPE(p)); break;
  case 11: ALD_KIND("kern"); fprintf(aldout, ",\"w\":%d", (int)zmem[p + 1].cint); break;
  case 40: ALD_KIND("kern"); fputs(",\"w\":0", aldout); break; /* margin kern */
  case 14: *style = ALD_SUBTYPE(p) / 2; ALD_KIND("style"); fprintf(aldout, ",\"s\":%d", *style); break;
  case 15: /* \mathchoice: the branch for the current style */
    ALD_KIND("ch");
    fputs(",\"l\":", aldout);
    aldlist(s == 0 ? ALD_INFO(p + 1) : s == 1 ? ALD_LINK(p + 1) : s == 2 ? ALD_INFO(p + 2) : ALD_LINK(p + 2), s);
    break;
  case 24: ALD_KIND("rad"); alddelimiter("s", p + 4); aldfield("n", p + 1, s); aldscripts(p, s); break;
  case 25: {
    int inner = s == 0 ? 1 : s == 1 ? 2 : 3;
    ALD_KIND("frac");
    fprintf(aldout, ",\"w\":%d", (int)zmem[p + 1].cint);
    aldfield("n", p + 2, inner);
    aldfield("d", p + 3, inner);
    alddelimiter("L", p + 4);
    alddelimiter("R", p + 5);
    break;
  }
  case 28:
    ALD_KIND("acc");
    fprintf(aldout, ",\"a\":{\"c\":%d,\"f\":%d}", ALD_SUBTYPE(p + 4) & 255, aldfamily(ALD_TYPE(p + 4), 0));
    aldfield("n", p + 1, s);
    aldscripts(p, s);
    break;
  case 30: ALD_KIND("left"); alddelimiter("n", p + 1); break;
  case 31: ALD_KIND(ALD_SUBTYPE(p) == 1 ? "mid" : "right"); alddelimiter("n", p + 1); break;
  default:
    if (type >= 16 && type <= 29 && noads[type - 16]) {
      ALD_KIND(noads[type - 16]);
      fprintf(aldout, ",\"s\":%d", ALD_SUBTYPE(p));
      aldfield("n", p + 1, s);
      aldscripts(p, s);
    } else ALD_KIND("?");
  }
  putc('}', aldout);
}

static void aldlist(int p, int style)
{
  int first = 1, drawn = -1;
  if (aldnested >= ALD_LISTS) { fputs("[]", aldout); return; }
  aldnested++;
  putc('[', aldout);
  for (; p != ALD_NULL && aldlength-- > 0; p = ALD_LINK(p)) {
    int character = p >= himemmin, type = character ? 0 : ALD_TYPE(p);
    if (type == 8 && ALD_DRAWS(ALD_SUBTYPE(p)) && !character) { /* a drawing or an image, once a moment */
      int moment = aldmoment[p] & ALD_MOMENT;
      if (moment != drawn) fprintf(aldout, "%s{\"t\":\"lit\",\"n\":%d}", first ? "" : ",", drawn = moment);
      first = 0;
      continue;
    }
    /* insertions, marks, \vadjust, whatsits and penalties */
    if (type == 3 || type == 4 || type == 5 || type == 8 || type == 12) continue;
    if (!first) putc(',', aldout);
    first = 0;
    /* "h": a hyphen TeX put in where it broke a line */
    if (character) fprintf(aldout, "{\"c\":%d,\"f\":%d%s}", ALD_SUBTYPE(p) & 255, ALD_TYPE(p), aldmoment[p] & ALD_SOFT ? ",\"h\":1" : "");
    else alditem(p, &style);
  }
  putc(']', aldout);
  aldnested--;
}

/* `fonts`: where \textfont's fonts begin in eqtb; `mode`: positive in a display */
void aldmlist(int p, int fonts, int mode)
{
  if (!aldstart()) return;
  aldfonts = fonts;
  aldlength = 200000;
  aldnested = 0;
  fprintf(aldout, "T %d ", aldnow);
  aldlist(p, mode > 0 ? 0 : 1);
  putc('\n', aldout);
}

/* ---- the end */

void aldend(void)
{
  int f, n;
  if (!aldstart()) return;
  for (f = 1; f <= fontptr; f++) {
    const char *t = aldstring(fontname[f], &n);
    fprintf(aldout, "F %d ", f);
    aldbytes(t, n);
    putc('\n', aldout);
  }
  fputs("Z\n", aldout);
  fclose(aldout);
  aldmoment = NULL;
}
