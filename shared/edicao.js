/*
 * Aplicar uma mudança feita numa célula da folha (menus e horas).
 * Chave: "dia|colunaId|segmento|campo" — campo m (motorista), p (matrícula),
 * r<n> (rendição n), h<k> (hora da paragem k). Usado no Windows e no modo admin do Android.
 */
(function (root) {
  "use strict";
  function aplicar(semana, key, v) {
    const [dia, col, seg, campo] = key.split("|");
    const linha = semana.linhas.find((l) => l.colunas.some((c) => c.id === col));
    const dc = semana.dias[+dia].colunas[col], ds = dc.segmentos[+seg];
    v = v || null;
    if (campo === "m") { if (linha.multi) ds.motorista = v; else dc.motorista = v; }
    else if (campo === "p") ds.matricula = v;
    else if (campo[0] === "r") { ds.rendicoes = ds.rendicoes || []; ds.rendicoes[+campo.slice(1)] = v; }
    else if (campo[0] === "h") {
      const t = (v || "").trim().replace(".", ":").replace(/^(\d):/, "0$1:");
      if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return "Hora inválida: use HH:MM (ex.: 07:45).";
      ds.paragens[+campo.slice(1)].hora = t;
    }
    return null;
  }
  const api = { aplicar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EscalasEdicao = api;
})(typeof window !== "undefined" ? window : globalThis);
