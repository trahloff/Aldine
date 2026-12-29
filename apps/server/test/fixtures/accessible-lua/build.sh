#!/bin/sh
# Makes main.pdf and aldine-marks.txt of every folder here (or of those named)
# with the compiler image, from the top of the repository:
#   docker run --rm --network none -v "$PWD":/repo --entrypoint sh IMAGE /repo/apps/server/test/fixtures/accessible-lua/build.sh
# The folder's name begins with the engine. The .outline files are what the writer makes
# of them; look at a change before you keep it (compiler-accessible-lua.test.mjs,
# UPDATE=1).
set -eu
cd "$(dirname "$0")"
export SOURCE_DATE_EPOCH=1700000000 FORCE_SOURCE_DATE=1
access=$(readlink -f ../../../../compiler/access/lua)
[ $# -gt 0 ] || set -- */
for d; do
  name=${d%/}
  engine=${name%%-*}
  # a paper TeX goes through in spite of its errors
  case $name in *-errors) known=[{\"message\":\"\"}] ;; *) known=[] ;; esac
  tmp=$(mktemp -d)
  for f in "$name"/*; do case $f in *main.pdf|*marks.txt) ;; *) cp "$f" "$tmp" ;; esac; done
  mkdir "$tmp/out"
  (cd "$tmp" && for _ in 1 2 3; do "$engine" -interaction=batchmode -output-directory=out main || [ "$known" != "[]" ]; done) >/dev/null
  # hyperxmp says how large the last PDF was
  cp "$tmp/out/main.pdf" "$tmp/original.pdf"
  (cd "$tmp" && node -e '
    const { spawnSync } = require("child_process");
    const [access, engine, known] = process.argv.slice(1);
    require(access).markWithLua({ base: "main", main: "main.tex", known: JSON.parse(known), engine, outAbs: process.cwd() + "/out", original: process.cwd() + "/original.pdf",
      run: async (command, args) => { const { status, stdout } = spawnSync(command, args); return { code: status, out: String(stdout) }; } });' "$access" "$engine" "$known")
  cp "$tmp/original.pdf" "$name/main.pdf"
  cp "$tmp/out/aldine-marks.txt" "$name/"
  # LaTeX's own tagging gives each run identifiers of its own: two ordinary runs differ too
  case $name in xelatex*|*-owntags) ;; *) cmp "$tmp/original.pdf" "$tmp/out/main.pdf" ;; esac
  [ -z "${LOGS:-}" ] || cp "$tmp/out/main.log" "$LOGS/$name.log"
  rm -r "$tmp"
done
