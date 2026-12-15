import { NextResponse } from "next/server";
import type { Sonde } from "@/lib/ski";

/**
 * GET /api/ski/sondes
 * Les stations de mesure MétéoSuisse (données ouvertes) de Vaud, du Valais et alentours :
 * température (10 min), hauteur de neige automatique (10 min) et manuelle (matin), neige fraîche,
 * vent et ensoleillement. Source : MétéoSuisse, via data.geo.admin.ch.
 */
const LAYERS = {
  temp: "ch.meteoschweiz.messwerte-lufttemperatur-10min",
  snow: "ch.meteoschweiz.messwerte-schneehoehe-automatisch-10min",
  snowManual: "ch.meteoschweiz.messwerte-gesamtschnee-1d",
  fresh: "ch.meteoschweiz.messwerte-neuschnee-1d",
  wind: "ch.meteoschweiz.messwerte-windgeschwindigkeit-kmh-10min",
  sun: "ch.meteoschweiz.messwerte-sonnenscheindauer-kumuliert-10min",
} as const;

/** LV95 (MN95) → WGS84, formules approchées de swisstopo (précision ≈ 1 m). */
function lv95ToWgs84(e: number, n: number) {
  const y = (e - 2600000) / 1e6, x = (n - 1200000) / 1e6;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x ** 3;
  return { lat: (lat * 100) / 36, lon: (lon * 100) / 36 };
}

// Vaud, Valais, et un peu autour (Gstaad, Jura, Chablais).
const BOX = { w: 5.9, s: 45.8, e: 8.5, n: 47.0 };

type Feat = { id: string; geometry: { coordinates: [number, number] }; properties: { station_name: string; value: number | null; altitude?: string; reference_ts?: string } };

export async function GET() {
  const results = await Promise.allSettled(
    Object.entries(LAYERS).map(async ([key, layer]) => {
      const res = await fetch(`https://data.geo.admin.ch/${layer}/${layer}_fr.json`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`${layer} ${res.status}`);
      const j = (await res.json()) as { features: Feat[] };
      return [key, j.features] as const;
    }),
  );
  const byId = new Map<string, Sonde>();
  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    const [key, feats] = r.value;
    for (const f of feats) {
      const [e, n] = f.geometry.coordinates;
      let s = byId.get(f.id);
      if (!s) {
        const { lat, lon } = lv95ToWgs84(e, n);
        if (lon < BOX.w || lon > BOX.e || lat < BOX.s || lat > BOX.n) continue;
        const alt = f.properties.altitude ? Math.round(Number(f.properties.altitude)) : null;
        s = { id: f.id, name: f.properties.station_name, lat: +lat.toFixed(5), lon: +lon.toFixed(5), alt: Number.isFinite(alt) ? alt : null };
        byId.set(f.id, s);
      }
      const v = f.properties.value;
      // MétéoSuisse note « 99999 » une valeur manquante.
      const val = v == null || !Number.isFinite(Number(v)) || Math.abs(Number(v)) >= 9999 ? null : Number(v);
      s[key as keyof typeof LAYERS] = val;
      if (key === "temp" && f.properties.reference_ts) s.at = f.properties.reference_ts;
    }
  }
  if (!byId.size) return NextResponse.json({ error: "MétéoSuisse ne répond pas pour le moment.", sondes: [] }, { status: 502 });
  return NextResponse.json({ sondes: [...byId.values()] }, {
    headers: { "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=1800" },
  });
}
