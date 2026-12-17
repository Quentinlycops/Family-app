import type * as GeoJSON from "geojson";
import { NextResponse, type NextRequest } from "next/server";
import { bbox, stationById, type DomaineFeature } from "@/lib/ski";

export const maxDuration = 60;

/**
 * GET /api/ski/domaine?s=leysin
 * Pistes de ski alpin, remontées mécaniques, restaurants et webcams d'une station, depuis OpenStreetMap
 * (API Overpass). Les données changent peu : on les garde un jour en cache.
 */
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

/** Dernier résultat réussi par station (mémoire de l'instance), servi si Overpass ne répond pas. */
const lastGood = new Map<string, DomaineFeature[]>();

type El = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number; lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
};

const yes = (v?: string) => v === "yes" || v === "true";

function toFeature(el: El): DomaineFeature | null {
  const t = el.tags ?? {};
  const name = t["piste:name"] || t.name || t.ref || undefined;
  if (el.type === "way" && el.geometry?.length && (t["piste:type"] === "downhill" || t.aerialway)) {
    const coords = el.geometry.map((p) => [+p.lon.toFixed(6), +p.lat.toFixed(6)]);
    if (t.aerialway) {
      const extra = [t["aerialway:occupancy"] && `${t["aerialway:occupancy"]} places`, t["aerialway:duration"] && `${t["aerialway:duration"]} min`, t["aerialway:heating"] === "yes" && "chauffé", t["aerialway:bubble"] === "yes" && "bulle"]
        .filter(Boolean).join(" · ");
      return { type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: { kind: "lift", name, type: t.aerialway, hours: t.opening_hours, extra: extra || undefined } };
    }
    const extra = [t["piste:grooming"] === "classic" || t["piste:grooming"] === "mogul" ? (t["piste:grooming"] === "mogul" ? "bosses" : "damée") : t["piste:grooming"] === "backcountry" ? "non damée" : null,
      yes(t["piste:lit"]) && "éclairée", t["piste:ref"] && `n° ${t["piste:ref"]}`].filter(Boolean).join(" · ");
    return { type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: { kind: "piste", name, type: t["piste:difficulty"] ?? "unknown", extra: extra || undefined } };
  }
  // Restaurant dessiné comme bâtiment : on prend le milieu de son contour.
  const g = el.geometry?.filter(Boolean);
  const mid = g?.length ? { lat: g.reduce((a, p) => a + p.lat, 0) / g.length, lon: g.reduce((a, p) => a + p.lon, 0) / g.length } : undefined;
  const lat = el.lat ?? el.center?.lat ?? mid?.lat, lon = el.lon ?? el.center?.lon ?? mid?.lon;
  if (lat == null || lon == null) return null;
  const point = { type: "Point" as const, coordinates: [+lon.toFixed(6), +lat.toFixed(6)] };
  const cam = t["contact:webcam"] || t.webcam;
  if (cam || t["surveillance:type"] === "webcam") {
    return { type: "Feature", geometry: point, properties: { kind: "webcam", name: t.name || t.description, url: cam?.startsWith("http") ? cam : undefined } };
  }
  if (t.amenity || t.tourism) {
    if (!t.name) return null;
    return { type: "Feature", geometry: point, properties: {
      kind: "resto", name: t.name, type: t.amenity ?? t.tourism, hours: t.opening_hours,
      url: t.website || t["contact:website"], phone: t.phone || t["contact:phone"],
    } };
  }
  return null;
}

export async function GET(req: NextRequest) {
  const s = stationById(req.nextUrl.searchParams.get("s"));
  if (!s) return NextResponse.json({ error: "Station inconnue." }, { status: 400 });
  const [w, so, e, n] = bbox(s);
  const b = `${so.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)}`;
  const query = `[out:json][timeout:25];
(
  way["piste:type"="downhill"](${b});
  way["aerialway"]["aerialway"!~"goods|pylon|station|zip_line"](${b});
  nwr["amenity"~"^(restaurant|cafe|bar|fast_food)$"](${b});
  nwr["tourism"~"^(alpine_hut|wilderness_hut)$"](${b});
  node["contact:webcam"](${b});
  node["webcam"](${b});
  node["surveillance:type"="webcam"](${b});
);
out body geom qt;`;
  // Serveurs Overpass publics : on lance le premier, puis un autre toutes les 7 s s'il n'a pas répondu ;
  // le premier qui répond gagne et les autres sont annulés. Tout tient dans 50 s (limite de la fonction : 60 s).
  const started = Date.now();
  const ctrls = ENDPOINTS.map(() => new AbortController());
  const deadline = setTimeout(() => ctrls.forEach((c) => c.abort()), 50000);
  const errors: string[] = [];
  const ask = async (url: string, i: number): Promise<El[]> => {
    await new Promise((r) => setTimeout(r, i * 7000));
    if (ctrls[i].signal.aborted) throw new Error("annulé");
    const res = await fetch(url, {
      method: "POST",
      body: new URLSearchParams({ data: query }),
      headers: { "User-Agent": "app-familiale-ski-map/1.0", Accept: "application/json" },
      cache: "no-store",
      signal: ctrls[i].signal,
    });
    if (!res.ok) throw new Error(`Overpass ${res.status} (${new URL(url).hostname})`);
    const j = (await res.json()) as { elements?: El[]; remark?: string };
    if (!j.elements || (j.remark && /timed out|runtime error/i.test(j.remark))) throw new Error(`Overpass incomplet (${new URL(url).hostname})`);
    return j.elements;
  };
  let elements: El[] | null = null;
  try {
    elements = await Promise.any(ENDPOINTS.map((u, i) => ask(u, i).catch((e) => { errors.push(String(e?.message ?? e)); throw e; })));
  } catch {
    elements = null;
  } finally {
    clearTimeout(deadline);
    ctrls.forEach((c) => c.abort());
  }

  if (elements) {
    const all = elements.map(toFeature).filter((f): f is DomaineFeature => !!f);
    // Restaurants et webcams : seulement ceux du domaine skiable (autour des pistes et remontées),
    // pas ceux de la ville en plaine qui tombe dans le même carré.
    const lines = all.filter((f) => f.geometry.type === "LineString").flatMap((f) => (f.geometry as GeoJSON.LineString).coordinates);
    const m = 0.006;
    const area = lines.length ? lines.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [180, 90, -180, -90]) : null;
    const features = area ? all.filter((f) => {
      if (f.geometry.type !== "Point") return true;
      const [x, y] = f.geometry.coordinates;
      return x >= area[0] - m && x <= area[2] + m && y >= area[1] - m && y <= area[3] + m;
    }) : all;
    lastGood.set(s.id, features);
    return NextResponse.json({ features }, {
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" },
    });
  }

  // Aucun serveur n'a répondu : dernier résultat connu de cette instance, s'il existe.
  const stale = lastGood.get(s.id);
  console.warn("ski domaine Overpass indisponible", { station: s.id, ms: Date.now() - started, errors });
  if (stale) return NextResponse.json({ features: stale, stale: true }, { headers: { "Cache-Control": "public, max-age=300, s-maxage=600" } });
  const lastErr = errors.join(" ; ");
  console.error("ski domaine", lastErr);
  return NextResponse.json({ features: [], error: "OpenStreetMap ne répond pas pour le moment." }, { status: 502 });
}
