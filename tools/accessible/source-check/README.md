# The source against what is told

Reads the LaTeX of a paper by itself, its tables, lists, notes, title page and formulas, and holds it against what the writer in `apps/compiler/access` tells of it. It shares no code with the writer, so a fault has to be made twice to stay hidden. No reader is needed, and no paper of anybody else: `run.sh` makes its own by chance, every word made up.

```sh
tools/accessible/source-check/run.sh            # 20 papers of each kind
tools/accessible/source-check/run.sh 700 50     # 50 of each, other ones: the first number is the seed
```

It needs Docker, Node, Python 3 and `pdftotext`. `IMAGE` names the compiler image; `RECORDER` is the path of a recording pdfTeX (`apps/compiler/access/pdftex/build.sh`) for an image that has none. `WORK` is where everything lands.

| File | What it does |
| --- | --- |
| `made/tables.py`, `made/long.py` | tables with all kinds of heads, groups and lines; over several pages, turned, of tabularray and nicematrix, with lists and pictures in cells |
| `made/short.py` | short papers, most without headings, their tables right behind the title |
| `made/text.py` | lists in lists, footnotes, captions; each sentence has a word of its own |
| `made/front.py` | title pages in the ways of many classes, or set by hand, with the truth beside them |
| `made/heads.py` | tables whose second row is a head or data, with the truth beside them |
| `made/formulas.py` | formulas, parts in parts, with the signs, accents and matrices of amsmath |
| `told.js` | what the writer tells of a list of papers, as JSON |
| `source.py` | reads tables from the source: rows by `\\`, cells by `&`, `\multicolumn`, `\multirow`, lines |
| `tables.py` | each cell told once, in its row and under its head; rows, heads, names of rows |
| `text.py` | captions, footnotes and lists |
| `words.py` | each made-up word told once, in the order of the source |
| `heads.py` | which rows are told as heads |
| `front.py` | title, authors with their own marks and places, abstract, keywords, notes of authors |
| `formulasource.py` | reads a formula from LaTeX, with the author's own commands put in, and from MathML into one form: signs in order, and what is in what |
| `formulas.py` | each sign of the source once in the MathML, in order, in the same fraction, root, index or power |
| `formulawords.py` | the same for the words, and "capital" before each single capital letter |

## Papers of your own

A folder a paper with the source, `main.pdf` (or `main.out.pdf`, where the source has a file of that name) and `main.record` (`apps/server/test/fixtures/accessible/build.sh` makes both), and a list with a line a paper, `folder root.tex`:

```sh
node told.js apps/compiler/access out < list
python3 -I tables.py out.0.json
python3 -I text.py out.0.json
SIGNS=$(kpsewhich unicode-math-table.tex) python3 -I formulas.py out.0.json
SIGNS=$(kpsewhich unicode-math-table.tex) python3 -I formulawords.py out.0.json
```

`M=30` names more papers a kind, `K=cell` only the kinds with this word.

## Read the result

A line is a difference, not yet a fault. Look at the page.

- "head: more", "head: fewer" and "name of a row is no head" compare with the first line across the table. Where the source has no line they differ and nothing is wrong. Notes below the last row, and one word in a column of numbers, are left out.
- Authors set in a `tabular` are "not told as one". So are tables a macro never prints. Everything else there is a torn table: look at every entry of this kind.
- "(by the river)" in a row of its own is joined to the name above it.
- Columns parted at the decimal point are told as one number, so there are fewer columns.
- In amsart the places of the authors stand at the end of the paper, the keywords and thanks at the foot of the first page. scrartcl and acmart print no "Abstract". The conference style of IEEE prints no `\thanks`.
- In `heads.py`, "closed | open" twice below two spans and over nothing but numbers is taken for names now and then: the two look the same.
- `formulas.py` cannot say whether a raised letter is a power or a label. It finds what is lost, doubled, moved or in the wrong part. A formula with a command it does not know is left out and counted. Told otherwise on purpose: a unit with its number ("0.3 µs"), `|||` as one sign, `<x>` as brackets, `\intertext` between its formulas.
- `formulawords.py` knows the words of today. A new word of the writer shows up as "+word": add it to the lists at the top.
- Macros that compute, `\diagbox` and drawings typed in cells are beyond `source.py`.

A run that finds nothing proves little unless it would have found something: the last lines plant one fault in each table and count how many are seen. And it never sees what the makers never make. When a fault turns up elsewhere, teach them its shape first, then mend it.
