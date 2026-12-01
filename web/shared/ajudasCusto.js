/*
 * Cálculo das Ajudas de Custo (linhas nacionais) a partir das escalas já
 * publicadas e decifradas. Usado pela app Android e pela app Web.
 *
 * Regras (confirmadas pelo motorista):
 *  - Prémio diário FlixBus: 15 €, em qualquer dia com serviço.
 *  - Almoço: 10 € se o serviço começa antes das 13h00.
 *  - Jantar: 10 € se o serviço acaba depois das 20h15.
 *  - Plus: 5 € se o serviço começa antes das 6h15 ou acaba depois da 1h00.
 *  - A hora de "fim" conta com 15 min de margem (ida ao parque, limpar e estacionar).
 *
 * Casos raros (ex.: um dia com duas linhas diferentes, ou dados em falta)
 * ficam só com os valores calculados a partir do que existir — o motorista
 * pode sempre corrigir à mão no ecrã antes de exportar.
 */
(function (root) {
  "use strict";
  const N = (x) => (x || "").toUpperCase().trim();

  function paraMinutos(hhmm, baseMin) {
    if (!hhmm) return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
    if (!m) return null;
    let min = Number(m[1]) * 60 + Number(m[2]);
    // se for claramente mais cedo do que a base (ex.: começou às 23h, chega "00:20"), é já o dia seguinte
    if (baseMin != null && min < baseMin - 180) min += 1440;
    return min;
  }

  function minParaHora(min) {
    if (min == null) return "";
    const m = ((min % 1440) + 1440) % 1440;
    return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
  }

  /** Itens (serviços/rendições) deste motorista num dia já decifrado da semana. */
  function itensDoDia(semana, dia, nome) {
    const nomeN = N(nome), itens = [];
    semana.linhas.forEach((linha) => linha.colunas.forEach((col) => {
      if (col.vazia) return;
      const dc = dia.colunas[col.id];
      if (!dc) return;
      col.segmentos.forEach((sdef, si) => {
        const ds = dc.segmentos[si];
        if (!ds) return;
        const quem = linha.multi ? ds.motorista : dc.motorista;
        const comHora = ds.paragens.filter((p) => p.hora);
        if (N(quem) === nomeN && comHora.length) itens.push({ linha: linha.codigo, paragens: ds.paragens });
        (sdef.rendicoes || []).forEach((r, ri) => {
          if (N((ds.rendicoes || [])[ri]) === nomeN)
            itens.push({ linha: linha.codigo, paragens: ds.paragens.slice(r.de, r.ate + 1) });
        });
      });
    }));
    return itens;
  }

  /** Resumo de um dia para este motorista: linha(s), hora de início, hora de fim (com margem), ou folga. */
  function resumoDia(semana, dia, nome) {
    const itens = itensDoDia(semana, dia, nome);
    if (!itens.length) return { folga: true };
    const linhas = [...new Set(itens.map((i) => i.linha))];
    let inicioMin = null;
    itens.forEach((it) => {
      const horas = it.paragens.filter((p) => p.hora).map((p) => p.hora);
      if (!horas.length) return;
      const ini = paraMinutos(horas[0], null);
      if (ini != null && (inicioMin == null || ini < inicioMin)) inicioMin = ini;
    });
    let fimMin = null;
    itens.forEach((it) => {
      const horas = it.paragens.filter((p) => p.hora).map((p) => p.hora);
      if (!horas.length) return;
      const fim = paraMinutos(horas[horas.length - 1], inicioMin);
      if (fim != null && (fimMin == null || fim > fimMin)) fimMin = fim;
    });
    const fimComMargem = fimMin == null ? null : fimMin + 15;
    return {
      folga: false,
      linhas,
      inicioMin, fimMin: fimComMargem,
      horaInicio: minParaHora(inicioMin),
      horaFim: minParaHora(fimMin),
    };
  }

  /** Valores em € das Ajudas de Custo nacionais, a partir do resumo de um dia. */
  function regrasNacionais(r) {
    if (!r || r.folga || r.inicioMin == null) return { flixbus: 0, almoco: 0, jantar: 0, plus: 0 };
    const flixbus = 15;
    const almoco = r.inicioMin < 13 * 60 ? 10 : 0;
    let jantar = r.fimMin != null && r.fimMin > 20 * 60 + 15 ? 10 : 0;
    // exceção: serviço 1005 com chegada oficial às 19h45 (Guimarães-Guimarães) também paga jantar
    if (!jantar && r.linhas && r.linhas.includes("1005") && r.horaFim === "19h45") jantar = 10;
    const plus = (r.inicioMin < 6 * 60 + 15 || (r.fimMin != null && r.fimMin > 24 * 60 + 60)) ? 5 : 0;
    return { flixbus, almoco, jantar, plus };
  }

  const api = { itensDoDia, resumoDia, regrasNacionais, minParaHora };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EscalasAjudas = api;
})(typeof window !== "undefined" ? window : globalThis);
