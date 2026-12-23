#!/usr/bin/env bash
# retry.sh COMMAND...: runs it up to four times, waiting 10, 20 and 40 seconds.
# For downloads only: registries drop connections, and a check that must be
# repeated by hand for that holds back a release.
set -uo pipefail
wait="${RETRY_WAIT:-10}"
for try in 1 2 3 4; do
  "$@" && exit 0
  code=$?
  [ "$try" = 4 ] && break
  echo "attempt $try failed (exit $code), next in ${wait}s: $1 ${2:-}" >&2
  sleep "$wait"
  wait=$((wait * 2))
done
exit "$code"
