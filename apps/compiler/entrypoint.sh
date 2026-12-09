#!/bin/sh
# Entrypoint of the app and the compiler image. Started as root, it hands the
# volumes to the unprivileged user aldine (uid 10001, group 0) and runs the
# service as that user. Earlier releases ran as root, so their volumes hold
# root-owned files; every start gives back whatever is not aldine's yet (a
# `docker compose exec` as root can leave such files too).
#
# Both images use the same uid and group 0, and both set umask 002: whichever
# of the two runs as aldine or as root, the other can still write what it
# created. That keeps a mixed pair working (a compose file without the
# capabilities below, or a rollback to a release that ran as root).
#
# Dropping privileges needs CAP_CHOWN, CAP_DAC_OVERRIDE, CAP_FOWNER,
# CAP_SETUID and CAP_SETGID in the container; the service loses them with the
# exec below. CAP_KILL is for the init process (compose `init: true`), which
# stays root: without it, it cannot pass `docker stop`'s SIGTERM to the
# service, and the app is killed before it saves open documents.
# Without them, or with ALDINE_RUN_AS_ROOT=1, the service runs as root as
# before and says so. Started as another user (`docker run --user`), it
# changes nothing.
set -eu
umask 0002

RUN_UID=10001
RUN_GID=0

say() { echo "[entrypoint] $*" >&2; }

# Give one directory tree to aldine. `shared` trees (DATA_DIR, which app and
# compiler both write) also get group write, as umask 002 would have made them.
own() {
  dir=$1 mode=$2
  [ -d "$dir" ] || return 0
  find "$dir" \( ! -user "$RUN_UID" -o ! -group "$RUN_GID" \) -exec chown -h "$RUN_UID:$RUN_GID" {} + || return 1
  [ "$mode" = shared ] || return 0
  find "$dir" -type d ! -perm -g=rwx -exec chmod g+rwx {} + || return 1
  find "$dir" -type f -perm -u=w ! -perm -g=w -exec chmod g+w {} + || return 1
}

if [ "$(id -u)" = 0 ] && [ "${ALDINE_RUN_AS_ROOT:-}" != 1 ]; then
  if ! setpriv --reuid="$RUN_UID" --regid="$RUN_GID" --clear-groups true 2>/dev/null; then
    say "WARNING: running as root. Give the container cap_add CHOWN, DAC_OVERRIDE, FOWNER, KILL, SETUID and SETGID (docker-compose.yml shows how), or set ALDINE_RUN_AS_ROOT=1 to keep root and silence this."
  elif own "${DATA_DIR:-/data}" shared && own "${META_DIR:-}" private && own "${CACHE_DIR:-/srv/.cache}" private && own /home/aldine private; then
    export HOME=/home/aldine
    exec setpriv --reuid="$RUN_UID" --regid="$RUN_GID" --clear-groups --inh-caps=-all "$@"
  else
    say "WARNING: could not give the data volumes to uid $RUN_UID (a volume that refuses chown, such as NFS with root_squash?); running as root."
  fi
fi
# Still root: repositories aldine owns from an earlier start must stay usable,
# and git refuses a repository another user owns unless told otherwise.
if [ "$(id -u)" = 0 ] && command -v git >/dev/null 2>&1 && ! git config --global --get-all safe.directory 2>/dev/null | grep -qx '\*'; then
  git config --global --add safe.directory '*' || true
fi
exec "$@"
