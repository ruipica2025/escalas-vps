/* App Windows "Escalas" — ecrã (só a pessoa das escalas edita) */
"use strict";
const $ = (s) => document.querySelector(s);
const R = window.EscalasRender, AV = window.EscalasAvisos, CR = window.EscalasCrypto;
const est = { semana: null, nome: null, tab: null, sujo: false, avisos: { avisos: [], celulasComErro: new Set() }, chaves: {}, cfg: {}, adm: null, publicadas: new Map() };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dataHora = (iso) => { try { return new Date(iso).toLocaleString("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; } };

// ---------------- modal simples ----------------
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

// ---------------- estado ----------------
// Fora de "alterações por guardar", mostra se a semana aberta já foi publicada e quando
// (em vez de só dizer que o ficheiro ficou guardado no computador).
function marcarSujo(v = true) {
  est.sujo = v;
  if (v) { $("#estado").textContent = "Alterações por guardar"; $("#estado").className = "sujo"; return; }
  const inicio = est.semana && est.semana.inicio;
  const quando = inicio ? est.publicadas.get(inicio) : null;
  $("#estado").textContent = !inicio ? "" : quando ? "Publicada em " + dataHora(quando) : "Ainda não publicada";
  $("#estado").className = "";
}
function recalcular() { est.avisos = AV.calcular(est.semana); desenharTabs(); }

async function carregarLista(selecionar) {
  const lst = await api.listarSemanas();
  est.publicadas = new Map((await api.listarPublicadas()).map((p) => [p.inicio, p.modificado]));
  $("#semanas").innerHTML = lst.map((n) => `<option value="${n}">${R.tituloSemana(n.slice(7, 17))}${est.publicadas.has(n.slice(7, 17)) ? "  ✓ publicada" : ""}</option>`).join("");
  if (selecionar) $("#semanas").value = selecionar;
  return lst;
}
async function abrirSemana(nome) {
  const s = await api.lerSemana(nome);
  if (!s) return info("Não foi possível abrir " + esc(nome));
  est.semana = s; est.nome = nome; marcarSujo(false);
  if (!est.tab) est.tab = "L:" + s.linhas[0].codigo;
  recalcular(); mostrar();
}

// ---------------- separadores ----------------
function desenharTabs() {
  const s = est.semana, n = est.avisos.avisos.length;
  // Sem semana aberta (ex.: PC novo, sem nenhuma escala local ainda), mostra só
  // "Definições" — é preciso para configurar o servidor antes de haver dados.
  const t = s ? s.linhas.map((l) => ["L:" + l.codigo, "Linha " + l.codigo]) : [];
  if (s) t.push(["AV", `Avisos (${n})`], ["FOLGAS", "Folgas"], ["DESCANSOS", "Descansos"], ["MOT", "Motoristas"], ["CONF", "Confirmações"], ["MAT", "Matrículas"], ["MATLIVRE", "Matrículas livres"]);
  t.push(["DEF", "Definições"]);
  $("#tabs").innerHTML = t.map(([k, txt]) => {
    let cls = k === est.tab ? "ativo" : "";
    if (k === "AV") cls += n ? " av" : " av ok";
    return `<button data-tab="${k}" class="${cls}">${txt}</button>`;
  }).join("");
}
$("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; est.tab = b.dataset.tab; desenharTabs(); mostrar(); });

function mostrar() {
  const m = $("#conteudo"), sc = m.scrollTop, sl = m.scrollLeft;
  if (est.tab.startsWith("L:")) {
    const codigo = est.tab.slice(2);
    m.innerHTML = `<div class="barra-linha"><button data-acao="novoServico" data-linha="${esc(codigo)}">+ Acrescentar serviço</button></div>`
      + R.folhaLinha({ semana: est.semana, editar: true, erros: est.avisos.celulasComErro }, codigo, "shared/img/");
  }
  else if (est.tab === "AV") m.innerHTML = painelAvisos();
  else if (est.tab === "FOLGAS") m.innerHTML = painelFolgas();
  else if (est.tab === "DESCANSOS") m.innerHTML = painelDescansos();
  else if (est.tab === "MOT") m.innerHTML = painelMotoristas();
  else if (est.tab === "CONF") { m.innerHTML = `<div class="painel"><p class="nota">A carregar…</p></div>`; carregarConfirmacoesTab(); }
  else if (est.tab === "MAT") m.innerHTML = painelMatriculas();
  else if (est.tab === "MATLIVRE") m.innerHTML = painelMatriculasLivres();
  else if (est.tab === "DEF") m.innerHTML = painelDefinicoes();
  m.scrollTop = sc; m.scrollLeft = sl;
}

// ---------------- edição das folhas ----------------
function aplicar(key, v) {
  const erro = window.EscalasEdicao.aplicar(est.semana, key, v);
  if (erro) { info(erro); return false; }
  return true;
}
$("#conteudo").addEventListener("change", (e) => {
  const k = e.target.dataset && e.target.dataset.k;
  if (!k) return;
  if (aplicar(k, e.target.value) !== false) { marcarSujo(); recalcular(); }
  mostrar();
});

// ---------------- avisos ----------------
function painelAvisos() {
  const a = est.avisos.avisos;
  let h = `<div class="painel"><h2>Avisos</h2>`;
  if (!a.length) return h + `<div class="ok-msg">✔ Sem avisos: nenhum motorista ou matrícula em 2 sítios à mesma hora e todas as jornadas dentro dos limites.</div></div>`;
  const c = (t) => a.filter((x) => x.tipo === t).length;
  h += `<p>Motoristas em 2 sítios: <b>${c("motorista")}</b> · Matrículas em 2 serviços: <b>${c("matricula")}</b> · Jornadas fora dos limites: <b>${c("jornada")}</b></p>`;
  h += `<p class="nota">Clique num aviso para abrir a linha. As células com erro ficam a vermelho nas folhas.</p>`;
  a.forEach((x) => { const lin = x.celulas[0].split("|")[1].split("-")[0]; h += `<div class="aviso ${x.tipo}" data-ir="${lin}">${esc(x.texto)}</div>`; });
  return h + "</div>";
}
$("#conteudo").addEventListener("click", (e) => {
  const a = e.target.closest("[data-ir]");
  if (a) { est.tab = "L:" + a.dataset.ir; desenharTabs(); mostrar(); }
});

// ---------------- folgas / trabalho ----------------
function painelFolgas() {
  const s = est.semana;
  const rel = AV.relatorioSemanal(s);
  const DIAS = [0, 1, 2, 3, 4, 5, 6].map((i) => AV.rotuloDia(s.inicio, i));

  let h = `<div class="painel" style="max-width:1400px"><h2>Folgas e dias de trabalho</h2>
  <table class="lista"><tr><th>Motorista</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}
  <th>Dias trab.</th><th>Dias folga</th></tr>`;
  rel.motoristas.forEach((m) => {
    h += `<tr><td><b>${esc(m.nome)}</b></td>`;
    m.dias.forEach((d) => {
      h += d.trabalhou ? `<td>trab.</td>` : `<td class="rel-folga">folga</td>`;
    });
    h += `<td>${m.totais.diasTrabalho}</td><td>${m.totais.diasFolga}</td></tr>`;
  });
  h += `</table></div>`;
  return h;
}

// ---------------- descansos noturnos ----------------
function painelDescansos() {
  const s = est.semana;
  const rel = AV.relatorioSemanal(s);
  const rMin = s.limites.repousoMinH ?? 9;
  const DIAS = [0, 1, 2, 3, 4, 5, 6].map((i) => AV.rotuloDia(s.inicio, i));
  const semanasCivis = rel.semanasCivis || [];
  const rotuloSemanaCivil = (iso) => {
    const d = new Date(iso + "T12:00:00");
    return "seg " + d.getDate() + "/" + (d.getMonth() + 1);
  };

  let h = `<div class="painel" style="max-width:1400px"><h2>Descansos noturnos</h2>
  <p class="nota"><b>Insuficiente</b>: menos de ${rMin}h · <b>reduzido</b>: entre ${rMin}h e 11h (sem divisão), no máximo 3 vezes por semana civil, segundo a lei · <b>normal</b>: 11h ou mais (inclui descanso dividido 3h+9h ou mais, que conta sempre como normal).
  A semana civil para este limite conta de 00h00 de segunda-feira a 24h00 de domingo — não é a semana da escala. O 1º dia mostrado fica sem classificação, por depender do dia anterior (fora desta escala).</p>
  <table class="lista"><tr><th>Motorista</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}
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
  h += `</table></div>`;
  return h;
}

// ---------------- motoristas e palavras-passe ----------------
// Palavra-passe por defeito: primeiro nome (sem acentos, minúsculas) + "2026".
// Serve só para arrancar depressa; cada motorista pode ser mudado um a um depois.
function passeDefeito(nome) {
  const primeiro = String(nome || "").trim().split(/\s+/)[0] || "";
  return primeiro.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() + "2026";
}
function painelMotoristas() {
  const s = est.semana;
  let h = `<div class="painel"><h2>Motoristas e acesso à app Android</h2>
  <p class="nota">Cada motorista entra na app Android com o seu nome e a sua palavra-passe (mínimo 7 caracteres, letras e números).
  A palavra-passe não fica guardada em lado nenhum: a app guarda só uma chave derivada dela. Depois de mudar acessos, publique de novo.</p>
  <p><input id="novoMot" placeholder="Nome do novo motorista" style="width:300px;padding:5px"> <button data-acao="add">Acrescentar</button>
  <button data-acao="pwdefeito" title="Primeiro nome + 2026 (ex.: Carlos Rafael → carlos2026), só para quem ainda não tem palavra-passe">Definir palavra-passe por defeito a quem falta</button>
  <button data-acao="republicar" style="float:right" title="Volta a publicar todas as semanas já publicadas com os acessos atuais">Aplicar acessos a todas as semanas publicadas</button></p>
  <table class="lista"><tr><th>Nome</th><th>Palavra-passe</th><th>Acesso à app</th><th></th></tr>`;
  s.motoristas.forEach((n) => {
    const c = est.chaves[n];
    h += `<tr><td>${esc(n)}</td><td>${c ? '<span class="tag sim">definida</span>' : '<span class="tag nao">por definir</span>'}</td>
    <td>${c ? (c.ativo !== false ? '<span class="tag sim">ativo</span>' : '<span class="tag cinza">desativado</span>') : "—"}</td>
    <td><button data-acao="pw" data-n="${esc(n)}">${c ? "Mudar" : "Definir"} palavra-passe</button>
    ${c ? `<button data-acao="tog" data-n="${esc(n)}">${c.ativo !== false ? "Desativar" : "Ativar"}</button>` : ""}
    <button data-acao="rem" data-n="${esc(n)}">Remover</button></td></tr>`;
  });
  return h + "</table></div>";
}

// ---------------- confirmações (quem confirmou já ter visto o serviço desta semana) ----------------
// Cada motorista confirma na app dele, na vista "O meu serviço"; aqui só se mostra o
// resultado. Se a semana for publicada de novo (versão nova), confirmações da versão
// anterior deixam de contar e voltam a aparecer como "não confirmou".
est.confirmacoesSemana = null; // { versaoAtual, confirmacoes } da última vez que foi pedido
async function carregarConfirmacoesTab() {
  const inicio = est.semana && est.semana.inicio;
  if (!inicio) return;
  try {
    est.confirmacoesSemana = await api.listarConfirmacoes(inicio);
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
$("#conteudo").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-acao]"); if (!b) return;
  const n = b.dataset.n, s = est.semana;
  if (b.dataset.acao === "add") {
    const nome = $("#novoMot").value.toUpperCase().replace(/\s+/g, " ").trim();
    if (!nome) return info("Escreva o nome do motorista no campo antes de carregar em Acrescentar.");
    if (s.motoristas.some((x) => CR.normalizarNome(x) === CR.normalizarNome(nome))) return info("Esse motorista já existe.");
    s.motoristas.push(nome); s.motoristas.sort((a, b) => a.localeCompare(b, "pt")); marcarSujo(); mostrar();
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
    await api.chavesSet(est.chaves); mostrar();
    info(`Palavra-passe de <b>${esc(n)}</b> guardada. Publique de novo para que passe a valer na app.`);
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
    await api.chavesSet(est.chaves); mostrar();
    info(`<h3>Palavras-passe por defeito definidas ✔</h3><p>${lista.join("<br>") || "(nenhuma)"}</p>
      ${falhas.length ? `<p class="nota">Falharam: ${falhas.join("<br>")}</p>` : ""}
      <p class="nota">Publique de novo para que passem a valer na app. Comunique-as aos motoristas em mão.</p>`);
  } else if (b.dataset.acao === "tog") {
    est.chaves[n].ativo = est.chaves[n].ativo === false; await api.chavesSet(est.chaves); mostrar();
  } else if (b.dataset.acao === "rem") {
    if (!confirm(`Remover ${n} da lista de motoristas e tirar-lhe o acesso?`)) return;
    s.motoristas = s.motoristas.filter((x) => x !== n); delete est.chaves[n]; await api.chavesSet(est.chaves); marcarSujo(); mostrar();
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
      (c) => window.EscalasEdicao.criarServico(s, codigo, c.querySelector("#sModelo").value, c.querySelector("#sAlvo") ? c.querySelector("#sAlvo").value : null));
    if (!novoId) return;
    marcarSujo(); recalcular(); mostrar();
  } else if (b.dataset.acao === "novaRendicaoInicial") {
    const codigo = b.dataset.linha, colId = b.dataset.col, seg = b.dataset.seg;
    if (!window.EscalasEdicao.ativarRendicao(s, codigo, colId, seg)) return;
    marcarSujo(); recalcular(); mostrar();
  } else if (b.dataset.acao === "addmat") {
    const v = $("#novaMat").value.toUpperCase().trim().replace(/^(\d+)\s*-\s*/, "$1 - ");
    if (!v) return info("Escreva a matrícula no campo antes de carregar em Acrescentar.");
    if (s.matriculas.includes(v)) return info("Essa matrícula já existe.");
    s.matriculas.push(v); s.matriculas.sort();
    s.linhas.forEach((l) => { l.cores[v] = l.cores[v] || ["9BC2E6", "000000"]; });
    marcarSujo(); mostrar();
  } else if (b.dataset.acao === "remmat") {
    if (!confirm(`Remover a matrícula ${n} da lista?`)) return;
    s.matriculas = s.matriculas.filter((x) => x !== n); marcarSujo(); mostrar();
  } else if (b.dataset.acao === "igualarcores") {
    const codOrigem = b.dataset.linha;
    const origem = s.linhas.find((l) => l.codigo === codOrigem).cores[n] || ["9BC2E6", "000000"];
    s.linhas.forEach((l) => { l.cores[n] = [...origem]; });
    marcarSujo(); mostrar();
  } else if (b.dataset.acao === "pastaTrab") {
    const p = await api.escolherPasta("Pasta de trabalho");
    if (!p) return;
    est.cfg = await api.cfgSet({ pastaTrabalho: p });
    await carregarLista();
    mostrar();
  } else if (b.dataset.acao === "abrir") { api.abrirPasta(b.dataset.p); }
  else if (b.dataset.acao === "republicar") { republicarTodas(); }
  else if (b.dataset.acao === "guardarServidor") {
    const servidorUrl = $("#iServidorUrl").value.trim().replace(/\/+$/, "");
    const servidorToken = $("#iServidorToken").value.trim();
    est.cfg = await api.cfgSet({ servidorUrl, servidorToken });
    info("Dados do servidor guardados.");
  } else if (b.dataset.acao === "verServidor") {
    let lista;
    try { lista = await api.listarSemanasServidor(); }
    catch (e) { return info(`<h3>Falhou</h3><p class="nota">${esc(e.message || String(e))}</p>`); }
    if (!lista.length) return info("O servidor ainda não tem nenhuma semana guardada.");
    lista.sort((a, b2) => (a.inicio < b2.inicio ? 1 : -1));
    const aoClicarTransferir = async (e2) => {
      const t = e2.target.closest("button[data-transferir]");
      if (!t) return;
      const nome = t.dataset.transferir;
      t.disabled = true; t.textContent = "A transferir…";
      try {
        await api.transferirSemana(nome);
        $("#mCorpo").removeEventListener("click", aoClicarTransferir);
        $("#mCancelar").click();
        est.tab = null;
        await carregarLista(nome); await abrirSemana(nome);
      } catch (err) {
        t.disabled = false; t.textContent = "Trazer para este PC";
        info(`<h3>Falhou</h3><p class="nota">${esc(err.message || String(err))}</p>`);
      }
    };
    $("#mCorpo").addEventListener("click", aoClicarTransferir);
    await modal(`<h3>Semanas no servidor</h3>${lista.map((x) => `
      <div class="campo">${esc(R.tituloSemana(x.inicio))}
      <button data-transferir="${esc(x.nome)}">Trazer para este PC</button></div>`).join("")}`);
    $("#mCorpo").removeEventListener("click", aoClicarTransferir);
  } else if (b.dataset.acao === "guardarSenhaWeb") {
    const senha = $("#iSenhaWeb").value.trim();
    if (senha.length < 8) return info("O código de admin da página web tem de ter pelo menos 8 caracteres.");
    try {
      await api.definirSenhaWeb(senha);
      $("#iSenhaWeb").value = "";
      info('Código de admin da página web atualizado ✔<p class="nota">A partir de agora use este código (não o código de acesso do servidor) para entrar na página de admin pelo telemóvel/tablet.</p>');
    } catch (e) {
      info(`<h3>Falhou</h3><p class="nota">${esc(e.message || String(e))}</p>`);
    }
  }
});

// ---------------- matrículas ----------------
function painelMatriculas() {
  const s = est.semana;
  let h = `<div class="painel"><h2>Matrículas</h2><p class="nota">A cor de cada matrícula pode ser diferente em cada linha, como nas folhas. Mude a cor do fundo e da letra por linha.</p>
  <p><input id="novaMat" placeholder="Ex.: 47 - AB-12-CD" style="width:220px;padding:5px"> <button data-acao="addmat">Acrescentar</button></p>
  <table class="lista"><tr><th>Matrícula</th>${s.linhas.map((l) => `<th>${l.codigo}</th>`).join("")}<th></th></tr>`;
  s.matriculas.forEach((pl) => {
    h += `<tr><td><b>${esc(pl)}</b></td>`;
    s.linhas.forEach((l) => {
      const c = l.cores[pl] || ["9BC2E6", "000000"];
      h += `<td><input type="color" class="cor" data-cor="${l.codigo}|${esc(pl)}|0" value="#${c[0]}" title="Fundo"><input type="color" class="cor" data-cor="${l.codigo}|${esc(pl)}|1" value="#${c[1]}" title="Letra"></td>`;
    });
    h += `<td><button data-acao="igualarcores" data-n="${esc(pl)}" data-linha="${esc(s.linhas[0].codigo)}" title="Usa a cor da primeira linha (${esc(s.linhas[0].codigo)}) em todas as outras">Igualar cor em todas as linhas</button>
    <button data-acao="remmat" data-n="${esc(pl)}">Remover</button></td></tr>`;
  });
  return h + "</table></div>";
}
function painelMatriculasLivres() {
  const s = est.semana;
  const porDia = AV.usoMatriculasPorDia(s);
  const DIAS = [0, 1, 2, 3, 4, 5, 6].map((i) => AV.rotuloDia(s.inicio, i));
  let h = `<div class="painel" style="max-width:1400px"><h2>Matrículas livres por dia</h2>
  <p class="nota">Por dia: matrículas que não estão atribuídas a nenhum serviço, em nenhuma linha — candidatas a emprestar/usar noutro sítio nesse dia.</p>
  <table class="lista"><tr><th>Matrícula</th>${DIAS.map((d) => `<th>${d}</th>`).join("")}</tr>`;
  s.matriculas.forEach((pl) => {
    const usado = porDia[pl] || new Set();
    h += `<tr><td><b>${esc(pl)}</b></td>`;
    for (let i = 0; i < 7; i++) h += usado.has(i) ? `<td>em uso</td>` : `<td class="rel-ok">livre</td>`;
    h += `</tr>`;
  });
  return h + "</table></div>";
}
$("#conteudo").addEventListener("input", (e) => {
  const d = e.target.dataset;
  if (d.cor) {
    const [cod, pl, i] = d.cor.split("|"); const l = est.semana.linhas.find((x) => x.codigo === cod);
    l.cores[pl] = l.cores[pl] || ["9BC2E6", "000000"]; l.cores[pl][+i] = e.target.value.slice(1).toUpperCase(); marcarSujo();
  }
  if (d.lim) { est.semana.limites[d.lim] = +e.target.value; marcarSujo(); recalcular(); }
});

// ---------------- definições ----------------
function painelDefinicoes() {
  const c = est.cfg, L = est.semana && est.semana.limites;
  const lim = (k, t) => `<div class="campo"><label>${t}</label><input type="number" data-lim="${k}" value="${L[k]}"></div>`;
  return `<div class="painel"><h2>Definições</h2>
  ${est.semana ? "" : `<p class="nota">Ainda não há nenhuma escala nesta pasta de trabalho (ex.: primeira vez num PC novo). Configure aqui o servidor e depois use o botão abaixo.</p>`}
  <h3>Semanas no servidor</h3>
  <p class="nota">Usa isto para trazer para este PC uma semana que foi criada no servidor (ex.: pela página de admin na web) e que ainda não aparece no dropdown de Semana aqui.</p>
  <button data-acao="verServidor">Ver semanas no servidor…</button>
  <h3>Pasta de trabalho</h3>
  <div class="campo"><label>Pasta de trabalho (escalas)</label><span class="caminho">${esc(c.pastaTrabalho || "")}</span> <button data-acao="pastaTrab">Mudar</button> <button data-acao="abrir" data-p="${esc(c.pastaTrabalho || "")}">Abrir</button></div>
  <p class="nota">A app grava aí todas as semanas e, dentro de <b>Copias de seguranca</b>, uma cópia de cada gravação, as chaves dos motoristas e o que foi publicado.</p>
  <h3>Servidor</h3>
  <div class="campo"><label>Endereço do servidor</label><input id="iServidorUrl" placeholder="https://exemplo.duckdns.org" value="${esc(c.servidorUrl || "")}" style="width:320px"></div>
  <div class="campo"><label>Código de acesso (token)</label><input id="iServidorToken" type="password" placeholder="código secreto" value="${esc(c.servidorToken || "")}" style="width:320px"></div>
  <button data-acao="guardarServidor">Guardar</button>
  <p class="nota">É o servidor que publica as escalas para os motoristas (sem Google Drive). Cada publicação é um ficheiro cifrado novo — a app dos motoristas mostra sempre a versão mais recente de cada semana.</p>
  <h3>Admin pela web (telemóvel/tablet)</h3>
  <div class="campo"><label>Código de admin da página web</label><input id="iSenhaWeb" type="text" autocomplete="off" spellcheck="false" placeholder="mínimo 8 caracteres" style="width:320px"></div>
  <button data-acao="guardarSenhaWeb">Guardar código de admin da web</button>
  <p class="nota">É o código usado só para entrar na página de admin pelo telemóvel/tablet (admin.html) — nunca o código de acesso (token) acima, esse fica só para este programa. Defina aqui, carregue em "Guardar código de admin da web" e passe a usar este código na página web.</p>
  ${L ? `<h3>Limites dos avisos</h3>
  ${lim("toleranciaMatriculaMin", "Tolerância para matrículas (min)")}${lim("jornadaMaxH", "Jornada máxima por dia (h)")}${lim("conducaoMaxH", "Condução máxima por dia (h)")}${lim("repousoMinH", "Repouso mínimo entre dias (h)")}` : ""}
  </div>`;
}

// ---------------- botões do topo ----------------
$("#semanas").addEventListener("change", async (e) => {
  if (est.sujo && !confirm("Há alterações por guardar. Mudar de semana sem guardar?")) { e.target.value = est.nome; return; }
  abrirSemana(e.target.value);
});
$("#bGuardar").onclick = async () => {
  if (!est.semana) return info("Ainda não há nenhuma semana aberta. Veja as Definições.");
  est.semana.editadoEm = new Date().toISOString();
  const r = await api.gravarSemana(est.semana);
 
  est.nome = r.nome; marcarSujo(false); await carregarLista(r.nome);
};
$("#bAtualizar").onclick = async () => {
  if (!est.semana) return info("Ainda não há nenhuma semana aberta para atualizar. Veja as Definições.");
  if (est.sujo && !confirm("Há alterações por guardar nesta semana. Perdê-las e ir buscar a versão do servidor?")) return;
  est.chaves = await api.chavesGet();
  await abrirSemana(est.nome);
  info("Atualizado a partir do servidor ✔");
};
$("#bNova").onclick = async () => {
  if (!est.semana) return info(`Ainda não há nenhuma semana para copiar. Configure primeiro o servidor nas Definições e carregue em "Atualizar do servidor", ou copie manualmente um ficheiro de semana para a pasta de trabalho.`);
  const d = new Date(est.semana.inicio + "T12:00:00"); d.setDate(d.getDate() + 7);
  const sug = d.toISOString().slice(0, 10);
  const v = await modal(`<h3>Nova semana</h3><label>Primeiro dia da semana</label><input type="date" id="dNova" value="${sug}">
    <div class="nota">A semana nova começa como cópia desta (motoristas, matrículas e horários). Depois mude só o que for diferente.</div>`, (c) => c.querySelector("#dNova").value || false);
  if (!v) return;
  const nome = `semana-${v}.json`;
  if ((await api.listarSemanas()).includes(nome) && !confirm("Já existe uma escala para essa semana. Substituir?")) return;
  const s = JSON.parse(JSON.stringify(est.semana)); s.inicio = v; s.editadoEm = new Date().toISOString();
  est.semana = s; const r = await api.gravarSemana(s); est.nome = r.nome; marcarSujo(false);
  await carregarLista(r.nome); recalcular(); mostrar();
};
let cssFolhaCache = null;
async function cssFolha() {
  if (!cssFolhaCache) cssFolhaCache = await (await fetch("shared/escalas.css")).text();
  return cssFolhaCache;
}
function nomeFicheiroPdf(codigo, inicio) {
  return `Linha ${codigo} - ${R.tituloSemana(inicio).replace(/[\\/:*?"<>|]/g, "-")}.pdf`;
}
$("#bExportarPdfs").onclick = async () => {
  const s = est.semana;
  if (!s) return info("Ainda não há nenhuma semana aberta. Veja as Definições.");
  if (!s.linhas.length) return info("Esta semana não tem linhas.");
  const pasta = await api.escolherPasta("Pasta onde guardar os PDFs");
  if (!pasta) return;
  $("#estado").textContent = "A gerar PDFs…";
  const css = await cssFolha();
  const imgBase = new URL("shared/img/", location.href).href;
  const paginas = s.linhas.map((l) => ({
    nome: nomeFicheiroPdf(l.codigo, s.inicio),
    html: `<!doctype html><html><head><meta charset="utf-8"><style>${css}
@page { size: A3 landscape; margin: 6mm; }
body { margin: 0; }
</style></head><body>${R.folhaLinha({ semana: s, editar: false }, l.codigo, imgBase)}</body></html>`,
  }));
  const r = await api.exportarPdfs({ pasta, paginas });
  $("#estado").textContent = "";
  const falhas = r.filter((x) => !x.ok);
  info(`<h3>Exportação terminada</h3><p>${r.length - falhas.length} de ${r.length} PDF(s) guardado(s) em <span class="caminho">${esc(pasta)}</span>.</p>
    ${falhas.length ? `<p class="nota">Falharam: ${falhas.map((f) => esc(f.nome)).join(", ")}</p>` : ""}`);
};
function motoristasAtivos(s) {
  return s.motoristas.filter((m) => est.chaves[m] && est.chaves[m].ativo !== false).map((m) => Object.assign({ nome: m }, est.chaves[m]));
}
$("#bPublicar").onclick = async () => {
  const s = est.semana, n = est.avisos.avisos.length;
  if (!s) return info("Ainda não há nenhuma semana aberta. Veja as Definições.");
  if (!est.cfg.servidorUrl || !est.cfg.servidorToken) return info("Configure primeiro o servidor nas Definições.");
  // Grava sempre antes de publicar (mesmo sem alterações por guardar), para garantir
  // que a semana fica sempre também no servidor — não só localmente.
  s.editadoEm = new Date().toISOString();
  const r = await api.gravarSemana(s); est.nome = r.nome; marcarSujo(false);
  if (n && !confirm(`Esta semana tem ${n} aviso(s). Publicar mesmo assim?`)) return;
  const ativos = motoristasAtivos(s);
 
  const semAcesso = s.motoristas.filter((m) => !est.chaves[m]);
  if (!ativos.length) return info("Nenhum motorista tem palavra-passe. Defina-as no separador Motoristas.");
  $("#estado").textContent = "A cifrar e publicar…";
  try {
    const ficheiro = await api.publicar(await CR.publicar(s, ativos));
    await carregarLista(est.nome); marcarSujo(false);
    info(`<h3>Publicado ✔</h3><p>${R.tituloSemana(s.inicio)} publicada para <b>${ativos.length}</b> motorista(s).</p>
      <p>Ficheiro: <span class="caminho">${esc(ficheiro)}</span><br>Cada publicação é um ficheiro novo: as versões anteriores ficam no servidor e os motoristas veem sempre a mais recente.</p>
      ${semAcesso.length ? `<p class="nota">Sem palavra-passe (não conseguem ver): ${semAcesso.map(esc).join(", ")}</p>` : ""}`);
  } catch (e) {
    info(`<h3>Falhou a publicação</h3><p class="nota">${esc(e.message || String(e))}</p>`);
  } finally {
    $("#estado").textContent = "";
  }
};
async function republicarTodas() {
  const pubs = (await api.listarPublicadas()).map((p) => p.inicio);
  if (!pubs.length) return info("Ainda não há semanas publicadas.");
  if (!confirm(`Voltar a publicar ${pubs.length} semana(s) com os acessos atuais? Motoristas desativados ou removidos deixam de as conseguir abrir.`)) return;
  let feitas = 0, falta = [], erros = [];
  for (const d of pubs) {
    try {
      const s = await api.lerSemana(`semana-${d}.json`);
      if (!s) { falta.push(d); continue; }
      const ativos = motoristasAtivos(s);
      if (!ativos.length) { falta.push(d); continue; }
      $("#estado").textContent = `A republicar ${R.tituloSemana(d)}…`;
      await api.publicar(await CR.publicar(s, ativos)); feitas++;
    } catch (e) { erros.push(`${d}: ${e.message || e}`); }
  }
  await carregarLista(est.nome); marcarSujo(est.sujo);
  info(`<h3>Acessos aplicados ✔</h3><p>${feitas} semana(s) publicadas de novo.</p>
    ${falta.length ? `<p class="nota">Não republicadas (sem escala guardada ou sem motoristas com acesso): ${falta.join(", ")}</p>` : ""}
    ${erros.length ? `<p class="nota">Falharam: ${erros.map(esc).join("<br>")}</p>` : ""}`);
}
api.aoPedirFecho(async () => {
  if (!est.sujo || confirm("Há alterações por guardar. Sair sem guardar?")) api.fechar();
});
document.querySelectorAll(".credito-btn").forEach((b) => {
  b.onclick = () => info(`<h3>Escalas FlixBus</h3><p>Aplicação feita por <b>Ruipica Productions</b>.</p>`);
});

// ---------------- ecrã inicial (Escalas / Manutenção-Oficina) ----------------
function mostrarEcra(v) {
  $("#vMenu").hidden = v !== "menu";
  $("#vEscalas").hidden = v !== "escalas";
  $("#vOficina").hidden = v !== "oficina";
}
$("#bIrEscalas").onclick = () => mostrarEcra("escalas");
$("#bVoltarMenu1").onclick = () => mostrarEcra("menu");
$("#bVoltarMenu2").onclick = () => mostrarEcra("menu");
$("#bIrOficina").onclick = () => { mostrarEcra("oficina"); carregarOficina(); };
$("#bAtualizarOficina").onclick = () => carregarOficina();

// ---------------- Manutenção / Oficina: avarias reportadas pelos motoristas ----------------
const TIPOS_AVARIA = ["carroçaria", "elétrico", "mecânico"];
est.avarias = null; est.ofiFiltroTipo = ""; est.ofiFiltroEstado = "";
async function carregarOficina() {
  const m = $("#conteudoOficina");
  m.innerHTML = `<div class="painel"><p class="nota">A carregar…</p></div>`;
  try {
    est.avarias = await api.listarAvarias();
  } catch (e) {
    m.innerHTML = `<div class="painel"><p class="erro-msg" style="color:#c00">${esc(e.message)}</p></div>`;
    return;
  }
  mostrarOficina();
}
function mostrarOficina() {
  const lista = (est.avarias || []).filter((a) =>
    (!est.ofiFiltroTipo || a.tipo === est.ofiFiltroTipo) && (!est.ofiFiltroEstado || a.estado === est.ofiFiltroEstado));
  let h = `<div class="painel"><h2>Avarias reportadas pelos motoristas</h2>
    <div class="campo">
      <select id="ofiFiltroTipo"><option value="">Todos os tipos</option>
        ${TIPOS_AVARIA.map((t) => `<option value="${t}" ${est.ofiFiltroTipo === t ? "selected" : ""}>${t}</option>`).join("")}
      </select>
      <select id="ofiFiltroEstado"><option value="">Todos os estados</option>
        ${["novo", "em curso", "resolvido"].map((s) => `<option value="${s}" ${est.ofiFiltroEstado === s ? "selected" : ""}>${s}</option>`).join("")}
      </select>
    </div>
    <table class="lista"><tr><th>Data</th><th>Motorista</th><th>Tipo</th><th>Matrícula</th><th>Descrição</th><th>Estado</th></tr>`;
  if (!lista.length) h += `<tr><td colspan="6" class="nota">Sem avarias para mostrar.</td></tr>`;
  const baseServidor = (est.cfg.servidorUrl || "").replace(/\/+$/, "");
  h += lista.map((a) => {
    const fotos = (a.fotos || []).map((f) => {
      const u = `${baseServidor}/api/avarias/fotos/${encodeURIComponent(f)}`;
      return `<a href="${u}" target="_blank" rel="noopener"><img class="foto-mini" src="${u}"></a>`;
    }).join("");
    return `<tr><td>${esc(dataHora(a.data))}</td><td>${esc(a.nome)}</td><td>${esc(a.tipo)}</td><td>${esc(a.matricula || "—")}</td>
    <td>${esc(a.descricao)}${fotos ? `<div class="fotos">${fotos}</div>` : ""}</td>
    <td><select data-id="${esc(a.id)}">
      <option value="novo" ${a.estado === "novo" ? "selected" : ""}>Novo</option>
      <option value="em curso" ${a.estado === "em curso" ? "selected" : ""}>Em curso</option>
      <option value="resolvido" ${a.estado === "resolvido" ? "selected" : ""}>Resolvido</option>
    </select></td></tr>`;
  }).join("");
  $("#conteudoOficina").innerHTML = h + "</table></div>";
}
$("#conteudoOficina").addEventListener("change", async (e) => {
  if (e.target.id === "ofiFiltroTipo") { est.ofiFiltroTipo = e.target.value; mostrarOficina(); return; }
  if (e.target.id === "ofiFiltroEstado") { est.ofiFiltroEstado = e.target.value; mostrarOficina(); return; }
  const id = e.target.dataset && e.target.dataset.id;
  if (!id) return;
  try {
    await api.mudarEstadoAvaria(id, e.target.value);
    const a = est.avarias.find((x) => x.id === id);
    if (a) a.estado = e.target.value;
  } catch (err) {
    info(err.message);
    mostrarOficina();
  }
});

// ---------------- arranque ----------------
(async function () {
  try { $("#versaoApp").textContent = "v" + await api.getVersao(); } catch { /* ignora */ }
  est.cfg = await api.cfgGet();
  est.chaves = await api.chavesGet();
  const lst = await carregarLista();
  if (lst.length) await abrirSemana(lst[0]);
  else { est.tab = "DEF"; desenharTabs(); mostrar(); }
})();
