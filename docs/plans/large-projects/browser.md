# All of Aldine in the browser

**Status:** not started. Typesetting in the browser exists as [#287](https://github.com/trahloff/Aldine/issues/287), by
juanjosegarciaripoll; build on it. Related: [#362](https://github.com/trahloff/Aldine/issues/362). Issue: [#638](https://github.com/trahloff/Aldine/issues/638).

## Goal

Write, typeset and share papers in a browser tab, with nothing to install and
no server that can read them. Self-hosting stays fully supported.

## How it is measured

- At least 90 of 100 papers nobody working on it has seen typeset with the same
  page count as on the server, with the first PDF in under 20 s on an ordinary
  laptop.
- Chrome, Firefox, Safari and a phone: time to the first PDF, memory, download.
- No typed character lost after a crash, a closed tab, a full disk, or two
  people editing offline.

## Known so far

Measured with texlyre-busytex 1.4.1 in Chromium on four cores, mostly one run:

- 127-page thesis: 47.7 s for a full typeset, 43.1 s natively; one pass 11.9 s.
- One-page article: about 1 s a pass.
- Start: 6 s with 294 MB of packages, 14 to 17 s with all 636 MB.
- Memory: 0.7 to 1.4 GB.
- One of Aldine's own templates failed until missing packages were fetched.

Safari, Firefox, phones and slow networks are untested.

## Hard parts

Never losing a paper: browsers may delete stored data, and there is no nightly
backup. Then download size, memory on phones, and live editing through a relay
that cannot read the text. Live pages ([live-pages.md](live-pages.md)) rely on
copies of a process, which a browser does not have; they need another way there.
