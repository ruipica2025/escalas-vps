/*
 * Aplicar uma mudança feita numa célula da folha (menus e horas).
 * Chave: "dia|colunaId|segmento|campo" — campo m (motorista), p (matrícula),
 * r<n> (rendição n), n<k> (nome da paragem k), h<k> (hora da paragem k). Usado no
 * Windows e no modo admin da web.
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
    else if (campo[0] === "n") { ds.paragens[+campo.slice(1)].nome = (v || "").trim(); }
    else if (campo[0] === "h") {
      const t = (v || "").trim().replace(".", ":").replace(/^(\d):/, "0$1:");
      if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return "Hora inválida: use HH:MM (ex.: 07:45).";
      ds.paragens[+campo.slice(1)].hora = t;
    }
    return null;
  }
  /*
   * Acrescenta um serviço (coluna) novo a uma linha, copiando a estrutura
   * (paragens, nomes, ligações) de um serviço já existente na mesma linha —
   * mas com motorista, matrícula, rendições e horas em branco para preencher.
   * Devolve o id do novo serviço, ou null se a linha/modelo não existirem.
   */
  function criarServico(semana, codigoLinha, modeloColId) {
    const linha = semana.linhas.find((l) => l.codigo === codigoLinha);
    if (!linha) return null;
    const modelo = linha.colunas.find((c) => c.id === modeloColId);
    if (!modelo) return null;
    let n = linha.colunas.length, novoId;
    do { n++; novoId = `${codigoLinha}-c${n}`; } while (linha.colunas.some((c) => c.id === novoId));
    const novaCol = JSON.parse(JSON.stringify(modelo));
    novaCol.id = novoId;
    linha.colunas.push(novaCol);
    const diaModelo = semana.dias.find((d) => d.colunas[modeloColId]) || semana.dias[0];
    const dcModelo = (diaModelo && diaModelo.colunas[modeloColId]) || { segmentos: [] };
    semana.dias.forEach((dia) => {
      const dc = JSON.parse(JSON.stringify(dcModelo));
      dc.motorista = null;
      (dc.segmentos || []).forEach((ds) => {
        ds.motorista = null;
        ds.matricula = null;
        ds.rendicoes = [];
        (ds.paragens || []).forEach((p) => { p.hora = ""; });
      });
      dia.colunas[novoId] = dc;
    });
    return novoId;
  }

  const api = { aplicar, criarServico };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EscalasEdicao = api;
})(typeof window !== "undefined" ? window : globalThis);
