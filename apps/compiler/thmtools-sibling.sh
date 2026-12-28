#!/bin/sh
# Since LaTeX 2026-06-01, \newtheorem{claim}[theorem]{Claim} makes "claim" an
# alias of the counter "theorem" by itself. thmtools 0.76 has made that alias
# just before, so every theorem that shares a counter stops with
# "Command \c@claim already defined" (github.com/muzimuzhi/thmtools/issues/75).
# This keeps thmtools' alias, the one whose numbers and names papers have
# always had, and skips LaTeX's second one while that theorem is defined.
#
# Run at image build. It changes nothing when TeX Live's own thmtools passes,
# and fails the build when its change no longer helps. The change is made in
# TeX Live's file, so a later `tlmgr update thmtools` replaces it.
set -eu

dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
cat > "$dir/probe.tex" <<'EOF'
\documentclass{article}
\usepackage{amsthm,thmtools}
\newtheorem{theorem}{Theorem}
\newtheorem{claim}[theorem]{Claim}
\begin{document}\begin{claim}x\end{claim}\end{document}
EOF
probe() { (cd "$dir" && pdflatex -interaction=nonstopmode -halt-on-error probe.tex >probe.out 2>&1); }

if probe; then
  echo 'thmtools: shared counters work unchanged; this step can go from the Dockerfile'
  exit 0
fi
if ! grep -q 'c@claim already defined' "$dir/probe.out"; then
  cat "$dir/probe.out" >&2
  echo 'thmtools: the probe fails for another reason than the one this step mends' >&2
  exit 1
fi

sty="$(kpsewhich thm-autoref.sty)"
# The licence (LPPL 1.3c, 6) asks a changed file to say so, in the log as well.
sed -i \
  -e '/^\\ProvidesPackage {thm-autoref}/{
s/\]$/ (changed by Aldine)]/
i\
%% Changed by Aldine: the lines marked "Aldine" were added, so that theorems\
%% sharing a counter work with LaTeX 2026-06-01. The unchanged file:\
%% https://ctan.org/pkg/thmtools
}' \
  -e '/^    \\@counteralias{\\thmt@envname}{\\thmt@sibling}%$/a\
    \\let\\thmt@newcounteralias\\newcounteralias % Aldine\
    \\let\\newcounteralias\\@gobbletwo % Aldine' \
  -e '/^      \\def\\thmt@autoreffix{}%$/i\
      \\let\\newcounteralias\\thmt@newcounteralias % Aldine' \
  "$sty"

if ! probe; then
  cat "$dir/probe.out" >&2
  echo "thmtools: $sty changed, shared counters still fail; look at the new version" >&2
  exit 1
fi
echo "thmtools: shared counters mended in $sty"
