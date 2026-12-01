/*
 * Cifra das escalas publicadas.
 *
 * Cada publicação usa uma chave nova (K) para cifrar a semana (AES-256-GCM).
 * O "cofre" guarda K uma vez por motorista ativo, cifrada com uma chave
 * derivada da palavra-passe desse motorista (PBKDF2-SHA256, 600 000 iterações).
 * O cofre não guarda nomes: cada entrada é identificada pelo SHA-256 do nome
 * normalizado (maiúsculas, sem acentos, espaços simples).
 *
 * Funciona com WebCrypto (Electron, Android WebView/Capacitor e Node 18+).
 */
(function (root) {
  "use strict";
  const subtle = (root.crypto || globalThis.crypto).subtle;
  const rnd = (n) => (root.crypto || globalThis.crypto).getRandomValues(new Uint8Array(n));
  const ITER = 600000;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  function b64(bytes) {
    let s = "";
    const a = new Uint8Array(bytes);
    for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(str) {
    const s = atob(str);
    const a = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function normalizarNome(nome) {
    return String(nome || "")
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toUpperCase().replace(/\s+/g, " ").trim();
  }
  async function idDoNome(nome) {
    const h = await subtle.digest("SHA-256", enc.encode("escalas:" + normalizarNome(nome)));
    return b64(h);
  }
  // Chave do motorista (32 bytes) derivada da palavra-passe. A app Windows guarda
  // só isto (nunca a palavra-passe); a app Android calcula-a no login.
  async function derivarChaveMotorista(password, saltB64, iter) {
    const base = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations: iter || ITER }, base, 256);
    return b64(bits);
  }
  async function novaChaveMotorista(password) {
    if (!password || password.length < 8) throw new Error("A palavra-passe tem de ter pelo menos 8 caracteres.");
    const salt = b64(rnd(16));
    return { salt, iter: ITER, chave: await derivarChaveMotorista(password, salt, ITER) };
  }
  async function aesKey(rawB64OrBytes) {
    const raw = typeof rawB64OrBytes === "string" ? unb64(rawB64OrBytes) : rawB64OrBytes;
    return subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  async function cifrar(keyBytes, dadosBytes) {
    const iv = rnd(12);
    const c = await subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(keyBytes), dadosBytes);
    return { iv: b64(iv), dados: b64(c) };
  }
  async function decifrar(keyBytesOrB64, ivB64, dadosB64) {
    const p = await subtle.decrypt({ name: "AES-GCM", iv: unb64(ivB64) }, await aesKey(keyBytesOrB64), unb64(dadosB64));
    return new Uint8Array(p);
  }

  /**
   * Publicar: semana (objeto) + lista de motoristas ativos com a chave guardada
   * [{nome, salt, iter, chave}] -> { escala, cofre } (dois objetos JSON para gravar).
   */
  async function publicar(semana, motoristasAtivos) {
    const K = rnd(32);
    const corpo = await cifrar(K, enc.encode(JSON.stringify(semana)));
    const publicadoEm = new Date().toISOString();
    const entradas = [];
    for (const m of motoristasAtivos) {
      const fech = await cifrar(unb64(m.chave), K);
      entradas.push({ id: await idDoNome(m.nome), salt: m.salt, iter: m.iter || ITER, iv: fech.iv, chave: fech.dados });
    }
    const idPub = b64(rnd(9));
    return {
      escala: { formato: "escalas-v1", publicacao: idPub, publicadoEm, inicio: semana.inicio, iv: corpo.iv, dados: corpo.dados },
      cofre: { formato: "escalas-cofre-v1", publicacao: idPub, publicadoEm, inicio: semana.inicio, entradas },
    };
  }

  /** Android, 1ª vez: nome + palavra-passe -> chave do motorista (guardar no telemóvel). */
  async function entrar(cofre, nome, password) {
    const id = await idDoNome(nome);
    const e = cofre.entradas.find((x) => x.id === id);
    if (!e) throw new Error("Nome não encontrado ou motorista sem acesso.");
    const chave = await derivarChaveMotorista(password, e.salt, e.iter);
    try { await decifrar(chave, e.iv, e.chave); } catch (_) { throw new Error("Palavra-passe errada."); }
    return { id, salt: e.salt, iter: e.iter, chave };
  }

  /** Android: abrir a semana publicada com a chave guardada. */
  async function abrir(escala, cofre, sessao) {
    if (escala.publicacao !== cofre.publicacao) throw new Error("Escala e cofre de publicações diferentes. Tente atualizar de novo.");
    const e = cofre.entradas.find((x) => x.id === sessao.id);
    if (!e) throw new Error("Sem acesso a esta escala. Fale com a pessoa das escalas.");
    let chave = sessao.chave;
    if (e.salt !== sessao.salt) throw new Error("A sua palavra-passe foi mudada. Entre de novo.");
    const K = await decifrar(chave, e.iv, e.chave);
    const bytes = await decifrar(K, escala.iv, escala.dados);
    return JSON.parse(dec.decode(bytes));
  }

  // ---------------- administração (telemóvel do admin) ----------------
  // Pacote de admin: chaves dos motoristas + semanas recentes, cifrado com a chave
  // derivada da palavra-passe de admin. Só a app Windows e o modo admin o abrem.
  async function cifrarObjeto(adm, formato, obj, extra) {
    const c = await cifrar(unb64(adm.chave), enc.encode(JSON.stringify(obj)));
    return Object.assign({ formato, salt: adm.salt, iter: adm.iter, iv: c.iv, dados: c.dados, em: new Date().toISOString() }, extra || {});
  }
  async function decifrarObjeto(chaveB64, pacote) {
    return JSON.parse(dec.decode(await decifrar(chaveB64, pacote.iv, pacote.dados)));
  }
  const pacoteAdmin = (adm, conteudo) => cifrarObjeto(adm, "escalas-admin-v1", conteudo);
  /** Telemóvel: palavra-passe de admin -> {adm:{salt,iter,chave}, conteudo} */
  async function abrirPacoteAdmin(pacote, password) {
    const chave = await derivarChaveMotorista(password, pacote.salt, pacote.iter);
    try { return { adm: { salt: pacote.salt, iter: pacote.iter, chave }, conteudo: await decifrarObjeto(chave, pacote) }; }
    catch (_) { throw new Error("Palavra-passe de administrador errada."); }
  }
  /** Alteração feita no telemóvel, para a app Windows trazer. */
  const pacoteAlteracao = (adm, semana) => cifrarObjeto(adm, "escalas-alteracao-v1", semana, { inicio: semana.inicio, editadoEm: semana.editadoEm });

  const api = { ITER, normalizarNome, idDoNome, novaChaveMotorista, derivarChaveMotorista, publicar, entrar, abrir,
    pacoteAdmin, abrirPacoteAdmin, pacoteAlteracao, decifrarObjeto };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.EscalasCrypto = api;
})(typeof window !== "undefined" ? window : globalThis);
