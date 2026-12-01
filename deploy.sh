#!/usr/bin/env bash
# Corre isto no VPS sempre que quiseres atualizar o servidor (depois de um "git pull"
# aqui). Tudo — API e app Web — vive só neste repositório.
# Uso:  bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

echo "==> A atualizar este repositório (escalas-vps)…"
# Desfaz o carimbo do deploy anterior no sw.js antes do pull, para o
# "git pull --ff-only" nunca falhar por causa disso.
git checkout -- web/sw.js
git pull --ff-only

echo "==> A instalar dependências…"
npm install --omit=dev

echo "==> A gerar web/shared (cópia de shared/, não vai para o git)…"
node web/copiar.js

echo "==> A marcar esta versão no service worker (para o browser não ficar com ficheiros antigos e novos misturados)…"
sed -i "s/__BUILD__/$(git rev-parse --short HEAD)/" web/sw.js

echo "==> A reiniciar o serviço…"
sudo systemctl restart escalas-api
echo "==> Feito. Estado do serviço:"
sudo systemctl --no-pager status escalas-api | head -5
