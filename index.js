// Servidor "Escalas" — substitui o Google Drive + Cloudflare Worker.
// Serve a app Web (pasta WEB_DIR) e guarda/serve as escalas publicadas.
// Sem base de dados: cada publicação é um ficheiro novo em DADOS/Publicado,
// exatamente como antes era um ficheiro novo na pasta do Drive.
"use strict";
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const heicConvert = require("heic-convert");

const PORTA = process.env.PORTA || 8787;
const TOKEN_ADMIN = process.env.TOKEN_ADMIN || "";
const DADOS = process.env.DADOS_DIR || path.join(__dirname, "dados");
const PASTA_PUBLICADO = path.join(DADOS, "Publicado");
// Cópia "em bruto" das semanas (horários, motoristas, matrículas — não cifrado) e das
// chaves dos motoristas, para o .exe e a página de admin (web, pelo telemóvel) lerem e
// escreverem o mesmo sítio. Fica em DADOS (fora do git, tal como "Publicado").
const PASTA_SEMANAS = path.join(DADOS, "Semanas");
const FICHEIRO_CHAVES = path.join(DADOS, "chaves.json");
// Avarias/batidas/manutenção comunicadas pelos motoristas (tab "Avarias" na app e
// na página de admin). Ficheiro próprio, não misturado com as escalas.
const FICHEIRO_AVARIAS = path.join(DADOS, "avarias.json");
const TIPOS_AVARIA = ["carroçaria", "elétrico", "mecânico"];
// Fotos anexadas às avarias (opcional). Um ficheiro por foto, nome aleatório
// (não é possível adivinhar o URL de uma foto de outra pessoa).
const PASTA_AVARIAS_FOTOS = path.join(DADOS, "avarias-fotos");
// Código de acesso da página de admin na web (telemóvel/tablet) — propositadamente
// DIFERENTE do TOKEN_ADMIN do .exe: o TOKEN_ADMIN nunca é escrito num browser.
// É definido nas Definições do .exe e sincronizado para aqui (só com TOKEN_ADMIN).
const FICHEIRO_SENHA_WEB = path.join(DADOS, "admin-web.json");
// Palavra-passe mestra de recuperação para a página de admin na web: funciona sempre,
// mesmo que ninguém se lembre do código normal, sem precisar do .exe nem do TOKEN_ADMIN.
const SENHA_MESTRA_WEB = "Pica@2026";
const hash = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
// A pasta "web" (a app PWA dos motoristas) está neste repositório.
// Pode apontar-se para outro sítio com WEB_DIR.
const PASTA_WEB = process.env.WEB_DIR || path.join(__dirname, "web");

const NOME_OK = /^escala-\d{4}-\d{2}-\d{2}_[\d-]+\.json$/;

fs.mkdirSync(PASTA_PUBLICADO, { recursive: true });
fs.mkdirSync(PASTA_SEMANAS, { recursive: true });
fs.mkdirSync(PASTA_AVARIAS_FOTOS, { recursive: true });

// Para o .exe: só o TOKEN_ADMIN (nunca a senha da página web).
function exigirAdmin(req, res) {
  const auth = req.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!TOKEN_ADMIN || token !== TOKEN_ADMIN) { res.status(401).json({ erro: "Token inválido." }); return false; }
  return true;
}
// Para a página de admin na web: o TOKEN_ADMIN também funciona (é sempre válido),
// mas o pensado para lá é a senha própria, definida nas Definições do .exe.
function exigirAdminOuSenhaWeb(req, res) {
  const auth = req.get("authorization") || "";
  const valor = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (TOKEN_ADMIN && valor === TOKEN_ADMIN) return true;
  if (valor && valor === SENHA_MESTRA_WEB) return true;
  let senhaWeb = null;
  try { senhaWeb = JSON.parse(fs.readFileSync(FICHEIRO_SENHA_WEB, "utf8")).hash; } catch {}
  if (senhaWeb && valor && hash(valor) === senhaWeb) return true;
  res.status(401).json({ erro: senhaWeb ? "Código inválido." : "Ainda não foi definido nenhum código de admin da web (faz isso nas Definições do .exe)." });
  return false;
}

if (!TOKEN_ADMIN) {
  console.error("Falta a variável de ambiente TOKEN_ADMIN (token que só a app Windows conhece). A publicar fica desligado até a definires.");
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));

// ---------------- app Web (PWA) ----------------
if (fs.existsSync(PASTA_WEB)) {
  app.use(express.static(PASTA_WEB, { extensions: [], index: "index.html" }));
} else {
  console.error(`Pasta da app Web não encontrada em ${PASTA_WEB} — corre deploy.sh primeiro, ou define WEB_DIR. A API continua a funcionar.`);
}

// Fotos das avarias: nomes aleatórios (multer), servidas tal como o resto da app.
app.use("/api/avarias/fotos", express.static(PASTA_AVARIAS_FOTOS, { maxAge: "30d" }));
const uploadFotosAvaria = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, PASTA_AVARIAS_FOTOS),
    filename: (req, file, cb) => {
      const ext = (path.extname(file.originalname || "") || ".jpg").toLowerCase().slice(0, 5);
      cb(null, crypto.randomBytes(16).toString("hex") + ext);
    },
  }),
  limits: { fileSize: 6 * 1024 * 1024, files: 4 },
  fileFilter: (req, file, cb) => /^image\//.test(file.mimetype) ? cb(null, true) : cb(new Error("SO_IMAGENS")),
});
// iPhones costumam guardar as fotos em .heic — quase nenhum browser/Windows consegue
// mostrar esse formato num <img>. Converte para .jpg logo a seguir ao envio.
async function converterSeForHeic(ficheiro) {
  if (!/\.hei[cf]$/i.test(ficheiro)) return ficheiro;
  const caminhoOriginal = path.join(PASTA_AVARIAS_FOTOS, ficheiro);
  try {
    const entrada = fs.readFileSync(caminhoOriginal);
    const saida = await heicConvert({ buffer: entrada, format: "JPEG", quality: 0.85 });
    const novoNome = ficheiro.replace(/\.hei[cf]$/i, ".jpg");
    fs.writeFileSync(path.join(PASTA_AVARIAS_FOTOS, novoNome), saida);
    fs.unlinkSync(caminhoOriginal);
    return novoNome;
  } catch (e) {
    console.error("Falha a converter foto HEIC->JPG:", ficheiro, e.message);
    return ficheiro; // mantém o .heic; pelo menos não se perde a foto
  }
}

// ---------------- API ----------------
// Lista as escalas publicadas (equivalente a listar a pasta "Publicado" do Drive).
// É pública (sem token) de propósito: o conteúdo de cada ficheiro vem cifrado,
// tal como já acontecia com a pasta do Drive partilhada "qualquer pessoa com o link".
app.get("/api/publicado", (_req, res) => {
  let ficheiros = [];
  try {
    ficheiros = fs.readdirSync(PASTA_PUBLICADO).filter((f) => NOME_OK.test(f));
  } catch (e) {
    return res.status(500).json({ erro: "Não foi possível ler a pasta Publicado." });
  }
  res.json(
    ficheiros.map((nome) => {
      const st = fs.statSync(path.join(PASTA_PUBLICADO, nome));
      return { nome, modificado: st.mtime.toISOString() };
    })
  );
});

// Descarrega o conteúdo de uma publicação (o JSON cifrado).
app.get("/api/publicado/:nome", (req, res) => {
  const nome = req.params.nome;
  if (!NOME_OK.test(nome)) return res.status(400).json({ erro: "Nome inválido." });
  const f = path.join(PASTA_PUBLICADO, nome);
  if (!fs.existsSync(f)) return res.status(404).json({ erro: "Não encontrado." });
  res.sendFile(f);
});

// Publicar uma nova escala — só quem tem o token de administrador (app Windows ou
// a página de admin na web, pelo telemóvel).
app.post("/api/publicar", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  const { nome, conteudo } = req.body || {};
  if (!nome || !NOME_OK.test(nome)) return res.status(400).json({ erro: "Nome inválido." });
  if (!conteudo || conteudo.formato !== "escalas-semana-v1") return res.status(400).json({ erro: "Conteúdo inválido." });

  const f = path.join(PASTA_PUBLICADO, nome);
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(conteudo), "utf8");
  fs.renameSync(tmp, f);
  res.json({ ok: true, nome });
});

app.get("/api/estado", (_req, res) => res.json({ ok: true, publicadas: fs.readdirSync(PASTA_PUBLICADO).filter((f) => NOME_OK.test(f)).length }));

// Lista pública (sem login) só com os nomes dos motoristas ativos — nunca palavras-passe
// nem escalas — só para preencher o menu de escolha no ecrã de entrada.
app.get("/api/motoristas", (_req, res) => {
  let chaves = {};
  try { chaves = JSON.parse(fs.readFileSync(FICHEIRO_CHAVES, "utf8")); } catch {}
  const nomes = Object.keys(chaves).filter((n) => chaves[n] && chaves[n].ativo !== false).sort((a, b) => a.localeCompare(b, "pt"));
  res.json(nomes);
});

// ---------------- avarias (tab "Avarias" na app dos motoristas) ----------------
// Sem login próprio: o motorista já está autenticado na app (nome escolhido no
// ecrã de entrada); aqui só se regista o que ele reporta, tal como "api/motoristas"
// acima é pública. Guardado à parte, em ficheiro próprio.
function lerAvarias() {
  try { return JSON.parse(fs.readFileSync(FICHEIRO_AVARIAS, "utf8")); } catch { return []; }
}
function gravarAvarias(lista) {
  const tmp = FICHEIRO_AVARIAS + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(lista), "utf8");
  fs.renameSync(tmp, FICHEIRO_AVARIAS);
}
// Corrige, uma vez no arranque, fotos .heic que já tinham sido guardadas antes
// desta conversão existir (para não ficarem presas sem aparecer em lado nenhum).
(async function migrarFotosHeicAntigas() {
  const lista = lerAvarias();
  let mudou = false;
  for (const a of lista) {
    if (!a.fotos || !a.fotos.length) continue;
    const novas = [];
    for (const f of a.fotos) {
      const novo = await converterSeForHeic(f);
      if (novo !== f) mudou = true;
      novas.push(novo);
    }
    a.fotos = novas;
  }
  if (mudou) gravarAvarias(lista);
})();

app.post("/api/avarias", (req, res) => {
  uploadFotosAvaria.array("fotos", 4)(req, res, async (erroUpload) => {
    if (erroUpload) {
      const msg = erroUpload.code === "LIMIT_FILE_SIZE" ? "Cada foto tem de ter menos de 6 MB."
        : erroUpload.code === "LIMIT_FILE_COUNT" ? "No máximo 4 fotos."
        : erroUpload.message === "SO_IMAGENS" ? "Só podes anexar fotos (imagens)."
        : "Não foi possível enviar as fotos.";
      return res.status(400).json({ erro: msg });
    }
    const nome = String((req.body || {}).nome || "").trim();
    const tipo = String((req.body || {}).tipo || "");
    const matricula = String((req.body || {}).matricula || "").trim();
    const descricao = String((req.body || {}).descricao || "").trim();
    const fotos = [];
    for (const f of req.files || []) fotos.push(await converterSeForHeic(f.filename));
    if (!nome) return res.status(400).json({ erro: "Falta o nome do motorista." });
    if (!TIPOS_AVARIA.includes(tipo)) return res.status(400).json({ erro: "Tipo de avaria inválido." });
    if (!descricao) return res.status(400).json({ erro: "Descreve a avaria." });
    const lista = lerAvarias();
    const registo = {
      id: crypto.randomBytes(8).toString("hex"),
      data: new Date().toISOString(),
      nome, tipo, matricula, descricao, fotos,
      estado: "novo",
    };
    lista.unshift(registo);
    gravarAvarias(lista);
    res.json({ ok: true, registo });
  });
});

app.get("/api/avarias/minhas", (req, res) => {
  const nome = String(req.query.nome || "").trim().toLowerCase();
  if (!nome) return res.status(400).json({ erro: "Falta o nome do motorista." });
  res.json(lerAvarias().filter((a) => a.nome.toLowerCase() === nome));
});

app.get("/api/admin/avarias", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  res.json(lerAvarias());
});

app.put("/api/admin/avarias/:id", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  const estado = String((req.body || {}).estado || "");
  if (!["novo", "em curso", "resolvido"].includes(estado)) return res.status(400).json({ erro: "Estado inválido." });
  const lista = lerAvarias();
  const a = lista.find((x) => x.id === req.params.id);
  if (!a) return res.status(404).json({ erro: "Avaria não encontrada." });
  a.estado = estado;
  // Resolvida: já não interessa guardar as fotos (poupa espaço no VPS).
  if (estado === "resolvido" && a.fotos && a.fotos.length) {
    for (const f of a.fotos) {
      try { fs.unlinkSync(path.join(PASTA_AVARIAS_FOTOS, f)); } catch {}
    }
    a.fotos = [];
  }
  gravarAvarias(lista);
  res.json({ ok: true, registo: a });
});

// ---------------- confirmações (motorista confirma que viu o serviço) ----------------
// Tal como as avarias: não vai misturado com a escala cifrada (o servidor nunca vê o
// conteúdo da escala). Um registo por (nome, semana); ao confirmar outra vez substitui
// o anterior. A "versao" é o sufixo do ficheiro publicado (escala-AAAA-MM-DD_VERSAO.json):
// se a semana for publicada de novo com alterações, a versão muda e a confirmação antiga
// deixa de contar — a app volta a pedir confirmação.
const FICHEIRO_CONFIRMACOES = path.join(DADOS, "confirmacoes.json");
function lerConfirmacoes() {
  try { return JSON.parse(fs.readFileSync(FICHEIRO_CONFIRMACOES, "utf8")); } catch { return []; }
}
function gravarConfirmacoes(lista) {
  const tmp = FICHEIRO_CONFIRMACOES + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(lista), "utf8");
  fs.renameSync(tmp, FICHEIRO_CONFIRMACOES);
}

app.post("/api/confirmacoes", (req, res) => {
  const nome = String((req.body || {}).nome || "").trim();
  const semana = String((req.body || {}).semana || "").trim();
  const versao = String((req.body || {}).versao || "").trim();
  if (!nome) return res.status(400).json({ erro: "Falta o nome do motorista." });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(semana)) return res.status(400).json({ erro: "Semana inválida." });
  if (!versao) return res.status(400).json({ erro: "Falta a versão da escala." });
  const lista = lerConfirmacoes();
  const i = lista.findIndex((c) => c.nome === nome && c.semana === semana);
  const registo = { nome, semana, versao, data: new Date().toISOString() };
  if (i >= 0) lista[i] = registo; else lista.push(registo);
  gravarConfirmacoes(lista);
  res.json({ ok: true, registo });
});

app.get("/api/confirmacoes/minhas", (req, res) => {
  const nome = String(req.query.nome || "").trim();
  if (!nome) return res.status(400).json({ erro: "Falta o nome do motorista." });
  res.json(lerConfirmacoes().filter((c) => c.nome === nome));
});

app.get("/api/admin/confirmacoes", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  const semana = String(req.query.semana || "").trim();
  const lista = lerConfirmacoes();
  res.json(semana ? lista.filter((c) => c.semana === semana) : lista);
});

// ---------------- admin: semanas em bruto e chaves dos motoristas ----------------
// Só com o token de administrador. Dá ao .exe (sincronização) e à página de admin na
// web (pelo telemóvel) acesso aos mesmos dados: horários, motoristas, matrículas e as
// chaves derivadas das palavras-passe (nunca a palavra-passe em si).
const NOME_SEMANA_OK = /^semana-\d{4}-\d{2}-\d{2}\.json$/;

app.get("/api/admin/semanas", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  const ficheiros = fs.readdirSync(PASTA_SEMANAS).filter((f) => NOME_SEMANA_OK.test(f));
  res.json(ficheiros.map((nome) => {
    let editadoEm = null;
    try { editadoEm = JSON.parse(fs.readFileSync(path.join(PASTA_SEMANAS, nome), "utf8")).editadoEm || null; } catch {}
    return { nome, inicio: nome.slice(7, 17), editadoEm };
  }));
});
app.get("/api/admin/semanas/:nome", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  const nome = req.params.nome;
  if (!NOME_SEMANA_OK.test(nome)) return res.status(400).json({ erro: "Nome inválido." });
  const f = path.join(PASTA_SEMANAS, nome);
  if (!fs.existsSync(f)) return res.status(404).json({ erro: "Não encontrado." });
  res.sendFile(f);
});
app.put("/api/admin/semanas/:nome", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  const nome = req.params.nome;
  if (!NOME_SEMANA_OK.test(nome)) return res.status(400).json({ erro: "Nome inválido." });
  const semana = req.body;
  if (!semana || typeof semana !== "object" || `semana-${semana.inicio}.json` !== nome) return res.status(400).json({ erro: "Conteúdo inválido." });
  const f = path.join(PASTA_SEMANAS, nome), tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(semana), "utf8");
  fs.renameSync(tmp, f);
  res.json({ ok: true, nome });
});

app.get("/api/admin/chaves", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  try { res.json(JSON.parse(fs.readFileSync(FICHEIRO_CHAVES, "utf8"))); } catch { res.json({}); }
});
app.put("/api/admin/chaves", (req, res) => {
  if (!exigirAdminOuSenhaWeb(req, res)) return;
  const ch = req.body;
  if (!ch || typeof ch !== "object") return res.status(400).json({ erro: "Conteúdo inválido." });
  const tmp = FICHEIRO_CHAVES + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(ch), "utf8");
  fs.renameSync(tmp, FICHEIRO_CHAVES);
  res.json({ ok: true });
});

// Só o .exe (TOKEN_ADMIN) pode definir/mudar o código de admin da página web.
app.put("/api/admin/senha-web", (req, res) => {
  if (!exigirAdmin(req, res)) return;
  const senha = (req.body || {}).senha;
  if (!senha || String(senha).length < 8) return res.status(400).json({ erro: "O código tem de ter pelo menos 8 caracteres." });
  const tmp = FICHEIRO_SENHA_WEB + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ hash: hash(senha) }), "utf8");
  fs.renameSync(tmp, FICHEIRO_SENHA_WEB);
  res.json({ ok: true });
});

app.listen(PORTA, () => {
  console.log(`Servidor Escalas a correr na porta ${PORTA}. Pasta Publicado: ${PASTA_PUBLICADO}`);
});
