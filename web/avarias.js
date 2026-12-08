"use strict";
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const K_NOME = "avr.nome";

let tipoSelecionado = null;

async function carregarMotoristas() {
  const sel = $("#iNome");
  try {
    const r = await fetch("api/motoristas");
    const nomes = await r.json();
    const guardado = localStorage.getItem(K_NOME);
    sel.innerHTML = '<option value="" disabled' + (guardado ? "" : " selected") + '>Escolhe o teu nome…</option>' +
      nomes.map((n) => `<option value="${esc(n)}"${n === guardado ? " selected" : ""}>${esc(n)}</option>`).join("");
    if (guardado && nomes.includes(guardado)) mostrarApp(guardado);
  } catch {
    sel.innerHTML = '<option value="">Erro a carregar motoristas</option>';
  }
}
$("#iNome").addEventListener("change", (e) => {
  if (!e.target.value) return;
  localStorage.setItem(K_NOME, e.target.value);
  mostrarApp(e.target.value);
});

function mostrarApp(nome) {
  $("#app").hidden = false;
  carregarMinhas(nome);
}

document.querySelectorAll(".tipo-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    tipoSelecionado = btn.dataset.tipo;
    document.querySelectorAll(".tipo-btn").forEach((b) => b.classList.toggle("sel", b === btn));
  });
});

$("#btnEnviar").addEventListener("click", async () => {
  const nome = $("#iNome").value;
  const matricula = $("#matricula").value.trim();
  const descricao = $("#descricao").value.trim();
  const msg = $("#msg");
  msg.textContent = "";
  if (!nome) { msg.textContent = "Escolhe o teu nome."; return; }
  if (!tipoSelecionado) { msg.textContent = "Escolhe o tipo de avaria."; return; }
  if (!descricao) { msg.textContent = "Descreve a avaria."; return; }
  const btn = $("#btnEnviar");
  btn.disabled = true;
  try {
    const r = await fetch("api/avarias", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nome, tipo: tipoSelecionado, matricula, descricao }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro || "Erro no servidor.");
    $("#matricula").value = "";
    $("#descricao").value = "";
    tipoSelecionado = null;
    document.querySelectorAll(".tipo-btn").forEach((b) => b.classList.remove("sel"));
    carregarMinhas(nome);
  } catch (e) {
    msg.textContent = e.message;
  } finally {
    btn.disabled = false;
  }
});

async function carregarMinhas(nome) {
  const el = $("#lista");
  el.textContent = "A carregar…";
  try {
    const r = await fetch("api/avarias/minhas?nome=" + encodeURIComponent(nome), { cache: "no-store" });
    const lista = await r.json();
    if (!r.ok) throw new Error(lista.erro || "Erro no servidor.");
    el.innerHTML = lista.length ? lista.map((a) => {
      const data = new Date(a.data).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });
      return `<div class="item">
        <div class="linha1"><span>${esc(a.tipo)}${a.matricula ? " · " + esc(a.matricula) : ""}</span>
        <span class="estado ${esc(a.estado.replace(" ", "-"))}">${esc(a.estado)}</span></div>
        <div class="meta">${data}</div>
        <div class="desc">${esc(a.descricao)}</div>
      </div>`;
    }).join("") : '<div class="vazio">Ainda não comunicaste nenhuma avaria.</div>';
  } catch (e) {
    el.innerHTML = `<div class="vazio">${esc(e.message)}</div>`;
  }
}

carregarMotoristas();
