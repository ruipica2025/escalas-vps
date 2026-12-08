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
    if (campo === "m") { if (linha.multi || +seg > 0) ds.motorista = v; else dc.motorista = v; }
    else if (campo === "p") ds.matricula = v;
    else if (campo[0] === "r") {
      const ri = +campo.slice(1);
      if (v) { ds.rendicoes = ds.rendicoes || []; ds.rendicoes[ri] = v; }
      else {
        // Nome do 2º motorista ficou em branco: remove este 2º motorista
        // (estrutura toda) da semana inteira, não só deste dia.
        const colObj = linha.colunas.find((c) => c.id === col);
        const sdef = colObj && colObj.segmentos[+seg];
        if (sdef && sdef.rendicoes && sdef.rendicoes[ri] !== undefined) {
          sdef.rendicoes.splice(ri, 1);
          semana.dias.forEach((d) => {
            const dc2 = d.colunas[col];
            const ds2 = dc2 && dc2.segmentos[+seg];
            if (ds2 && ds2.rendicoes) ds2.rendicoes.splice(ri, 1);
          });
        }
      }
    }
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
   *
   * Se colunaAlvoId for dado (o id de um espaço reservado em branco, "vazia"),
   * o serviço novo fica nesse mesmo lugar (mesma posição, mesmo id) em vez de
   * ser acrescentado no fim — ou seja, "ativa" esse espaço em branco.
   */
  function criarServico(semana, codigoLinha, modeloColId, colunaAlvoId) {
    const linha = semana.linhas.find((l) => l.codigo === codigoLinha);
    if (!linha) return null;
    const modelo = linha.colunas.find((c) => c.id === modeloColId);
    if (!modelo) return null;
    let novoId, idx = -1;
    if (colunaAlvoId) {
      idx = linha.colunas.findIndex((c) => c.id === colunaAlvoId);
      if (idx === -1) return null;
      novoId = colunaAlvoId;
    } else {
      let n = linha.colunas.length;
      do { n++; novoId = `${codigoLinha}-c${n}`; } while (linha.colunas.some((c) => c.id === novoId));
    }
    const novaCol = JSON.parse(JSON.stringify(modelo));
    novaCol.id = novoId;
    if (idx === -1) linha.colunas.push(novaCol);
    else linha.colunas[idx] = novaCol;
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

  /*
   * Cria a rendição inicial de um serviço (2º motorista que só faz parte do
   * trajeto, ex.: Barcelos até ao Porto, entregando depois o autocarro ao
   * motorista principal). Sem perguntas: ativa logo, escolhendo-se só o nome
   * do motorista. Por omissão para no Porto, se houver uma paragem com esse
   * nome antes da 1ª pausa do serviço (o sítio onde normalmente se faz esta
   * entrega); senão, para na própria pausa. Nunca cobre o serviço inteiro —
   * senão o sistema achava que esse motorista estava ocupado o dia todo e
   * dava conflitos a mais com outras linhas dele à tarde.
   * Estrutural: aplica-se à linha toda, não só a este dia/semana.
   * Devolve true se criou, false se já havia uma rendição aqui ou os dados não existem.
   */
  function ativarRendicao(semana, codigoLinha, colunaId, seg) {
    const linha = semana.linhas.find((l) => l.codigo === codigoLinha);
    if (!linha) return false;
    const col = linha.colunas.find((c) => c.id === colunaId);
    if (!col) return false;
    const sdef = col.segmentos[+seg];
    if (!sdef) return false;
    if (sdef.rendicoes && sdef.rendicoes.length) return false;
    const dia0 = semana.dias.find((d) => d.colunas[colunaId]);
    const ds0 = dia0 && dia0.colunas[colunaId].segmentos[+seg];
    const paragens = (ds0 && ds0.paragens) || [];
    const ultimo = paragens.length ? paragens.length - 1 : 0;
    const espaco = paragens.findIndex((p) => !p.nome && !p.lig && !p.hora);
    const limite = espaco > 0 ? espaco - 1 : ultimo;
    const porto = paragens.findIndex((p, k) => k <= limite && (p.nome || "").trim().toUpperCase() === "PORTO");
    const ate = porto >= 0 ? porto : limite;
    sdef.rendicoes = [{ de: 0, ate, mostrarFim: false }];
    return true;
  }

  /*
   * Acrescenta uma paragem nova (nome e hora em branco, por preencher em cada
   * dia) a um serviço (coluna+segmento) já existente, na semana toda — a
   * mesma posição em todos os dias. pos indica a seguir a que paragem fica
   * (0-based); pos = -1 põe-na no início, antes da 1ª paragem.
   * Devolve true se acrescentou, false se o serviço/segmento não existem.
   */
  function acrescentarParagem(semana, colunaId, seg, pos) {
    let feito = false;
    semana.dias.forEach((dia) => {
      const dc = dia.colunas[colunaId];
      const ds = dc && dc.segmentos[+seg];
      if (!ds || !ds.paragens) return;
      const i = Math.min(Math.max(+pos + 1, 0), ds.paragens.length);
      ds.paragens.splice(i, 0, { nome: "", lig: "", hora: "" });
      feito = true;
    });
    return feito;
  }

  const api = { aplicar, criarServico, ativarRendicao, acrescentarParagem };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EscalasEdicao = api;
})(typeof window !== "undefined" ? window : globalThis);
