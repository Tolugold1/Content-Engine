#!/usr/bin/env bash
# Runs on the server. Pulls the latest main and rebuilds the stack.
# The GitHub deploy key is locked to this script (see docs/RUNBOOK.md, "Auto-deploy").
set -euo pipefail

cd /opt/content-engine
git pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null

# Wait for the dashboard to answer before reporting success.
for attempt in $(seq 1 30); do
  if docker compose exec -T web node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    echo "Deployed $(git rev-parse --short HEAD): healthy"
    exit 0
  fi
  sleep 4
done
echo "Deployed $(git rev-parse --short HEAD) but the health check did not pass" >&2
docker compose ps >&2
exit 1
