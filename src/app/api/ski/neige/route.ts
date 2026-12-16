import { NextResponse } from "next/server";
import type { SnowPoint } from "@/lib/ski";

/**
 * GET /api/ski/neige
 * Hauteur de neige mesurée par le SLF (Institut pour l'étude de la neige et des avalanches) en Suisse romande :
 * stations automatiques IMIS (en altitude, souvent sur les domaines skiables) et placettes d'observation.
 * Données ouvertes SLF (measurement-api.slf.ch), CC BY 4.0. Cache 1 heure.
 */
const API = "https://measurement-api.slf.ch/public/api";
const inArea = (lat: number, lon: number) => lon > 5.9 && lon < 8.5 && lat > 45.8 && lat < 47.1;

type Station = { code: string; label: string; lat: number; lon: number; elevation: number };
type Meas = { station_code: string; measure_date: string; HS?: number | null; HN_1D?: number | null };

async function get<T>(path: string): Promise<T> {
  const r = await fetch(`${API}/${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json() as Promise<T>;
}

/** Dernière mesure valide par station. */
function latest(ms: Meas[]) {
  const out = new Map<string, Meas>();
  for (const m of ms) {
    if (m.HS == null || !Number.isFinite(m.HS) || m.HS < 0 || m.HS > 1500) continue;
    const prev = out.get(m.station_code);
    if (!prev || m.measure_date > prev.measure_date) out.set(m.station_code, m);
  }
  return out;
}

async function network(kind: "imis" | "study-plot") {
  const [stations, meas] = await Promise.all([
    get<Station[]>(`${kind}/stations`),
    get<Meas[]>(kind === "imis" ? "imis/measurements" : "study-plot/measurements"),
  ]);
  const last = latest(meas);
  const pts: SnowPoint[] = [];
  for (const s of stations) {
    if (!inArea(s.lat, s.lon)) continue;
    const m = last.get(s.code);
    if (!m) continue;
    pts.push({ name: s.label, lat: s.lat, lon: s.lon, elev: Math.round(s.elevation), hs: Math.round(m.HS as number), hn: m.HN_1D ?? null, src: "SLF" });
  }
  return pts;
}

export async function GET() {
  const res = await Promise.allSettled([network("imis"), network("study-plot")]);
  const points = res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const errors = res.flatMap((r) => (r.status === "rejected" ? [String(r.reason instanceof Error ? r.reason.message : r.reason)] : []));
  return NextResponse.json(
    { points, errors: errors.length ? errors : undefined },
    { headers: { "Cache-Control": points.length ? "public, s-maxage=3600, stale-while-revalidate=3600" : "no-store" } },
  );
}
