// V2.191.0 — Compile le code de l'app (src/app.jsx, JSX) en JavaScript classique
// (js/app.js), une fois pour toutes, au lieu de le faire traduire par Babel dans
// le navigateur à chaque ouverture. Permet une CSP stricte (script-src 'self',
// sans 'unsafe-inline' ni 'unsafe-eval') et un démarrage plus rapide.
//
// Même Babel (vendor/babel.min.js, 7.23.5) et mêmes réglages qu'avant dans le
// navigateur (data-presets="env,react") → même code exécuté.
//
//   node scripts/build-app.mjs           → écrit js/app.js
//   node scripts/build-app.mjs --check   → échoue si js/app.js n'est pas à jour
//                                          (pre-commit, CI)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const Babel = require(join(ROOT, "vendor/babel.min.js"));

const SRC = join(ROOT, "src/app.jsx");
const OUT = join(ROOT, "js/app.js");
const HEADER = "// FICHIER GÉNÉRÉ — ne pas modifier. Source : src/app.jsx ; " +
  "régénérer avec « node scripts/build-app.mjs ».\n";

const { code } = Babel.transform(readFileSync(SRC, "utf8"), {
  filename: "app.jsx",
  presets: ["env", "react"],
  comments: false,
  compact: false,
  sourceMaps: false,
});
const out = HEADER + code + "\n";

if (process.argv.includes("--check")) {
  const cur = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  if (cur !== out) {
    console.error("❌ js/app.js n'est pas à jour avec src/app.jsx → lancer : node scripts/build-app.mjs");
    process.exit(1);
  }
  console.log("✅ js/app.js à jour");
} else {
  writeFileSync(OUT, out);
  console.log(`✅ js/app.js généré (${(out.length / 1024).toFixed(0)} Ko)`);
}
