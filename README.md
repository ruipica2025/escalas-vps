# Escalas VPS

Servidor próprio para publicar e servir as escalas FlixBus, substituindo o
Google Drive + Cloudflare Worker. Não precisa de API key do Google, nem de
pastas partilhadas, nem de IDs de pasta — é só este servidor, com um token
secreto para publicar e leitura livre (os ficheiros já vêm cifrados).

Custo esperado: ~2-4 €/mês (o VPS mais barato de qualquer fornecedor chega).

## O que é cada ficheiro

- `index.js` — a API (publicar / listar / descarregar escalas) + serve a app Web.
- `web/` — a app Web dos motoristas (cópia própria, independente do repositório `goonbus`).
- `Caddyfile` — configuração do Caddy (HTTPS automático via Let's Encrypt).
- `escalas-api.service` — serviço systemd que mantém o `index.js` sempre a correr.
- `.env.example` — modelo das variáveis de ambiente (copiar para `.env`).
- `deploy.sh` — atualiza o servidor (`git pull` + reinicia o serviço). Tudo
  vive só aqui, não depende do `goonbus` para nada.

## Passo a passo (primeira instalação)

### 1. Criar o VPS

Qualquer destes serve (escolhe o mais barato, Ubuntu 22.04 ou 24.04):
Hetzner (CX22, ~€4/mês), DigitalOcean, Vultr, OVH, Contabo. Precisas de um IP
público e de acesso SSH (o próprio fornecedor dá-te a palavra-passe ou chave).

### 2. Dar-lhe um nome (grátis, sem comprar domínio)

Em [duckdns.org](https://www.duckdns.org) (login com conta Google), cria um
subdomínio à escolha, ex. `escalas-goonbus.duckdns.org`, e aponta-o para o IP
do VPS. Fica ativo em minutos.

### 3. Preparar o servidor (por SSH)

```bash
ssh root@TEU_IP

# Node.js
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt-get install -y nodejs git

# Caddy
apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy

# utilizador sem privilégios para correr a API
useradd -r -s /usr/sbin/nologin escalas || true
```

### 4. Clonar e configurar

```bash
mkdir -p /opt/escalas-vps && cd /opt/escalas-vps
git clone https://github.com/ruipica2025/escalas-vps.git .
cp .env.example .env
# gerar um token secreto e pôr no .env:
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
nano .env   # cola o token em TOKEN_ADMIN

chmod +x deploy.sh
bash deploy.sh   # vai falhar o "systemctl restart" na primeira vez, é normal — o serviço ainda não existe
```

### 5. Instalar o serviço systemd

```bash
cp escalas-api.service /etc/systemd/system/
chown -R escalas:escalas /opt/escalas-vps
systemctl daemon-reload
systemctl enable --now escalas-api
systemctl status escalas-api   # deve mostrar "active (running)"
```

### 6. Configurar o Caddy

Edita `/etc/caddy/Caddyfile` com o conteúdo deste `Caddyfile` (já com o teu
domínio DuckDNS), depois:

```bash
cp Caddyfile /etc/caddy/Caddyfile
systemctl reload caddy
```

Em menos de um minuto o Caddy obtém um certificado HTTPS válido sozinho.

### 7. Testar

Abre `https://escalas-goonbus.duckdns.org/api/estado` no browser — deve
responder `{"ok":true,"publicadas":0}`. E `https://escalas-goonbus.duckdns.org/`
deve mostrar a app Web (ainda sem nenhuma semana publicada).

## Atualizar depois

Sempre que houver alterações neste repositório (ex.: uma correção na app Web):

```bash
cd /opt/escalas-vps && bash deploy.sh
```

## App Windows (editor)

A pasta `editor/` tem a mesma app Windows que já existe no repositório
`goonbus` (não mexida), mas adaptada para publicar para este servidor por
HTTP em vez de usar o Google Drive:

- Nas **Definições**, em vez de uma pasta do Google Drive, agora há dois
  campos: **Endereço do servidor** (ex.: `https://goonbus.duckdns.org`) e
  **Código de acesso (token)** (o mesmo valor de `TOKEN_ADMIN` no `.env` do
  servidor).
- "Publicar" chama `POST /api/publicar` com esse token; "Semanas publicadas"
  lê de `GET /api/publicado`.
- Continua a guardar sempre uma cópia de segurança local, dentro da pasta de
  trabalho, em `Copias de seguranca/`.

Para gerar o `.exe`:
```
cd editor
npm install
npm run dist
```

## Falta ainda (próximos passos combinados)

- Adaptar `web/app.js` (aqui, neste repositório) para ler de
  `GET /api/publicado` e `GET /api/publicado/:nome` em vez da Google Drive
  API — já não precisa de `apiKey` nem `pastaId`.
- Criar o workflow do GitHub Actions deste repositório para construir e
  publicar o `.exe` automaticamente (como já acontece no `goonbus`).
- Opcional: uma segunda página de administração (editor por browser), para
  deixar de depender só do `.exe`.
