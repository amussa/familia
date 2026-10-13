#!/usr/bin/env bash
# Backup diário (cron no servidor): 0 3 * * * /app/familia.app.co.mz/deploy/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="backups/$(date +%F)"
mkdir -p "$OUT"
sudo docker compose exec -T db pg_dump -U familia -Fc familia > "$OUT/familia.dump"
sudo docker compose cp app:/data/uploads "$OUT/uploads"
# mantém 30 dias
find backups -mindepth 1 -maxdepth 1 -type d -mtime +30 -exec rm -rf {} +
echo "Backup em $OUT"
