#!/bin/sh
# run.sh [SEED] [DOCUMENTS]: papers made by chance, typeset with the recording pdfTeX of the compiler image, told by the writer
# of this checkout and held against their source. Needs docker, node, python3 and pdftotext. Everything lands in $WORK.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
top="$(cd "$here/../../.." && pwd)"
seed=${1:-1} documents=${2:-20}
WORK=${WORK:-$(mktemp -d)}
IMAGE=${IMAGE:-ghcr.io/trahloff/aldine-compiler:main}
papers=$WORK/papers
mkdir -p "$papers"
python3 "$here/made/tables.py" "$papers" "$seed" "$documents"
python3 "$here/made/tables.py" "$papers" "$((seed + 5000))" "$documents" odd
python3 "$here/made/front.py" "$papers" "$((seed + 5000))" "$documents" hand
for kind in long short text front heads formulas; do python3 "$here/made/$kind.py" "$papers" "$seed" "$documents"; done

cp "$top/apps/server/test/fixtures/accessible/build.sh" "$papers/"
# RECORDER: a recording pdfTeX of this checkout, for an image that has none or an older one
engine=/usr/local/texlive/2026/bin/x86_64-linux/aldine-pdftex
[ -n "${RECORDER:-}" ] || docker run --rm --network none --entrypoint sh "$IMAGE" -c "test -x $engine" || {
  echo "$IMAGE has no recording pdfTeX ($engine). Build one with apps/compiler/access/pdftex/build.sh and call this with RECORDER=its path, or name another image with IMAGE." >&2
  exit 1
}
for paper in "$papers"/*/; do basename "$paper"; done | xargs -n 8 -P "${JOBS:-3}" sh -c '
  papers=$1 image=$2 recorder=$3 engine=$4; shift 4
  for paper; do
    timeout 300 docker run --rm --network none -v "$papers":/papers ${recorder:+-v "$recorder:$engine:ro"} --user 0:0 --entrypoint sh "$image" /papers/build.sh "$paper" >/dev/null 2>&1 || echo "no PDF: $paper"
  done' sh "$papers" "$IMAGE" "${RECORDER:-}" "$engine"

told() { # told NAME PATTERN: the papers of this kind, as they are told
  for paper in "$papers"/$2*/; do [ ! -f "$paper/main.record" ] || echo "${paper%/} main.tex"; done | node "$here/told.js" "$top/apps/compiler/access" "$WORK/$1"
}
told tables f; told long g; told short h; told text t; told front a; told heads k; told formulas m
echo "== tables"; python3 -IB "$here/tables.py" "$WORK"/tables.0.json "$WORK"/long.0.json "$WORK"/short.0.json
echo "== captions, footnotes, lists"; python3 -IB "$here/text.py" "$WORK"/short.0.json "$WORK"/text.0.json
echo "== words"; python3 -IB "$here/words.py" "$WORK"/short.0.json "$WORK"/text.0.json
echo "== heads"; python3 -IB "$here/heads.py" "$WORK"/heads.0.json
echo "== title pages"; python3 -IB "$here/front.py" "$WORK"/front.0.json
docker run --rm --network none --entrypoint sh "$IMAGE" -c 'cat "$(kpsewhich unicode-math-table.tex)"' > "$WORK/signs.tex"
export SIGNS=$WORK/signs.tex
echo "== formulas"; python3 -IB "$here/formulas.py" "$WORK"/formulas.0.json
echo "== their words"; python3 -IB "$here/formulawords.py" "$WORK"/formulas.0.json
echo "== planted faults"; MUT=1 python3 -IB "$here/formulas.py" "$WORK"/formulas.0.json; MUT=1 python3 -IB "$here/tables.py" "$WORK"/tables.0.json | head -1
echo "$WORK"
