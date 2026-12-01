/* Página de admin (web, pelo telemóvel): mudar motoristas, matrículas e palavras-passe,
 * guardar e publicar — sem precisar do .exe. Usa o mesmo código de acesso (token) das
 * Definições do editor Windows e os mesmos dados (sincronizados pelo .exe no servidor). */
"use strict";
const $ = (s) => document.querySelector(s);
const CR = window.EscalasCrypto, R = window.EscalasRender;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const K_TOKEN = "esc.admin.token";
const est = { token: null, semanas: [], semana: null, nome: null, chaves: {}, sujo: false };

// ---------------- modal simples (igual ao do editor Windows) ----------------
function modal(html, aoOk) {
  return new Promise((res) => {
    $("#mCorpo").innerHTML = html;
    $("#modal").hidden = false;
    const f = $("#mCorpo").querySelector("input"); if (f) f.focus();
    const fim = (v) => { $("#modal").hidden = true; $("#mOk").onclick = $("#mCancelar").onclick = null; res(v); };
    $("#mCancelar").onclick = () => fim(null);
    $("#mOk").onclick = async () => {
      try { const v = aoOk ? await aoOk($("#mCorpo")) : true; if (v !== false) fim(v); }
      catch (e) { const m = $("#mCorpo").querySelector(".erro-m") || $("#mCorpo").appendChild(document.createElement("div")); m.className = "erro-m"; m.style.color = "#c00"; m.textContent = e.message; }
    };
  });
}
const info = (html) => modal(`<div>${html}</div>`);

function passeDefeito(nome) {
  const primeiro = String(nome || "").trim().split(/\s+/)[0] || "";
  return primeiro.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() + "2026";
}
const dataHora = (iso) => { if (!iso) return null; try { return new Date(iso).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

// ---------------- API ----------------
async function chamar(caminho, opcoes) {
  const r = await fetch(caminho, Object.assign({ headers: { "Content-Type": "application/json", Authorization: `Bearer ${est.token}` } }, opcoes));
  if (r.status === 401) { sair(); throw new Error("Código de acesso inválido."); }
  if (!r.ok) { let msg = `Erro ${r.status}`; try { const j = await r.json(); if (j && j.erro) msg = j.erro; } catch {} throw new Error(msg); }
  return r.status === 204 ? null : r.json();
}

function sair() {
  est.token = null; localStorage.removeItem(K_TOKEN);
  $("#vApp").hidden = true; $("#vLogin").hidden = false;
}

async function entrar(token) {
  est.token = token;
  await chamar("/api/admin/semanas"); // só para validar o token
  localStorage.setItem(K_TOKEN, token);
  $("#vLogin").hidden = true; $("#vApp").hidden = false;
  await carregarSemanas();
}

$("#bEntrar").onclick = async () => {
  const t = $("#iToken").value.trim();
  $("#lErro").textContent = "";
  if (!t) return;
  $("#bEntrar").disabled = true;
  try { await entrar(t); } catch (e) { $("#lErro").textContent = e.message; } finally { $("#bEntrar").disabled = false; }
};
$("#iToken").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#bEntrar").click(); });
$("#bSair").onclick = sair;

// ---------------- semanas ----------------
async function carregarSemanas() {
  est.semanas = await chamar("/api/admin/semanas");
  est.semanas.sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
  if (!est.semanas.length) {
    $("#semanas").innerHTML = "";
    $("#conteudo").innerHTML = `<div class="painel"><p class="nota">Ainda não há nenhuma semana no servidor. Abra o editor Windows e grave (ou publique) pelo menos uma vez — fica logo disponível aqui.</p></div>`;
    return;
  }
  $("#semanas").innerHTML = est.semanas.map((s) => `<option value="${esc(s.nome)}">${esc(R.tituloSemana(s.inicio))}</option>`).join("");
  await abrirSemana(est.semanas[0].nome);
}
$("#semanas").addEventListener("change", (e) => {
  if (est.sujo && !confirm("Há alterações por guardar nesta semana. Mudar sem guardar?")) { e.target.value = est.nome; return; }
  abrirSemana(e.target.value);
});
async function abrirSemana(nome) {
  $("#conteudo").innerHTML = `<div class="painel"><p class="nota">A carregar…</p></div>`;
  const [semana, chaves] = await Promise.all([chamar(`/api/admin/semanas/${nome}`), chamar("/api/admin/chaves")]);
  est.semana = semana; est.nome = nome; est.chaves = chaves || {};
  marcarSujo(false);
  mostrar();
}
function marcarSujo(v) {
  est.sujo = v;
  $("#estado").textContent = v ? "Alterações por guardar" : "";
  $("#estado").className = v ? "sujo" : "";
}

// ---------------- ecrã: motoristas + matrículas ----------------
function mostrar() {
  const s = est.semana;
  $("#conteudo").innerHTML = `
    <div class="painel"><h2>Motoristas e acesso à app Android</h2>
    <p class="nota">Cada motorista entra na app Android com o seu nome e a sua palavra-passe (mínimo 8 caracteres, letras e números).</p>
    <div class="linha-add"><input id="novoMot" placeholder="Nome do novo motorista">
    <button data-acao="add">Acrescentar</button>
    <button data-acao="pwdefeito">PW por defeito a quem falta</button></div>
    <table class="lista"><tr><th>Nome</th><th>Palavra-passe</th><th>Acesso</th><th></th></tr>
    ${s.motoristas.map((n) => {
      const c = est.chaves[n];
      return `<tr><td>${esc(n)}</td><td>${c ? '<span class="tag sim">definida</span>' : '<span class="tag nao">por definir</span>'}</td>
      <td>${c ? (c.ativo !== false ? '<span class="tag sim">ativo</span>' : '<span class="tag cinza">desativado</span>') : "—"}</td>
      <td><button data-acao="pw" data-n="${esc(n)}">${c ? "Mudar" : "Definir"} PW</button>
      ${c ? `<button data-acao="tog" data-n="${esc(n)}">${c.ativo !== false ? "Desativar" : "Ativar"}</button>` : ""}
      <button data-acao="rem" data-n="${esc(n)}">Remover</button></td></tr>`;
    }).join("")}
    </table></div>

    <div class="painel"><h2>Matrículas</h2>
    <div class="linha-add"><input id="novaMat" placeholder="Ex.: 12-AB-34"><button data-acao="addmat">Acrescentar</button></div>
    <table class="lista"><tr><th>Matrícula</th><th></th></tr>
    ${s.matriculas.map((m) => `<tr><td>${esc(m)}</td><td><button data-acao="remmat" data-n="${esc(m)}">Remover</button></td></tr>`).join("")}
    </table></div>`;
}

$("#conteudo").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const n = b.dataset.n, s = est.semana;
  if (b.dataset.acao === "add") {
    const nome = $("#novoMot").value.toUpperCase().replace(/\s+/g, " ").trim();
    if (!nome) return;
    if (s.motoristas.some((x) => CR.normalizarNome(x) === CR.normalizarNome(nome))) return info("Esse motorista já existe.");
    s.motoristas.push(nome); s.motoristas.sort((a, b2) => a.localeCompare(b2, "pt")); marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "pw") {
    const def = est.chaves[n] ? "" : passeDefeito(n);
    const r = await modal(`<h3>Palavra-passe de ${esc(n)}</h3><label>Nova palavra-passe</label><input type="password" id="p1" value="${esc(def)}"><label>Repetir</label><input type="password" id="p2" value="${esc(def)}">
      <div class="nota">Mínimo 8 caracteres, com letras e números. Comunique-a ao motorista em mão.${def ? ` Já vem preenchida com a por defeito (<b>${esc(def)}</b>) — pode mudar-se.` : ""}</div>`, async (c) => {
      const p1 = c.querySelector("#p1").value, p2 = c.querySelector("#p2").value;
      if (p1 !== p2) throw new Error("As palavras-passe não coincidem.");
      if (p1.length < 8 || !/\d/.test(p1) || !/[a-zA-Z]/.test(p1)) throw new Error("Mínimo 8 caracteres, com letras e números.");
      return await CR.novaChaveMotorista(p1);
    });
    if (!r) return;
    est.chaves[n] = Object.assign(r, { ativo: true, definidaEm: new Date().toISOString() });
    marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "pwdefeito") {
    const falta = s.motoristas.filter((m) => !est.chaves[m]);
    if (!falta.length) return info("Todos os motoristas já têm palavra-passe definida.");
    if (!confirm(`Definir a palavra-passe por defeito (primeiro nome + 2026) a ${falta.length} motorista(s) sem palavra-passe?`)) return;
    const lista = [];
    for (const m of falta) {
      const p = passeDefeito(m);
      est.chaves[m] = Object.assign(await CR.novaChaveMotorista(p), { ativo: true, definidaEm: new Date().toISOString() });
      lista.push(`${esc(m)}: <b>${esc(p)}</b>`);
    }
    marcarSujo(true); mostrar();
    info(`<h3>Palavras-passe por defeito definidas ✔</h3><p>${lista.join("<br>")}</p><p class="nota">Ainda falta Guardar (e Publicar) para valer na app. Comunique-as aos motoristas em mão.</p>`);
  } else if (b.dataset.acao === "tog") {
    est.chaves[n].ativo = est.chaves[n].ativo === false; marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "rem") {
    if (!confirm(`Remover ${n} da lista de motoristas e tirar-lhe o acesso?`)) return;
    s.motoristas = s.motoristas.filter((x) => x !== n); delete est.chaves[n]; marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "addmat") {
    const v = $("#novaMat").value.toUpperCase().trim().replace(/^(\d+)\s*-\s*/, "$1 - ");
    if (!v || s.matriculas.includes(v)) return;
    s.matriculas.push(v); s.matriculas.sort();
    s.linhas.forEach((l) => { l.cores[v] = l.cores[v] || ["9BC2E6", "000000"]; });
    marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "remmat") {
    if (!confirm(`Remover a matrícula ${n} da lista?`)) return;
    s.matriculas = s.matriculas.filter((x) => x !== n); marcarSujo(true); mostrar();
  }
});

// ---------------- guardar / publicar ----------------
async function guardar() {
  est.semana.editadoEm = new Date().toISOString();
  await chamar(`/api/admin/semanas/${est.nome}`, { method: "PUT", body: JSON.stringify(est.semana) });
  await chamar("/api/admin/chaves", { method: "PUT", body: JSON.stringify(est.chaves) });
  marcarSujo(false);
}
$("#bGuardar").onclick = async () => {
  try { await guardar(); info("Guardado ✔"); }
  catch (e) { info(`<h3>Falhou ao guardar</h3><p class="nota">${esc(e.message)}</p>`); }
};
// Nome do ficheiro publicado: igual ao que o .exe gera (ver editor/main.js, "publicar").
function nomePublicacao(escala) {
  const d = new Date(escala.publicadoEm), z = (n) => String(n).padStart(2, "0");
  return `escala-${escala.inicio}_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.json`;
}
function motoristasAtivos(s) {
  return s.motoristas.filter((m) => est.chaves[m] && est.chaves[m].ativo !== false).map((m) => Object.assign({ nome: m }, est.chaves[m]));
}
$("#bPublicar").onclick = async () => {
  const s = est.semana;
  const ativos = motoristasAtivos(s);
  const semAcesso = s.motoristas.filter((m) => !est.chaves[m]);
  if (!ativos.length) return info("Nenhum motorista tem palavra-passe. Defina-as primeiro.");
  $("#estado").textContent = "A cifrar e publicar…";
  try {
    await guardar();
    const { escala, cofre } = await CR.publicar(s, ativos);
    const nome = nomePublicacao(escala);
    await chamar("/api/publicar", { method: "POST", body: JSON.stringify({ nome, conteudo: { formato: "escalas-semana-v1", inicio: escala.inicio, publicadoEm: escala.publicadoEm, escala, cofre } }) });
    info(`<h3>Publicado ✔</h3><p>${esc(R.tituloSemana(s.inicio))} publicada para <b>${ativos.length}</b> motorista(s).</p>
      ${semAcesso.length ? `<p class="nota">Sem palavra-passe (não conseguem ver): ${semAcesso.map(esc).join(", ")}</p>` : ""}`);
  } catch (e) {
    info(`<h3>Falhou a publicação</h3><p class="nota">${esc(e.message)}</p>`);
  } finally {
    $("#estado").textContent = est.sujo ? "Alterações por guardar" : "";
  }
};

// ---------------- arranque ----------------
(async () => {
  const t = localStorage.getItem(K_TOKEN);
  if (!t) return;
  try { await entrar(t); } catch { sair(); }
})();
