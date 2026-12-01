#!/usr/bin/env bash
# Corre isto no VPS sempre que quiseres atualizar o servidor (depois de um "git pull"
# aqui). Tudo — API e app Web — vive só neste repositório.
# Uso:  bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

echo "==> A atualizar este repositório (escalas-vps)…"
git pull --ff-only

echo "==> A instalar dependências…"
npm install --omit=dev

echo "==> A reiniciar o serviço…"
sudo systemctl restart escalas-api
echo "==> Feito. Estado do serviço:"
sudo systemctl --no-pager status escalas-api | head -5
