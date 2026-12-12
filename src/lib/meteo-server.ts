import type { MeteoDay, MeteoForecast, MeteoHour, MeteoPoint } from "./meteo";

/**
 * Prévisions locales de MétéoSuisse, en données ouvertes (Open Government Data) :
 * https://opendatadocs.meteoswiss.ch/e-forecast-data/e4-local-forecast-data
 * Chaque paramètre est un fichier CSV (séparateur « ; », Latin-1, heures en UTC) qui contient tous
 * les points de Suisse ; on le lit en flux et on ne garde que les lignes des lieux demandés.
 */
const COLLECTION = "ch.meteoschweiz.ogd-local-forecasting";
const STAC = `https://data.geo.admin.ch/api/stac/v1/collections/${COLLECTION}/items`;
const POINTS_URL = `https://data.geo.admin.ch/${COLLECTION}/ogd-local-forecasting_meta_point.csv`;
export const TZ = "Europe/Zurich";

/** Pictogramme du jour, températures min/max et pluie du jour (fichiers légers, ≈ 300 Ko). */
export const DAILY = ["jp2000d0", "tre200pn", "tre200px", "rka150p0"] as const;
/** Température, pictogramme sur 3 h, risque de pluie sur 3 h et vent, heure par heure (≈ 30 Mo chacun). */
export const HOURLY = ["tre200h0", "jww003i0", "rp0003i0", "fu3010h0"] as const;

// ---------------------------------------------------------------------------
// Petits outils

export const normalize = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

/** Date/heure locale (Suisse) d'un instant. */
export function local(d: Date) {
  const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, time: `${date}T${p.hour}:00` };
}

/** « 202612121300 » (UTC) → Date. */
export function parseStamp(s: string) {
  const m = s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])) : null;
}

const num = (s: string | undefined) => {
  if (s == null) return null;
  const t = s.trim().replace(",", ".");
  if (!t || t === "-") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Lit un CSV MétéoSuisse ligne par ligne, sans jamais le garder en entier en mémoire. */
async function eachLine(url: string, onLine: (cols: string[], header: string[]) => void, timeoutMs = 50000) {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok || !res.body) throw new Error(`MétéoSuisse ${res.status} pour ${url.split("/").pop()}`);
  const reader = res.body.pipeThrough(new TextDecoderStream("latin1")).getReader();
  let header: string[] | null = null;
  let rest = "";
  const handle = (line: string) => {
    const l = line.replace(/\r$/, "");
    if (!l) return;
    const cols = l.split(";");
    if (!header) header = cols.map((c) => c.trim().toLowerCase());
    else onLine(cols, header);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = rest + value;
    const lines = chunk.split("\n");
    rest = lines.pop() ?? "";
    for (const line of lines) handle(line);
  }
  handle(rest);
}

// ---------------------------------------------------------------------------
// Liste des lieux (≈ 5 600 points), gardée un jour en mémoire.

let pointsCache: { at: number; points: MeteoPoint[] } | null = null;

export async function allPoints(): Promise<MeteoPoint[]> {
  if (pointsCache && Date.now() - pointsCache.at < 86400000) return pointsCache.points;
  const points: MeteoPoint[] = [];
  await eachLine(POINTS_URL, (c, h) => {
    const get = (name: string) => c[h.indexOf(name)]?.trim();
    const id = get("point_id");
    const type = Number(get("point_type_id"));
    const name = get("point_name");
    if (!id || !type || !name) return;
    const postal = get("postal_code");
    const alt = num(get("point_height_masl"));
    points.push({
      key: `${type}:${id}`, name, type,
      ...(postal && postal !== "-" ? { postalCode: postal.replace(/\.0$/, "") } : {}),
      ...(alt != null ? { altitude: Math.round(alt) } : {}),
    });
  }, 20000);
  pointsCache = { at: Date.now(), points };
  return points;
}

/** « 2:118000 » ou « plz:1180 » (NPA) → le point MétéoSuisse correspondant. */
export function resolve(points: MeteoPoint[], spec: string): MeteoPoint | undefined {
  if (spec.startsWith("plz:")) {
    const plz = spec.slice(4);
    return points
      .filter((p) => p.type === 2 && p.postalCode === plz)
      .sort((a, b) => a.key.localeCompare(b.key))[0];
  }
  return points.find((p) => p.key === spec);
}

/** Recherche d'un lieu par nom ou NPA : localités d'abord, puis montagnes, puis stations. */
export function search(points: MeteoPoint[], q: string, limit = 12) {
  const n = normalize(q);
  if (n.length < 2) return [];
  const scored = points
    .map((p) => {
      const name = normalize(p.name);
      const score = name === n ? 0 : name.startsWith(n) ? 1 : name.split(/[\s\-'/]+/).some((w) => w.startsWith(n)) ? 2
        : name.includes(n) ? 3 : p.postalCode?.startsWith(n) ? 2 : -1;
      return { p, score };
    })
    .filter((x) => x.score >= 0);
  const typeRank: Record<number, number> = { 2: 0, 3: 1, 1: 2 };
  scored.sort((a, b) => a.score - b.score || (typeRank[a.p.type] ?? 3) - (typeRank[b.p.type] ?? 3) || a.p.name.localeCompare(b.p.name, "fr"));
  return scored.slice(0, limit).map((x) => x.p);
}

// ---------------------------------------------------------------------------
// Dernière prévision publiée

type Assets = Record<string, { href: string }>;

const itemCache = new Map<string, { at: number; assets: Assets }>();

/** Les fichiers publiés pour un jour donné (gardés 5 minutes en mémoire). */
async function item(id: string): Promise<Assets> {
  const hit = itemCache.get(id);
  if (hit && Date.now() - hit.at < 300000) return hit.assets;
  const res = await fetch(`${STAC}/${id}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  const assets = res.ok ? ((await res.json()) as { assets?: Assets }).assets ?? {} : {};
  itemCache.set(id, { at: Date.now(), assets });
  return assets;
}

/** Le calcul le plus récent pour lequel tous les fichiers voulus sont publiés. */
export async function latestRun(params: readonly string[]) {
  const now = new Date();
  const ids = [...new Set([0, 1].flatMap((back) => {
    const d = new Date(now.getTime() - back * 86400000);
    return [local(d).date, d.toISOString().slice(0, 10)];
  }))].map((d) => `${d.replace(/-/g, "")}-ch`);
  const assets: Assets = Object.assign({}, ...(await Promise.all(ids.map(item))));
  // Clés : vnut12.lssw.AAAAMMJJHHMM.<paramètre>.csv
  const byRun = new Map<string, Map<string, string>>();
  for (const [key, a] of Object.entries(assets)) {
    const m = key.match(/\.(\d{12})\.(\w+)\.csv$/);
    if (!m) continue;
    if (!byRun.has(m[1])) byRun.set(m[1], new Map());
    byRun.get(m[1])!.set(m[2], a.href);
  }
  const run = [...byRun.keys()].sort().reverse().find((r) => params.every((p) => byRun.get(r)!.has(p)));
  if (!run) throw new Error("Aucune prévision MétéoSuisse disponible pour le moment.");
  return { run, stamp: parseStamp(run)!, urls: byRun.get(run)! };
}

/** Valeurs d'un paramètre pour les points voulus : point → (horodatage UTC → valeur). */
async function readParam(url: string, param: string, keys: Set<string>) {
  const out = new Map<string, Map<string, number | null>>();
  await eachLine(url, (c, h) => {
    const iId = h.indexOf("point_id");
    const iType = h.indexOf("point_type_id");
    const key = `${c[iType]?.trim()}:${c[iId]?.trim()}`;
    if (!keys.has(key)) return;
    const iTime = h.findIndex((x) => x === "date" || x === "time" || x.includes("date") || x.includes("time"));
    const iVal = h.indexOf(param) >= 0 ? h.indexOf(param) : h.length - 1;
    if (!out.has(key)) out.set(key, new Map());
    out.get(key)!.set(c[iTime]?.trim(), num(c[iVal]));
  });
  return out;
}

/** Prévisions jour par jour (et heure par heure avec `detail`) pour quelques points. */
export async function forecasts(points: MeteoPoint[], detail: boolean) {
  const params = detail ? [...DAILY, ...HOURLY] : [...DAILY];
  // Même calcul pour l'accueil et le détail, pour que les chiffres concordent.
  const { stamp, urls } = await latestRun([...DAILY, ...HOURLY]);
  const keys = new Set(points.map((p) => p.key));
  const values = Object.fromEntries(
    await Promise.all(params.map(async (p) => [p, await readParam(urls.get(p)!, p, keys)] as const)),
  ) as Record<string, Map<string, Map<string, number | null>>>;

  const todayLocal = local(new Date()).date;
  const result: MeteoForecast[] = points.map((point) => {
    const series = (p: string) => values[p]?.get(point.key) ?? new Map<string, number | null>();

    // Valeurs journalières : l'horodatage marque le début du jour local.
    const days = new Map<string, MeteoDay>();
    for (const p of DAILY) {
      for (const [ts, v] of series(p)) {
        const d = parseStamp(ts);
        if (!d) continue;
        // Minuit local peut être écrit 23:00 UTC la veille : on décale d'une heure pour tomber dans le bon jour.
        const date = local(new Date(d.getTime() + 3600000)).date;
        if (date < todayLocal) continue;
        const day = days.get(date) ?? { date, symbol: null, tmin: null, tmax: null, rain: null };
        if (p === "jp2000d0") day.symbol = v;
        else if (p === "tre200pn") day.tmin = v;
        else if (p === "tre200px") day.tmax = v;
        else day.rain = v;
        days.set(date, day);
      }
    }

    let hours: MeteoHour[] | undefined;
    if (detail) {
      const byTime = new Map<string, MeteoHour>();
      const from = Date.now() - 3600000;
      for (const p of HOURLY) {
        for (const [ts, v] of series(p)) {
          const d = parseStamp(ts);
          if (!d || d.getTime() < from) continue;
          const time = local(d).time;
          const h = byTime.get(time) ?? { time, temp: null, symbol: null, rainProb: null, wind: null };
          if (p === "tre200h0") h.temp = v;
          else if (p === "jww003i0") h.symbol = v;
          else if (p === "rp0003i0") h.rainProb = v;
          else h.wind = v;
          byTime.set(time, h);
        }
      }
      hours = [...byTime.values()].sort((a, b) => a.time.localeCompare(b.time));
    }

    return {
      point,
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      ...(hours ? { hours } : {}),
    };
  });
  return { run: stamp.toISOString(), forecasts: result };
}
