#!/bin/sh
# Entrypoint of the app and the compiler image. Started as root, it hands the
# volumes to the unprivileged user aldine (uid 10001, group 0) and runs the
# service as that user. Earlier releases ran as root, so their volumes hold
# root-owned files; the first start gives them to aldine (own, below).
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

STAMP=.aldine-owner-v1

# Give one directory tree to aldine, in one walk. `shared` trees (DATA_DIR,
# which app and compiler both write) also get group write, as umask 002 would
# have made them; chmod skips symlinks because it would follow them out of the
# volume. Only the stamp, written after a walk that finished, marks a volume
# done: a walk cut short starts over on the next start. Both services walk
# DATA_DIR; the lock makes the second wait for the first, so neither serves
# a half-converted volume. ALDINE_SKIP_CHOWN=1 skips all of it.
own() {
  dir=$1 mode=$2
  [ -d "$dir" ] || return 0
  [ "${ALDINE_SKIP_CHOWN:-}" != 1 ] || return 0
  [ ! -e "$dir/$STAMP" ] || return 0
  (
    flock 9 || exit 1
    [ ! -e "$dir/$STAMP" ] || exit 0
    say "giving $dir to uid $RUN_UID (once; a large volume takes a while)"
    if [ "$mode" = shared ]; then
      find "$dir" \( ! \( ! -user "$RUN_UID" -o ! -group "$RUN_GID" \) -o -exec chown -h "$RUN_UID:$RUN_GID" {} + \) \
        ! -type l \( \( -type d ! -perm -g=rwx \) -o \( -type f -perm -u=w ! -perm -g=w \) \) \
        -exec chmod g+rwX {} + || exit 1
    else
      find "$dir" \( ! -user "$RUN_UID" -o ! -group "$RUN_GID" \) -exec chown -h "$RUN_UID:$RUN_GID" {} + || exit 1
    fi
    : > "$dir/$STAMP.new" && chown "$RUN_UID:$RUN_GID" "$dir/$STAMP.new" && mv "$dir/$STAMP.new" "$dir/$STAMP"
  ) 9>>"$dir/.aldine-owner.lock"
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
