# Rebuild every number in a paper from its data, twice

**Status:** not started. Issue: [#644](https://github.com/trahloff/Aldine/issues/644).

## Goal

For a paper with data and code, compute every reported result twice: once with
the authors' code from a clean start, once with new code written only from the
methods text. On 100 unseen papers, at least 95% of these numbers agree both
ways or are shown with the point where they part. None is skipped silently.

## First version

A report for one paper in Python: each number, where it comes from, both rebuilt
values and the difference, with a link from the number to the script.

## Known so far

- `\result{key}` links a number to its script but does not check numbers typed
  by hand ([RESULTS.md](../../RESULTS.md)).
- Nothing has been rebuilt yet. In 43 arXiv papers only 4 statistics were
  written in the form simple tools can read, so reading comes first.

## Constraints

The runner treats all code as hostile: no network, one job at a time, ten
minutes, started only by a signed-in person ([RUNNER.md](../../RUNNER.md)). Raw
data stays outside the project. Propose changes to these rules there first.
Results about other people's papers are never published.

## Hard parts

Methods sections leave things out: dropped rows, seeds, versions. The report
has to keep "the paper does not say" apart from "the paper is wrong".
