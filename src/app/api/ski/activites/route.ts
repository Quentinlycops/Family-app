import { NextResponse, type NextRequest } from "next/server";
import { stationById } from "@/lib/ski";

/**
 * GET /api/ski/activites?s=leysin
 * Activités d'hiver (attractions et itinéraires) autour d'une station, depuis l'API OpenData de
 * MySwitzerland (Suisse Tourisme, licence CC BY-SA, lien retour obligatoire). La clé reste côté serveur
 * (variable d'environnement MYSWITZERLAND_API_KEY) et n'est jamais envoyée au navigateur.
 */
const BASE = "https://opendata.myswitzerland.io/v1";

export type Activite = {
  id: string;
  kind: "attraction" | "tour";
  name: string;
  abstract?: string;
  image?: string;
  url?: string;
  lat?: number;
  lon?: number;
  tags?: string[];
};

type Img = { url?: string; contentUrl?: string; thumbnailUrl?: string };

type Raw = {
  identifier: string;
  name?: string;
  abstract?: string;
  description?: string;
  url?: string;
  geo?: { latitude?: number; longitude?: number };
  image?: Img[] | Img;
  photo?: string;
  classification?: { name: string; title?: string; values?: { name: string; title?: string }[] }[];
};

function clean(r: Raw, kind: Activite["kind"]): Activite | null {
  if (!r?.identifier || !r.name) return null;
  const imgs = Array.isArray(r.image) ? r.image : r.image ? [r.image] : [];
  const img = imgs.map((i) => i.url || i.contentUrl || i.thumbnailUrl).find((u) => u && /^https:/.test(u)) || (r.photo && /^https:/.test(r.photo) ? r.photo : undefined);
  const abs = (r.abstract || r.description || "").replace(/<[^>]+>/g, "").trim();
  const tags = (r.classification ?? [])
    .filter((c) => !/season|saison|month|region|canton|place|duration/i.test(c.name))
    .flatMap((c) => (c.values ?? []).map((v) => v.title || v.name))
    .filter((t): t is string => !!t && !/^(by-sa|by|local|national|regional|régional|le long du grand tour|mountain view)$/i.test(t) && !/^\*|signalisation/i.test(t))
    .slice(0, 3);
  return {
    id: r.identifier,
    kind,
    name: r.name,
    abstract: abs ? (abs.length > 220 ? abs.slice(0, 217).trimEnd() + "…" : abs) : undefined,
    image: img,
    url: r.url && /^https?:/.test(r.url) ? r.url : undefined,
    lat: r.geo?.latitude,
    lon: r.geo?.longitude,
    tags: tags.length ? tags : undefined,
  };
}

async function list(path: "attractions" | "tours", key: string, lat: number, lon: number, radiusM: number) {
  const run = async (winter: boolean) => {
    const q = new URLSearchParams({
      lang: "fr",
      hitsPerPage: "12",
      striphtml: "true",
      expand: "true",
      "geo.dist": `${lat},${lon},${radiusM}`,
    });
    if (winter) q.set("facet.filter", "seasons:winter");
    const r = await fetch(`${BASE}/${path}/?${q}`, {
      headers: { "x-api-key": key, accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    return r;
  };
  let r = await run(true);
  // Si le filtre « hiver » n'est pas accepté pour ce type d'objet, on retombe sur la liste sans filtre.
  if (r.status === 400) r = await run(false);
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  const j = (await r.json()) as { data?: Raw[] };
  return (j.data ?? []).map((x) => clean(x, path === "tours" ? "tour" : "attraction")).filter((x): x is Activite => !!x);
}

export async function GET(req: NextRequest) {
  const s = stationById(req.nextUrl.searchParams.get("s"));
  if (!s) return NextResponse.json({ error: "Station inconnue" }, { status: 400 });
  const key = process.env.MYSWITZERLAND_API_KEY;
  if (!key) return NextResponse.json({ items: [], error: "Clé MySwitzerland absente" }, { status: 200 });

  const radiusM = Math.round(((s.radius ?? 5) + 5) * 1000);
  const results = await Promise.allSettled([
    list("attractions", key, s.lat, s.lon, radiusM),
    list("tours", key, s.lat, s.lon, radiusM),
  ]);
  const items: Activite[] = [];
  const errors: string[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") items.push(...r.value);
    else errors.push(String(r.reason instanceof Error ? r.reason.message : r.reason));
  }
  const seen = new Set<string>();
  const summerOnly = (x: Activite) => /\/summer\//i.test(x.image ?? "") && !/hiver|neige|ski|luge|raquette|glace|patin/i.test(`${x.name} ${x.abstract} ${x.tags?.join(" ")}`);
  const uniq = items.filter((x) => !summerOnly(x)).filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)));
  return NextResponse.json(
    { items: uniq, errors: errors.length ? errors : undefined },
    { headers: { "Cache-Control": errors.length && !uniq.length ? "no-store" : "public, s-maxage=86400, stale-while-revalidate=86400" } },
  );
}
