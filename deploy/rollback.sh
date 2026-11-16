#!/usr/bin/env bash
# Rollback = point `current` back to the previous release (atomic, ~1 s). No rebuild.
#   deploy/rollback.sh              -> previous release
#   deploy/rollback.sh 20261120-1015 -> a specific release
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f deploy/deploy.env ]] && source deploy/deploy.env
: "${SSH_TARGET:?}"; REMOTE_ROOT="${REMOTE_ROOT:-/var/www/vwimpex}"
if [[ -n "${1:-}" ]]; then T="$REMOTE_ROOT/releases/$1"; else T="$(ssh "$SSH_TARGET" "cat '$REMOTE_ROOT/previous'")"; fi
[[ -n "$T" ]] || { echo "no previous release recorded"; exit 1; }
ssh "$SSH_TARGET" "test -d '$T' && CUR=\$(readlink -f '$REMOTE_ROOT/current') && ln -sfn '$T' '$REMOTE_ROOT/current.new' && mv -Tf '$REMOTE_ROOT/current.new' '$REMOTE_ROOT/current' && echo \"\$CUR\" > '$REMOTE_ROOT/previous' && sudo systemctl reload nginx"
echo "now live: $T"
