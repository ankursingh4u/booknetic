#!/usr/bin/env bash
# Nightly encrypted Postgres backup. Run from /opt/booknetic on the server (cron).
# Dumps the booknetic-db container, encrypts the dump with BACKUP_ENCRYPTION_KEY (from .env),
# and prunes backups older than 14 days. Never touches Coolify's own containers or data.
set -euo pipefail
cd "$(dirname "$0")"

source .env
if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  echo "BACKUP_ENCRYPTION_KEY is not set in .env — refusing to write an unencrypted backup" >&2
  exit 1
fi

BACKUP_DIR="$(dirname "$0")/backups"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
OUT="$BACKUP_DIR/booknetic-$STAMP.sql.enc"

echo "==> Dumping and encrypting to $OUT"
docker compose exec -T db pg_dump -U booknetic booknetic \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass "pass:$BACKUP_ENCRYPTION_KEY" -out "$OUT"

echo "==> Pruning backups older than 14 days"
find "$BACKUP_DIR" -name 'booknetic-*.sql.enc' -mtime +14 -delete

echo "==> Backup complete: $OUT"
