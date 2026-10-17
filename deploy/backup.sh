#!/usr/bin/env bash
# Backup diário (crontab do ubuntu no servidor):
# 0 3 * * * /app/familia.app.co.mz/deploy/backup.sh >> /app/familia.app.co.mz/backups/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="backups/$(date +%F)"
mkdir -p "$OUT"
sudo docker compose exec -T db pg_dump -U familia -Fc familia > "$OUT/familia.dump"
rm -rf "$OUT/uploads"
sudo docker compose cp app:/data/uploads "$OUT/uploads"
# o cp cria tudo como root; sem isto a limpeza abaixo falha quando houver fotos
sudo chown -R "$(id -u):$(id -g)" "$OUT"
# mantém 30 dias
find backups -mindepth 1 -maxdepth 1 -type d -mtime +30 -exec rm -rf {} +
echo "Backup em $OUT"
