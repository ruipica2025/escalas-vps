"use strict";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------------- navegação entre os 3 "ecrãs" desta página (sem recarregar) ----------------
function irPara(v) {
  document.querySelectorAll("#tabs4 button").forEach((b) => b.classList.toggle("ativo", b.dataset.v === v));
  $("#vMenu").hidden = v !== "menu";
  $("#vAvarias").hidden = v !== "avarias";
  $("#vManutencao").hidden = v !== "manutencao";
  $("main.pagina").classList.toggle("larga", v === "manutencao");
  if (v === "avarias") iniciarAvarias();
  if (v === "manutencao") iniciarManutencao();
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-v]");
  if (b) irPara(b.dataset.v);
});

// ---------------- Avarias (login: nome + a mesma palavra-passe da app das Escalas) ----------------
const CR = window.EscalasCrypto;
const K_NOME = "avr.nome";
let tipoSelecionado = null;
let avariasIniciado = false;

async function iniciarAvarias() {
  if (avariasIniciado) return;
  avariasIniciado = true;
  const sel = $("#iNome");
  try {
    const r = await fetch("api/motoristas");
    const nomes = await r.json();
    const guardado = localStorage.getItem(K_NOME);
    sel.innerHTML = '<option value="" disabled' + (guardado ? "" : " selected") + '>Escolhe o teu nome…</option>' +
      nomes.map((n) => `<option value="${esc(n)}"${n === guardado ? " selected" : ""}>${esc(n)}</option>`).join("");
  } catch {
    sel.innerHTML = '<option value="">Erro a carregar motoristas</option>';
  }
}

/** Vai buscar a publicação mais recente (escala cifrada + cofre), para validar a
 *  palavra-passe (CR.entrar) e, depois, decifrar a semana só para ler as matrículas. */
async function obterPublicacaoRecente() {
  const r = await fetch("api/publicado");
  const ficheiros = await r.json();
  if (!r.ok || !ficheiros.length) throw new Error("Ainda não há nenhuma escala publicada — não é possível validar a palavra-passe.");
  ficheiros.sort((a, b) => (a.modificado < b.modificado ? 1 : -1));
  const c = await fetch(`api/publicado/${encodeURIComponent(ficheiros[0].nome)}`);
  const j = await c.json();
  if (!c.ok) throw new Error(j.erro || "Erro no servidor.");
  return j;
}

function preencherMatriculas(lista) {
  const sel = $("#matricula");
  sel.innerHTML = '<option value="">(sem matrícula)</option>' +
    (lista || []).slice().sort().map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
}

$("#bEntrarAvr").addEventListener("click", async () => {
  const nome = $("#iNome").value;
  const pw = $("#iPass").value;
  const err = $("#avrLoginErro");
  err.textContent = "";
  if (!nome) { err.textContent = "Escolhe o teu nome."; return; }
  if (!pw) { err.textContent = "Escreve a tua palavra-passe."; return; }
  const btn = $("#bEntrarAvr");
  btn.disabled = true;
  try {
    const pub = await obterPublicacaoRecente();
    const sessao = await CR.entrar(pub.cofre, nome, pw); // lança erro se a password estiver errada
    localStorage.setItem(K_NOME, nome);
    $("#iPass").value = "";
    try {
      const semana = await CR.abrir(pub.escala, pub.cofre, sessao);
      preencherMatriculas(semana.matriculas);
    } catch (_) { preencherMatriculas([]); } // sem matrículas disponíveis, fica só "(sem matrícula)"
    mostrarAvrApp(nome);
  } catch (e) {
    err.textContent = e.message;
  } finally {
    btn.disabled = false;
  }
});
$("#iPass").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#bEntrarAvr").click(); });

function mostrarAvrApp(nome) {
  $("#avrLogin").hidden = true;
  $("#avrApp").hidden = false;
  carregarMinhasAvarias(nome);
}
document.querySelectorAll(".tipo-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    tipoSelecionado = btn.dataset.tipo;
    document.querySelectorAll(".tipo-btn").forEach((b) => b.classList.toggle("sel", b === btn));
  });
});
$("#fotos").addEventListener("change", () => {
  const ficheiros = [...$("#fotos").files].slice(0, 4);
  $("#fotosPreview").innerHTML = ficheiros.map((f) => `<img class="foto-mini" src="${URL.createObjectURL(f)}">`).join("");
});
$("#btnEnviar").addEventListener("click", async () => {
  const nome = $("#iNome").value;
  const matricula = $("#matricula").value.trim();
  const descricao = $("#descricao").value.trim();
  const msg = $("#avrMsg");
  msg.textContent = "";
  if (!nome) { msg.textContent = "Escolhe o teu nome."; return; }
  if (!tipoSelecionado) { msg.textContent = "Escolhe o tipo de avaria."; return; }
  if (!descricao) { msg.textContent = "Descreve a avaria."; return; }
  const btn = $("#btnEnviar");
  btn.disabled = true;
  try {
    const dados = new FormData();
    dados.append("nome", nome);
    dados.append("tipo", tipoSelecionado);
    dados.append("matricula", matricula);
    dados.append("descricao", descricao);
    [...$("#fotos").files].slice(0, 4).forEach((f) => dados.append("fotos", f));
    const r = await fetch("api/avarias", { method: "POST", body: dados });
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro || "Erro no servidor.");
    $("#matricula").value = "";
    $("#descricao").value = "";
    $("#fotos").value = "";
    $("#fotosPreview").innerHTML = "";
    tipoSelecionado = null;
    document.querySelectorAll(".tipo-btn").forEach((b) => b.classList.remove("sel"));
    carregarMinhasAvarias(nome);
  } catch (e) {
    msg.textContent = e.message;
  } finally {
    btn.disabled = false;
  }
});
async function carregarMinhasAvarias(nome) {
  const el = $("#avrLista");
  el.textContent = "A carregar…";
  try {
    const r = await fetch("api/avarias/minhas?nome=" + encodeURIComponent(nome), { cache: "no-store" });
    const lista = await r.json();
    if (!r.ok) throw new Error(lista.erro || "Erro no servidor.");
    el.innerHTML = lista.length ? lista.map((a) => {
      const data = new Date(a.data).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });
      const fotos = (a.fotos || []).map((f) => `<a href="api/avarias/fotos/${encodeURIComponent(f)}" target="_blank"><img class="foto-mini" src="api/avarias/fotos/${encodeURIComponent(f)}"></a>`).join("");
      return `<div class="item">
        <div class="linha1"><span>${esc(a.tipo)}${a.matricula ? " · " + esc(a.matricula) : ""}</span>
        <span class="estado ${esc(a.estado.replace(" ", "-"))}">${esc(a.estado)}</span></div>
        <div class="meta">${data}</div>
        <div class="desc">${esc(a.descricao)}</div>
        ${fotos ? `<div class="fotos">${fotos}</div>` : ""}
      </div>`;
    }).join("") : '<div class="vazio">Ainda não comunicaste nenhuma avaria.</div>';
  } catch (e) {
    el.innerHTML = `<div class="vazio">${esc(e.message)}</div>`;
  }
}

// ---------------- Manutenção (vista da oficina, com o código de admin) ----------------
const K_TOKEN = "manut.token";
let manutToken = localStorage.getItem(K_TOKEN) || "";
let avariasTodas = [];
let manutencaoIniciado = false;

function pedidoManut(caminho, opcoes = {}) {
  const cab = Object.assign({ "Content-Type": "application/json" }, opcoes.headers || {});
  if (manutToken) cab.Authorization = "Bearer " + manutToken;
  return fetch(caminho, Object.assign({}, opcoes, { headers: cab })).then(async (r) => {
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(corpo.erro || "Erro de comunicação com o servidor.");
    return corpo;
  });
}
function iniciarManutencao() {
  if (manutToken) mostrarManutApp(); else mostrarManutLogin();
}
function mostrarManutApp() {
  $("#manutLogin").hidden = true;
  $("#manutApp").hidden = false;
  carregarTodasAvarias();
}
function mostrarManutLogin(msg) {
  manutToken = "";
  localStorage.removeItem(K_TOKEN);
  $("#manutLogin").hidden = false;
  $("#manutApp").hidden = true;
  if (msg) $("#manutErro").textContent = msg;
}
$("#bEntrarManut").addEventListener("click", async () => {
  const valor = $("#iToken").value.trim();
  if (!valor) return;
  manutToken = valor;
  try {
    await pedidoManut("/api/admin/avarias");
    localStorage.setItem(K_TOKEN, manutToken);
    $("#manutErro").textContent = "";
    manutencaoIniciado = true;
    mostrarManutApp();
  } catch (e) {
    manutToken = "";
    $("#manutErro").textContent = e.message;
  }
});
$("#iToken").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#bEntrarManut").click(); });
$("#filtroTipo").addEventListener("change", desenharTabelaAvarias);
$("#filtroEstado").addEventListener("change", desenharTabelaAvarias);
async function carregarTodasAvarias() {
  try {
    avariasTodas = await pedidoManut("/api/admin/avarias");
    desenharTabelaAvarias();
  } catch (e) {
    mostrarManutLogin(e.message);
  }
}
function desenharTabelaAvarias() {
  const tipo = $("#filtroTipo").value, estado = $("#filtroEstado").value;
  const filtradas = avariasTodas.filter((a) => (!tipo || a.tipo === tipo) && (!estado || a.estado === estado));
  $("#corpoTabela").innerHTML = filtradas.map((a) => {
    const data = new Date(a.data).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });
    const fotos = (a.fotos || []).map((f) => `<a href="api/avarias/fotos/${encodeURIComponent(f)}" target="_blank"><img class="foto-mini" src="api/avarias/fotos/${encodeURIComponent(f)}"></a>`).join("");
    return `<tr>
      <td>${data}</td><td>${esc(a.nome)}</td><td>${esc(a.tipo)}</td><td>${esc(a.matricula || "—")}</td>
      <td>${esc(a.descricao)}${fotos ? `<div class="fotos">${fotos}</div>` : ""}</td>
      <td><select data-id="${esc(a.id)}">
        <option value="novo" ${a.estado === "novo" ? "selected" : ""}>Novo</option>
        <option value="em curso" ${a.estado === "em curso" ? "selected" : ""}>Em curso</option>
        <option value="resolvido" ${a.estado === "resolvido" ? "selected" : ""}>Resolvido</option>
      </select></td></tr>`;
  }).join("") || '<tr><td colspan="6" class="vazio">Sem avarias para mostrar.</td></tr>';

  document.querySelectorAll("#corpoTabela select").forEach((sel) => {
    sel.addEventListener("change", async () => {
      try {
        await pedidoManut(`/api/admin/avarias/${sel.dataset.id}`, { method: "PUT", body: JSON.stringify({ estado: sel.value }) });
        const a = avariasTodas.find((x) => x.id === sel.dataset.id);
        if (a) a.estado = sel.value;
      } catch (e) {
        alert(e.message);
      }
    });
  });
}

irPara("menu");
