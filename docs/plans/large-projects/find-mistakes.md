# Find the mistakes in a paper, each with a check anyone can rerun

**Status:** not started. Issue: [#641](https://github.com/trahloff/Aldine/issues/641).

## Goal

Point out at least half of the real errors in a paper before submission: wrong
algebra, impossible statistics, tables that disagree with the text, misquoted
sources. "Wrong" always comes with a check that can be rerun, with at most 1
false alarm in 50. Anything less certain is a question.

A person's own assistant looks for errors. Aldine reruns each check and shows
only what reproduces; it runs no model of its own
([PRESUBMISSION.md](../../PRESUBMISSION.md)).

## How it is measured

Withdrawn papers whose authors named the error, among them
[a set of 245](https://arxiv.org/abs/2505.23824), and their corrected versions,
where the old error must not be reported again. For comparison: a system of 2026
pinpointed [16% of such errors](https://arxiv.org/pdf/2610.11087).

## Known so far

Fixed rules without a model, over 43 arXiv papers with 315 tables and 3,738
displayed formulas:

- They flagged 34 table cells as wrong totals. All 34 looked like false alarms
  by their labels, such as "posterior mean".
- Only 23 papers held anything these rules could check.

Rules can check a sum but cannot tell what a row means. An assistant has to read
and Aldine to verify. That combination has not been measured.

## Constraints

- Findings about other people's papers are never published.
- Checks filed by an assistant are untrusted input. The runner forbids runs
  started by assistants ([RUNNER.md](../../RUNNER.md)); do not work around that.
