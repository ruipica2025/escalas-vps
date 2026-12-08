/*
 * Avisos da escala (só na app Windows):
 *  - motorista em 2 sítios à mesma hora
 *  - matrícula em 2 serviços à mesma hora (com tolerância)
 *  - jornada do dia acima do limite, condução do dia acima do limite,
 *    repouso entre dias abaixo do limite
 * Devolve { avisos: [{tipo, texto, celulas:[chave]}], celulasComErro: Set }.
 * Chaves de célula: "dia|colunaId|segmento|m" (motorista), "|p" (matrícula),
 * "|r<n>" (rendição n).
 */
(function (root) {
  "use strict";
  const DIAS_CURTOS = ["Dom", "2ª", "3ª", "4ª", "5ª", "6ª", "Sáb"];

  function hm(t) {
    if (!t || !/^\d{1,2}:\d{2}$/.test(t)) return null;
    const [h, m] = t.split(":").map(Number);
    return h * 60 + m;
  }
  function fmt(min) {
    min = Math.round(min);
    return Math.floor(min / 60) + "h" + String(min % 60).padStart(2, "0");
  }
  function hora(min) {
    const x = ((Math.round(min) % 1440) + 1440) % 1440;
    return String(Math.floor(x / 60)).padStart(2, "0") + ":" + String(x % 60).padStart(2, "0");
  }
  function rotuloDia(inicio, i) {
    const d = new Date(inicio + "T12:00:00");
    d.setDate(d.getDate() + i);
    return DIAS_CURTOS[d.getDay()] + " " + d.getDate();
  }
  const ehEspaco = (p) => !p.nome && !p.lig && !p.hora;

  // minutos absolutos de cada paragem com hora (cruzar a meia-noite soma 24h)
  function tempos(paragens, dia) {
    const out = [];
    let ant = null, extra = 0;
    for (const p of paragens) {
      const t = hm(p.hora);
      if (t == null) { out.push(null); continue; }
      if (ant != null && t + extra < ant) extra += 1440;
      out.push(dia * 1440 + t + extra);
      ant = t + extra;
    }
    return out;
  }

  /** Lista de intervalos (motoristas, matrículas) de toda a semana. */
  function intervalos(semana) {
    const mot = [], mat = [];
    semana.linhas.forEach((linha) => {
      linha.colunas.forEach((col) => {
        if (col.vazia) return;
        semana.dias.forEach((dia) => {
          const dc = dia.colunas[col.id];
          if (!dc) return;
          let servico = null;
          col.segmentos.forEach((sdef, si) => {
            const ds = dc.segmentos[si];
            const T = tempos(ds.paragens, dia.idx);
            const comHora = T.map((v, k) => (v != null ? k : -1)).filter((k) => k >= 0);
            if (!comHora.length) return;
            if (!servico) { const p0 = ds.paragens[comHora[0]]; servico = cap(p0.nome) + " " + p0.hora; }
            const k0 = comHora[0];
            const k1 = sdef.checkAte != null ? sdef.checkAte : comHora[comHora.length - 1];
            const base = { linha: linha.codigo, servico, dia: dia.idx };
            const parte = si === 0 ? "ida" : (col.segmentos.length === 2 ? "volta" : "troço " + (si + 1));
            const pl = ds.matricula;
            if (pl) mat.push(Object.assign({ valor: pl, a: T[k0], b: T[k1], parte, cel: `${dia.idx}|${col.id}|${si}|p` }, base));
            const nomeSeg = ds.motorista || dc.motorista;
            const celSeg = `${dia.idx}|${col.id}|${si}|m`;
            // cortes: rendições e linhas em branco (pausa)
            // Caso especial: 2º motorista do serviço 1044 das 11:05 (ri=0) só
            // faz Barcelos até ao Porto, mesmo que o "ate" gravado seja mais
            // largo (dados antigos, de antes desta regra) — recalcula aqui só
            // para este caso, sem mexer nos dados nem nas outras linhas.
            const ateEfetivo = sdef.rendicoes.map((r, ri) => {
              if (linha.codigo === "1044" && si === 0 && ri === 0 && ds.paragens[0] && ds.paragens[0].hora === "11:05") {
                const paragens = ds.paragens;
                const ultimo = paragens.length ? paragens.length - 1 : 0;
                const espaco = paragens.findIndex((p) => !p.nome && !p.lig && !p.hora);
                const limite = espaco > 0 ? espaco - 1 : ultimo;
                const porto = paragens.findIndex((p, k) => k <= limite && (p.nome || "").trim().toUpperCase() === "PORTO");
                return porto >= 0 ? porto : limite;
              }
              return r.ate;
            });
            const cortes = sdef.rendicoes.map((r, ri) => [r.de, ateEfetivo[ri]]);
            ds.paragens.forEach((p, k) => {
              if (ehEspaco(p)) {
                const antes = comHora.filter((x) => x < k), depois = comHora.filter((x) => x > k);
                if (antes.length && depois.length) cortes.push([antes[antes.length - 1], depois[0]]);
              }
            });
            cortes.sort((x, y) => x[0] - y[0]);
            let cur = k0;
            const pecas = [];
            for (const [f, t] of cortes) { if (f > cur) pecas.push([cur, f]); cur = Math.max(cur, t); }
            if (k1 > cur) pecas.push([cur, k1]);
            if (nomeSeg) pecas.forEach(([x, y]) => { if (T[x] != null && T[y] != null) mot.push(Object.assign({ valor: nomeSeg, a: T[x], b: T[y], cel: celSeg, rend: false }, base)); });
            sdef.rendicoes.forEach((r, ri) => {
              const nm = (ds.rendicoes || [])[ri];
              const ate = ateEfetivo[ri];
              if (nm && T[r.de] != null && T[ate] != null)
                mot.push(Object.assign({ valor: nm, a: T[r.de], b: T[ate], cel: `${dia.idx}|${col.id}|${si}|r${ri}`, rend: true }, base, { servico: servico + " (rendição)" }));
            });
          });
        });
      });
    });
    return { mot, mat };
  }
  function cap(s) { return String(s || "").toLowerCase().replace(/(^|[\s(])\S/g, (c) => c.toUpperCase()); }

  /** Conjunto (Set) das matrículas usadas nalgum serviço/dia desta semana. */
  function matriculasUsadas(semana) {
    const usadas = new Set();
    const porDia = usoMatriculasPorDia(semana);
    Object.keys(porDia).forEach((pl) => { if (porDia[pl].size) usadas.add(pl); });
    return usadas;
  }

  /** Por matrícula, o conjunto (Set) dos índices de dia (0-6) em que está a ser usada nalgum serviço/linha. */
  function usoMatriculasPorDia(semana) {
    const uso = {};
    semana.matriculas.forEach((pl) => { uso[pl] = new Set(); });
    semana.linhas.forEach((linha) => {
      linha.colunas.forEach((col) => {
        if (col.vazia) return;
        semana.dias.forEach((dia) => {
          const dc = dia.colunas[col.id];
          if (!dc) return;
          col.segmentos.forEach((_sdef, si) => {
            const ds = dc.segmentos[si];
            if (!ds || !ds.matricula) return;
            if (!uso[ds.matricula]) uso[ds.matricula] = new Set();
            uso[ds.matricula].add(dia.idx);
          });
        });
      });
    });
    return uso;
  }

  // Dia de trabalho anterior de um motorista, saltando folgas (dias sem nenhum
  // serviço) — o descanso conta-se desde o fim desse dia, mesmo que haja 1 ou
  // mais dias de folga pelo meio, e não só quando o dia mesmo antes foi trabalhado.
  function diaAnteriorTrabalhado(porDia, nome, d) {
    for (let i = d - 1; i >= 0; i--) {
      const lst = porDia.get(nome + "|" + i);
      if (lst) return lst;
    }
    return null;
  }

  function calcular(semana) {
    const L = semana.limites || {};
    const tol = L.toleranciaMatriculaMin ?? 15, jMax = (L.jornadaMaxH ?? 15) * 60, cMax = (L.conducaoMaxH ?? 10) * 60, rMin = (L.repousoMinH ?? 9) * 60;
    const { mot, mat } = intervalos(semana);
    const avisos = [], erro = new Set();
    const dl = (i) => rotuloDia(semana.inicio, i);
    // choques de motorista
    mot.forEach((x, i) => {
      const outro = mot.some((y, j) => j !== i && y.valor === x.valor && y.a < x.b && y.b > x.a);
      if (outro) {
        avisos.push({ tipo: "motorista", texto: `${x.valor} está em 2 sítios à mesma hora: Linha ${x.linha} · ${x.servico} (${hora(x.a)}–${hora(x.b)}) — ${dl(x.dia)}`, celulas: [x.cel] });
        erro.add(x.cel);
      }
    });
    // choques de matrícula
    mat.forEach((x, i) => {
      const outro = mat.some((y, j) => j !== i && y.valor === x.valor && y.a < x.b - tol && y.b > x.a + tol);
      if (outro) {
        avisos.push({ tipo: "matricula", texto: `Matrícula ${x.valor} usada em 2 serviços à mesma hora: Linha ${x.linha} · ${x.servico} · ${x.parte} (${hora(x.a)}–${hora(x.b)}) — ${dl(x.dia)}`, celulas: [x.cel] });
        erro.add(x.cel);
      }
    });
    // jornadas
    const porDia = new Map();
    mot.forEach((x) => {
      const k = x.valor + "|" + x.dia;
      if (!porDia.has(k)) porDia.set(k, []);
      porDia.get(k).push(x);
    });
    for (const [k, lst] of porDia) {
      const [nome, d] = [lst[0].valor, lst[0].dia];
      const ini = Math.min(...lst.map((x) => x.a)), fim = Math.max(...lst.map((x) => x.b));
      const cond = lst.reduce((s, x) => s + (x.b - x.a), 0);
      const ant = diaAnteriorTrabalhado(porDia, nome, d);
      const rep = ant ? ini - Math.max(...ant.map((x) => x.b)) : null;
      const partes = [];
      if (fim - ini > jMax) partes.push(`jornada de ${fmt(fim - ini)} (mais de ${jMax / 60}h de disponibilidade)`);
      if (cond > cMax) partes.push(`condução de ${fmt(cond)} no dia (mais de ${cMax / 60}h)`);
      if (rep != null && rep < rMin) partes.push(`só ${fmt(rep)} de repouso desde o último dia trabalhado (mínimo ${rMin / 60}h)`);
      if (partes.length) {
        const cels = [...new Set(lst.map((x) => x.cel))];
        avisos.push({ tipo: "jornada", texto: `${nome} · ${dl(d)}: ${partes.join(" · ")}`, celulas: cels });
        cels.forEach((c) => erro.add(c));
      }
    }
    return { avisos, celulasComErro: erro };
  }

  /**
   * Relatório semanal por motorista: dias de trabalho/folga, condução e
   * descanso diário (normal ≥11h, reduzido entre o mínimo definido e 11h,
   * insuficiente abaixo do mínimo definido). Só classifica o descanso de um
   * dia quando há registo do dia anterior na mesma semana (o 1º dia da
   * semana fica sem classificação de descanso, por não se saber quando
   * terminou o trabalho do dia anterior).
   */
  // data (string "YYYY-MM-DD") da segunda-feira da semana civil (00h00 seg - 24h00 dom) a que o dia idx pertence
  function segundaFeiraDe(inicio, idx) {
    const d = new Date(inicio + "T12:00:00");
    d.setDate(d.getDate() + idx);
    const dow = d.getDay(); // 0=Dom..6=Sáb
    const diffSeg = (dow + 6) % 7; // nº de dias desde a segunda-feira anterior (ou a própria, se já é segunda)
    d.setDate(d.getDate() - diffSeg);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function relatorioSemanal(semana) {
    const L = semana.limites || {};
    const rMin = (L.repousoMinH ?? 9) * 60, NORMAL = 11 * 60;
    const { mot } = intervalos(semana);
    const porDia = new Map();
    mot.forEach((x) => {
      const k = x.valor + "|" + x.dia;
      if (!porDia.has(k)) porDia.set(k, []);
      porDia.get(k).push(x);
    });
    // chave da semana civil (seg 00h-dom 24h) de cada dia do intervalo mostrado, na ordem em que aparecem
    const semanaCivilDoDia = [];
    const ordemSemanasCivis = [];
    for (let d = 0; d < 7; d++) {
      const k = segundaFeiraDe(semana.inicio, d);
      semanaCivilDoDia.push(k);
      if (!ordemSemanasCivis.includes(k)) ordemSemanasCivis.push(k);
    }
    const motoristas = (semana.motoristas || []).map((nome) => {
      const dias = [];
      let diasTrabalho = 0, conducaoTotalMin = 0;
      for (let d = 0; d < 7; d++) {
        const lst = porDia.get(nome + "|" + d);
        if (!lst) { dias.push({ idx: d, trabalhou: false, inicioMin: null, fimMin: null, conducaoMin: 0, repousoMin: null, repousoTipo: null }); continue; }
        diasTrabalho++;
        const inicioMin = Math.min(...lst.map((x) => x.a)), fimMin = Math.max(...lst.map((x) => x.b));
        const conducaoMin = lst.reduce((s, x) => s + (x.b - x.a), 0);
        conducaoTotalMin += conducaoMin;
        const ant = diaAnteriorTrabalhado(porDia, nome, d);
        let repousoMin = null, repousoTipo = null;
        if (ant) {
          repousoMin = inicioMin - Math.max(...ant.map((x) => x.b));
          if (repousoMin < rMin) repousoTipo = "insuficiente";
          else if (repousoMin < NORMAL) repousoTipo = "reduzido";
          else repousoTipo = "normal";
        }
        dias.push({ idx: d, trabalhou: true, inicioMin, fimMin, conducaoMin, repousoMin, repousoTipo });
      }
      // contagem de reduzidos/insuficientes por semana civil (seg 00h - dom 24h), não pelo intervalo mostrado
      const porSemanaCivil = ordemSemanasCivis.map((semanaKey) => {
        let reduzidosCount = 0, insuficientesCount = 0;
        dias.forEach((dd, idx) => {
          if (semanaCivilDoDia[idx] !== semanaKey) return;
          if (dd.repousoTipo === "reduzido") reduzidosCount++;
          else if (dd.repousoTipo === "insuficiente") insuficientesCount++;
        });
        return { inicio: semanaKey, reduzidosCount, insuficientesCount };
      });
      const reduzidosCount = porSemanaCivil.reduce((s, x) => s + x.reduzidosCount, 0);
      const insuficientesCount = porSemanaCivil.reduce((s, x) => s + x.insuficientesCount, 0);
      return {
        nome, dias, porSemanaCivil,
        totais: { diasTrabalho, diasFolga: 7 - diasTrabalho, conducaoTotalMin, reduzidosCount, insuficientesCount },
      };
    });
    return { motoristas, semanasCivis: ordemSemanasCivis };
  }

  const api = { calcular, relatorioSemanal, rotuloDia, hm, fmt, hora, matriculasUsadas, usoMatriculasPorDia };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EscalasAvisos = api;
})(typeof window !== "undefined" ? window : globalThis);
