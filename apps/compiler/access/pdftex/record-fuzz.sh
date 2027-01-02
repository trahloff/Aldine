#!/bin/sh
# Builds record.c with AddressSanitizer + UBSan and drives record-fuzz.c at
# hostile states. A crash (SEGV, OOB) fails the run. Needs a C compiler with
# sanitizers. See record-fuzz.c.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
cc=${CC:-cc}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/pdftexdir"
cp "$here/record.c" "$here/record.h" "$work/pdftexdir/"
"$cc" -std=gnu11 -g -fsanitize=address,undefined -fno-omit-frame-pointer \
  -Wall -I"$work" -o "$work/fuzz" "$here/record-fuzz.c"
fail=0
# Where the kernel spreads addresses widely (vm.mmap_rnd_bits=32, as on Ubuntu
# 24.04), the sanitizer of older compilers often dies before main. The program
# notes that it got there: without the note it is started again, and a crash
# after the note always counts.
run() {
  tries=0
  while :; do
    rm -f "$work/started"
    if STARTED_FILE=$work/started TAGS_FILE=$work/tags ASAN_OPTIONS=detect_leaks=0 "$work/fuzz" "$@" 2> "$work/err"; then return 0; fi
    tries=$((tries + 1))
    [ ! -e "$work/started" ] && [ $tries -lt 100 ] || break
  done
  cat "$work/err" >&2
  [ -e "$work/started" ] || echo "record-fuzz: the sanitizer never started; on the host, try: sysctl vm.mmap_rnd_bits=28" >&2
  echo "FAIL: record-fuzz $*"; fail=1
}
run 0 2000
run 0 200000
for level in 1 2; do for limit in 1000000 8 0 -5; do run $level $limit; done; done
run 3 1000000000
run 3 -7
for steps in 1 50 5000 300000; do run 4 $steps; done
[ $fail = 0 ] && echo "record-fuzz: ALL PASSED" || { echo "record-fuzz: FAILED"; exit 1; }
