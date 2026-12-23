/* Página de admin (web, pelo telemóvel): mudar motoristas, matrículas e palavras-passe,
 * guardar e publicar — sem precisar do .exe. Usa o mesmo código de acesso (token) das
 * Definições do editor Windows e os mesmos dados (sincronizados pelo .exe no servidor). */
"use strict";
const $ = (s) => document.querySelector(s);
const CR = window.EscalasCrypto, R = window.EscalasRender, ED = window.EscalasEdicao, AV = window.EscalasAvisos;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const K_TOKEN = "esc.admin.token";
const est = { token: null, semanas: [], semana: null, nome: null, chaves: {}, sujo: false, tab: null, avisos: { avisos: [], celulasComErro: new Set() } };
function recalcular() { est.avisos = AV.calcular(est.semana); }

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
  if (!est.tab || !semana.linhas.some((l) => "L:" + l.codigo === est.tab)) est.tab = "L:" + semana.linhas[0].codigo;
  marcarSujo(false);
  recalcular();
  desenharTabs(); mostrar();
}
function desenharTabs() {
  const s = est.semana, n = est.avisos.avisos.length;
  const t = s.linhas.map((l) => ["L:" + l.codigo, "Linha " + l.codigo]);
  t.push(["AV", `Avisos (${n})`], ["FOLGAS", "Folgas"], ["DESCANSOS", "Descansos"], ["MOT", "Motoristas"], ["CONF", "Confirmações"], ["MAT", "Matrículas"], ["MATLIVRE", "Matrículas livres"]);
  $("#tabs").innerHTML = t.map(([k, txt]) => {
    let cls = k === est.tab ? "ativo" : "";
    if (k === "AV") cls += n ? " av" : " av ok";
    return `<button data-tab="${k}" class="${cls}">${txt}</button>`;
  }).join("");
}
$("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; est.tab = b.dataset.tab; desenharTabs(); mostrar(); });
function marcarSujo(v) {
  est.sujo = v;
  $("#estado").textContent = v ? "Alterações por guardar" : "";
  $("#estado").className = v ? "sujo" : "";
}

// ---------------- ecrã: linhas (menus) + motoristas + matrículas ----------------
function painelMotoristas() {
  const s = est.semana;
  return `<div class="painel"><h2>Motoristas e acesso à app Android</h2>
    <p class="nota">Cada motorista entra na app Android com o seu nome e a sua palavra-passe (mínimo 7 caracteres, letras e números).</p>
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
    </table></div>`;
}

// ---------------- confirmações (quem confirmou já ter visto o serviço desta semana) ----------------
const dataHora = (iso) => { try { return new Date(iso).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };
est.confirmacoesSemana = null;
async function carregarConfirmacoesTab() {
  const inicio = est.semana && est.semana.inicio;
  if (!inicio) return;
  let versaoAtual = null;
  try {
    const lista = await chamar("/api/publicado");
    for (const it of Array.isArray(lista) ? lista : []) {
      const m = it && it.nome && it.nome.match(/^escala-(\d{4}-\d{2}-\d{2})_([\d-]+)\.json$/);
      if (m && m[1] === inicio) { if (!versaoAtual || m[2] > versaoAtual) versaoAtual = m[2]; }
    }
  } catch { /* sem versão publicada conhecida */ }
  try {
    const confirmacoes = await chamar(`/api/admin/confirmacoes?semana=${encodeURIComponent(inicio)}`);
    est.confirmacoesSemana = { versaoAtual, confirmacoes };
  } catch (e) {
    if (est.tab === "CONF") $("#conteudo").innerHTML = `<div class="painel"><p class="erro-msg" style="color:#c00">${esc(e.message)}</p></div>`;
    return;
  }
  if (est.tab === "CONF") $("#conteudo").innerHTML = painelConfirmacoes();
}
function painelConfirmacoes() {
  const s = est.semana;
  const r = est.confirmacoesSemana || { versaoAtual: null, confirmacoes: [] };
  const ativos = motoristasAtivos(s);
  let h = `<div class="painel"><h2>Confirmações — ${esc(R.tituloSemana(s.inicio))}</h2>
  ${r.versaoAtual ? "" : `<p class="nota">Esta semana ainda não foi publicada — ninguém pode confirmar ainda.</p>`}
  <table class="lista"><tr><th>Motorista</th><th>Confirmou</th></tr>`;
  if (!ativos.length) h += `<tr><td colspan="2" class="nota">Nenhum motorista ativo nesta semana.</td></tr>`;
  ativos.forEach((m) => {
    const c = r.confirmacoes.find((x) => x.nome === m.nome && (!r.versaoAtual || x.versao === r.versaoAtual));
    h += `<tr><td>${esc(m.nome)}</td><td>${c ? `<span class="tag sim">✔ ${esc(dataHora(c.data))}</span>` : '<span class="tag nao">ainda não</span>'}</td></tr>`;
  });
  return h + `</table><p><button data-acao="recarregarConf">Atualizar</button></p></div>`;
}
function painelMatriculas() {
  const s = est.semana;
  let h = `<div class="painel"><h2>Matrículas</h2><p class="nota">A cor de cada matrícula pode ser diferente em cada linha, como nas folhas. Mude a cor do fundo e da letra por linha.</p>
  <div class="linha-add"><input id="novaMat" placeholder="Ex.: 47 - AB-12-CD"><button data-acao="addmat">Acrescentar</button></div>
  <div class="folha-scroll"><table class="lista"><tr><th>Matrícula</th>${s.linhas.map((l) => `<th>${l.codigo}</th>`).join("")}<th></th></tr>`;
  s.matriculas.forEach((pl) => {
    h += `<tr><td><b>${esc(pl)}</b></td>`;
    s.linhas.forEach((l) => {
      const c = l.cores[pl] || ["9BC2E6", "000000"];
      h += `<td><input type="color" class="cor" data-cor="${l.codigo}|${esc(pl)}|0" value="#${c[0]}" title="Fundo"><input type="color" class="cor" data-cor="${l.codigo}|${esc(pl)}|1" value="#${c[1]}" title="Letra"></td>`;
    });
    h += `<td><button data-acao="igualarcores" data-n="${esc(pl)}" data-linha="${esc(s.linhas[0].codigo)}" title="Usa a cor da primeira linha (${esc(s.linhas[0].codigo)}) em todas as outras">Igualar cor em todas as linhas</button>
    <button data-acao="remmat" data-n="${esc(pl)}">Remover</button></td></tr>`;
  });
  return h + "</table></div></div>";
}
function painelMatriculasLivres() {
  const s = est.semana;
  const porDia = AV.usoMatriculasPorDia(s);
  const DIAS = [0, 1, 2, 3, 4, 5, 6].map((i) => AV.rotuloDia(s.inicio, i));
  let h = `<div class="painel" style="max-width:1400px"><h2>Matrículas livres por dia</h2>
  <p class="nota">Por dia: matrículas que não estão atribuídas a nenhum serviço, em nenhuma linha — candidatas a emprestar/usar noutro sítio nesse dia.</p>
  <div class="folha-scroll"><table class="lista"><tr><th>Matrícula</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}</tr>`;
  s.matriculas.forEach((pl) => {
    const usado = porDia[pl] || new Set();
    h += `<tr><td><b>${esc(pl)}</b></td>`;
    for (let i = 0; i < 7; i++) h += usado.has(i) ? `<td>em uso</td>` : `<td class="rel-ok">livre</td>`;
    h += `</tr>`;
  });
  return h + "</table></div></div>";
}
function painelFolgas() {
  const s = est.semana;
  const rel = AV.relatorioSemanal(s);
  const DIAS = [0, 1, 2, 3, 4, 5, 6].map((i) => AV.rotuloDia(s.inicio, i));
  let h = `<div class="painel" style="max-width:1400px"><h2>Folgas e dias de trabalho</h2>
  <div class="folha-scroll"><table class="lista"><tr><th>Motorista</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}
  <th>Dias trab.</th><th>Dias folga</th></tr>`;
  rel.motoristas.forEach((m) => {
    h += `<tr><td><b>${esc(m.nome)}</b></td>`;
    m.dias.forEach((d) => { h += d.trabalhou ? `<td>trab.</td>` : `<td class="rel-folga">folga</td>`; });
    h += `<td>${m.totais.diasTrabalho}</td><td>${m.totais.diasFolga}</td></tr>`;
  });
  return h + "</table></div></div>";
}
function painelDescansos() {
  const s = est.semana;
  const rel = AV.relatorioSemanal(s);
  const rMin = s.limites.repousoMinH ?? 9;
  const DIAS = [0, 1, 2, 3, 4, 5, 6].map((i) => AV.rotuloDia(s.inicio, i));
  const semanasCivis = rel.semanasCivis || [];
  const rotuloSemanaCivil = (iso) => { const d = new Date(iso + "T12:00:00"); return "seg " + d.getDate() + "/" + (d.getMonth() + 1); };
  let h = `<div class="painel" style="max-width:1400px"><h2>Descansos noturnos</h2>
  <p class="nota"><b>Insuficiente</b>: menos de ${rMin}h · <b>reduzido</b>: entre ${rMin}h e 11h (sem divisão), no máximo 3 vezes por semana civil, segundo a lei · <b>normal</b>: 11h ou mais (inclui descanso dividido 3h+9h ou mais, que conta sempre como normal).
  A semana civil para este limite conta de 00h00 de segunda-feira a 24h00 de domingo — não é a semana da escala. O 1º dia mostrado fica sem classificação, por depender do dia anterior (fora desta escala).</p>
  <div class="folha-scroll"><table class="lista"><tr><th>Motorista</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}
  ${semanasCivis.map((sk) => `<th>Reduzidos<br><span class="nota">${rotuloSemanaCivil(sk)}</span></th>`).join("")}</tr>`;
  rel.motoristas.forEach((m) => {
    h += `<tr><td><b>${esc(m.nome)}</b></td>`;
    m.dias.forEach((d) => {
      if (!d.repousoTipo) { h += `<td>—</td>`; return; }
      const cls = d.repousoTipo === "normal" ? "rel-ok" : d.repousoTipo === "reduzido" ? "rel-reduzido" : "rel-insuf";
      const rotulo = d.repousoTipo === "normal" ? "normal" : d.repousoTipo === "reduzido" ? "reduzido" : "insuf.";
      h += `<td class="${cls}">${rotulo}<br>${AV.fmt(d.repousoMin)}</td>`;
    });
    m.porSemanaCivil.forEach((sc) => {
      const marcar = sc.insuficientesCount ? "rel-insuf" : sc.reduzidosCount > 3 ? "rel-insuf" : sc.reduzidosCount ? "rel-reduzido" : "";
      h += `<td class="${marcar}">${sc.reduzidosCount}${sc.reduzidosCount > 3 ? " ⚠" : ""}${sc.insuficientesCount ? ` · ${sc.insuficientesCount} insuf. ⚠` : ""}</td>`;
    });
    h += `</tr>`;
  });
  return h + "</table></div></div>";
}
function mostrar() {
  const m = $("#conteudo"), sc = m.scrollTop, sl = m.scrollLeft;
  if (est.tab.startsWith("L:")) {
    const codigo = est.tab.slice(2);
    m.innerHTML = `<div class="barra-linha"><button data-acao="novoServico" data-linha="${esc(codigo)}">+ Acrescentar serviço</button></div>`
      + `<div class="folha-scroll">${R.folhaLinha({ semana: est.semana, editarMenus: true, erros: est.avisos.celulasComErro }, codigo, "shared/img/")}</div>`;
  } else if (est.tab === "AV") m.innerHTML = painelAvisos();
  else if (est.tab === "FOLGAS") m.innerHTML = painelFolgas();
  else if (est.tab === "DESCANSOS") m.innerHTML = painelDescansos();
  else if (est.tab === "MOT") m.innerHTML = painelMotoristas();
  else if (est.tab === "CONF") { m.innerHTML = `<div class="painel"><p class="nota">A carregar…</p></div>`; carregarConfirmacoesTab(); }
  else if (est.tab === "MAT") m.innerHTML = painelMatriculas();
  else if (est.tab === "MATLIVRE") m.innerHTML = painelMatriculasLivres();
  m.scrollTop = sc; m.scrollLeft = sl;
}

// ---------------- avisos ----------------
function painelAvisos() {
  const a = est.avisos.avisos;
  let h = `<div class="painel"><h2>Avisos</h2>`;
  if (!a.length) return h + `<div class="ok-msg">✔ Sem avisos: nenhum motorista ou matrícula em 2 sítios à mesma hora e todas as jornadas dentro dos limites.</div></div>`;
  const c = (t) => a.filter((x) => x.tipo === t).length;
  h += `<p>Motoristas em 2 sítios: <b>${c("motorista")}</b> · Matrículas em 2 serviços: <b>${c("matricula")}</b> · Jornadas fora dos limites: <b>${c("jornada")}</b></p>`;
  h += `<p class="nota">Toque num aviso para abrir a linha. As células com erro ficam a vermelho nas folhas.</p>`;
  a.forEach((x) => { const lin = x.celulas[0].split("|")[1].split("-")[0]; h += `<div class="aviso ${x.tipo}" data-ir="${lin}">${esc(x.texto)}</div>`; });
  return h + "</div>";
}
$("#conteudo").addEventListener("click", (e) => {
  const a = e.target.closest("[data-ir]");
  if (a) { est.tab = "L:" + a.dataset.ir; desenharTabs(); mostrar(); }
});

$("#conteudo").addEventListener("change", (e) => {
  const k = e.target.dataset && e.target.dataset.k;
  if (!k) return;
  const erro = ED.aplicar(est.semana, k, e.target.value);
  if (erro) { info(erro); mostrar(); return; }
  marcarSujo(true); recalcular(); desenharTabs(); mostrar();
});

$("#conteudo").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const n = b.dataset.n, s = est.semana;
  if (b.dataset.acao === "add") {
    const nome = $("#novoMot").value.toUpperCase().replace(/\s+/g, " ").trim();
    if (!nome) return info("Escreva o nome do motorista no campo antes de carregar em Acrescentar.");
    if (s.motoristas.some((x) => CR.normalizarNome(x) === CR.normalizarNome(nome))) return info("Esse motorista já existe.");
    s.motoristas.push(nome); s.motoristas.sort((a, b2) => a.localeCompare(b2, "pt")); marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "pw") {
    const def = est.chaves[n] ? "" : passeDefeito(n);
    const r = await modal(`<h3>Palavra-passe de ${esc(n)}</h3><label>Nova palavra-passe</label><input type="text" autocomplete="off" spellcheck="false" id="p1" value="${esc(def)}"><label>Repetir</label><input type="text" autocomplete="off" spellcheck="false" id="p2" value="${esc(def)}">
      <div class="nota">Mínimo 7 caracteres, com letras e números. Comunique-a ao motorista em mão.${def ? ` Já vem preenchida com a por defeito (<b>${esc(def)}</b>) — pode mudar-se.` : ""}</div>`, async (c) => {
      const p1 = c.querySelector("#p1").value, p2 = c.querySelector("#p2").value;
      if (p1 !== p2) throw new Error("As palavras-passe não coincidem.");
      if (p1.length < 7 || !/\d/.test(p1) || !/[a-zA-Z]/.test(p1)) throw new Error("Mínimo 7 caracteres, com letras e números.");
      return await CR.novaChaveMotorista(p1);
    });
    if (!r) return;
    est.chaves[n] = Object.assign(r, { ativo: true, definidaEm: new Date().toISOString() });
    marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "pwdefeito") {
    const falta = s.motoristas.filter((m) => !est.chaves[m]);
    if (!falta.length) return info("Todos os motoristas já têm palavra-passe definida.");
    if (!confirm(`Definir a palavra-passe por defeito (primeiro nome + 2026) a ${falta.length} motorista(s) sem palavra-passe?`)) return;
    const lista = [], falhas = [];
    for (const m of falta) {
      const p = passeDefeito(m);
      try {
        est.chaves[m] = Object.assign(await CR.novaChaveMotorista(p), { ativo: true, definidaEm: new Date().toISOString() });
        lista.push(`${esc(m)}: <b>${esc(p)}</b>`);
      } catch (e) {
        falhas.push(`${esc(m)}: ${esc(e.message || String(e))}`);
      }
    }
    marcarSujo(true); mostrar();
    info(`<h3>Palavras-passe por defeito definidas ✔</h3><p>${lista.join("<br>") || "(nenhuma)"}</p>
      ${falhas.length ? `<p class="nota">Falharam: ${falhas.join("<br>")}</p>` : ""}
      <p class="nota">Ainda falta Guardar (e Publicar) para valer na app. Comunique-as aos motoristas em mão.</p>`);
  } else if (b.dataset.acao === "tog") {
    est.chaves[n].ativo = est.chaves[n].ativo === false; marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "rem") {
    if (!confirm(`Remover ${n} da lista de motoristas e tirar-lhe o acesso?`)) return;
    s.motoristas = s.motoristas.filter((x) => x !== n); delete est.chaves[n]; marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "recarregarConf") {
    mostrar();
  } else if (b.dataset.acao === "novoServico") {
    const codigo = b.dataset.linha;
    const linha = s.linhas.find((l) => l.codigo === codigo);
    const opcoesModelo = linha.colunas.filter((c) => !c.vazia).map((c) => {
      const dia0 = s.dias.find((d) => d.colunas[c.id]);
      const dc = dia0 && dia0.colunas[c.id];
      const p0 = dc && dc.segmentos[0] && dc.segmentos[0].paragens[0];
      const rot = p0 ? `${p0.nome}${p0.hora ? " " + p0.hora : ""}` : c.id;
      return `<option value="${esc(c.id)}">${esc(rot)}</option>`;
    }).join("");
    if (!opcoesModelo) return info("Esta linha ainda não tem nenhum serviço para copiar a estrutura (paragens).");
    const vazias = linha.colunas.filter((c) => c.vazia);
    const opcoesAlvo = `<option value="">Serviço novo, a seguir aos que já existem</option>`
      + vazias.map((c) => `<option value="${esc(c.id)}">Preencher o espaço em branco reservado${vazias.length > 1 ? " (" + c.id + ")" : ""}</option>`).join("");
    const novoId = await modal(`<h3>Acrescentar serviço à linha ${esc(codigo)}</h3>
      <label>Copiar a estrutura (paragens) de</label><select id="sModelo">${opcoesModelo}</select>
      ${vazias.length ? `<label>Onde fica o serviço novo</label><select id="sAlvo">${opcoesAlvo}</select>` : ""}
      <div class="nota">Cria um serviço novo com as mesmas paragens, mas motorista, matrícula e horas em branco para preencher em todos os dias.</div>`,
      (c) => ED.criarServico(s, codigo, c.querySelector("#sModelo").value, c.querySelector("#sAlvo") ? c.querySelector("#sAlvo").value : null));
    if (!novoId) return;
    marcarSujo(true); recalcular(); mostrar();
  } else if (b.dataset.acao === "novaRendicaoInicial") {
    const codigo = b.dataset.linha, colId = b.dataset.col, seg = b.dataset.seg;
    if (!ED.ativarRendicao(s, codigo, colId, seg)) return;
    marcarSujo(true); recalcular(); mostrar();
  } else if (b.dataset.acao === "addmat") {
    const v = $("#novaMat").value.toUpperCase().trim().replace(/^(\d+)\s*-\s*/, "$1 - ");
    if (!v) return info("Escreva a matrícula no campo antes de carregar em Acrescentar.");
    if (s.matriculas.includes(v)) return info("Essa matrícula já existe.");
    s.matriculas.push(v); s.matriculas.sort();
    s.linhas.forEach((l) => { l.cores[v] = l.cores[v] || ["9BC2E6", "000000"]; });
    marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "remmat") {
    if (!confirm(`Remover a matrícula ${n} da lista?`)) return;
    s.matriculas = s.matriculas.filter((x) => x !== n); marcarSujo(true); mostrar();
  } else if (b.dataset.acao === "igualarcores") {
    const codOrigem = b.dataset.linha;
    const origem = s.linhas.find((l) => l.codigo === codOrigem).cores[n] || ["9BC2E6", "000000"];
    s.linhas.forEach((l) => { l.cores[n] = [...origem]; });
    marcarSujo(true); mostrar();
  }
});
$("#conteudo").addEventListener("input", (e) => {
  const d = e.target.dataset;
  if (d.cor) {
    const [cod, pl, i] = d.cor.split("|"); const l = est.semana.linhas.find((x) => x.codigo === cod);
    l.cores[pl] = l.cores[pl] || ["9BC2E6", "000000"]; l.cores[pl][+i] = e.target.value.slice(1).toUpperCase(); marcarSujo(true);
  }
});

// ---------------- nova semana ----------------
$("#bNova").onclick = async () => {
  if (!est.semana) return;
  const d = new Date(est.semana.inicio + "T12:00:00"); d.setDate(d.getDate() + 7);
  const sug = d.toISOString().slice(0, 10);
  const v = await modal(`<h3>Nova semana</h3><label>Primeiro dia da semana</label><input type="date" id="dNova" value="${sug}">
    <div class="nota">A semana nova começa como cópia desta (motoristas, matrículas e horários). Depois mude só o que for diferente, nos menus.</div>`, (c) => c.querySelector("#dNova").value || false);
  if (!v) return;
  const nome = `semana-${v}.json`;
  if (est.semanas.some((s) => s.nome === nome) && !confirm("Já existe uma escala para essa semana no servidor. Substituir?")) return;
  const s = JSON.parse(JSON.stringify(est.semana));
  s.inicio = v; s.editadoEm = new Date().toISOString();
  try {
    await chamar(`/api/admin/semanas/${nome}`, { method: "PUT", body: JSON.stringify(s) });
    est.tab = null; // a semana nova pode ter linhas diferentes da que estava aberta
    await carregarSemanas(); // reabre já a mais recente (esta), ordenada por inicio
    $("#semanas").value = nome;
  } catch (e) { info(`<h3>Falhou a criar a semana</h3><p class="nota">${esc(e.message)}</p>`); }
};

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
  const n = est.avisos.avisos.length;
  if (n && !confirm(`Esta semana tem ${n} aviso(s). Publicar mesmo assim?`)) return;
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

$("#bCredito").onclick = () => info(`<h3>Escalas FlixBus</h3><p>Aplicação feita por <b>Ruipica Productions</b>.</p>`);

// ---------------- arranque ----------------
(async () => {
  const t = localStorage.getItem(K_TOKEN);
  if (!t) return;
  try { await entrar(t); } catch { sair(); }
})();
