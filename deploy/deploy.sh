#!/usr/bin/env bash
# Envia o código para o servidor e reconstrói os contentores.
# Uso: ./deploy/deploy.sh [utilizador@servidor] [directoria]
# Sem argumentos usa DEPLOY_HOST ou o ficheiro ssh.host (ex.: "ssh ubuntu@1.2.3.4").
set -euo pipefail

cd "$(dirname "$0")/.."
# servidor: argumento, variável DEPLOY_HOST, ou o ficheiro ssh.host (fora do git)
HOST="${1:-${DEPLOY_HOST:-$(grep -oE "[A-Za-z0-9._-]+@[A-Za-z0-9.-]+" ssh.host 2>/dev/null | head -1)}}"
DIR="${2:-/app/familia.app.co.mz}"
[ -n "$HOST" ] || { echo "Indique o servidor: ./deploy/deploy.sh utilizador@servidor (ou crie ssh.host)"; exit 1; }

echo "→ A enviar código para $HOST:$DIR"
ssh "$HOST" "mkdir -p '$DIR'"
rsync -az --delete \
  --exclude node_modules --exclude dist --exclude .env --exclude ssh.host \
  --exclude uploads --exclude backups --exclude .git --exclude .DS_Store \
  ./ "$HOST:$DIR/"

echo "→ A construir e arrancar"
ssh "$HOST" bash -s -- "$DIR" <<'REMOTE'
set -euo pipefail
cd "$1"
if [ ! -f .env ]; then
  echo "  a gerar .env com segredos novos"
  umask 077
  cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 24)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
APP_URL=https://familia.app.co.mz
APP_PORT=18090
ENV
fi
sudo docker compose up -d --build --remove-orphans
# chaves das notificações (Web Push): geradas uma vez, no servidor, direto para o .env
if ! grep -q '^VAPID_PRIVATE_KEY=' .env; then
  echo "  a gerar chaves das notificações"
  sudo docker compose run --rm --no-deps -T app node -e \
    "const k=require('web-push').generateVAPIDKeys();console.log('VAPID_PUBLIC_KEY='+k.publicKey+'\\nVAPID_PRIVATE_KEY='+k.privateKey)" >> .env
  sudo docker compose up -d
fi
sudo docker image prune -f >/dev/null
sleep 3
sudo docker compose ps
curl -fsS http://127.0.0.1:18090/api/health && echo "  ✓ app a responder"
REMOTE
