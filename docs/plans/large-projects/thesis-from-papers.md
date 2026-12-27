# One thesis from several papers, with one notation

**Status:** not started. Issue: [#642](https://github.com/trahloff/Aldine/issues/642).

## Goal

Pick three to six papers and get one book: one notation, one bibliography, a
table of symbols, no clashing labels. Every renamed symbol is a proposal to
accept or refuse. Every changed formula can be turned back into the original
exactly, and nothing from the papers goes missing.

## First version

"Combine projects into a thesis" makes a new project, leaves the papers alone
and lists each proposed change beside the original formula.

## Known so far

One published thesis of 319 pages, compared with the five papers it is based on:

- Of 399 displayed formulas, 120 appear unchanged, 200 edited, and 79 could not
  be matched. Some of the 200 only changed how a formula was typed.
- Renaming was real: a charge changed its letter, indices went from Greek to Latin.
- Of 596 labels 35 clashed, and 3 commands had conflicting definitions.

One thesis is an example, not a rule. No merge has been built or tried.

## Constraints

One project is one git repository with its own access list. The result must
respect who may read each paper. Co-authors and publishers may hold rights in
the papers; the person has to confirm reuse.
