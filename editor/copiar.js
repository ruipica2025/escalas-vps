// Copia a base comum (../shared) e a semana inicial (../data) para dentro da app.
const fs = require("fs");
const path = require("path");
const app = path.join(__dirname, "app");
fs.rmSync(path.join(app, "shared"), { recursive: true, force: true });
fs.cpSync(path.join(__dirname, "..", "shared"), path.join(app, "shared"), { recursive: true });
fs.mkdirSync(path.join(app, "dados"), { recursive: true });
for (const f of fs.readdirSync(path.join(__dirname, "..", "data")))
  if (/^semana-.*\.json$/.test(f)) fs.copyFileSync(path.join(__dirname, "..", "data", f), path.join(app, "dados", f));
console.log("Base comum copiada para editor/app.");
