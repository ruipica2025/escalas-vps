"use strict";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const K_TOKEN = "manut.token";

let token = localStorage.getItem(K_TOKEN) || "";
let avarias = [];

function pedido(caminho, opcoes = {}) {
  const cab = Object.assign({ "Content-Type": "application/json" }, opcoes.headers || {});
  if (token) cab.Authorization = "Bearer " + token;
  return fetch(caminho, Object.assign({}, opcoes, { headers: cab })).then(async (r) => {
    const corpo = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(corpo.erro || "Erro de comunicação com o servidor.");
    return corpo;
  });
}

function mostrarApp() {
  $("#vLogin").hidden = true;
  $("#vApp").hidden = false;
  carregarTudo();
}
function mostrarLogin(msg) {
  token = "";
  localStorage.removeItem(K_TOKEN);
  $("#vLogin").hidden = false;
  $("#vApp").hidden = true;
  if (msg) { $("#lErro").textContent = msg; }
}

$("#bEntrar").addEventListener("click", async () => {
  const valor = $("#iToken").value.trim();
  if (!valor) return;
  token = valor;
  try {
    await pedido("/api/admin/avarias");
    localStorage.setItem(K_TOKEN, token);
    $("#lErro").textContent = "";
    mostrarApp();
  } catch (e) {
    token = "";
    $("#lErro").textContent = e.message;
  }
});
$("#iToken").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#bEntrar").click(); });

$("#filtroTipo").addEventListener("change", desenharTabela);
$("#filtroEstado").addEventListener("change", desenharTabela);

async function carregarTudo() {
  try {
    avarias = await pedido("/api/admin/avarias");
    desenharTabela();
  } catch (e) {
    mostrarLogin(e.message);
  }
}

function desenharTabela() {
  const tipo = $("#filtroTipo").value, estado = $("#filtroEstado").value;
  const filtradas = avarias.filter((a) => (!tipo || a.tipo === tipo) && (!estado || a.estado === estado));
  $("#corpoTabela").innerHTML = filtradas.map((a) => {
    const data = new Date(a.data).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });
    return `<tr>
      <td>${data}</td><td>${esc(a.nome)}</td><td>${esc(a.tipo)}</td><td>${esc(a.matricula || "—")}</td><td>${esc(a.descricao)}</td>
      <td><select data-id="${esc(a.id)}">
        <option value="novo" ${a.estado === "novo" ? "selected" : ""}>Novo</option>
        <option value="em curso" ${a.estado === "em curso" ? "selected" : ""}>Em curso</option>
        <option value="resolvido" ${a.estado === "resolvido" ? "selected" : ""}>Resolvido</option>
      </select></td></tr>`;
  }).join("") || '<tr><td colspan="6" class="vazio">Sem avarias para mostrar.</td></tr>';

  document.querySelectorAll("#corpoTabela select").forEach((sel) => {
    sel.addEventListener("change", async () => {
      try {
        await pedido(`/api/admin/avarias/${sel.dataset.id}`, { method: "PUT", body: JSON.stringify({ estado: sel.value }) });
        const a = avarias.find((x) => x.id === sel.dataset.id);
        if (a) a.estado = sel.value;
      } catch (e) {
        alert(e.message);
      }
    });
  });
}

if (token) mostrarApp(); else mostrarLogin();
