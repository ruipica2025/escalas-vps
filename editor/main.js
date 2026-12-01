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
    width: 1500, height: 950, title: "Escalas FlixBus (VPS)",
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

// ---------- semanas ----------
ipcMain.handle("semanas:listar", () => {
  const c = cfg();
  if (!fs.existsSync(c.pastaTrabalho)) return [];
  return fs.readdirSync(c.pastaTrabalho).filter((f) => /^semana-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse();
});
ipcMain.handle("semana:ler", (_e, nome) => lerJSON(path.join(cfg().pastaTrabalho, nome), null));
ipcMain.handle("semana:gravar", (_e, semana) => {
  const c = cfg();
  const nome = `semana-${semana.inicio}.json`;
  gravarJSON(path.join(c.pastaTrabalho, nome), semana);
  // cópia de segurança local (sem Google Drive): guarda cada gravação com carimbo de hora
  const carimbo = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
  const copia = path.join(c.pastaTrabalho, "Copias de seguranca", `semana-${semana.inicio}_${carimbo}.json`);
  gravarJSON(copia, semana);
  gravarJSON(path.join(c.pastaTrabalho, "Copias de seguranca", "ultima", nome), semana);
  return { nome, copia };
});

// ---------- palavras-passe (só as chaves derivadas, nunca a palavra-passe) ----------
ipcMain.handle("chaves:get", () => lerJSON(CHAVES(), {}));
ipcMain.handle("chaves:set", (_e, ch) => {
  gravarJSON(CHAVES(), ch);
  const c = cfg();
  gravarJSON(path.join(c.pastaTrabalho, "Copias de seguranca", "motoristas-chaves.json"), ch);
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

