/*
 * Gerador mínimo de ficheiros .xlsx, sem dependências externas (a app não tem
 * acesso à internet para carregar bibliotecas). Suporta só o que as Ajudas de
 * Custo precisam: texto/números, negrito, centrado, formato de euros, largura
 * de colunas e células unidas (merge). Ficheiro ZIP sem compressão ("store"),
 * o que o formato .xlsx permite — mais simples de gerar à mão e sem perda.
 */
(function (root) {
  "use strict";

  function crc32(buf) {
    if (!crc32.table) {
      const t = [];
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
      }
      crc32.table = t;
    }
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ crc32.table[(crc ^ buf[i]) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  }

  const enc = (s) => new TextEncoder().encode(s);
  const xmlEsc = (s) =>
    String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const colLetra = (n) => {
    let s = "", m = n + 1;
    while (m > 0) { const r = (m - 1) % 26; s = String.fromCharCode(65 + r) + s; m = Math.floor((m - 1) / 26); }
    return s;
  };

  /** Agrupa ficheiros num .zip sem compressão (método "store"). */
  function zipStore(ficheiros) {
    const partes = [], central = [];
    let offset = 0;
    ficheiros.forEach((f) => {
      const nome = enc(f.name), dados = f.data, crc = crc32(dados);
      const cab = new Uint8Array(30 + nome.length);
      const dv = new DataView(cab.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0, true);
      dv.setUint16(8, 0, true); // sem compressão
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0x21, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, dados.length, true);
      dv.setUint32(22, dados.length, true);
      dv.setUint16(26, nome.length, true);
      dv.setUint16(28, 0, true);
      cab.set(nome, 30);
      partes.push(cab, dados);
      central.push({ nome, crc, tamanho: dados.length, offset });
      offset += cab.length + dados.length;
    });
    const inicioCentral = offset;
    central.forEach((c) => {
      const h = new Uint8Array(46 + c.nome.length);
      const dv = new DataView(h.buffer);
      dv.setUint32(0, 0x02014b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 20, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0, true);
      dv.setUint16(14, 0x21, true);
      dv.setUint32(16, c.crc, true);
      dv.setUint32(20, c.tamanho, true);
      dv.setUint32(24, c.tamanho, true);
      dv.setUint16(28, c.nome.length, true);
      dv.setUint32(42, c.offset, true);
      h.set(c.nome, 46);
      partes.push(h);
      offset += h.length;
    });
    const tamanhoCentral = offset - inicioCentral;
    const fim = new Uint8Array(22);
    const dv = new DataView(fim.buffer);
    dv.setUint32(0, 0x06054b50, true);
    dv.setUint16(8, central.length, true);
    dv.setUint16(10, central.length, true);
    dv.setUint32(12, tamanhoCentral, true);
    dv.setUint32(16, inicioCentral, true);
    partes.push(fim);
    let total = 0;
    partes.forEach((p) => (total += p.length));
    const out = new Uint8Array(total);
    let pos = 0;
    partes.forEach((p) => { out.set(p, pos); pos += p.length; });
    return out;
  }

  /**
   * rows: array de linhas; cada linha é array de células:
   *   { v, bold, center, money, merge }
   *   v: texto ou número; money: aplica formato "0,00 €"; merge: nº de colunas a unir.
   * opts: { sheetName, colWidths }
   */
  function build(rows, opts) {
    opts = opts || {};
    const chave = (c) => (c.bold ? 1 : 0) | (c.center ? 2 : 0) | (c.money ? 4 : 0);
    const usados = new Set([0]);
    rows.forEach((r) => r.forEach((c) => usados.add(chave(c))));
    const lista = Array.from(usados).sort((a, b) => a - b);
    const idx = {}; lista.forEach((k, i) => (idx[k] = i));

    let sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`;
    if (opts.colWidths) {
      sheetXml += "<cols>" + opts.colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + "</cols>";
    }
    sheetXml += "<sheetData>";
    const merges = [];
    rows.forEach((row, ri) => {
      sheetXml += `<row r="${ri + 1}">`;
      let ci = 0;
      row.forEach((cell) => {
        const span = cell.merge || 1;
        const ref = colLetra(ci) + (ri + 1);
        const s = idx[chave(cell)];
        if (typeof cell.v === "number") {
          sheetXml += `<c r="${ref}" s="${s}"><v>${cell.v}</v></c>`;
        } else if (cell.v !== "" && cell.v != null) {
          sheetXml += `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(cell.v)}</t></is></c>`;
        } else if (s) {
          sheetXml += `<c r="${ref}" s="${s}"/>`;
        }
        if (span > 1) merges.push(`${ref}:${colLetra(ci + span - 1)}${ri + 1}`);
        ci += span;
      });
      sheetXml += "</row>";
    });
    sheetXml += "</sheetData>";
    if (merges.length) sheetXml += `<mergeCells count="${merges.length}">` + merges.map((m) => `<mergeCell ref="${m}"/>`).join("") + "</mergeCells>";
    sheetXml += "</worksheet>";

    const xfs = lista
      .map((k) => {
        const bold = k & 1, center = k & 2, money = k & 4;
        return `<xf numFmtId="${money ? 164 : 0}" fontId="${bold ? 1 : 0}" fillId="0" borderId="0" xfId="0" applyFont="${bold ? 1 : 0}" applyNumberFormat="${money ? 1 : 0}" applyAlignment="${center ? 1 : 0}">${center ? '<alignment horizontal="center" vertical="center"/>' : ""}</xf>`;
      })
      .join("");
    const stylesXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<numFmts count="1"><numFmt numFmtId="164" formatCode="0.00&quot; €&quot;"/></numFmts>` +
      `<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
      `<fills count="1"><fill><patternFill patternType="none"/></fill></fills>` +
      `<borders count="1"><border/></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${lista.length}">${xfs}</cellXfs>` +
      `</styleSheet>`;

    const contentTypes =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
      `</Types>`;
    const rootRels =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`;
    const workbookXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets><sheet name="${xmlEsc(opts.sheetName || "Folha1")}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    const workbookRels =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `</Relationships>`;

    return zipStore([
      { name: "[Content_Types].xml", data: enc(contentTypes) },
      { name: "_rels/.rels", data: enc(rootRels) },
      { name: "xl/workbook.xml", data: enc(workbookXml) },
      { name: "xl/_rels/workbook.xml.rels", data: enc(workbookRels) },
      { name: "xl/styles.xml", data: enc(stylesXml) },
      { name: "xl/worksheets/sheet1.xml", data: enc(sheetXml) },
    ]);
  }

  const api = { build };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MiniXlsx = api;
})(typeof window !== "undefined" ? window : globalThis);
