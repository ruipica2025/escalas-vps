// Copia a base comum (../shared) para dentro da app Web/PWA (web/shared).
const fs = require("fs");
const path = require("path");
const dest = path.join(__dirname, "shared");
fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(path.join(__dirname, "..", "shared"), dest, { recursive: true });
console.log("Base comum copiada para web/shared.");
