/*
 * Desenho das folhas de escala (igual às folhas FlixBus/Goonbus) e do
 * "O meu serviço". Usado pela app Windows (modo edição) e pela app Android
 * (só leitura).
 */
(function (root) {
  "use strict";
  const DLONG = ["Domingo", "2ª Feira", "3ª Feira", "4ª Feira", "5ª Feira", "6ª Feira", "Sábado"];
  const MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const MESL = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function data(inicio, i) { const d = new Date(inicio + "T12:00:00"); d.setDate(d.getDate() + i); return d; }
  function rotuloDia(inicio, i) { const d = data(inicio, i); return DLONG[d.getDay()] + " " + d.getDate(); }
  function tituloSemana(inicio) {
    const a = data(inicio, 0), b = data(inicio, 6);
    return `DIA ${a.getDate()} ${MES[a.getMonth()]} A ${String(b.getDate()).padStart(2, "0")} ${MESL[b.getMonth()]} ${b.getFullYear()}`;
  }

  function opcoes(lista, atual) {
    let h = `<option value=""></option>`;
    const l = atual && !lista.includes(atual) ? [atual].concat(lista) : lista;
    for (const v of l) h += `<option${v === atual ? " selected" : ""}>${esc(v)}</option>`;
    return h;
  }

  // ---- células -------------------------------------------------------------
  // ctx.editar: edição completa (Windows). ctx.editarMenus: edição no modo admin da web
  // (telemóvel) — menus (motorista/matrícula/rendição) e horas, tal como no Windows.
  function celNome(ctx, key, nome) {
    const err = ctx.erros && ctx.erros.has(key) ? " erro" : "";
    // Motorista por definir (nome só com "?"): destaca sempre a amarelo.
    const porDefinir = /^\?+$/.test(String(nome || "").trim()) ? " amarelo" : "";
    if (ctx.editar || ctx.editarMenus) return `<td colspan="2" class="nome${err}${porDefinir}"><select class="${porDefinir.trim()}" data-k="${key}">${opcoes(ctx.semana.motoristas, nome)}</select></td>`;
    return `<td colspan="2" class="nome${err}${porDefinir}">${esc(nome)}</td>`;
  }
  function celBus(ctx, linha, key, pl) {
    const cor = pl && linha.cores[pl];
    const err = ctx.erros && ctx.erros.has(key);
    const st = err ? "" : cor ? ` style="background:#${cor[0]};color:#${cor[1]}"` : "";
    const cls = "bus" + (err ? " erro" : "") + (pl ? "" : " vaziobus");
    if (ctx.editar || ctx.editarMenus) return `<td class="${cls}"${st}><select data-k="${key}">${opcoes(ctx.semana.matriculas, pl)}</select></td>`;
    return `<td class="${cls}"${st}>${esc(pl)}</td>`;
  }

  // Linha amarela logo abaixo do motorista principal, para um 2º motorista que só faz
  // uma parte do serviço (ex.: leva o autocarro até Famalicão e entrega-o ao principal).
  // Só aparece no serviço que parte às 11:05 (ver linhasColuna) — os outros serviços
  // da mesma linha (ex.: 06:05, 16:30) nunca o têm.
  function celRendicaoInicial(ctx, linha, col, si, sdef, ds, base) {
    if (sdef.rendicoes && sdef.rendicoes.length) {
      const ri = 0;
      const nome = (ds.rendicoes || [])[ri];
      const key = `${base}|r${ri}`;
      const err = ctx.erros && ctx.erros.has(key) ? " erro" : "";
      if (ctx.editar || ctx.editarMenus)
        return [`<td colspan="2" class="nome amarelo${err}"><select class="amarelo" data-k="${key}">${opcoes(ctx.semana.motoristas, nome)}</select><button type="button" class="x-rend" title="Remover este 2º motorista (todos os dias)" data-acao="removerRendicao" data-linha="${esc(linha.codigo)}" data-col="${esc(col.id)}" data-seg="${si}" data-ri="${ri}">×</button></td>`, `<td class="bus verde"></td>`];
      return [`<td colspan="2" class="nome amarelo${err}">${esc(nome)}</td>`, `<td class="bus verde"></td>`];
    }
    if (ctx.editar || ctx.editarMenus)
      return [`<td colspan="2" class="nome"><button type="button" class="btn-rend2" data-acao="novaRendicaoInicial" data-linha="${esc(linha.codigo)}" data-col="${esc(col.id)}" data-seg="${si}">+ 2º motorista</button></td>`, `<td></td>`];
    return [`<td></td>`, `<td></td>`, `<td></td>`];
  }

  // linhas de uma coluna num dia (lista de arrays de <td>)
  function linhasColuna(ctx, linha, col, dia) {
    const R = [];
    if (col.vazia) {
      R.push([`<td colspan="2" class="rot">${esc(linha.rotulo)}</td>`, `<td class="rot b">BUS</td>`]);
      R.push([`<td colspan="2" class="nome amarelo"></td>`, `<td class="bus verde"></td>`]);
      for (let k = 0; k < col.linhas; k++) R.push([`<td></td>`, `<td></td>`, `<td></td>`]);
      return R;
    }
    const dc = dia.colunas[col.id];
    R.push([`<td colspan="2" class="rot">${esc(linha.rotulo)}</td>`, `<td class="rot b">BUS</td>`]);
    col.segmentos.forEach((sdef, si) => {
      const ds = dc.segmentos[si];
      const base = `${dia.idx}|${col.id}|${si}`;
      // Só o serviço que parte às 11:05 tem 2º motorista (linha amarela) — os
      // outros serviços da mesma linha (ex.: 06:05, 16:30) nunca mostram isto.
      const partidaOnzeECinco = si === 0 && ds.paragens[0] && ds.paragens[0].hora === "11:05";
      const comCelInicial = linha.linhaEmBrancoDepoisNome && partidaOnzeECinco;
      if (linha.multi) {
        R.push([celNome(ctx, base + "|m", ds.motorista), celBus(ctx, linha, base + "|p", ds.matricula)]);
      } else if (si === 0) {
        R.push([celNome(ctx, base + "|m", dc.motorista), celBus(ctx, linha, base + "|p", ds.matricula)]);
        if (comCelInicial) R.push(celRendicaoInicial(ctx, linha, col, si, sdef, ds, base));
        else if (linha.linhaEmBrancoDepoisNome) R.push([`<td></td>`, `<td></td>`, `<td></td>`]);
      } else {
        // Troço seguinte (ex.: volta) de uma linha não-multi: por omissão é o mesmo
        // motorista da ida, mas pode escolher-se aqui um motorista diferente para
        // este troço (fica guardado só neste segmento, sem mexer no da ida).
        R.push([celNome(ctx, base + "|m", ds.motorista || dc.motorista), celBus(ctx, linha, base + "|p", ds.matricula)]);
        if (sdef.linhaEmBrancoDepoisBus) R.push([`<td></td>`, `<td></td>`, `<td></td>`]);
      }
      // rendições por paragem (a ri=0 já aparece na linha amarela acima, quando
      // é o caso — não mostrar aqui outra vez, para não duplicar o mesmo nome)
      const rendAt = {};
      sdef.rendicoes.forEach((r, ri) => {
        if (comCelInicial && ri === 0) return;
        rendAt[r.de] = { ri, inicio: true };
        if (r.mostrarFim) rendAt[r.ate] = { ri, inicio: false };
      });
      ds.paragens.forEach((p, k) => {
        let lig = `<td class="lig">${esc(p.lig)}</td>`;
        const rd = rendAt[k];
        if (rd) {
          const nome = (ds.rendicoes || [])[rd.ri];
          const key = `${base}|r${rd.ri}`;
          const err = ctx.erros && ctx.erros.has(key) ? " erro" : "";
          if ((ctx.editar || ctx.editarMenus) && rd.inicio)
            lig = `<td class="lig rend${err}"><select data-k="${key}">${opcoes(ctx.semana.motoristas, nome)}</select><button type="button" class="x-rend" title="Remover este 2º motorista (todos os dias)" data-acao="removerRendicao" data-linha="${esc(linha.codigo)}" data-col="${esc(col.id)}" data-seg="${si}" data-ri="${rd.ri}">×</button></td>`;
          else lig = `<td class="lig rend${err}">${esc(nome ? nome.split(" ")[0] : "")}</td>`;
        }
        const nk = `${base}|n${k}`;
        const par = (ctx.editar || ctx.editarMenus) && (p.nome || p.hora)
          ? `<td class="par"><input data-k="${nk}" value="${esc(p.nome)}"></td>`
          : `<td class="par">${esc(p.nome)}</td>`;
        const hk = `${base}|h${k}`;
        const hora = (ctx.editar || ctx.editarMenus) && p.hora !== undefined && (p.nome || p.hora)
          ? `<td class="hora"><input data-k="${hk}" value="${esc(p.hora)}" maxlength="5"></td>`
          : `<td class="hora">${esc(p.hora)}</td>`;
        R.push([par, lig, hora]);
      });
    });
    return R;
  }

  /** Folha completa de uma linha (7 dias). ctx: {semana, editar, editarMenus, erros:Set} */
  function folhaLinha(ctx, codigo, imgBase) {
    const s = ctx.semana, linha = s.linhas.find((l) => l.codigo === codigo);
    const ncol = linha.colunas.length;
    let h = `<div class="folha" data-linha="${esc(codigo)}">`;
    h += `<div class="cab"><div class="logos"><img src="${imgBase}flixbus.png" alt="FlixBus"><img src="${imgBase}goonbus.png" alt="Goonbus"></div>`;
    h += `<div class="tit"><div class="t1">${esc(tituloSemana(s.inicio))}</div><div class="t2">${esc(linha.titulo)}</div></div></div>`;
    h += `<table class="esc${linha.multi ? " multi" : ""}"><colgroup><col class="cdia">`;
    for (let c = 0; c < ncol; c++) h += `<col class="cpar"><col class="clig"><col class="chora"><col class="csep">`;
    h += `</colgroup>`;
    s.dias.forEach((dia) => {
      const cols = linha.colunas.map((col) => linhasColuna(ctx, linha, col, dia));
      const n = Math.max(...cols.map((c) => c.length));
      // Cada dia fica no seu próprio <tbody>: a célula do dia usa rowspan sobre
      // estas linhas, por isso a impressão não pode cortar a página a meio do
      // grupo (partiria essa célula e duplicaria/cortava nomes entre páginas).
      h += "<tbody>";
      for (let r = 0; r < n; r++) {
        h += "<tr>";
        if (r === 0) h += `<td class="dia" rowspan="${n}"><span>${esc(rotuloDia(s.inicio, dia.idx))}</span></td>`;
        cols.forEach((c) => {
          h += c[r] ? c[r].join("") : `<td class="pad"></td><td class="pad"></td><td class="pad"></td>`;
          h += `<td class="sep"></td>`;
        });
        h += "</tr>";
      }
      h += `<tr class="sepdia"><td colspan="${1 + ncol * 4}"></td></tr>`;
      h += "</tbody>";
    });
    return h + "</table></div>";
  }

  /** "O meu serviço": serviços da semana de um motorista. */
  function meuServico(semana, nome) {
    const N = (x) => (x || "").toUpperCase().trim();
    nome = N(nome);
    let h = `<div class="meu"><h2>${esc(nome)}</h2><div class="sub">${esc(tituloSemana(semana.inicio))}</div>`;
    semana.dias.forEach((dia) => {
      const itens = [];
      semana.linhas.forEach((linha) => linha.colunas.forEach((col) => {
        if (col.vazia) return;
        const dc = dia.colunas[col.id];
        col.segmentos.forEach((sdef, si) => {
          const ds = dc.segmentos[si];
          const quem = ds.motorista || dc.motorista;
          const comHora = ds.paragens.filter((p) => p.hora);
          if (N(quem) === nome && comHora.length) itens.push({ linha, ds, paragens: ds.paragens, tipo: "" });
          sdef.rendicoes.forEach((r, ri) => {
            if (N((ds.rendicoes || [])[ri]) === nome)
              itens.push({ linha, ds, paragens: ds.paragens.slice(r.de, r.ate + 1), tipo: "Rendição" });
          });
        });
      }));
      h += `<div class="dia-card"><div class="dia-t">${esc(rotuloDia(semana.inicio, dia.idx))}</div>`;
      if (!itens.length) h += `<div class="folga">FOLGA</div>`;
      itens.sort((a, b) => (a.paragens.find((p) => p.hora) || {}).hora > (b.paragens.find((p) => p.hora) || {}).hora ? 1 : -1);
      itens.forEach((it) => {
        const cor = it.ds.matricula && it.linha.cores[it.ds.matricula];
        const pl = it.ds.matricula ? `<span class="pl" style="${cor ? `background:#${cor[0]};color:#${cor[1]}` : ""}">${esc(it.ds.matricula)}</span>` : "";
        h += `<div class="item"><div class="it-t"><b>Linha ${esc(it.linha.codigo)}</b>${it.tipo ? ` · <i>${it.tipo}</i>` : ""} ${pl}</div><table class="pars">`;
        it.paragens.forEach((p) => { if (p.nome || p.hora) h += `<tr><td>${esc(p.nome)}</td><td class="l">${esc(p.lig)}</td><td class="h">${esc(p.hora)}</td></tr>`; });
        h += `</table></div>`;
      });
      h += `</div>`;
    });
    return h + `</div>`;
  }

  const api = { folhaLinha, meuServico, rotuloDia, tituloSemana };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EscalasRender = api;
})(typeof window !== "undefined" ? window : globalThis);
