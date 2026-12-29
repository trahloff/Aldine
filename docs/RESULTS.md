# Results linked to the text

A number in a paper should come from the script that computed it, not be
typed in by hand, by you or by an assistant. Aldine links the two:

- **`\result{key}`** in the text typesets a value your script wrote into
  `results/values.tex`. Rerun the script and the paper follows.
- **`RESULTS.md`** (part of [project memory](PROJECT_MEMORY.md)) says which
  script made each figure, table and output file, from which inputs, and
  optionally the output's checksum.
- **Checks** in the editor point out what does not line up: a figure
  without a row, a key without a value, an output that is missing, no
  longer matches its checksum, or was last changed by an assistant.

The checks only point things out. They never change a file, block a save, a
commit or a typeset run.

## Numbers: `aldine-results.sty`

`aldine-results.sty` is a plain LaTeX file: no shell escape, no other
packages, nothing specific to Aldine. The **Article with project memory**
template ships it next to `main.tex`; for any other project, copy
[library/templates/article-memory/aldine-results.sty](../library/templates/article-memory/aldine-results.sty)
next to your main `.tex` file. It travels with the journal upload like any
other file of the paper.

```latex
\usepackage{aldine-results}
...
The classifier reached \result{accuracy} on \result{n-test} images ($p = \result{pval}$).
```

Your script writes `results/values.tex`, one line per value:

```latex
% written by analysis.py
\resultdef{accuracy}{93.2\,\%}
\resultdef{n-test}{1\,024}
\resultdef{pval}{0.003}
\resultdef[-0.41 ± 0.07 s]{shift}{\ensuremath{-0.41 \pm 0.07}\,s}
```

The path is relative to the folder LaTeX runs in. With Aldine, `latexmk
-cd` and Overleaf that is the main file's folder; if you run
`pdflatex paper/main.tex` from somewhere else, it is where you run it. arXiv
always runs LaTeX in the top folder. Aldine does so too for a paper in a folder
whose paths count from the top (`\input{paper/sections/intro}` in
`paper/main.tex`), and there still looks in the main file's folder first.

### Writing the file from a script

In Python:

```python
import hashlib

TEX_ESCAPES = {'\\': r'\textbackslash{}', '%': r'\%', '#': r'\#', '&': r'\&', '_': r'\_',
               '$': r'\$', '{': r'\{', '}': r'\}', '~': r'\textasciitilde{}', '^': r'\textasciicircum{}'}

def tex(text):
    """Text for LaTeX, one character at a time."""
    return ''.join(TEX_ESCAPES.get(c, c) for c in str(text))

def resultdef(key, value, pdf=None):
    """One \\resultdef line; `value` is LaTeX already (use tex() for plain text)."""
    opt = f'[{pdf}]' if pdf else ''
    return f'\\resultdef{opt}{{{key}}}{{{value}}}\n'

with open('results/values.tex', 'w') as f:
    f.write('% written by analysis.py\n')
    f.write(resultdef('accuracy', f'{acc * 100:.1f}\\,\\%'))
    f.write(resultdef('best-model', tex(name)))
    f.write(resultdef('shift', f'\\ensuremath{{{mean:.2f} \\pm {sd:.2f}}}', pdf=f'{mean:.2f} ± {sd:.2f}'))

def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()

# the Output SHA-256 cell of each output, to paste into RESULTS.md (or let the
# script rewrite its own rows), so nobody copies checksums by hand
for out in ['figures/decay.pdf', 'results/values.tex']:
    print(f'| `{out}` | {sha256(out)} |')
```

### Keys and values

**Keys** are letters, digits and `- _ . : /`. Blanks around a key are
ignored (`\result{ acc }` is `\result{acc}`).

**Values** are LaTeX, inserted as written:

- Escape `# & _ $ { } ~ ^ \` in text values (`\#`, `\_` …), as `tex()`
  above does. A `%` inside a `\resultdef` prints as `%`; elsewhere in the
  file it starts a comment as usual.
- A plain positive number works in text and in math (`$p = \result{pval}$`).
- **Minus signs**: `-0.41` in text prints a hyphen. Write
  `\ensuremath{-0.41}` (or `\num{-0.41}` with siunitx).
- **±**: write `\ensuremath{2.13 \pm 0.02}`. A Unicode `±` works in text
  but vanishes in math, so `$\result{x}$` would print "2.130.02".
- **Units** in math go italic: `\ensuremath{3.2\,\mathrm{m/s}}`, or with
  siunitx `\qty{3.2}{\metre\per\second}`.
- **Exponents**: `3.2e-5` prints as written. Write
  `\ensuremath{3.2 \times 10^{-5}}` or `\num{3.2e-5}`.
- **siunitx**: put `\num`/`\qty` inside the value
  (`\resultdef{n}{\num{12345}}`). To wrap a value in `\num` in the text,
  use `\num{\resultvalue{n}}`: `\result` cannot sit inside `\num`, which
  expands its argument, but `\resultvalue` gives the bare value by
  expansion. An undefined key inside `\num` is an error from siunitx.
- `\result` works in captions and section titles. With hyperref, a PDF
  bookmark gets the optional `[text]` of `\resultdef` when there is one,
  else the value; a value with math in it shows only partly without the
  `[text]`.

### Missing values

**A key with no value** typesets as **??key** in bold and gives a LaTeX
warning (`Package aldine-results Warning: Result 'key' undefined`). The
run ends with "There were undefined results" next to LaTeX's own
"There were undefined references". While the values file does not exist,
every key does that and the package says which file is missing; the paper
still compiles. **A key defined twice** warns, and the last value counts.

**Options**:

- `\usepackage[strict]{aldine-results}` (or `final`): an undefined key or
  a missing values file is an error, so the run fails instead of printing
  ??key. Use it for the version you submit.
- `\usepackage[file=data/numbers.tex]{aldine-results}`, or
  `\resultsfile{data/numbers.tex}` in the preamble: read the values from
  that file instead.

Without either, the package reads `results/values.tex`, and when that does
not exist, `values.tex` next to the main file.

## Submitting to a journal or arXiv

Upload `aldine-results.sty` and the values file with the paper, like a
figure. arXiv keeps subfolders, so `results/values.tex` works as it is.
Journal systems that flatten everything into one folder lose the
`results/` folder: the package then finds `values.tex` next to the main
file, so upload it under that name, or name the file with `file=`. Load
the package with `strict` for the submission, so a lost file stops the
build instead of sending a PDF full of ??key.

## The RESULTS.md table

| Output | Output SHA-256 | Made by | Inputs | Raw data (location, SHA-256) |
|---|---|---|---|---|
| `figures/brine.pdf` | `3b1f…` | `python plot.py` | `data/eggs.csv` | lab server `/eggs/raw`, `9c0d…` |
| `results/values.tex` | | `python analysis.py` | `data/eggs.csv` | |

- **Output** names the file. The checks read what is in backticks, or a
  link target, or any word that looks like a path with an extension; an
  Output like "Table 2" names no file and is not checked. Paths are from
  the project root or from the main file's folder; a bare file name means
  the one file of that name in the project.
- **Output SHA-256** is optional (`shasum -a 256 <file>`, or the script
  above). Tables written before it existed, without the column, stay
  valid. Give one output per row when you give a checksum.

## The checks

When a project has `RESULTS.md` at its root, the editor's warnings panel
(the **Memory** panel of [PROJECT_MEMORY.md](PROJECT_MEMORY.md), labelled
**Results** here) shows these under the `.tex` file, the values file or
`RESULTS.md`; click one to go to its line:

| Where | Warning |
|---|---|
| `.tex` | "Figure figures/brine.pdf has no row in RESULTS.md: add the script or command that makes it", for every `\includegraphics`, its file found the way graphicx finds it (`\graphicspath`, the extensions it tries, also for a name with a dot like `acc_0.5`). A logo is a figure too: give it a row such as "university logo, from the press office". |
| `.tex` | "Result “accuracy” is not defined in results/values.tex: run the script that writes it, or check the key"; while the file is missing: "Result “accuracy” has no value: results/values.tex does not exist yet; run the script that writes it". Definitions count from the values file the package reads (`file=`, `\resultsfile`, the fallback) and from the main file itself. |
| values file | "Result “accuracy” is defined twice (also line 2): the last value counts" |
| `RESULTS.md` | "Output out/table.csv is not in the project: make it, or fix the path" |
| `RESULTS.md` | "figures/brine.pdf no longer matches its Output SHA-256: rerun its script and update the checksum, or find out what changed it" |
| `RESULTS.md` | "figures/brine.pdf was last changed by an assistant (Claude Code) in 1a2b3c4: check it came from its script", when the newest commit that changed a listed output is an assistant's. |
| `RESULTS.md` | "A checksum in this row was written by an assistant (Claude Code) in 1a2b3c4: check it against the file yourself", when the row's line was last changed in an assistant's commit and that commit brought in a checksum the file did not have before. An assistant editing another cell of the row is not flagged. |

The assistant checks are flags, never blocks: an assistant may have rerun
the script exactly as it should. A flag goes once a person commits the
output again, or, when a rerun gives the same bytes, once a person commits
the output's row after the assistant's change with an Output SHA-256 that
matches the file (writing or confirming the checksum is the check). A
later assistant change to the output flags it again.

**Blind spot**, said in the panel too: only assistants connected to
Aldine (through MCP or the API, committing as "Assistant") are seen. An
assistant running on your own computer commits under your name, so its
changes look like yours.

Bounds: checksums are worked out on the server, only for files up to
256 MB (a larger one says so instead) and at most 512 MB of changed files
per look (the rest are checked on the next one); a checksum is kept while
the file's size, modification time and inode stay the same. Assistant
changes are read from the branch's last 5000 commits, for up to 500
output files; past that, or when the history cannot be read, the panel
says the check did not run. At most 5000 figures, 20000 result uses and
5000 RESULTS rows are checked, from at most 8 MB of `.tex`.

## The visual editor

Visual mode draws `\result{key}` and `\resultvalue{key}` as a small chip
with the value from the values file the package reads (in formulas too),
or **??key** in red when there is none. The chip is drawn over the source
and changes no byte of it; a click or the caret inside shows
`\result{key}` to edit. When the script writes a new values file, the
chips follow.

## Limits

- The checks see `\includegraphics` and `\result` as written; a figure
  included through a macro of your own (`\includegraphics{\figdir/a}`) is
  not seen.
- Numbers typed into the text by hand are not checked yet.
- Raw data stays outside the project: its checksum in RESULTS.md is for
  anyone to compare against their copy; Aldine does not read it.
