// Service worker simples: guarda o "casco" da app para abrir mais depressa e funcionar
// offline (as escalas em si já ficam no IndexedDB, geridas pelo app.js). Nunca interceta
// pedidos a /api/ — esses são sempre em direto, geridos pelo próprio app.js.
// O "__BUILD__" é substituído pelo deploy.sh pelo hash do commit, para cada deploy
// usar um nome de cache novo. Assim o browser nunca fica com uma mistura de
// ficheiros antigos e novos entre deploys — o activate() abaixo apaga as caches
// com nomes diferentes deste, obrigando a recarregar tudo de novo.
const CACHE = "escalas-casco-__BUILD__";
const FICHEIROS = [
  "./", "./index.html", "./app.css", "./app.js", "./manifest.json",
  "./shared/escalas.css", "./shared/crypto.js", "./shared/render.js", "./shared/ajudasCusto.js",
  "./shared/xlsx-mini.js",
  "./shared/img/flixbus.png", "./shared/img/goonbus.png",
  "./icons/icon-192.png", "./icons/icon-512.png",
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHEIROS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (ev) => {
  ev.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Ficheiros do "casco" (HTML/JS/CSS): rede primeiro, para as atualizações aparecerem sempre;
// só usa a cópia guardada quando não há internet. Imagens/ícones: cache primeiro (não mudam).
const EXTENSOES_CASCO = /\.(html|js|css|json)$/;
self.addEventListener("fetch", (ev) => {
  const u = new URL(ev.request.url);
  if (u.pathname.startsWith("/api/")) return; // escalas e publicar: sempre em direto
  if (u.pathname.startsWith("/admin")) return; // página de admin: nunca em cache
  if (ev.request.method !== "GET" || u.origin !== location.origin) return;
  const ehCasco = ev.request.mode === "navigate" || EXTENSOES_CASCO.test(u.pathname) || u.pathname === "/" || u.pathname.endsWith("/");
  if (ehCasco) {
    ev.respondWith(fetch(ev.request).then((resp) => {
      const copia = resp.clone();
      caches.open(CACHE).then((c) => c.put(ev.request, copia));
      return resp;
    }).catch(() => caches.match(ev.request)));
    return;
  }
  ev.respondWith(caches.match(ev.request).then((r) => r || fetch(ev.request).then((resp) => {
    const copia = resp.clone();
    caches.open(CACHE).then((c) => c.put(ev.request, copia));
    return resp;
  }).catch(() => r)));
});
