#!/usr/bin/env bash
# Install / refresh nginx config + redirect map on the server (run when deploy/nginx/* changed, e.g. new 301s). One-time first install: see LAUNCH_PLAN.md section 1.
set -euo pipefail
cd "$(dirname "$0")/.."; [[ -f deploy/deploy.env ]] && source deploy/deploy.env; : "${SSH_TARGET:?}"
python3 deploy/convert_redirects.py
ssh "$SSH_TARGET" 'sudo mkdir -p /etc/nginx/vwimpex'
rsync -a --rsync-path='sudo rsync' deploy/nginx/redirects.map deploy/nginx/gone.map deploy/nginx/headers.conf "$SSH_TARGET:/etc/nginx/vwimpex/"
rsync -a --rsync-path='sudo rsync' deploy/nginx/vwimpex.conf "$SSH_TARGET:/etc/nginx/conf.d/vwimpex.conf"
ssh "$SSH_TARGET" 'sudo nginx -t && sudo systemctl reload nginx'
