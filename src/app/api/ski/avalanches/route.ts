import { NextResponse } from "next/server";
import type { AvalancheInfo } from "@/lib/ski";

/**
 * GET /api/ski/avalanches
 * Bulletin d'avalanches officiel du SLF, au format CAAML v6 (données ouvertes, CC BY 4.0) :
 * degré de danger par région d'alerte (identifiants « CH-xxxx »). Cache 30 minutes.
 */
const URLS = [
  "https://aws.slf.ch/api/bulletin/caaml/fr/json",
  "https://aws.slf.ch/api/bulletin/caaml/fr/geojson",
];

const LEVEL: Record<string, number> = { low: 1, moderate: 2, considerable: 3, high: 4, very_high: 5 };
const PROBLEM: Record<string, string> = {
  new_snow: "neige fraîche", wind_slab: "neige soufflée", persistent_weak_layers: "couches fragiles persistantes",
  wet_snow: "neige mouillée", gliding_snow: "avalanches de glissement", favourable_situation: "situation favorable",
  no_distinct_avalanche_problem: "pas de problème marqué",
};

type Rating = { mainValue?: string; elevation?: { lowerBound?: string; upperBound?: string }; aspects?: string[] };
type Bulletin = {
  regions?: { regionID: string; name?: string }[];
  dangerRatings?: Rating[];
  avalancheProblems?: { problemType?: string; aspects?: string[] }[];
  validTime?: { endTime?: string };
};

function summarize(b: Bulletin): AvalancheInfo | null {
  const rs = (b.dangerRatings ?? []).map((r) => ({ ...r, n: LEVEL[r.mainValue ?? ""] ?? 0 })).filter((r) => r.n > 0);
  if (!rs.length) return null;
  const level = Math.max(...rs.map((r) => r.n));
  const lower = rs.find((r) => r.elevation?.lowerBound && !r.elevation?.upperBound);
  const upper = rs.find((r) => r.elevation?.upperBound && !r.elevation?.lowerBound);
  const probs = [...new Set((b.avalancheProblems ?? []).map((p) => PROBLEM[p.problemType ?? ""] ?? p.problemType).filter(Boolean))] as string[];
  const aspects = [...new Set((b.avalancheProblems ?? []).flatMap((p) => p.aspects ?? []))];
  return {
    level,
    above: lower?.n, below: upper?.n,
    bound: lower?.elevation?.lowerBound ?? upper?.elevation?.upperBound,
    aspects: aspects.length ? aspects : undefined,
    problems: probs.length ? probs : undefined,
    validUntil: b.validTime?.endTime,
  };
}

export async function GET() {
  const errors: string[] = [];
  for (const url of URLS) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) { errors.push(`${r.status}`); continue; }
      const j = await r.json();
      const list: Bulletin[] = Array.isArray(j?.bulletins) ? j.bulletins
        : Array.isArray(j?.features) ? j.features.map((f: { properties?: Bulletin }) => f.properties ?? {}) : [];
      const regions: Record<string, AvalancheInfo> = {};
      for (const b of list) {
        const info = summarize(b);
        if (!info) continue;
        for (const reg of b.regions ?? []) {
          const prev = regions[reg.regionID];
          if (!prev || info.level > prev.level) regions[reg.regionID] = info;
        }
      }
      if (!Object.keys(regions).length) { errors.push("vide"); continue; }
      return NextResponse.json({ regions }, { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=1800" } });
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return NextResponse.json({ regions: {}, errors }, { headers: { "Cache-Control": "no-store" } });
}
