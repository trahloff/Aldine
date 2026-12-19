#!/usr/bin/env bash
# The app and the compiler of a running stack serve as aldine (uid 10001),
# not root, and cannot rewrite their own code; `docker stop` still reaches the
# app, which saves open documents before it exits (the init process stays
# root and needs CAP_KILL for that). The app is started again afterwards.
# Arguments are the compose options that select the stack, e.g.:
#   scripts/check-unprivileged.sh -f deploy/docker-compose.yml -f deploy/docker-compose.smoke.yml
# CHECK_SERVICES names the services to check (default "app compiler"); the
# docker stop check runs only when app is one of them.
set -euo pipefail
read -ra services <<< "${CHECK_SERVICES:-app compiler}"
for service in "${services[@]}"; do
  container="$(docker compose "$@" ps -q "$service")"
  [ -n "$container" ] || { echo "check-unprivileged: no running $service" >&2; exit 1; }
  users="$(docker top "$container" -eo user,pid,args | awk '$3 == "node" { print $1 }' | sort -u)"
  if [ "$users" != 10001 ]; then
    echo "check-unprivileged: $service runs node as '${users:-nobody}', not uid 10001" >&2
    exit 1
  fi
  if docker exec -u 10001 "$container" sh -c 'touch /srv/.write-probe' 2>/dev/null; then
    echo "check-unprivileged: uid 10001 can write /srv in $service" >&2
    exit 1
  fi
  setid="$(docker exec "$container" find / -xdev -type f -perm /6000 2>/dev/null || true)"
  if [ -n "$setid" ]; then
    echo "check-unprivileged: $service has setuid or setgid programs:" >&2
    echo "$setid" >&2
    exit 1
  fi
  echo "check-unprivileged: ok  $service serves as uid 10001; /srv is read-only to it; no setuid programs"
done

[[ " ${services[*]} " == *" app "* ]] || exit 0

docker compose "$@" stop app >/dev/null
container="$(docker compose "$@" ps -aq app)"
code="$(docker inspect -f '{{.State.ExitCode}}' "$container")"
# Read first: grep -q quits at the first match, and with pipefail the write
# that fails behind it would count as a missing line.
logs="$(docker logs --tail 20 "$container" 2>&1)"
if [ "$code" != 0 ] || ! grep -q 'flushed .* exiting' <<<"$logs"; then
  echo "check-unprivileged: the app did not shut down cleanly on docker stop (exit $code)" >&2
  docker logs --tail 5 "$container" >&2
  exit 1
fi
echo "check-unprivileged: ok  docker stop reaches the app, which exits cleanly"
docker compose "$@" up -d --wait app >/dev/null
