#!/usr/bin/env bash
# Corre isto no VPS sempre que quiseres atualizar o servidor (depois de um "git pull"
# aqui) ou só para ir buscar a versão mais recente da app Web ao repositório goonbus.
# Uso:  bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

echo "==> A atualizar este repositório (escalas-vps)…"
git pull --ff-only

echo "==> A instalar dependências…"
npm install --omit=dev

GOONBUS_TMP="$(mktemp -d)"
echo "==> A ir buscar a app Web mais recente ao repositório goonbus…"
git clone --depth 1 https://github.com/ruipica2025/goonbus "$GOONBUS_TMP"
rm -rf web
cp -r "$GOONBUS_TMP/escalas-app/web" ./web
rm -rf "$GOONBUS_TMP"

echo "==> A reiniciar o serviço…"
sudo systemctl restart escalas-api
echo "==> Feito. Estado do serviço:"
sudo systemctl --no-pager status escalas-api | head -5
