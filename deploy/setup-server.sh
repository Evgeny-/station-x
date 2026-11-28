#!/usr/bin/env bash
# One-off: install the nginx site for radio.evgeny.io on the Cool Projects VM and get its certificate.
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-ubuntu@130.61.248.252}"
KEY="${DEPLOY_KEY:-$HOME/Downloads/ssh 2/id_rsa}"
ssh_() { ssh -i "$KEY" -o IdentitiesOnly=yes "$HOST" "$@"; }

scp -i "$KEY" -o IdentitiesOnly=yes deploy/nginx-radio.conf "$HOST:/tmp/nginx-radio.conf"
ssh_ 'set -e
  sudo mkdir -p /var/www/radio && sudo chown ubuntu:ubuntu /var/www/radio
  sudo mv /tmp/nginx-radio.conf /etc/nginx/sites-enabled/radio
  sudo nginx -t && sudo systemctl reload nginx
  sudo certbot --nginx -d radio.evgeny.io --redirect --non-interactive
  sudo nginx -t && sudo systemctl reload nginx'
