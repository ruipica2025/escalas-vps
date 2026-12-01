// Gera config.js a partir de variáveis de ambiente (GitHub Actions, a partir dos Secrets).
// A PWA só precisa da chave da API e do ID da pasta Publicado (não tem modo administrador).
const fs = require("fs");
const path = require("path");

const obrigatorias = ["ESCALAS_API_KEY", "ESCALAS_PASTA_ID"];
const faltam = obrigatorias.filter((v) => !process.env[v]);
if (faltam.length) {
  console.error("Faltam variáveis de ambiente: " + faltam.join(", "));
  process.exit(1);
}

const conteudo = `/* Gerado automaticamente pelo workflow a partir dos GitHub Secrets. Não editar à mão
 * nem submeter com valores reais. */
window.ESCALAS_CONFIG = {
  pastaId: "${process.env.ESCALAS_PASTA_ID}",
  apiKey: "${process.env.ESCALAS_API_KEY}",
};
`;
fs.writeFileSync(path.join(__dirname, "..", "config.js"), conteudo);
console.log("web/config.js gerado a partir dos secrets.");
