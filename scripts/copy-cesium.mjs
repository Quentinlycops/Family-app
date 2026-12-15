// Le globe 3D de l'espace Ski (CesiumJS) a besoin de ses fichiers statiques (workers, textures, styles).
// On les copie dans public/cesium au moment du build ; la page les charge à la demande (src/components/SkiMap.tsx).
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const build = join(dirname(require.resolve("cesium/package.json")), "Build", "Cesium");
const out = join("public", "cesium");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const item of ["Cesium.js", "Assets", "ThirdParty", "Workers", "Widgets"]) cpSync(join(build, item), join(out, item), { recursive: true });
