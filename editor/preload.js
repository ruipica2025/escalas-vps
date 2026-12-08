const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  cfgGet: () => ipcRenderer.invoke("cfg:get"),
  cfgSet: (c) => ipcRenderer.invoke("cfg:set", c),
  escolherPasta: (titulo) => ipcRenderer.invoke("pasta:escolher", titulo),
  abrirPasta: (p) => ipcRenderer.invoke("pasta:abrir", p),
  listarSemanas: () => ipcRenderer.invoke("semanas:listar"),
  listarSemanasServidor: () => ipcRenderer.invoke("semanas:listarServidor"),
  transferirSemana: (nome) => ipcRenderer.invoke("semana:transferir", nome),
  lerSemana: (nome) => ipcRenderer.invoke("semana:ler", nome),
  gravarSemana: (s) => ipcRenderer.invoke("semana:gravar", s),
  chavesGet: () => ipcRenderer.invoke("chaves:get"),
  chavesSet: (c) => ipcRenderer.invoke("chaves:set", c),
  publicar: (p) => ipcRenderer.invoke("publicar", p),
  exportarPdfs: (args) => ipcRenderer.invoke("exportar:pdfs", args),
  listarPublicadas: () => ipcRenderer.invoke("publicadas:listar"),
  definirSenhaWeb: (senha) => ipcRenderer.invoke("senha-web:definir", senha),
  getVersao: () => ipcRenderer.invoke("app:versao"),
  listarAvarias: () => ipcRenderer.invoke("avarias:listar"),
  mudarEstadoAvaria: (id, estado) => ipcRenderer.invoke("avarias:mudarEstado", { id, estado }),
  fechar: () => ipcRenderer.invoke("fechar"),
  aoPedirFecho: (fn) => ipcRenderer.on("pedir-fecho", fn),
});
