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
[templates/article-memory/aldine-results.sty](../templates/article-memory/aldine-results.sty)
next to your main `.tex` file. It travels with the journal upload like any
other file of the paper.

```latex
\usepackage{aldine-results}
...
The classifier reached \result{accuracy} on \result{n-test} images ($p = \result{pval}$).
```

Your script writes `results/values.tex` (relative to the main file), one
line per value:

```latex
% written by analysis.py
\resultdef{accuracy}{93.2\,\%}
\resultdef{n-test}{1\,024}
\resultdef{pval}{0.003}
```

For example, in Python:

```python
def tex(s):  # escape text for LaTeX
    for a, b in [('\\', r'\textbackslash{}'), ('%', r'\%'), ('#', r'\#'), ('&', r'\&'),
                 ('_', r'\_'), ('$', r'\$'), ('{', r'\{'), ('}', r'\}'),
                 ('~', r'\textasciitilde{}'), ('^', r'\textasciicircum{}')]:
        s = s.replace(a, b)
    return s

with open('results/values.tex', 'w') as f:
    f.write('% written by analysis.py\n')
    f.write(f'\\resultdef{{accuracy}}{{{acc * 100:.1f}\\,\\%}}\n')
    f.write(f'\\resultdef{{best-model}}{{{tex(name)}}}\n')
```

**Keys** are letters, digits and `- _ . : /`.

**Values** are LaTeX, inserted as written:

- Escape `% # & _ $ { } ~ ^ \` in text values (`\%`, `\_` …), as in the
  `tex()` helper above. An unescaped `%` comments out the rest of the line.
- A plain number works in text and in math (`$p = \result{pval}$`).
- A value with math in it that you also use in running text: wrap it in
  `\ensuremath{...}`, e.g. `\resultdef{speed}{\ensuremath{3.2\,\mathrm{m/s}}}`.
  With siunitx loaded, `\num{...}` and `\qty{...}{...}` work in both modes.
- `\result` works in captions and section titles; with hyperref the PDF
  bookmark gets the value as text.

**A key with no value** typesets as **??key** in bold and gives a LaTeX
warning (`Package aldine-results Warning: Result `key' undefined`), and
the run ends with "There were undefined results", like an undefined
`\ref`. While `results/values.tex` does not exist at all, every key does
that and the package says the file is missing; the paper still compiles.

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
- **Output SHA-256** is optional (`shasum -a 256 <file>`). Tables written
  before it existed, without the column, stay valid. Give one output per
  row when you give a checksum.

## The checks

When a project has `RESULTS.md` at its root, the editor's warnings panel
(the **Memory** panel of [PROJECT_MEMORY.md](PROJECT_MEMORY.md), labelled
**Results** here) shows these under the `.tex` file or under `RESULTS.md`;
click one to go to its line:

| Where | Warning |
|---|---|
| `.tex` | "Figure figures/brine.pdf has no row in RESULTS.md: add the script or command that makes it", for every `\includegraphics`, its file found the way graphicx finds it (`\graphicspath`, a name without extension). A logo is a figure too: give it a row such as "university logo, from the press office". |
| `.tex` | "Result “accuracy” is not defined in results/values.tex: run the script that writes it, or check the key"; while the file is missing: "Result “accuracy” has no value: results/values.tex does not exist yet; run the script that writes it". A `\resultdef` in any `.tex` file of the project counts. |
| `RESULTS.md` | "Output out/table.csv is not in the project: make it, or fix the path" |
| `RESULTS.md` | "figures/brine.pdf no longer matches its Output SHA-256: rerun its script and update the checksum, or find out what changed it" |
| `RESULTS.md` | "figures/brine.pdf was last changed by an assistant (Claude Code) in 1a2b3c4: check it came from its script", when the newest commit that changed a listed output is an assistant's. |
| `RESULTS.md` | "A checksum in this row was written by an assistant (Claude Code) in 1a2b3c4: check it against the file yourself", when the row's line was last changed in an assistant's commit and that commit brought in a checksum the file did not have before. An assistant editing another cell of the row is not flagged. |

The assistant checks are flags, never blocks: an assistant may have rerun
the script exactly as it should. Once a person commits the output again (or
the row), the flag goes.

**Blind spot**, said in the panel too: only assistants connected to
Aldine (through MCP or the API, committing as "Assistant") are seen. An
assistant running on your own computer commits under your name, so its
changes look like yours.

Checksums are worked out on the server, only for files up to 256 MB (a
larger one says so instead), and kept while the file's size and
modification time stay the same: a file is read again only after it
changed. Commits are read from the newest 2000 that touched the outputs.

## The visual editor

Visual mode draws `\result{key}` as a small chip with the value from
`results/values.tex` (in formulas too), or **??key** in red when there is
none. The chip is drawn over the source and changes no byte of it; a click
or the caret inside shows `\result{key}` to edit. When the script writes a
new `results/values.tex`, the chips follow.

## Limits

- The checks see `\includegraphics` and `\result` as written; a figure
  included through a macro of your own (`\includegraphics{\figdir/a}`) is
  not seen.
- Numbers typed into the text by hand are not checked yet.
- Raw data stays outside the project: its checksum in RESULTS.md is for
  anyone to compare against their copy; Aldine does not read it.
