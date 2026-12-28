#!/bin/sh
# \newtheorem{claim}{Claim} under amsthm tells cleveref that a reference to it
# is called "claim". Since LaTeX 2026-06-01, LaTeX's own corrections (firstaid)
# put their \@ynthm in place of cleveref's right after cleveref has loaded, the
# name is never recorded, and \cref prints "?? 1" with no more than a warning.
# cleveref brings names for some theorems (theorem, lemma, ...), not for others
# (claim, conjecture, assumption, ...). This records the name again, and then
# lets LaTeX's \@ynthm define the theorem, as it does now.
#
# Run at image build. It changes nothing when TeX Live's own cleveref passes,
# and fails the build when its change no longer helps. The change is made in
# TeX Live's file, so a later `tlmgr update cleveref` replaces it. LaTeX's file
# would be the other place, but it is built into the format of every engine.
set -eu

dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
cat > "$dir/probe.tex" <<'EOF'
\documentclass{article}
\usepackage{amsthm,cleveref}
\newtheorem{theorem}{Theorem}
\newtheorem{claim}[theorem]{Claim}
\newtheorem{fact}{Fact}
\begin{document}
\begin{claim}\label{c}x\end{claim}\begin{fact}\label{f}x\end{fact}\cref{c}, \cref{f}
\end{document}
EOF
# Twice: the first run writes the labels. Fails on an error and on a missing name.
probe() {
  (cd "$dir" && for run in 1 2; do
    pdflatex -interaction=nonstopmode -halt-on-error probe.tex >probe.out 2>&1 || exit 1
  done) && ! grep -q 'cref reference format' "$dir/probe.out"
}

if probe; then
  echo 'cleveref: theorem names work unchanged; this step can go from the Dockerfile'
  exit 0
fi
if ! grep -q "cref reference format for label type .claim' undefined" "$dir/probe.out"; then
  cat "$dir/probe.out" >&2
  echo 'cleveref: the probe fails for another reason than the one this step mends' >&2
  exit 1
fi

sty="$(kpsewhich cleveref.sty)"
# AddToHookNext: its code runs after everything firstaid has in the same hook.
# \@othm is cleveref's, which amsthm leaves unused: it records the name and then
# calls \cref@old@othm, which is empty meanwhile (not in a group: cleveref adds
# the name to its list there). The version line stays as it is,
# firstaid compares it; the licence (LPPL 1.3c, 6) asks a changed file to say
# so, hence the \PackageInfo.
sed -i \
  -e '/^\\ProvidesPackage{cleveref}/i\
%% Changed by Aldine: the lines marked "Aldine" were added, so that theorems\
%% keep their names in references with LaTeX 2026-06-01. The unchanged file:\
%% https://ctan.org/pkg/cleveref' \
  -e '/^  \\let\\@xnthm\\cref@old@xnthm%$/a\
  \\PackageInfo{cleveref}{changed by Aldine: theorem names}% Aldine\
  \\AddToHookNext{package/cleveref/after}{% Aldine\
    \\ifx\\@ynthm\\@amsthm@saved@ynthm% Aldine\
      \\let\\cref@record@othm\\@othm% Aldine\
      \\def\\@ynthm#1[#2]#3{% Aldine\
        \\let\\cref@kernel@othm\\cref@old@othm% Aldine\
        \\def\\cref@old@othm##1[##2]##3{}% Aldine\
        \\cref@record@othm{#1}[#2]{#3}% Aldine\
        \\let\\cref@old@othm\\cref@kernel@othm% Aldine\
        \\@amsthm@saved@ynthm{#1}[#2]{#3}}% Aldine\
    \\fi}% Aldine' \
  "$sty"

if ! probe; then
  cat "$dir/probe.out" >&2
  echo "cleveref: $sty changed, theorem names are still missing; look at the new version" >&2
  exit 1
fi
echo "cleveref: theorem names mended in $sty"
