#!/usr/bin/env bash
# Set who can use Cortex on the homelab, then restart the API.
#
#   bash scripts/homelab-set-access.sh you@gmail.com                 # you = admin
#   bash scripts/homelab-set-access.sh you@gmail.com friend@x.com    # + others who may sign in
#
# Edits deploy/homelab/env/api.env (the file the cortex-api container loads).
set -euo pipefail

if [[ $# -lt 1 || "$1" != *@* ]]; then
  echo "Usage: $0 <admin-email> [other-allowed-email ...]" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/deploy/homelab/env/api.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Not found: $ENV_FILE" >&2
  echo "Run this on the homelab server from the Cortex repo (e.g. cd ~/Documents/Cortex)." >&2
  exit 1
fi

admin="$(echo "$1" | tr '[:upper:]' '[:lower:]')"
shift
allowed="$(printf '%s,' "$@" | tr '[:upper:]' '[:lower:]' | sed 's/,$//')"

cp "$ENV_FILE" "$ENV_FILE.bak.$(date +%Y%m%d%H%M%S)"

set_var() {
  local key="$1" value="$2"
  if grep -qE "^#?\s*${key}=" "$ENV_FILE"; then
    sed -i -E "s|^#?\s*${key}=.*|${key}=${value}|" "$ENV_FILE"
  else
    printf '\n%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

set_var CORTEX_ADMIN_EMAILS "$admin"
set_var CORTEX_ALLOWED_EMAILS "$allowed"

smtp_user="$(grep -E '^SMTP_USER=' "$ENV_FILE" | cut -d= -f2- || true)"
if [[ -n "$smtp_user" ]]; then
  set_var CORTEX_OTP_DEV_FALLBACK 0
  echo "SMTP is set up, so sign-in codes go by email. On-screen code turned off."
else
  echo "WARNING: SMTP_USER is empty, so sign-in codes can't be emailed."
  echo "         Left CORTEX_OTP_DEV_FALLBACK as it is. Set up SMTP (env/api.env.smtp.example)"
  echo "         or an authenticator app in Cortex Settings, then set CORTEX_OTP_DEV_FALLBACK=0."
fi

echo "Admin:   $admin"
echo "Allowed: ${allowed:-(admin only)}"

cd "$ROOT/deploy/homelab"
docker compose up -d cortex-api
echo "Restarted cortex-api. Backup of the old file is next to it (api.env.bak.*)."
