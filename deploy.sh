#!/usr/bin/env bash
# Repeatable deploy: git pull, build, migrate, restart, verify health.
# Run from /opt/booknetic on the server. Never touches Coolify's own containers —
# this project's docker-compose.yml only attaches to the existing `coolify` network
# so Traefik can route to it; it doesn't start or modify Coolify's stack.
set -euo pipefail
cd "$(dirname "$0")"

echo "==> Pulling latest code"
git pull --ff-only

echo "==> Building images"
docker compose build app worker

echo "==> Running database migrations"
docker compose run --rm app node_modules/.bin/prisma migrate deploy

echo "==> Restarting services"
docker compose up -d --remove-orphans

echo "==> Waiting for health check"
sleep 3
if curl -sf https://booknetic.site/health > /dev/null; then
  echo "==> Deploy succeeded"
else
  echo "==> Health check failed — check logs with: docker compose logs app"
  exit 1
fi
