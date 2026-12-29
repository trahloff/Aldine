#!/bin/sh
# Builds the recording pdfTeX in the current, empty folder:
#   build.sh SOURCE.tar.xz OUT [KEPT.tar.xz]
# SOURCE is TeX Live's source, of the year whose formats the image has, or what
# an earlier run kept of it. KEPT gets the part the program is built from. Needs
# gcc, g++, make, perl and xz. Only what pdfTeX links is built.
set -eu
source=$1 out=$2 kept=${3:-} here=$(cd "$(dirname "$0")" && pwd)

# A recorder that lost its memory-safety guards must not build. record-fuzz.sh
# drives record.c at the hostile states that need the aldwalk parameter-stack
# bound and the aldlist depth cap; without either, it crashes and fails here.
# Skipped only where the toolchain has no sanitizers (record-fuzz.sh needs
# AddressSanitizer); the image build has them, so there it always runs.
if printf 'int main(void){return 0;}\n' | "${CC:-cc}" -fsanitize=address,undefined -x c - -o /dev/null 2>/dev/null; then
  "$here/record-fuzz.sh"
else
  echo "build.sh: no AddressSanitizer in this toolchain, skipping the recorder guard check" >&2
fi

mkdir source build
tar -xJf "$source" -C source --strip-components=1
# Without what other programs of TeX Live are made from. Their configure stays:
# where there is none, pdfTeX's asks the system for that library.
for part in source/libs/*/ source/texk/*/ source/utils/*/; do
  case ${part#source/} in libs/zlib/|libs/libpng/|libs/xpdf/|texk/kpathsea/|texk/web2c/) continue ;; esac
  find "$part" -mindepth 1 -maxdepth 1 ! -name configure -exec rm -rf {} +
done
for part in luatexdir texprofdir hitexdir doc omegaware mplibdir omegafonts xetexdir uptexdir mfluadir; do
  find "source/texk/web2c/$part" -type f ! -name '*.in' -delete
done
[ -z "$kept" ] || tar --sort=name --owner=0 --group=0 --numeric-owner -cJf "$kept" source
web2c=source/texk/web2c
cp "$here/record.c" "$here/record.h" "$here/record.ch" "$web2c/pdftexdir/"
cat "$here/record.defines" >> "$web2c/pdftexdir/pdftex.defines"
echo '#include <pdftexdir/record.h>' >> "$web2c/pdftexdir/pdftexextra.h"
echo '#include <pdftexdir/record.c>' >> "$web2c/pdftexdir/pdftexextra.c"
# the change file goes last, over pdfTeX's own
sed -i '/^pdftex_ch_srcs = /,/^$/s#^\ttex-binpool\.ch$#\ttex-binpool.ch pdftexdir/record.ch#' "$web2c/Makefile.in"
grep -q 'pdftexdir/record.ch$' "$web2c/Makefile.in"

cd build
quiet() { "$@" > step.log 2>&1 || { tail -60 step.log >&2; exit 1; }; }
quiet ../source/configure --disable-all-pkgs --enable-pdftex --disable-shared --disable-native-texlive-build --without-x
quiet make recurse CONF_SUBDIRS='texk/kpathsea libs texk'
quiet make -C libs recurse CONF_SUBDIRS='zlib libpng xpdf'
quiet make -C texk recurse CONF_SUBDIRS=web2c
jobs=-j$(nproc)
for lib in libs/zlib libs/libpng libs/xpdf texk/kpathsea; do quiet make $jobs -C $lib; done
# the steps from tex.web to C do not take parallel make
quiet make -C texk/web2c pdftex
strip -o "$out" texk/web2c/pdftex
