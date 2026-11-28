#!/usr/bin/env bash
# Build Station X and publish it to https://radio.evgeny.io (static files on the Cool Projects VM).
# Usage: npm run deploy   (DEPLOY_HOST and DEPLOY_KEY override the server and the SSH key)
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-ubuntu@130.61.248.252}"
KEY="${DEPLOY_KEY:-$HOME/Downloads/ssh 2/id_rsa}"
RSH="ssh -i '$KEY' -o IdentitiesOnly=yes"

npm run build
# New bundles first, so a page loaded mid-deploy still finds its files; then the rest, pruning old ones.
rsync -az -e "$RSH" dist/assets/ "$HOST:/var/www/radio/assets/"
rsync -az --delete -e "$RSH" dist/ "$HOST:/var/www/radio/"
echo "Deployed $(git rev-parse --short HEAD)$(git diff --quiet || echo ' + uncommitted changes') to https://radio.evgeny.io"
