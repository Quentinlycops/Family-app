// La carte 3D (MapLibre) lance un « worker » qu'elle cherche à côté de son propre fichier ;
// une fois l'app empaquetée, ce chemin n'existe plus. On copie donc le worker dans public/,
// et la carte le charge depuis /maplibre/ (voir src/components/SkiMap.tsx).
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("maplibre-gl/package.json"));
mkdirSync("public/maplibre", { recursive: true });
copyFileSync(join(dist, "dist", "maplibre-gl-worker.mjs"), join("public", "maplibre", "maplibre-gl-worker.mjs"));
