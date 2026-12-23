// App Windows "Escalas" — processo principal (Electron)
const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");

const USER = () => app.getPath("userData");
const CFG = () => path.join(USER(), "config.json");
const CHAVES = () => path.join(USER(), "motoristas-chaves.json");

function lerJSON(f, def) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return def; } }
function gravarJSON(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), "utf8");
  fs.renameSync(tmp, f);
}
function cfg() {
  const c = lerJSON(CFG(), {});
  if (!c.pastaTrabalho) c.pastaTrabalho = path.join(app.getPath("documents"), "Escalas");
  if (!c.servidorUrl) c.servidorUrl = "";
  if (!c.servidorToken) c.servidorToken = "";
  return c;
}
function primeiraVez() {
  const c = cfg();
  fs.mkdirSync(c.pastaTrabalho, { recursive: true });
  const tem = fs.readdirSync(c.pastaTrabalho).some((f) => /^semana-.*\.json$/.test(f));
  if (!tem) {
    const base = path.join(__dirname, "app", "dados");
    if (fs.existsSync(base)) for (const f of fs.readdirSync(base)) fs.copyFileSync(path.join(base, f), path.join(c.pastaTrabalho, f));
  }
  gravarJSON(CFG(), c);
}

function criarJanela() {
  const w = new BrowserWindow({
    width: 1500, height: 950, title: `Escalas FlixBus (VPS) — v${app.getVersion()}`,
    icon: path.join(__dirname, "app", "icone.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  w.setMenuBarVisibility(false);
  w.loadFile(path.join(__dirname, "app", "index.html"));
  w.on("close", (e) => {
    if (w.__podeFechar) return;
    e.preventDefault();
    w.webContents.send("pedir-fecho");
  });
  ipcMain.removeHandler("fechar");
  ipcMain.handle("fechar", () => { w.__podeFechar = true; w.close(); });
  ipcMain.removeHandler("app:versao");
  ipcMain.handle("app:versao", () => app.getVersion());
}

app.whenReady().then(() => { primeiraVez(); criarJanela(); });
app.on("window-all-closed", () => app.quit());

// ---------- configuração ----------
ipcMain.handle("cfg:get", () => cfg());
ipcMain.handle("cfg:set", (_e, c) => { gravarJSON(CFG(), Object.assign(cfg(), c)); return cfg(); });
ipcMain.handle("pasta:escolher", async (_e, titulo) => {
  const r = await dialog.showOpenDialog({ title: titulo, properties: ["openDirectory", "createDirectory"] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("pasta:abrir", (_e, p) => shell.openPath(p));

// ---------- sincronização com o servidor (para a página de admin na web/telemóvel
// mexer nos mesmos dados): melhor esforço — se falhar (offline, servidor em baixo),
// a app continua a funcionar só com o ficheiro local, tal como antes.
async function servidorFetch(caminho, opcoes) {
  const c = cfg();
  if (!c.servidorUrl || !c.servidorToken) return null;
  try {
    const base = c.servidorUrl.replace(/\/+$/, "");
    const r = await fetch(`${base}${caminho}`, Object.assign({ headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.servidorToken}` } }, opcoes));
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}

// ---------- semanas ----------
ipcMain.handle("semanas:listar", () => {
  const c = cfg();
  if (!fs.existsSync(c.pastaTrabalho)) return [];
  return fs.readdirSync(c.pastaTrabalho).filter((f) => /^semana-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
});
// Lista as semanas que existem no servidor (não só as locais) — para um PC novo,
// sem nenhuma semana ainda na pasta de trabalho, conseguir ver e trazer uma.
ipcMain.handle("semanas:listarServidor", async () => {
  const c = cfg();
  if (!c.servidorUrl || !c.servidorToken) throw new Error("Configure primeiro o endereço e o código de acesso (token) do servidor.");
  const r = await servidorFetch("/api/admin/semanas");
  if (!r) throw new Error("Não foi possível ligar ao servidor. Verifique o endereço, o token e a ligação à internet.");
  return r; // [{ nome, inicio, editadoEm }]
});
// Traz uma semana do servidor para a pasta de trabalho local (sem precisar já de
// nenhuma semana aberta) — usado no mesmo caso de um PC novo.
ipcMain.handle("semana:transferir", async (_e, nome) => {
  const remota = await servidorFetch(`/api/admin/semanas/${nome}`);
  if (!remota) throw new Error("Não foi possível obter essa semana do servidor.");
  gravarJSON(path.join(cfg().pastaTrabalho, nome), remota);
  return remota;
});
ipcMain.handle("semana:ler", async (_e, nome) => {
  const local = lerJSON(path.join(cfg().pastaTrabalho, nome), null);
  // Se o servidor tiver esta semana (pode ter sido mudada na página de admin pelo
  // telemóvel), essa é que vale — e fica também gravada localmente.
  const remota = await servidorFetch(`/api/admin/semanas/${nome}`);
  if (remota) { gravarJSON(path.join(cfg().pastaTrabalho, nome), remota); return remota; }
  return local;
});
ipcMain.handle("semana:gravar", async (_e, semana) => {
  const c = cfg();
  const nome = `semana-${semana.inicio}.json`;
  gravarJSON(path.join(c.pastaTrabalho, nome), semana);
  // cópia de segurança local (sem Google Drive): guarda cada gravação com carimbo de hora
  const carimbo = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
  const copia = path.join(c.pastaTrabalho, "Copias de seguranca", `semana-${semana.inicio}_${carimbo}.json`);
  gravarJSON(copia, semana);
  gravarJSON(path.join(c.pastaTrabalho, "Copias de seguranca", "ultima", nome), semana);
  await servidorFetch(`/api/admin/semanas/${nome}`, { method: "PUT", body: JSON.stringify(semana) });
  return { nome, copia };
});

// ---------- palavras-passe (só as chaves derivadas, nunca a palavra-passe) ----------
ipcMain.handle("chaves:get", async () => {
  const remota = await servidorFetch("/api/admin/chaves");
  if (remota) { gravarJSON(CHAVES(), remota); return remota; }
  return lerJSON(CHAVES(), {});
});
ipcMain.handle("chaves:set", async (_e, ch) => {
  gravarJSON(CHAVES(), ch);
  const c = cfg();
  gravarJSON(path.join(c.pastaTrabalho, "Copias de seguranca", "motoristas-chaves.json"), ch);
  await servidorFetch("/api/admin/chaves", { method: "PUT", body: JSON.stringify(ch) });
  return true;
});

// ---------- publicar para os motoristas (via servidor próprio, por HTTP) ----------
// Cada publicação é um ficheiro NOVO: escala-AAAA-MM-DD_AAAAMMDD-HHMM.json
// (semana + momento da publicação). Alterações a meio da semana criam outra versão;
// nada é apagado. A app dos motoristas mostra sempre a versão mais recente de cada semana.
ipcMain.handle("publicar", async (_e, { escala, cofre }) => {
  const c = cfg();
  if (!c.servidorUrl || !c.servidorToken) throw new Error("Configure o endereço e o código do servidor nas Definições.");
  const d = new Date(escala.publicadoEm), z = (n) => String(n).padStart(2, "0");
  const nome = `escala-${escala.inicio}_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.json`;
  const conteudo = { formato: "escalas-semana-v1", inicio: escala.inicio, publicadoEm: escala.publicadoEm, escala, cofre };

  const base = c.servidorUrl.replace(/\/+$/, "");
  const resp = await fetch(`${base}/api/publicar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.servidorToken}` },
    body: JSON.stringify({ nome, conteudo }),
  });
  if (!resp.ok) {
    let msg = `Falha ao publicar (HTTP ${resp.status})`;
    try { const j = await resp.json(); if (j && j.erro) msg = j.erro; } catch {}
    throw new Error(msg);
  }

  // guarda também uma cópia local, para referência/segurança
  gravarJSON(path.join(c.pastaTrabalho, "Copias de seguranca", "publicado", nome), conteudo);
  return `${base}/api/publicado/${nome}`;
});

// ---------- código de admin da página web (separado do token do .exe) ----------
// Só este programa (com o seu TOKEN_ADMIN) pode definir/mudar este código no servidor;
// a página de admin na web nunca usa nem vê o TOKEN_ADMIN, só este código próprio.
ipcMain.handle("senha-web:definir", async (_e, senha) => {
  const c = cfg();
  if (!c.servidorUrl || !c.servidorToken) throw new Error("Configure primeiro o endereço e o código de acesso (token) do servidor.");
  const base = c.servidorUrl.replace(/\/+$/, "");
  const resp = await fetch(`${base}/api/admin/senha-web`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${c.servidorToken}` },
    body: JSON.stringify({ senha }),
  });
  if (!resp.ok) {
    let msg = `Falha ao guardar (HTTP ${resp.status})`;
    try { const j = await resp.json(); if (j && j.erro) msg = j.erro; } catch {}
    throw new Error(msg);
  }
  return true;
});
// ---------- exportar PDFs (um por linha, para cópia de segurança/consulta fora da app) ----------
ipcMain.handle("exportar:pdfs", async (_e, { pasta, paginas }) => {
  const pastaTmp = fs.mkdtempSync(path.join(os.tmpdir(), "escalas-export-"));
  const resultados = [];
  try {
    for (const pg of paginas) {
      const ftmp = path.join(pastaTmp, "pagina.html");
      fs.writeFileSync(ftmp, pg.html, "utf8");
      const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
      try {
        await w.loadFile(ftmp);
        const buf = await w.webContents.printToPDF({
          landscape: true,
          pageSize: "A3",
          printBackground: true,
          margins: { marginType: "none" },
        });
        fs.writeFileSync(path.join(pasta, pg.nome), buf);
        resultados.push({ nome: pg.nome, ok: true });
      } catch (err) {
        resultados.push({ nome: pg.nome, ok: false, erro: String((err && err.message) || err) });
      } finally {
        w.destroy();
      }
    }
  } finally {
    fs.rmSync(pastaTmp, { recursive: true, force: true });
  }
  return resultados;
});

// ---------- Manutenção / Oficina: avarias reportadas pelos motoristas ----------
ipcMain.handle("avarias:listar", async () => {
  const c = cfg();
  if (!c.servidorUrl || !c.servidorToken) throw new Error("Configure primeiro o endereço e o código de acesso (token) do servidor.");
  const r = await servidorFetch("/api/admin/avarias");
  if (!r) throw new Error("Não foi possível ligar ao servidor. Verifique o endereço, o token e a ligação à internet.");
  return r;
});
ipcMain.handle("avarias:mudarEstado", async (_e, { id, estado }) => {
  const c = cfg();
  if (!c.servidorUrl || !c.servidorToken) throw new Error("Configure primeiro o endereço e o código de acesso (token) do servidor.");
  const r = await servidorFetch(`/api/admin/avarias/${id}`, { method: "PUT", body: JSON.stringify({ estado }) });
  if (!r) throw new Error("Não foi possível guardar o novo estado no servidor.");
  return r;
});

// ---------- Confirmações (motorista confirma, na app dele, que viu o serviço) ----------
// Devolve, para uma semana, a versão atualmente publicada (para saber quais confirmações
// ainda contam) e a lista de quem já confirmou essa versão.
ipcMain.handle("confirmacoes:listar", async (_e, inicio) => {
  const c = cfg();
  if (!c.servidorUrl || !c.servidorToken) throw new Error("Configure primeiro o endereço e o código de acesso (token) do servidor.");
  const base = c.servidorUrl.replace(/\/+$/, "");
  let versaoAtual = null;
  try {
    const resp = await fetch(`${base}/api/publicado`);
    if (resp.ok) {
      const lista = await resp.json();
      for (const it of Array.isArray(lista) ? lista : []) {
        const m = it && it.nome && it.nome.match(/^escala-(\d{4}-\d{2}-\d{2})_([\d-]+)\.json$/);
        if (m && m[1] === inicio) { if (!versaoAtual || m[2] > versaoAtual) versaoAtual = m[2]; }
      }
    }
  } catch { /* sem versão publicada conhecida */ }
  const confirmacoes = await servidorFetch(`/api/admin/confirmacoes?semana=${encodeURIComponent(inicio)}`);
  if (confirmacoes === null) throw new Error("Não foi possível ligar ao servidor. Verifique o endereço, o token e a ligação à internet.");
  return { versaoAtual, confirmacoes };
});

// Devolve, por semana (inicio = "AAAA-MM-DD"), a data/hora da publicação mais recente
// — para a app mostrar "Publicada em ..." em vez de só um ✔ sem data.
ipcMain.handle("publicadas:listar", async () => {
  const c = cfg();
  if (!c.servidorUrl) return [];
  try {
    const base = c.servidorUrl.replace(/\/+$/, "");
    const resp = await fetch(`${base}/api/publicado`);
    if (!resp.ok) return [];
    const lista = await resp.json();
    const ficheiros = Array.isArray(lista) ? lista : Array.isArray(lista.ficheiros) ? lista.ficheiros : [];
    const porInicio = new Map();
    for (const it of ficheiros) {
      const nome = typeof it === "string" ? it : it && it.nome;
      if (!nome || !/^escala-\d{4}-\d{2}-\d{2}_[\d-]+\.json$/.test(nome)) continue;
      const inicio = nome.slice(7, 17);
      const modificado = (it && typeof it === "object" && it.modificado) || null;
      const atual = porInicio.get(inicio);
      if (!atual || (modificado && modificado > atual)) porInicio.set(inicio, modificado);
    }
    return [...porInicio.entries()].map(([inicio, modificado]) => ({ inicio, modificado }));
  } catch {
    return [];
  }
});

