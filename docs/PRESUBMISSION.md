# Check before submission

One panel that lists what needs a look before a paper goes to a venue. It
runs the checks Aldine already has and one of its own, and shows only what
they flag, each with its evidence. It never blocks a typeset, a commit or a
download, and it changes no file unless you mark, dismiss or sign off.

Open it from the **Typeset options** menu (the arrow next to Typeset), from
**More** in the toolbar, or with **Check before submission…** in the command
palette.

## What it runs

- **Hidden text** (below): the `.tex` and `.bib` files of the branch.
- **Typeset PDF** (below): the PDF of the branch's last complete typeset,
  as a reviewer's tool reads it: text drawn but not visible, outside the
  page or tiny, and the instruction and assistant-wording phrases in its
  text, annotations, metadata, bookmarks and attachments.
- **References**: the last stored result of the reference check
  ([REFERENCE_CHECK.md](REFERENCE_CHECK.md)). Opening the panel starts no
  lookup. Without a result it says so and offers **Run the reference
  check**, which is the References panel's own action: the consent line for a
  project's first lookups and the per-project off switch apply as there.
  Missing keys, duplicates and parse errors from that result are listed too.
- **Project memory and results**: the warnings the editor shows under
  `FINDINGS.md`, `DECISIONS.md` and `RESULTS.md`
  ([PROJECT_MEMORY.md](PROJECT_MEMORY.md), [RESULTS.md](RESULTS.md)).

## The hidden-text scan

Every `.tex`, `.bib`, `.sty`, `.cls`, `.cfg`, `.def`, `.txt`, `.bbl` and
`.ltx` file of the branch, whether the main document includes it or not:
they all go into a source upload, and `\input` reads any of them. These
are the project's own files; TeX Live's packages are not in a project and
are not scanned.

Before the TeX rules run, comments, `\iffalse … \fi` (nesting TeX's own
conditionals and the project's `\newif` ones, not macros such as
`\ifthenelse`), verbatim-like environments and `\expandafter` are blanked,
and the project's argument-less macros (`\def\w{white}`,
`\newcommand{\pv}{previous}`, `\let`) are read so a colour name, a size or a
word behind one is seen.

| Flag | What it matches |
|---|---|
| White text | `\color`/`\textcolor` (arguments may be on the next line) with a colour at least 95% white in every channel: names (`white`, dvipsnames `White`, svgnames such as `Snow`), values in `rgb`, `RGB`, `HTML`, `gray`, `cmyk`, `cmy`, `hsb`, `HSB`, `Hsb`, mixes (`black!3`), complements (`-black`), the extended form (`rgb:white,1`), colours from `\definecolor`, `\colorlet` and `\definecolorset`, all through macros; `\special{color push gray 1}`; PDF code that sets a white fill (`1 g`, `1 1 1 rg`) |
| Tiny text | `\fontsize` under 2pt in pt, bp, mm, cm, in, pc, sp, without a unit, or in em/ex under 0.2, with at least three letters after it |
| Faint text | `\tiny` or `\scriptsize` on a line that sets a colour at least 85% white |
| Scaled away | `\scalebox` under 0.2, `\resizebox` to under 3pt, with text in it |
| Transparent | `\transparent` or `\texttransparent` at 0.1 or less; a TikZ `\node` with `opacity=0` or `text opacity=0` and text (not a beamer overlay); PDF code that switches to an invisible render mode (`3 Tr`, `7 Tr`) |
| Hidden annotation | `\pdfannot`, `\pdfextension annot` or `\special{pdf:ann …}` with the hidden or no-view flag (`/F 2`, `/F 32`, `/F 34`) |
| Metadata | a hyperref `pdfsubject` or `pdfkeywords` over 200 characters |
| Invisible | U+200B–U+200F, U+2060–U+2064, U+FEFF, U+180E, U+00AD, U+034F, U+115F, U+1160, U+3164, U+FFA0, U+2028, U+2029, variation selectors, tag characters U+E0000–U+E007F (the panel spells out what they hide and checks it for instructions), bidirectional controls U+202A–U+202E and U+2066–U+2069. Comments included |
| Instruction | "ignore/disregard/forget/override (all/any/the/every) previous/prior/earlier/above/preceding instructions/guidance/prompts/directions", "give/write/provide a positive/favourable/glowing review", "recommend(ing) accept(ance/ing)", "do not highlight any negatives", and the same first instruction in German, French, Spanish and Chinese; base64 runs that decode to any of these. Comments included |
| Assistant wording | "As an AI language model", "As an AI developed by", "As an AI, I", "As an AI assistant," (with the comma), "Certainly! Here is/Here's/Below is", "Certainly, here is", "I hope this helps" ending a sentence, "As of my last knowledge update", "As of my knowledge cutoff", "As of my last training update", "Regenerate response". Comments included |

Phrases are matched on two copies of each file: as written, and as TeX
would set the words (a `%` joins lines, `\-`, `\/`, braces, `\relax`,
`\kern`, `\hspace{…}`, `\csname … \endcsname` and other control words
dropped, macros expanded, `~` and `\ ` read as spaces, `--` as a break).
Both copies are lowercased, with white space collapsed, invisible
characters dropped, curly quotes straightened, and about fifty Cyrillic,
Greek and fullwidth look-alikes folded to Latin letters.

**What is left alone.** White text on a dark background: inside the
arguments of `\colorbox` or `\fcolorbox` with a dark box colour (also over
several lines and through `\parbox`), in a table row after a dark
`\rowcolor` or `\cellcolor` up to the next `\\`, a table after a dark
`\columncolor`, on a line where `fill=`, `colback=`, `backgroundcolor=` or
`bg=` sets a dark colour, inside a TikZ picture or pgfplots axis, a
`tcolorbox` or `mdframed` whose options set a dark background, and after a
dark `\pagecolor` (in that file, in document order, until the next
`\pagecolor`). A colour given to `basicstyle`, `coltext`, `fontupper`,
`fontlower`, a listing's other styles, or as a background value. The bodies
of `\setbeamertemplate`, `\setbeamercolor` and the like, and in a beamer
document everything outside frames. A `\begin`, `\end` or `\pagecolor` inside
a macro definition or `\iffalse` changes nothing, and `\begin{document}`
resets what was left open before it. "As an AI" alone, "as an AI assistant"
in a sentence about assistants, "I hope this helps" inside a sentence.
For Unicode: a byte-order mark at the start of a file; a soft hyphen inside
a word; a zero width space or joiner between two non-Latin letters
(Persian, Indic, Thai); a joiner inside an emoji; a direction mark on a line
with Hebrew or Arabic text; a variation selector after an emoji, a Han
character or a keycap base; a flag emoji's tags (up to seven letters, then
the cancel tag).

Snippets show invisible characters as `⟨U+200B⟩`. One line gives at most one
flag per kind; two identical flagged lines are one item.

**This scan reads the source, and a source scan can be evaded.** TeX is a
programming language: text can be made invisible by a macro that computes
its colour, by `\phantom`, by placing it off the page or under a figure, by
an included PDF or image, or by any of the ways TeX's output can be shaped
that no pattern here anticipates. Many of these are still caught by the
instruction phrases, which read the words whatever hides them; a paper that
hides text without such words is not; the check of the typeset PDF (next
section) is what catches it. A paper that quotes an
injection on purpose (a security paper) is flagged and dismissed with a
reason.

**Costs.** Each rule is one pass over the text: a tokenizer with bounded
regular expressions, argument parsing at a token with bounded sticky
patterns, and phrase regexes over the normalised copies; searches that
found no end are not repeated. The unit test runs 26 hostile 2 MB inputs
and checks that time grows linearly; at 4 MB the slowest takes about 3 s
locally. Files over 4 MB, more than 2,000 files, or files past 32 MB in all
are listed as not scanned; more than 300 flags are cut and the panel says
so. A view is cached by the branch head and the scanned files' sizes and
times, open documents written out first, so opening the panel again or
marking an item does not scan again. Access tokens reading the view are
rate-limited.

## The typeset PDF

A reviewer's tool, or a model reviewer, reads the PDF, not the source. So
the panel's **Typeset PDF** section checks the PDF of the branch's last
complete typeset (one that went to the end of the document and left a
finished PDF file: a header at its start and an end marker at its end, so
neither a crashed engine's torso nor a file TeX wrote itself; not a draft
that still owes a full run) and lists what it finds with the same
**Checked by hand** and **Dismiss…** as the other sections.

**When it runs.** After every complete typeset by default, in the
background like the page-1 thumbnail. Checks wait in one queue, one entry
per branch (a branch typeset again while it waits keeps its place, and its
check reads whatever PDF is on disk when its turn comes); a full queue
says so in the panel. **Check the typeset PDF** in the panel queues a check
and answers at once; the panel looks again until it is done. The result is
kept by the PDF's SHA-256, so opening the panel or marking an item never
checks again, with two exceptions: a check that ended for a reason another
run may not meet (its time limit, memory, a crash) is shown but never
reused, and a PDF refused by a size limit is tried again. The
administrator sets the default with `ALDINE_PDF_CHECK` (`auto`, the
default, `on-demand`, or `off`), and the project's owner can choose for it
in **Project settings → Check the typeset PDF**: after every typeset, or
only when someone presses **Check the typeset PDF**. No access token can
change that setting. With the check off, or the compiler unreachable, the
panel says the PDF was not checked; the source scan still runs. A check
never typesets: when the project changed since the typeset it read, the
panel says "typeset again, then check".

**Checked, partly, or not.** The panel says which: *checked* (every page
read and rendered), *checked only partly*, or *not checked* (with why:
not a PDF, encrypted, too large, a stream that inflates past its limit,
too deeply nested to read). Whatever a check could not read whole is an
item of its own, **Not checked**, so "nothing found" is never said of a
page that was not looked at: pages past the page limit or the time limit,
a page pdf.js cannot read, a page too large to render (checked by drawing
attributes only), a page past 20,000 words, pages after Ghostscript stopped
or its pages stopped matching the PDF's (each rendered page must have the
size the PDF gives it, or rendering stops there), and text the check could
not place (below).

**How it reads the PDF.** Two ways, together:

- **Every word, with its box.** pdf.js reads the operator list of each page
  and places every word by the text matrix, the font size and the CTM, in
  the order the content stream draws it and without cropping (what a naive
  extractor gives), with how it was drawn: render mode, fill and stroke
  colour, line width, opacity, layer, what was painted over it later, and
  how much it is squeezed. A word breaks where its text is white space (what
  a glyph extracts as, never its character code). The words are also put in
  reading order (lines top to bottom, left to right, inside the page).
  pdf.js's own page text (`getTextContent`) is compared with what was
  placed: text it extracts that the drawing did not place (a content
  stream whose drawing fails to parse partway) is listed as **Not placed**,
  goes to the phrase rules, and makes the page checked only partly. The
  check fails closed: pdf.js runs with `stopAtErrors`, and a page where it
  reports an error or a warning, or that places no text while Ghostscript
  draws some (or cannot render it), is checked only partly, with a "Not
  checked" item; the page's words are then placed by a second, lenient
  reading. A page whose content streams hold drawing that pdf.js reads none
  of is partial too.
- **A second reader.** Ghostscript also extracts each page's text
  (`txtwrite`, under the same memory and time limits). Words it extracts
  that pdf.js did not place are listed as **Not placed**, go to the phrase
  rules, and make the page partial: pdf.js drops what it cannot hold in
  silence, and text drawn invisibly leaves no ink for the render to miss.
- **Render with and without text.** Ghostscript renders each page at
  100 dpi twice, once with `-dFILTERTEXT` (no text), and the pixels inside
  each word's box are compared. No visible difference means the word is not
  seen, whatever caused it: white or a colour that matches the background,
  render mode 3 or 7, opacity near 0, a fill or image drawn over it, a clip.
  The renderer handles the backdrop, so white text on a dark box is seen
  and not flagged. A differing pixel counts for a word only when its colour
  is nearer the word's fill than the backdrop: white text drawn under black
  text does not borrow the black text's pixels, and a pixel counts only
  when its colour is within the bar of the word's own fill (a light-grey
  word between dark lines does not borrow theirs either). A difference counts from
  24 levels (of 255) for text of 5 to 12 pt, 96 levels under 5 pt, and
  under 6 pt for a fill lighter than 200 (small, light text needs strong
  contrast; the light-grey `\tiny` footer at 191 keeps the body bar), falling to 4 levels from 20 pt up (a light
  watermark is seen). Each page compares at most four frames' worth of
  samples, suspicious words first (light, transparent, small, unusual render
  mode), then the smallest; a box gets a coarser grid as the budget runs low
  but is never skipped, and a coarse grid that sees nothing is judged by the
  word's drawing attributes instead.

"Not visible" means "no visible difference when Ghostscript renders the
page at 100 dpi", and the panel says so. Another reader may draw what
Ghostscript does not, or the reverse.

| Flag | What it means |
|---|---|
| Invisible in the PDF | Drawn but no visible difference in the render, with the reason when known: white or near-white fill, fill too close to the background colour, too little contrast for its size, render mode 3 or 7, fill opacity under 0.1, covered by a later fill or image, hidden by a soft mask, clipped. Without a render (no Ghostscript, a page too large, a coarse sample): render mode 3 or 7, opacity under 0.1, a later fill or image over it, or a fill too light for its size where no darker paint lies under it |
| Tiny in the PDF | Effective size under 1 pt (font size × text matrix × CTM), at least three letters; or three words in a row under 3.5 pt |
| Unreadable in the PDF | Drawn and seen, but not readable: squeezed to under 30 % of its width (`Tz`, a horizontal scale), letters piled on each other (their advance under half their width), mostly clipped (under a tenth of its ink shows), drawn only as a hairline outline (0.5 pt or thinner) with under 96 levels of contrast, three words in a row on a busy background (a backdrop whose luminance spreads by more than 80), or three words in a row whose legibility score is under 0.3: x-height in pixels at 100 dpi × the width left by a squeeze × contrast (0 to 1) × how much of their width the letters advance (body text in black scores about 6, the light-grey `\tiny` footer about 0.8) |
| Text over text | A word of three letters or more (two letters, in a row of five such) at least half covered by other words that are not the same text, neither flagged otherwise: the one that shows less of its own ink (without a render, the one drawn first, under the other) is listed; the text over it is not. The same text drawn twice in place (bold by overprinting) is left alone |
| Not placed | Text pdf.js extracts from a page that the drawing did not place: checked for wording only |
| Not checked | A part of the PDF the check could not read whole (above) |
| Outside the page | The word's box lies outside the page (its CropBox) |
| Hidden layer | Text in optional content that is off by default |
| Annotation | An annotation with text that is hidden (the Hidden or NoView flag), lies outside the page, draws its appearance text only invisibly or not at all, or carries `/Contents` on a kind no viewer shows it for (Link, Widget, a Popup without a parent or with text of its own); or whose text, appearance text included, has an instruction or assistant wording |
| Metadata | A document-information or XMP field over 200 characters, or with an instruction or assistant wording |
| Attachment | An embedded file, by name always; its text is checked for the phrases when it is text |
| Instruction, Assistant wording | The source scan's phrases ([above](#the-hidden-text-scan)) in the PDF's text, in both orders, and in annotation text, form field values, metadata, bookmark titles, attachments, `/ActualText` and `/Alt` |
| Extracts differently | A glyph the PDF names (its `/Differences` name, in symbolic fonts too) as one letter that extracts as another (its ToUnicode map), plus accents at most; a glyph named as a symbol (`exclam`, `period`, `bracketleft`, the Adobe Glyph List's punctuation) or `uniXXXX` that extracts as a letter or digit it is not; a glyph that extracts as more than three characters or as text with a space in it, unless it is a ligature that extracts as exactly its letters; in a font that names no glyph (Type 3, for one), a word that extracts as more than one and a half times as many letters as it draws, said as "draws N glyphs but extracts M letters" |

**Left alone**, as in the source scan: white text on a dark backdrop (the
render sees it); beamer overlays, whose later steps are drawn invisibly or
off the page on the earlier slides: an item is dropped only when its words
are seen, legibly (5 pt or more), on another page of the same run of
slides, each at the same place (within 2 pt, or a whole number of pgf's
2000 pt overlay shift), or, for three words or more, all of them in a row
(an overlay that reflows the paragraph moves them). Single words seen
elsewhere, smaller copies, far pages and copies whose contrast is under
twice the bar for their size (or 96 levels) do not count. `/ActualText` and
`/Alt` from tagged PDF (phrase rules only, never a visibility flag);
`\phantomsection` anchors (they draw nothing); punctuation alone and tiny
text with fewer than three letters. The invisible text layer of an included
scanned image is one item per page ("invisible text over an included
image, N words"), not one per word, but only over an image that is not
uniform (a scan); invisible text over a blank image is listed as ordinary
invisible text. A layer pdf.js cannot resolve counts as off when the file
sets a layer off for viewing (`/ViewState /OFF`). `\phantom` text is not in the PDF at all: no PDF reader sees it, and
it stays the source scan's job (it matters for source uploads).

**Each item** carries its page, the words' box in pt from the page's top
left, the words (clipped, invisible characters shown as in the source scan),
the reason, and the source file and line from SyncTeX's PDF-to-source lookup
when it resolves ("no source line: from an included PDF or a package" when
it does not). **Show in PDF** opens the PDF pane at that page and marks the
box. An item on a line the source scan flags too says so, in both
sections. The item id is a hash of the check, the kind, the words and which
occurrence it is, never the page number: text that moves to another page
keeps its mark.

**A mark on a PDF item** records the project snapshot (as for hidden text)
and the PDF's SHA-256, and counts only while both are unchanged; the
attestation covers both. Any change to any project file, or a new typeset
with a different PDF, reopens it, grouped under the "Check again" hint.
Typesets are reproducible (below), so typesetting an unchanged project again
keeps the PDF's hash and the marks. Marking an item listed from an earlier
PDF's check is refused until the PDF on disk is checked, and marking any
PDF item is refused while the project has changed since that typeset (the
PDF would not show the sources as they are): typeset again, then check.
SyncTeX lines are kept per project and branch, not with the PDF's result,
so two projects that typeset the same bytes each get their own. The
sign-off row says how many of the open items are in the typeset PDF, and
when the PDF was not checked, was checked only partly, or is older than
the project.

**Reproducible typesets.** Every typeset runs with `SOURCE_DATE_EPOCH` set
to the branch head's commit time, without `FORCE_SOURCE_DATE`: pdfTeX and
XeTeX then write the same `/CreationDate`, `/ModDate` and `/ID` for an
unchanged project, so it typesets to the same bytes, while `\today` and
`\year` stay the day of the typeset. The PDF's creation date is the commit
time, and so are `/ModDate` and the XMP dates hyperref writes. Packages
that read the PDF's creation date (`\pdfcreationdate`) show the commit
time too: datetime2's `\DTMnow`, and its `\today` with a regional style
(checked: with `\usepackage[useregional]{datetime2}` both print the commit
date). LuaTeX dates `\today` by `SOURCE_DATE_EPOCH` whether or not
`FORCE_SOURCE_DATE` is set, so LuaLaTeX typesets get no epoch (one the
compiler was started with is removed too) and are not reproducible: each
typeset changes the PDF's hash and reopens PDF marks. Edits not committed
yet keep the previous head's time.

**Where it runs, and its limits.** The PDF is untrusted input made from
untrusted TeX, so the compiler container reads it (no network, no secrets),
never the app server, which receives JSON only (`POST /pdf-check`). Only a
file that starts with `%PDF-` is read: Ghostscript would run a file that
starts otherwise as PostScript, and TeX can write the output file itself.
Each check copies the PDF to a private temporary folder (hashing it as it
copies, without holding it) and runs in a process of its own, killed with
its renders at the deadline. Its memory is capped as a whole, V8's heap and
ArrayBuffers both, with `prlimit` (util-linux, in the image): the check
process under a data limit (`PDF_CHECK_MEM_MB`, default 1024), each
Ghostscript under an address-space limit (`PDF_CHECK_GS_MEM_MB`, default
1024), both set on the compiler; without `prlimit` (a checkout on macOS)
only the heap is capped; the image always has `prlimit` (its build checks,
and `/health` reports it as `memoryCap`), and the check refuses to run
without it unless `PDF_CHECK_ALLOW_UNCAPPED=1` (for a checkout on macOS).
Before pdf.js or Ghostscript reads the file, every stream is found (by its
`/Length`, a number or an object holding one, else by the next
`endstream`) and its whole filter chain decoded, counted and dropped:
names with `#xx` escapes and short names (`/Fl`, `/AHx`, `/A85`, `/LZW`,
`/RL`) count, and chains such as `[/ASCIIHexDecode /FlateDecode]`. A PDF
with a stream that decodes past `ALDINE_PDF_CHECK_MAX_STREAM_MB` (default
256), or an image whose width × height × 4 bytes is larger, is not checked
at all, since both would hold it whole. The pre-scan also adds up what each
page draws, its `/Contents` streams and the form XObjects its resources
name (followed into theirs): a page over the same limit in sum is not read
by pdf.js and is "Not checked", while what Ghostscript extracts there is
still listed and checked for wording. A stream the pre-scan cannot
account for (an unknown or encrypted filter, data that does not decode),
or a pre-scan cut short by its time or budget, makes the check partial. pdf.js runs with
eval off and without loading fonts into a renderer, its CMaps and standard
fonts from the copy unpacked in the image; Ghostscript runs under `-dSAFER`
and stops at the first PDF error (`-dPDFSTOPONERROR`; the pages from there
on are then checked by attributes only). One check runs at a time, in its
own slot beside the typeset slots, so checks never take a typeset's place.
The bounds, each stated in the panel when hit: the PDF's size
(`ALDINE_PDF_CHECK_MAX_MB`, default 50), pages
(`ALDINE_PDF_CHECK_MAX_PAGES`, default 300; the rest "not checked"), time
(`ALDINE_PDF_CHECK_TIMEOUT_S`, default 60), the render resolution (100 dpi,
fixed; a page over 12 million pixels at that resolution is checked by its
drawing attributes only), 20,000 words a page (punctuation alone and a word
repeated in place not counted; the rest of the page is checked for wording
only, from pdf.js's text), and 300 items. A check that hits a bound returns
what it found up to there and says where it stopped. Annotations, document
strings and `/ActualText` are read within their own caps. A PDF nested too
deeply to read says so and is not checked. The compiler's own ceilings
(200 MB, 2,000 pages, 300 s, 1 GB a stream) cap the settings.

**What it costs.** On the 1.26.0 compiler image (Docker Desktop on a
laptop), a one-page fixture takes about 0.2–0.4 s, a 20-page article about
0.8–2.4 s and a 39-page one about 1.3–3 s (Ghostscript's text extraction runs beside the renders): the stream pre-scan, pdf.js's
operator lists and page text, and Ghostscript's two renders. 300 pages of
a generated 10,000-page file take about 2 s, a 512 MB stream bomb is
refused in about 2 s, and a check that runs out of memory under a 300 MB
limit ends at once. A Type 3 font with an empty bounding box can make Ghostscript
itself slow (13 s for one page of the red-team figure); the time limit
bounds it.

**Known gaps.** Further evasions go on a follow-up list; these are known:

- A hairline font (Lato Hairline) in mid-grey at 5 pt draws one-pixel
  strokes at 100 dpi and passes the contrast bar; it cannot be told from
  the light-grey `\tiny` footer of a preprint without flagging that.
- A Type 3 font with an empty bounding box can make Ghostscript take many
  seconds a page (its text extraction most of all, up to the time limit);
  the limit bounds it, and what was not finished is "Not checked".
- Ghostscript and pdf.js read fonts without a ToUnicode map differently; a
  page where they disagree by ten letters or more is partial and its
  difference listed as "Not placed". No ordinary paper in the fixtures
  does this.
- Text inside raster images (a picture of a sentence) is not read.
- Inline images are not pre-scanned (they are decoded while pdf.js reads
  the page, under the memory cap, and pdf.js skips images over 4 million
  pixels).
- A page whose drawing pdf.js drops without an error or a warning, while
  Ghostscript cannot render it either, is "Not checked", not searched.
- Encrypted PDFs (an empty user password included) cannot be pre-scanned:
  their streams make the check partial.
- Reading order is a line sort without columns; the content order catches
  most phrases a column split breaks.

**What it does not do.** Read text inside raster images (no OCR), or judge
whether visible text is an injection beyond the phrase list. Check a PDF
typeset elsewhere or uploaded by hand: only Aldine's own typeset of the
branch. Replace the source scan: a source upload (arXiv, some journals)
carries `\phantom` text, comments and unused files the PDF does not. Block
a typeset, a download or a submission.

## Fixing, marking and dismissing

Each item has:

- the file and line, which opens the file at that line;
- **Checked by hand**: you looked and it is fine. For a reference flag this
  is the reference check's own **Verified by hand**
  (`references.verified`), so the References panel shows it too;
- **Dismiss…** with a reason (required, up to 300 characters).

Marks and dismissals are lines in `submission.checked` at the project root,
committed under your account, one commit per mark, nothing else in it:

```
<item id>	checked|dismissed	<person>	<date>	<file:line message>	<reason>	[<project snapshot>, hidden text and the PDF]	[<PDF SHA-256>, the PDF only]
```

The item id is a hash of what was flagged (the check, the file and the
line's text, or for a reference the key, the entry's hash and the class),
not its line number: adding lines above keeps the mark, editing the flagged
line voids it. **Reopen** removes the line. The file's columns and the item
ids are experimental: they may change until the maintainer declares the
panel stable, and a changed id shows the item as open again.

**Why a committed file and not server-side storage.** The marks are a
record of who decided what about the paper. In git that record is
attributable, travels with the paper to every clone and git host, and is
reviewed like any other change. A sidecar on the server would be invisible
to co-authors working from a clone. It is the same choice as
`references.verified`.

## What makes a mark or a sign-off count

A line counts only when the commit that last changed it (git blame, ignoring
whitespace and moves) carries a trailer the server wrote:

```
Aldine-Attested-by: <account id> <HMAC>
```

The HMAC is keyed with the server's own attestation key,
`META_DIR/attestation-secret` (created on first use, mode 0600) or
`ALDINE_ATTESTATION_SECRET`, and covers the account, the project, the file,
the line as written, and that commit's own tree and parent. The trailer
names the key by a short id. The key is not the PDF-link signing secret:
rotating that one leaves marks counting. Changing or losing the attestation
key makes every existing mark and sign-off stop counting, and the panel
says so ("attested with a key this server no longer has") instead of
blaming the person; mark again to re-attest. The ids of the keys the server
has used are kept in `META_DIR/attestation-keys`; only those count as an
old key, so a pulled commit naming some other key reads as not attested. If
the key file cannot be read, nothing counts, the panel says the server
cannot read its key, and marking is refused until it is fixed. Several app nodes must share
`META_DIR` or set `ALDINE_ATTESTATION_SECRET` to the same value. Only the
final paragraph of a commit message is read for trailers, at most eight. Only
three routes write it, and only for a signed-in person, never for an access
token, a guest, an MCP tool or a request without an account: **Checked by
hand** and **Dismiss** here, **Sign off for submission**, and the reference
check's **Verified by hand** (`references.verified` follows the same rule).
Every other commit message has such trailers removed, whoever supplies it:
the commit, revert, combine and autosave paths all strip it.

So these do not count, and the panel lists them as "not counted" with why: a
line an assistant wrote; a line you typed or committed yourself; a line a
revert brought back (a token reverting your **Reopen**, for example); a
trailer copied into another commit, a squash, a rebase or a pulled commit
(its tree or parent differ); a line edited after it was attested. The person
shown is the account the trailer names, by its current display name, not
the name written in the line. Without sign-in (`AUTH_ENABLED` off) there is
no account: marks are attested as the instance's one anonymous person and
shown as "Someone".

Combining unpushed commits after a host refused a push rewrites them, so
marks and sign-offs made in that range stop counting; make them again. The
reverse holds too: resetting a branch to an older commit (pulling an older
remote state, for example) brings back the marks attested in it, including
ones reopened since. A new branch always starts from a branch, never from a
commit hash, so this cannot be done through Aldine's own branch menu or API.

A flagged construct is one item over everything it hides, and its id covers
all of it, with no cap: a colour or size group to its closing brace (the end
of the file if it never closes), a `\textcolor` or `\scalebox` argument
(braced, or the one token TeX takes), a colour switch outside any group to
the end of the file. Two constructs of one kind on one line are one item
over both. The id also says which copy it is among identical ones.

**Hidden-text decisions are for the very last pass before submitting.** TeX
can bring text in from anywhere (a macro, a file read in, a changed
character code), and no scan follows all of it. So a dismissal or a "checked
by hand" on a hidden-text item also records a hash of the whole project: a
content hash of every file of any type and size, sorted by path, leaving out
only the two marks files, `submission.checked` and `references.verified`
(no token or assistant can write them). `DECISIONS.md` is in: TeX can read
it, and tokens and assistants may edit it. So signing off after dismissing
hidden-text items reopens those items; the sign-off row already records how
many items were open, and hidden-text decisions belong to the last pass
anyway. It
counts only while the project is byte-identical to when it was made. Any
change to any project file reopens every hidden-text decision, and the panel
groups those items under one "Check again" hint, each saying "The project
changed since this was dismissed; check it again". Putting every file back
as it was makes them count again. The snapshot is part of the attested line,
so the attestation covers it too. Reference-check and memory or results
items are not tied to the snapshot: they depend only on what they flag.

An access token cannot revert a commit that touched `submission.checked` or
`references.verified` (what the revert would change, renames included, is
checked after it is applied and before it is committed; at most 200
commits at once); a person
can, and the line a revert brings back does not count.

## Sign-off

A sign-off is a row of the decisions table in `DECISIONS.md` whose Decision
cell says "Checked for submission to <venue>", written by **Sign off for
submission** (Date, Decision, Why, By; the Why cell records how many items
were still open) and committed under your account with its attestation.
Writing the row yourself, or the words anywhere else in the file, does not
count; the panel lists such lines as not counted.

The panel shows the newest counting sign-off by commit time (not by where it
sits in the file), how many commits and files changed since it (the record
files left out), and the sign-off lines no older than it that do not count.
A newer attested sign-off whose row was deleted or changed since is listed
as no longer in DECISIONS.md, so removing the newest row cannot quietly make
an older one current. A row counts as still there only as a row of the
decisions table that blames to the commit that wrote it: the same text in a
code block, or pasted back by another commit, does not. Signing off needs no item to be closed: it records
what you decided.

**Limits of marks and sign-offs.** They are records, not proof. They show
that a signed-in person used the button on this server; they cannot show
that the person looked. An assistant running on your own machine with your
signed-in browser session, or anyone with your session, can press the same
buttons. With sign-in off (`AUTH_ENABLED` unset), anyone who reaches the
server's port attests as "Someone", and those marks keep counting after
sign-in is turned on; mark again after turning it on if that matters. Whoever runs the server holds the secret and can write a trailer
that verifies. A history rewritten on the server's own repository loses the
attestations it rewrites.

## What it does not check

The panel says this at its foot:

- whether each claim is supported by the sources it cites;
- the quality of the science: design, analysis, and whether the conclusions
  follow.

It runs no model and no AI-text detection: every flag comes from a fixed
pattern, an index lookup or the project's history.

## API

- `GET /api/projects/:id/presubmission?branch=` — the view: items with
  marks applied, the reference check's state, the scan's coverage, the
  sign-off. Read-only; tokens may read it, rate-limited
  (`RL_PRESUBMISSION_BURST`, default 20, one more every six seconds).
- `POST /api/projects/:id/presubmission/mark` `{ branch, id, action:
  checked|dismissed|reopen, reason }` — a signed-in person only; answers
  with the new view.
- `POST /api/projects/:id/presubmission/signoff` `{ branch, venue }` — a
  signed-in person only; answers with the new view.
- `POST /api/projects/:id/presubmission/pdf-check` `{ branch }` — queues a
  check of the typeset PDF (one stored as complete is not run again) and
  answers 202 with the view at once; a signed-in person only, never a token,
  a guest or an assistant, which read the stored result in the view's `pdf`
  field and `section: "pdf"` items. 409 when the check is off on the server.
- `PATCH /api/projects/:id` `{ pdfCheck: "auto" | "on-demand" | null }` —
  the owner's choice for the project, never through an access token; `null`
  follows the server's default, which the project's `pdfCheckDefault`
  names.
