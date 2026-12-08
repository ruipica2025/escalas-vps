/* App Web/PWA "Escalas" — só consulta (motoristas, incl. iPhone). Lê todas as semanas publicadas. */
"use strict";
const $ = (s) => document.querySelector(s);
const CR = window.EscalasCrypto, R = window.EscalasRender;
const K_SESSAO = "esc.sessao2";
const st = { sessao: null, ficheiros: [], semanaSel: null, semana: null, vista: "meu", linha: null, zoom: 0.8, avrTipo: null, avrLista: null };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const NOME_OK = /^escala-(\d{4}-\d{2}-\d{2})_([\d-]+)\.json$/;

// ---------------- guardar no telemóvel (IndexedDB: sem limite prático de tamanho) ----------------
const db = new Promise((res, rej) => {
  const r = indexedDB.open("escalas-versoes", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("ficheiros", { keyPath: "nome" });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function dbTx(modo, fn) {
  const d = await db;
  return new Promise((res, rej) => { const t = d.transaction("ficheiros", modo); const o = fn(t.objectStore("ficheiros")); t.oncomplete = () => res(o && o.result); t.onerror = () => rej(t.error); });
}
const dbTodos = () => dbTx("readonly", (s) => s.getAll());
const dbGravar = (v) => dbTx("readwrite", (s) => s.put(v));
const dbLimpar = () => dbTx("readwrite", (s) => s.clear());

// ---------------- servidor próprio (API, no mesmo endereço da app) ----------------
async function getJSON(u) {
  const r = await fetch(u, { cache: "no-store" });
  if (!r.ok) throw new Error(r.status === 404 ? "Não encontrado no servidor." : "Erro " + r.status + " no servidor.");
  return r.json();
}
async function listarServidor() {
  const j = await getJSON("api/publicado");
  return j.filter((f) => NOME_OK.test(f.nome)).map((f) => { const m = f.nome.match(NOME_OK); return { nome: f.nome, inicio: m[1], versao: m[2] }; });
}
const descarregar = (nome) => getJSON(`api/publicado/${encodeURIComponent(nome)}`);

/** Cada publicação é um ficheiro novo: traz só os que ainda não estão no telemóvel.
 *  Devolve as semanas (data de início) que receberam uma versão nova. */
async function sincronizar() {
  const remoto = await listarServidor();
  const local = new Set((await dbTodos()).map((f) => f.nome));
  const novas = new Set();
  for (const f of remoto) {
    if (local.has(f.nome)) continue;
    const c = await descarregar(f.nome);
    if (c.formato !== "escalas-semana-v1" || c.escala.publicacao !== c.cofre.publicacao) continue;
    await dbGravar({ nome: f.nome, inicio: f.inicio, versao: f.versao, conteudo: c });
    novas.add(f.inicio);
  }
  return [...novas];
}
/** st.ficheiros: uma entrada por semana (a versão mais recente), com as versões todas. */
async function carregarLocais() {
  const por = new Map();
  for (const f of await dbTodos()) { if (!por.has(f.inicio)) por.set(f.inicio, []); por.get(f.inicio).push(f); }
  st.ficheiros = [...por.entries()].map(([inicio, v]) => {
    v.sort((a, b) => (a.versao < b.versao ? 1 : -1));
    return { inicio, conteudo: v[0].conteudo, versoes: v };
  }).sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
}

// ---------------- entrar ----------------
$("#bEntrar").onclick = async () => {
  const nome = $("#iNome").value, pw = $("#iPass").value;
  $("#lErro").textContent = "";
  if (!nome.trim() || !pw) { $("#lErro").textContent = "Escolha o seu nome e escreva a palavra-passe."; return; }
  $("#bEntrar").disabled = true; $("#bEntrar").textContent = "A verificar…";
  try {
    try { await sincronizar(); } catch (e) { if (!(await dbTodos()).length) throw e; }
    await carregarLocais();
    if (!st.ficheiros.length) throw new Error("Ainda não há escalas publicadas.");
    // valida na semana mais recente e prepara as chaves para todas as semanas onde tem acesso
    const ses = await CR.entrar(st.ficheiros[0].conteudo.cofre, nome, pw);
    const chaves = { [ses.salt]: ses.chave };
    for (const f of st.ficheiros) for (const v of f.versoes) {
      const e = v.conteudo.cofre.entradas.find((x) => x.id === ses.id);
      if (e && !chaves[e.salt]) chaves[e.salt] = await CR.derivarChaveMotorista(pw, e.salt, e.iter);
    }
    st.sessao = { id: ses.id, nome: CR.normalizarNome(nome), chaves };
    localStorage.setItem(K_SESSAO, JSON.stringify(st.sessao));
    $("#iPass").value = "";
    st.semanaSel = null;
    await abrirSemanaSel();
    mostrarApp();
  } catch (e) { $("#lErro").textContent = e.message; }
  finally { $("#bEntrar").disabled = false; $("#bEntrar").textContent = "Entrar"; }
};

// ---------------- escolher e abrir semanas ----------------
function semanaDeHoje() {
  const hoje = new Date().toISOString().slice(0, 10);
  const lst = st.ficheiros.map((f) => f.inicio);
  const atual = lst.find((d) => { const f = new Date(d + "T12:00:00"); f.setDate(f.getDate() + 6); return d <= hoje && hoje <= f.toISOString().slice(0, 10); });
  return atual || lst.find((d) => d <= hoje) || lst[0];
}
async function abrirSemanaSel() {
  if (!st.semanaSel || !st.ficheiros.some((f) => f.inicio === st.semanaSel)) st.semanaSel = semanaDeHoje();
  const f = st.ficheiros.find((x) => x.inicio === st.semanaSel);
  st.semana = null; st.erroSemana = null;
  if (!f) return;
  const c = f.conteudo, e = c.cofre.entradas.find((x) => x.id === st.sessao.id);
  if (!e) { st.erroSemana = "Não tem acesso a esta semana."; return; }
  const chave = st.sessao.chaves[e.salt];
  if (!chave) {
    if (f === st.ficheiros[0]) { sairConta("A sua palavra-passe foi mudada. Entre de novo."); return; }
    st.erroSemana = "Esta semana foi publicada com outra palavra-passe sua. Peça à pessoa das escalas para a publicar de novo.";
    return;
  }
  try { st.semana = await CR.abrir(c.escala, c.cofre, { id: e.id, salt: e.salt, chave }); }
  catch (err) { st.erroSemana = err.message; }
  // versão anterior da mesma semana, só para saber se o serviço deste motorista mudou
  st.anterior = null;
  const ant = f.versoes[1];
  if (ant && st.semana) {
    const ea = ant.conteudo.cofre.entradas.find((x) => x.id === st.sessao.id);
    const ka = ea && st.sessao.chaves[ea.salt];
    if (ka) { try { st.anterior = await CR.abrir(ant.conteudo.escala, ant.conteudo.cofre, { id: ea.id, salt: ea.salt, chave: ka }); } catch (_) { /* sem comparação */ } }
  }
  const oficial = st.semana && st.semana.motoristas.find((m) => CR.normalizarNome(m) === st.sessao.nome);
  if (oficial) st.sessao.nomeMostrar = oficial;
}

// ---------------- Ajudas de Custo (linhas nacionais, a partir das escalas publicadas) ----------------
const AJ = window.EscalasAjudas;
function hojeAnoMes() { const d = new Date(); return { ano: d.getFullYear(), mes: d.getMonth() }; }
if (!st.ajudas) st.ajudas = hojeAnoMes();

/** Decifra uma semana (ficheiro) uma única vez e guarda em cache no próprio objeto. */
async function decifrarSemana(f) {
  if (f.decifrada !== undefined) return f.decifrada;
  const e = f.conteudo.cofre.entradas.find((x) => x.id === st.sessao.id);
  const chave = e && st.sessao.chaves[e.salt];
  if (!e || !chave) return (f.decifrada = null);
  try { return (f.decifrada = await CR.abrir(f.conteudo.escala, f.conteudo.cofre, { id: e.id, salt: e.salt, chave })); }
  catch (_) { return (f.decifrada = null); }
}
function chaveEditado(ano, mes) { return `esc.ajudas.${ano}-${String(mes + 1).padStart(2, "0")}.${st.sessao.nome}`; }
function carregarEditado(ano, mes) { try { return JSON.parse(localStorage.getItem(chaveEditado(ano, mes))) || {}; } catch (_) { return {}; } }
function gravarEditado(ano, mes, dados) { localStorage.setItem(chaveEditado(ano, mes), JSON.stringify(dados)); }

/** Gera as linhas do mês (um dia por linha), cruzando as escalas publicadas com os valores editados à mão. */
async function gerarAjudasCusto(ano, mes) {
  const nome = st.sessao.nomeMostrar || st.sessao.nome;
  const editado = carregarEditado(ano, mes);
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();
  const feriados = AJ.feriadosPT(ano, mes);
  const linhas = [];
  for (let d = 1; d <= diasNoMes; d++) {
    const data = new Date(ano, mes, d), iso = data.toISOString().slice(0, 10);
    const f = st.ficheiros.find((x) => {
      const ini = new Date(x.inicio + "T12:00:00"), fim = new Date(ini); fim.setDate(fim.getDate() + 6);
      return x.inicio <= iso && iso <= fim.toISOString().slice(0, 10);
    });
    let resumo = null, valores = { flixbus: 0, almoco: 0, jantar: 0, plus: 0 }, erro = null;
    if (!f) erro = "Sem escala publicada para este dia.";
    else {
      const semana = await decifrarSemana(f);
      if (!semana) erro = "Não foi possível abrir a semana deste dia.";
      else {
        const idx = Math.round((data - new Date(f.inicio + "T12:00:00")) / 86400000);
        resumo = AJ.resumoDia(semana, semana.dias[idx], nome);
        valores = AJ.regrasNacionais(resumo);
      }
    }
    const ed = editado[iso] || {};
    linhas.push({
      dia: d, iso, erro,
      folga: resumo ? resumo.folga : false,
      linha: resumo && !resumo.folga ? resumo.linhas.join("+") : "",
      servico: resumo && !resumo.folga ? resumo.horaInicio : "",
      almoco: ed.almoco != null ? ed.almoco : valores.almoco,
      jantar: ed.jantar != null ? ed.jantar : valores.jantar,
      flixbus: ed.flixbus != null ? ed.flixbus : valores.flixbus + valores.plus,
      outros: ed.outros != null ? ed.outros : 0,
      nota: ed.nota != null && ed.nota !== "" ? ed.nota : (feriados.includes(d) ? "feriado" : ""),
    });
  }
  return linhas;
}

const MESES_PT = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const num = (v) => { const n = Number(String(v).replace(",", ".")); return isNaN(n) ? 0 : n; };
const euro = (v) => v.toFixed(2).replace(".", ",") + " €";

const AJUDAS_FLIX_MAX = 300; // teto mensal do prémio FlixBus
function somatorio(linhas) {
  const s = { almoco: 0, jantar: 0, flixbus: 0, outros: 0 };
  linhas.forEach((l) => { s.almoco += num(l.almoco); s.jantar += num(l.jantar); s.flixbus += num(l.flixbus); s.outros += num(l.outros); });
  s.flixbus = Math.min(s.flixbus, AJUDAS_FLIX_MAX);
  return s;
}

async function mostrarAjudas() {
  const v = $("#vista");
  v.innerHTML = `<div class="vazio">A calcular…</div>`;
  const { ano, mes } = st.ajudas;
  const linhas = await gerarAjudasCusto(ano, mes);
  st.ajudasLinhas = linhas;
  const s = somatorio(linhas);
  const total = s.almoco + s.jantar + s.flixbus + s.outros;
  v.innerHTML = `
    <div class="ajudas">
      <div class="aj-cab">
        <button data-am="-1">←</button>
        <b>${MESES_PT[mes]} ${ano}</b>
        <button data-am="1">→</button>
      </div>
      <table class="aj-tab">
        <thead><tr><th>Dia</th><th>Linha</th><th>Serviço</th><th>Almoço</th><th>Jantar</th><th>FlixBus</th><th>Outros</th><th>Nota</th></tr></thead>
        <tbody>
          ${linhas.map((l) => `<tr data-dia="${l.dia}">
            <td>${l.dia}</td>
            <td>${l.folga ? "folga" : esc(l.linha)}</td>
            <td>${esc(l.servico)}${l.erro ? `<span class="aj-erro" title="${esc(l.erro)}">⚠</span>` : ""}</td>
            <td><input data-c="almoco" inputmode="decimal" value="${l.almoco}"></td>
            <td><input data-c="jantar" inputmode="decimal" value="${l.jantar}"></td>
            <td><input data-c="flixbus" inputmode="decimal" value="${l.flixbus}"></td>
            <td><input data-c="outros" inputmode="decimal" value="${l.outros}"></td>
            <td><input data-c="nota" value="${esc(l.nota)}" placeholder="ex.: Guimarães"></td>
          </tr>`).join("")}
        </tbody>
        <tfoot>
          <tr><td colspan="3">Somatório</td><td>${euro(s.almoco)}</td><td>${euro(s.jantar)}</td><td>${euro(s.flixbus)}</td><td>${euro(s.outros)}</td><td></td></tr>
          <tr class="aj-total"><td colspan="6">TOTAL</td><td colspan="2">${euro(total)}</td></tr>
        </tfoot>
      </table>
      <button id="bExportarAjudas" class="btn-primario">Exportar (.xlsx)</button>
      <p class="nota">Linha e Serviço vêm das escalas publicadas. Os valores a dinheiro podes corrigir à mão; os feriados já vêm marcados na Nota — folgas, férias ou deslocações escreve lá à mão.</p>
    </div>`;
}
function guardarCampoAjudas(dia, campo, valor) {
  const { ano, mes } = st.ajudas, l = st.ajudasLinhas.find((x) => x.dia === dia);
  if (!l) return;
  const editado = carregarEditado(ano, mes);
  editado[l.iso] = editado[l.iso] || {};
  editado[l.iso][campo] = campo === "nota" ? valor : num(valor);
  gravarEditado(ano, mes, editado);
}
function exportarAjudasXLSX() {
  const { ano, mes } = st.ajudas, linhas = st.ajudasLinhas, s = somatorio(linhas);
  const total = s.almoco + s.jantar + s.flixbus + s.outros;
  const nome = st.sessao.nomeMostrar || st.sessao.nome;
  const rows = [
    [{ v: "Ajudas de Custo", bold: true, center: true, merge: 8 }],
    [{ v: "Mês", bold: true }, { v: `${MESES_PT[mes]} ${ano}`, merge: 2 }, { v: "Nome", bold: true }, { v: nome, merge: 4 }],
    [{ v: "" }, { v: "LINHA", bold: true, center: true }, { v: "SERVIÇO", bold: true, center: true },
      { v: "ALMOÇO", bold: true, center: true }, { v: "JANTAR", bold: true, center: true },
      { v: "FLIXBUS", bold: true, center: true }, { v: "OUTROS", bold: true, center: true },
      { v: "NOTA", bold: true, center: true }],
  ];
  linhas.forEach((l) => {
    rows.push([
      { v: l.dia, center: true },
      { v: l.folga ? "folga" : l.linha, center: true },
      { v: l.servico, center: true },
      { v: num(l.almoco), center: true, money: true },
      { v: num(l.jantar), center: true, money: true },
      { v: num(l.flixbus), center: true, money: true },
      { v: num(l.outros), center: true, money: true },
      { v: l.nota || "" },
    ]);
  });
  rows.push([
    { v: "Somatório", bold: true }, { v: "" }, { v: "" },
    { v: s.almoco, bold: true, center: true, money: true },
    { v: s.jantar, bold: true, center: true, money: true },
    { v: s.flixbus, bold: true, center: true, money: true },
    { v: s.outros, bold: true, center: true, money: true },
  ]);
  rows.push([{ v: "TOTAL", bold: true }, { v: total, bold: true, center: true, money: true }]);
  const bytes = window.MiniXlsx.build(rows, {
    sheetName: `${MESES_PT[mes]} ${ano}`.slice(0, 31),
    colWidths: [6, 11, 10, 10, 10, 10, 10, 22],
  });
  const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = `AjudasCusto-${ano}-${String(mes + 1).padStart(2, "0")}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------------- Avarias ----------------
const TIPOS_AVARIA = ["carroçaria", "elétrico", "mecânico"];
async function mostrarAvarias() {
  const v = $("#vista");
  const nome = st.sessao.nomeMostrar || st.sessao.nome;
  v.innerHTML = `
    <div class="avarias">
      <div class="avr-form">
        <label>Tipo</label>
        <div class="avr-tipos">${TIPOS_AVARIA.map((t) => `<button type="button" class="avr-tipo${st.avrTipo === t ? " sel" : ""}" data-tipo="${esc(t)}">${esc(t)}</button>`).join("")}</div>
        <label for="avrMatricula">Matrícula do autocarro</label>
        <input id="avrMatricula" placeholder="Ex.: 23-BQ-36-CV">
        <label for="avrDescricao">Descrição</label>
        <textarea id="avrDescricao" rows="4" placeholder="O que aconteceu, onde, ruídos, luzes acesas, etc."></textarea>
        <button id="avrEnviar" class="avr-enviar">Enviar</button>
        <div id="avrMsg" class="erro-msg"></div>
      </div>
      <h3>As minhas avarias</h3>
      <div id="avrLista">A carregar…</div>
    </div>`;
  carregarMinhasAvarias(nome);
}
async function carregarMinhasAvarias(nome) {
  const el = $("#avrLista");
  try {
    const r = await fetch("api/avarias/minhas?nome=" + encodeURIComponent(nome), { cache: "no-store" });
    const lista = await r.json();
    if (!r.ok) throw new Error(lista.erro || "Erro no servidor.");
    st.avrLista = lista;
    el.innerHTML = lista.length ? lista.map((a) => {
      const data = new Date(a.data).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });
      return `<div class="avr-item">
        <div class="avr-linha1"><span>${esc(a.tipo)}${a.matricula ? " · " + esc(a.matricula) : ""}</span><span class="avr-estado ${esc(a.estado.replace(" ", "-"))}">${esc(a.estado)}</span></div>
        <div class="avr-meta">${data}</div>
        <div class="avr-desc">${esc(a.descricao)}</div>
      </div>`;
    }).join("") : `<div class="vazio">Ainda não comunicaste nenhuma avaria.</div>`;
  } catch (e) {
    el.innerHTML = `<div class="vazio">${esc(e.message)}</div>`;
  }
}
async function enviarAvaria() {
  const nome = st.sessao.nomeMostrar || st.sessao.nome;
  const matricula = $("#avrMatricula").value.trim();
  const descricao = $("#avrDescricao").value.trim();
  const msg = $("#avrMsg");
  msg.textContent = "";
  if (!st.avrTipo) { msg.textContent = "Escolhe o tipo de avaria."; return; }
  if (!descricao) { msg.textContent = "Descreve a avaria."; return; }
  const btn = $("#avrEnviar");
  btn.disabled = true;
  try {
    const r = await fetch("api/avarias", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome, tipo: st.avrTipo, matricula, descricao }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro || "Erro no servidor.");
    st.avrTipo = null;
    toast("Avaria enviada.", true);
    mostrarAvarias();
  } catch (e) {
    msg.textContent = e.message;
  } finally {
    btn.disabled = false;
  }
}

// ---------------- ecrãs ----------------
let listaMotoristasCarregada = false;
async function carregarListaMotoristas() {
  if (listaMotoristasCarregada) return;
  const sel = $("#iNome");
  try {
    const r = await fetch("api/motoristas");
    if (!r.ok) throw new Error("falhou");
    const nomes = await r.json();
    sel.innerHTML = '<option value="" disabled selected>Escolha o seu nome…</option>' +
      nomes.map((n) => `<option value="${n.replace(/"/g, "&quot;")}">${n}</option>`).join("");
    listaMotoristasCarregada = true;
  } catch (_) {
    sel.innerHTML = '<option value="" disabled selected>Sem ligação — tente novamente</option>';
  }
}
function mostrarLogin(msg) {
  $("#vApp").hidden = true; $("#vLogin").hidden = false; $("#lErro").textContent = msg || "";
  carregarListaMotoristas();
}
$("#iNome").addEventListener("focus", () => { if (!listaMotoristasCarregada) carregarListaMotoristas(); });
function mostrarApp() {
  $("#vLogin").hidden = true; $("#vApp").hidden = false;
  $("#hNome").textContent = st.sessao.nomeMostrar || st.sessao.nome;
  $("#hSemana").innerHTML = st.ficheiros.length
    ? `<select id="selSemana">${st.ficheiros.map((f) => `<option value="${f.inicio}"${f.inicio === st.semanaSel ? " selected" : ""}>${esc(R.tituloSemana(f.inicio))}</option>`).join("")}</select>`
    : "";
  desenhar();
}
$("#hSemana").addEventListener("change", async (e) => { st.semanaSel = e.target.value; st.linha = null; await abrirSemanaSel(); mostrarApp(); });
function desenhar() {
  const v = $("#vista");
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("ativo", b.dataset.v === st.vista));
  if (st.vista === "avarias") { mostrarAvarias(); return; }
  if (!st.ficheiros.length) { v.innerHTML = `<div class="vazio">Ainda não há escalas publicadas.</div>`; return; }
  if (!st.semana) { v.innerHTML = `<div class="vazio">${esc(st.erroSemana || "Não foi possível abrir esta semana.")}</div>`; return; }
  if (st.vista === "meu") { v.innerHTML = avisoMudanca() + R.meuServico(st.semana, st.sessao.nomeMostrar || st.sessao.nome); return; }
  if (st.vista === "ajudas") { mostrarAjudas(); return; }
  if (!st.linha) {
    v.innerHTML = `<div class="lista-linhas">` + st.semana.linhas.map((l) =>
      `<button data-l="${esc(l.codigo)}">Linha ${esc(l.codigo)}<span>${esc(l.titulo.replace(/^L(INHA)?\s*\d+\s*-?\s*/i, ""))}</span></button>`).join("") + `</div>`;
    return;
  }
  v.innerHTML = `<div class="barra-folha"><button data-acao="voltar">← Linhas</button><button data-acao="menos">−</button><button data-acao="mais">+</button></div>
    <div class="folha-wrap"><div class="folha-zoom">${R.folhaLinha({ semana: st.semana, editar: false }, st.linha, "shared/img/")}</div></div>`;
  ajustarZoom();
}
/** "O seu serviço mudou": compara o serviço deste motorista com a versão anterior da semana. */
function avisoMudanca() {
  if (!st.anterior) return "";
  const nome = st.sessao.nomeMostrar || st.sessao.nome, sep = '<div class="dia-card">';
  const novo = R.meuServico(st.semana, nome).split(sep), velho = R.meuServico(st.anterior, nome).split(sep);
  const dias = [];
  for (let i = 1; i < novo.length; i++) if (novo[i] !== velho[i]) dias.push(R.rotuloDia(st.semana.inicio, i - 1));
  return dias.length ? `<div class="toast mudou">O seu serviço mudou: ${esc(dias.join(", "))}</div>` : "";
}
function ajustarZoom() {
  const z = $(".folha-zoom"); if (!z) return;
  const f = z.firstElementChild;
  z.style.transform = `scale(${st.zoom})`;
  z.parentElement.style.height = (window.innerHeight - 170) + "px";
  z.style.width = f.scrollWidth + "px"; z.style.height = f.scrollHeight + "px";
  z.style.marginRight = (f.scrollWidth * (st.zoom - 1)) + "px";
  z.style.marginBottom = (f.scrollHeight * (st.zoom - 1)) + "px";
}
document.querySelector("nav").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; st.vista = b.dataset.v; st.linha = null; desenhar(); };
$("#vista").onclick = (e) => {
  const l = e.target.closest("[data-l]"); if (l) { st.linha = l.dataset.l; desenhar(); return; }
  const am = e.target.closest("[data-am]");
  if (am) {
    const d = new Date(st.ajudas.ano, st.ajudas.mes + Number(am.dataset.am), 1);
    st.ajudas = { ano: d.getFullYear(), mes: d.getMonth() };
    mostrarAjudas();
    return;
  }
  if (e.target.closest("#bExportarAjudas")) { exportarAjudasXLSX(); return; }
  const tipoBtn = e.target.closest(".avr-tipo");
  if (tipoBtn) { st.avrTipo = tipoBtn.dataset.tipo; document.querySelectorAll(".avr-tipo").forEach((b) => b.classList.toggle("sel", b === tipoBtn)); return; }
  if (e.target.closest("#avrEnviar")) { enviarAvaria(); return; }
  const a = e.target.closest("[data-acao]"); if (!a) return;
  if (a.dataset.acao === "voltar") { st.linha = null; desenhar(); }
  if (a.dataset.acao === "mais") { st.zoom = Math.min(2, st.zoom + 0.15); ajustarZoom(); }
  if (a.dataset.acao === "menos") { st.zoom = Math.max(0.35, st.zoom - 0.15); ajustarZoom(); }
};
$("#vista").addEventListener("change", (e) => {
  const i = e.target.closest("input[data-c]"); if (!i) return;
  const tr = i.closest("tr[data-dia]"); if (!tr) return;
  guardarCampoAjudas(Number(tr.dataset.dia), i.dataset.c, i.value);
});
function toast(msg, ok) { const t = $("#aviso"); t.textContent = msg; t.className = "toast" + (ok ? " ok" : ""); t.hidden = !msg; }
$("#bMenu").onclick = () => { $("#menu").hidden = !$("#menu").hidden; };
function sairConta(msg) { localStorage.removeItem(K_SESSAO); st.sessao = null; st.semana = null; $("#menu").hidden = true; mostrarLogin(msg); }
$("#bSair").onclick = async () => {
  if (!confirm("Sair desta conta? As escalas guardadas neste telemóvel são apagadas.")) return;
  await dbLimpar(); sairConta();
};
$("#bAtualizar").onclick = () => atualizar(true);
async function atualizar(manual) {
  if (manual) toast("A procurar escalas novas…");
  try {
    const novas = await sincronizar();
    await carregarLocais(); await abrirSemanaSel();
    if (st.sessao) mostrarApp();
    toast(manual ? (novas.length ? "Escalas atualizadas." : "Já tem tudo atualizado.") : "", true);
  } catch (e) {
    toast(manual ? e.message : "Sem ligação: a mostrar as escalas guardadas no telemóvel.");
  }
}

// ---------------- arranque ----------------
(async function () {
  try { st.sessao = JSON.parse(localStorage.getItem(K_SESSAO)); } catch (_) { st.sessao = null; }
  if (!st.sessao) return mostrarLogin();
  await carregarLocais(); await abrirSemanaSel();
  if (!st.sessao) return;
  mostrarApp();
  atualizar(false);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && st.sessao) atualizar(false); });
})();
