#!/usr/bin/env bash
# Release deploy:  local/CI build -> rsync to releases/<timestamp>/ -> health check -> atomic symlink switch.
#   deploy/deploy.sh                 build (./build.sh) then deploy
#   deploy/deploy.sh --no-build      deploy the existing public/
# Config (env or deploy/deploy.env):  SSH_TARGET=deploy@server  REMOTE_ROOT=/var/www/vwimpex  KEEP=3  SITE=https://vwimpex.com
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f deploy/deploy.env ]] && source deploy/deploy.env
: "${SSH_TARGET:?set SSH_TARGET=user@host}"; REMOTE_ROOT="${REMOTE_ROOT:-/var/www/vwimpex}"; KEEP="${KEEP:-3}"
REL="$(date +%Y%m%d-%H%M%S)"; DEST="$REMOTE_ROOT/releases/$REL"

if [[ "${1:-}" != "--no-build" ]]; then
  # Production build must NOT be noindex and must not cap products/lists
  unset HUGO_NOINDEX HUGO_PRODUCTS HUGO_LISTPAGES
  ./build.sh
fi
[[ -f public/robots.txt ]] || { echo "no public/robots.txt - build incomplete"; exit 1; }
grep -q '^Disallow: /$' public/robots.txt && { echo "ABORT: robots.txt blocks everything (HUGO_NOINDEX build)"; exit 1; }
N=$(find public -name '*.html' | wc -l); (( N > 230000 )) || { echo "ABORT: only $N html files (expected ~240k) - partial build"; exit 1; }
python3 deploy/convert_redirects.py

# disk check on the server (a release needs ~6 GB; hard links to the previous release cost nothing for unchanged files)
ssh "$SSH_TARGET" "df -P --output=avail -BG '$REMOTE_ROOT' | tail -1" | tr -dc 0-9 | { read A; (( A >= 8 )) || { echo "ABORT: only ${A} GB free on server"; exit 1; }; }

ssh "$SSH_TARGET" "mkdir -p '$REMOTE_ROOT/releases'"
PREV="$(ssh "$SSH_TARGET" "readlink -f '$REMOTE_ROOT/current' || true")"
LINK=(); [[ -n "$PREV" ]] && LINK=(--link-dest="$PREV")
echo "== rsync -> $DEST  (previous: ${PREV:-none})"
rsync -a --delete --human-readable --info=progress2 --exclude='/_redirects' --exclude='/serve.json' --exclude='/hugo_stats.json' "${LINK[@]}" public/ "$SSH_TARGET:$DEST/"

echo "== smoke test on the new release (before switching)"
ssh "$SSH_TARGET" "cd '$DEST' && test -f index.html && test -f sitemap-main.xml && test -f robots.txt && ! grep -q '^Disallow: /\$' robots.txt && test \$(ls product | wc -l) -gt 230000"

echo "== switch"
ssh "$SSH_TARGET" "ln -sfn '$DEST' '$REMOTE_ROOT/current.new' && mv -Tf '$REMOTE_ROOT/current.new' '$REMOTE_ROOT/current' && echo '$PREV' > '$REMOTE_ROOT/previous' \
  && sudo nginx -t && sudo systemctl reload nginx"
# old releases (keep the newest $KEEP, never the live one)
ssh "$SSH_TARGET" "cd '$REMOTE_ROOT/releases' && ls -1dt */ | tail -n +$((KEEP+1)) | while read d; do [ \"\$(readlink -f ../current)\" != \"\$(readlink -f \$d)\" ] && rm -rf \"\$d\"; done"
echo "== live: $REL   (rollback: deploy/rollback.sh)"
[[ -n "${SITE:-}" ]] && python3 deploy/check_sitemap.py "$SITE" --sample 300 || true
