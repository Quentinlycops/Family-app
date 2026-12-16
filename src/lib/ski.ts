import type * as GeoJSON from "geojson";
/**
 * Stations de ski vaudoises et valaisannes : liste, et petits calculs partagés par la carte 3D (/ski).
 *
 * Sources publiques utilisées par l'espace Ski :
 * - relief 3D : modèle de terrain « Terrarium » (AWS Open Data / Mapzen), carte nationale hiver et SWISSIMAGE de swisstopo ;
 * - remontées (carte) : couche swisstopo « Téléphériques/téléskis hiver » ;
 * - pistes, remontées, restaurants, webcams (détail) : OpenStreetMap, via l'API Overpass ;
 * - sondes : mesures MétéoSuisse (température, neige, vent), données ouvertes ;
 * - prévisions en altitude : Open-Meteo (modèles MétéoSuisse ICON-CH et autres).
 */

export type Canton = "VD" | "VS";

export type SkiStation = {
  id: string;
  name: string;
  canton: Canton;
  /** Centre de la station (village ou départ principal). */
  lat: number;
  lon: number;
  /** Altitudes approximatives du domaine, bas et haut (m). */
  alt: [number, number];
  /** Site officiel (station, office du tourisme ou remontées mécaniques). */
  site?: string;
  /** Page « infos live » officielle (pistes et remontées ouvertes), quand on la connaît. */
  live?: string;
  /** Fiche stations-de-ski.ch (webcams, plan des pistes, ouverture), chemin après le domaine. */
  ssc?: string;
  /** Rayon de recherche des pistes et restaurants autour du centre, en km. */
  radius?: number;
  /** Taille du domaine, pour l'estimation d'affluence : 1 petit, 2 moyen, 3 grand. */
  size: 1 | 2 | 3;
};

const VD = "stations-de-ski-vaudoises";
const VSs = "stations-de-ski-valaisannes";

export const STATIONS: SkiStation[] = [
  // --- Vaud
  { id: "leysin", name: "Leysin", canton: "VD", lat: 46.3478, lon: 7.0179, alt: [1260, 2200], site: "https://www.tlml.ch", live: "https://www.tlml.ch/live-info/", ssc: `${VD}/station-de-ski-leysin/`, radius: 5, size: 2 },
  { id: "mosses", name: "Les Mosses – La Lécherette", canton: "VD", lat: 46.3968, lon: 7.1009, alt: [1380, 1870], site: "https://www.tlml.ch", live: "https://www.tlml.ch/live-info/", ssc: `${VD}/station-de-ski-les-mosses-la-lecherette/`, radius: 5, size: 2 },
  { id: "diablerets", name: "Les Diablerets", canton: "VD", lat: 46.3506, lon: 7.1611, alt: [1150, 2120], site: "https://www.alpesvaudoises.ch", ssc: `${VD}/station-de-ski-les-diablerets/`, radius: 5, size: 2 },
  { id: "glacier3000", name: "Glacier 3000", canton: "VD", lat: 46.3375, lon: 7.2050, alt: [1350, 2970], site: "https://www.glacier3000.ch", ssc: `${VD}/station-de-ski-glacier-3000/`, radius: 4, size: 2 },
  { id: "villars", name: "Villars – Gryon", canton: "VD", lat: 46.2990, lon: 7.0560, alt: [1250, 2120], site: "https://www.alpesvaudoises.ch", ssc: `${VD}/station-de-ski-villars-gryon/`, radius: 6, size: 3 },
  { id: "chateaudoex", name: "Château-d'Oex", canton: "VD", lat: 46.4754, lon: 7.1353, alt: [960, 1630], ssc: `${VD}/station-de-ski-chateau-doex/`, radius: 4, size: 1 },
  { id: "rougemont", name: "Rougemont", canton: "VD", lat: 46.4902, lon: 7.2074, alt: [1000, 2160], site: "https://www.gstaad.ch", ssc: `${VD}/station-de-ski-rougemont/`, radius: 5, size: 2 },
  { id: "naye", name: "Rochers-de-Naye", canton: "VD", lat: 46.4318, lon: 6.9761, alt: [1600, 2040], ssc: `${VD}/station-de-ski-rochers-de-naye/`, radius: 2, size: 1 },
  { id: "pleiades", name: "Les Pléiades", canton: "VD", lat: 46.4827, lon: 6.9101, alt: [1100, 1360], ssc: `${VD}/station-de-ski-les-pleiades/`, radius: 2, size: 1 },
  { id: "dole", name: "La Dôle – St-Cergue", canton: "VD", lat: 46.4300, lon: 6.1050, alt: [1200, 1680], site: "https://teledole.ch", ssc: `${VD}/station-de-ski-la-dole-saint-cergue/`, radius: 5, size: 2 },
  { id: "joux", name: "Vallée de Joux", canton: "VD", lat: 46.5764, lon: 6.2135, alt: [1010, 1450], site: "https://www.myvalleedejoux.ch", ssc: `${VD}/teleskis-la-vallee-de-joux-vaulion/`, radius: 6, size: 1 },
  { id: "saintecroix", name: "Sainte-Croix – Les Rasses", canton: "VD", lat: 46.8290, lon: 6.5394, alt: [1150, 1580], site: "https://www.ski-vaud.ch", ssc: `${VD}/station-de-ski-sainte-croix-les-rasses/`, radius: 3, size: 1 },

  // --- Valais
  { id: "champery", name: "Champéry – Portes du Soleil", canton: "VS", lat: 46.1768, lon: 6.8697, alt: [1050, 2280], site: "https://www.portesdusoleil.com", ssc: `${VSs}/ski-portes-du-soleil-suisse/`, radius: 7, size: 3 },
  { id: "torgon", name: "Torgon", canton: "VS", lat: 46.3203, lon: 6.8761, alt: [1100, 2000], site: "https://www.portesdusoleil.com", ssc: `${VSs}/station-de-ski-torgon/`, radius: 4, size: 1 },
  { id: "marecottes", name: "Les Marécottes", canton: "VS", lat: 46.1110, lon: 7.0071, alt: [1100, 2200], ssc: `${VSs}/station-de-ski-les-marecottes-valais/`, radius: 3, size: 1 },
  { id: "verbier", name: "Verbier – 4 Vallées", canton: "VS", lat: 46.0999, lon: 7.2263, alt: [1500, 3330], site: "https://www.verbier4vallees.ch", ssc: `${VSs}/station-de-ski-verbier/`, radius: 7, size: 3 },
  { id: "bruson", name: "Bruson", canton: "VS", lat: 46.0669, lon: 7.2187, alt: [1100, 2450], site: "https://www.verbier4vallees.ch", ssc: `${VSs}/station-de-ski-bruson/`, radius: 3, size: 1 },
  { id: "tzoumaz", name: "La Tzoumaz", canton: "VS", lat: 46.1453, lon: 7.2366, alt: [1500, 2450], site: "https://www.verbier4vallees.ch", ssc: `${VSs}/station-de-ski-la-tzoumaz/`, radius: 3, size: 2 },
  { id: "nendaz", name: "Nendaz", canton: "VS", lat: 46.1795, lon: 7.2908, alt: [1370, 3330], site: "https://www.nendaz.ch", ssc: `${VSs}/station-de-ski-nendaz/`, radius: 6, size: 3 },
  { id: "veysonnaz", name: "Veysonnaz", canton: "VS", lat: 46.1952, lon: 7.3386, alt: [1300, 2700], site: "https://www.veysonnaz.ch", ssc: `${VSs}/station-de-ski-veysonnaz/`, radius: 4, size: 2 },
  { id: "thyon", name: "Thyon", canton: "VS", lat: 46.1819, lon: 7.3730, alt: [1800, 2450], site: "https://www.thyon.ch", ssc: `${VSs}/station-de-ski-thyon/`, radius: 4, size: 2 },
  { id: "champex", name: "Champex-Lac", canton: "VS", lat: 46.0310, lon: 7.1154, alt: [1470, 2190], ssc: `${VSs}/station-de-ski-champex/`, radius: 3, size: 1 },
  { id: "lafouly", name: "La Fouly", canton: "VS", lat: 45.9343, lon: 7.0979, alt: [1600, 2200], ssc: `${VSs}/station-de-ski-la-fouly/`, radius: 3, size: 1 },
  { id: "ovronnaz", name: "Ovronnaz", canton: "VS", lat: 46.1992, lon: 7.1727, alt: [1350, 2080], site: "https://www.ovronnaz.ch", ssc: `${VSs}/station-de-ski-ovronnaz/`, radius: 3, size: 1 },
  { id: "anzere", name: "Anzère", canton: "VS", lat: 46.2967, lon: 7.4016, alt: [1500, 2420], site: "https://www.anzere.ch", ssc: `${VSs}/station-de-ski-anzere/`, radius: 4, size: 2 },
  { id: "nax", name: "Nax – Mont-Noble", canton: "VS", lat: 46.2293, lon: 7.4355, alt: [1300, 2600], ssc: `${VSs}/station-de-ski-nax-mont-noble/`, radius: 3, size: 1 },
  { id: "crans", name: "Crans-Montana", canton: "VS", lat: 46.2976, lon: 7.4886, alt: [1500, 3000], site: "https://www.crans-montana.ch", ssc: `${VSs}/station-de-ski-crans-montana-aminona/`, radius: 7, size: 3 },
  { id: "vercorin", name: "Vercorin", canton: "VS", lat: 46.2561, lon: 7.5309, alt: [1340, 2330], ssc: `${VSs}/station-de-ski-vercorin/`, radius: 3, size: 1 },
  { id: "evolene", name: "Evolène", canton: "VS", lat: 46.1132, lon: 7.4954, alt: [1400, 2680], ssc: `${VSs}/station-de-ski-evolene/`, radius: 3, size: 1 },
  { id: "arolla", name: "Arolla", canton: "VS", lat: 46.0261, lon: 7.4813, alt: [2000, 2900], ssc: `${VSs}/station-de-ski-arolla/`, radius: 3, size: 1 },
  { id: "grimentz", name: "Grimentz", canton: "VS", lat: 46.1810, lon: 7.5751, alt: [1570, 2900], site: "https://www.valdanniviers.ch", ssc: `${VSs}/station-de-ski-grimentz/`, radius: 5, size: 2 },
  { id: "zinal", name: "Zinal", canton: "VS", lat: 46.1363, lon: 7.6266, alt: [1670, 2900], site: "https://www.valdanniviers.ch", ssc: `${VSs}/station-de-ski-zinal/`, radius: 4, size: 2 },
  { id: "stluc", name: "St-Luc – Chandolin", canton: "VS", lat: 46.2205, lon: 7.5959, alt: [1650, 3000], site: "https://www.valdanniviers.ch", ssc: `${VSs}/station-de-ski-saint-luc-chandolin/`, radius: 4, size: 2 },
  { id: "leukerbad", name: "Loèche-les-Bains", canton: "VS", lat: 46.3787, lon: 7.6284, alt: [1400, 2700], site: "https://www.leukerbad.ch", ssc: `${VSs}/station-de-ski-loeche-les-bains-leukerbad/`, radius: 4, size: 2 },
  { id: "lauchernalp", name: "Lauchernalp", canton: "VS", lat: 46.4114, lon: 7.7780, alt: [1970, 3100], ssc: "magic-pass/station-de-ski-lauchernalp/", radius: 3, size: 1 },
  { id: "belalp", name: "Belalp", canton: "VS", lat: 46.3710, lon: 7.9770, alt: [1300, 3100], site: "https://www.belalp.ch", ssc: "magic-pass/station-de-ski-blatten-belalp/", radius: 4, size: 2 },
  { id: "aletsch", name: "Aletsch Arena", canton: "VS", lat: 46.3802, lon: 8.0353, alt: [1900, 2870], site: "https://www.aletscharena.ch", radius: 6, size: 3 },
  { id: "grachen", name: "Grächen", canton: "VS", lat: 46.1951, lon: 7.8389, alt: [1620, 2870], site: "https://www.graechen.ch", radius: 4, size: 2 },
  { id: "saasfee", name: "Saas-Fee", canton: "VS", lat: 46.1098, lon: 7.9285, alt: [1800, 3600], site: "https://www.saas-fee.ch", ssc: `${VSs}/station-de-ski-saas-fee/`, radius: 5, size: 3 },
  { id: "zermatt", name: "Zermatt", canton: "VS", lat: 46.0175, lon: 7.7466, alt: [1620, 3880], site: "https://www.zermatt.ch", ssc: `${VSs}/station-de-ski-zermatt/`, radius: 8, size: 3 },
];

export const stationById = (id: string | null | undefined) => STATIONS.find((s) => s.id === id);
export const sscUrl = (s: SkiStation) => (s.ssc ? `https://www.stations-de-ski.ch/${s.ssc}` : undefined);

/** Boîte englobante (ouest, sud, est, nord) autour d'une station. */
export function bbox(s: SkiStation): [number, number, number, number] {
  const r = s.radius ?? 5;
  const dLat = r / 111;
  const dLon = r / (111 * Math.cos((s.lat * Math.PI) / 180));
  return [s.lon - dLon, s.lat - dLat, s.lon + dLon, s.lat + dLat];
}

/** Distance en km entre deux points. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------------------------------------------------------------------------
// Soleil : position (azimut depuis le nord, hauteur au-dessus de l'horizon), formules NOAA simplifiées.

export function sunPosition(date: Date, lat: number, lon: number) {
  const rad = Math.PI / 180;
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 0.0000004 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lon) * rad;
  const H = lst - ra;
  const phi = lat * rad;
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  return { azimuth: ((az / rad) + 360) % 360, altitude: alt / rad };
}

const DIRS = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"];
/** 0° → « nord », 135° → « sud-est »… */
export const compass = (deg: number) => DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/** Angle entre deux caps, de 0 à 180°. */
export const angleDiff = (a: number, b: number) => {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
};

// ---------------------------------------------------------------------------
// Affluence estimée : il n'existe pas de donnée publique en direct, on l'estime à partir du jour,
// des vacances, de la météo et de la neige fraîche.

export type Crowd = { level: 0 | 1 | 2 | 3; label: string; reasons: string[] };

/** Vacances de fin d'année (approximatives pour Vaud et Valais) et semaines de février. */
function holiday(d: Date) {
  const m = d.getMonth() + 1, day = d.getDate();
  if ((m === 12 && day >= 20) || (m === 1 && day <= 4)) return "vacances de Noël";
  if (m === 2 && day >= 7 && day <= 28) return "vacances de février (selon les cantons)";
  if ((m === 3 && day >= 28) || (m === 4 && day <= 12)) return "vacances de Pâques (selon les cantons)";
  return null;
}

export function estimateCrowd(date: Date, opts: { sunny?: boolean; freshSnow?: number | null; size: 1 | 2 | 3 }): Crowd {
  const reasons: string[] = [];
  let score = 0;
  const dow = date.getDay();
  if (dow === 6) { score += 2; reasons.push("samedi"); }
  else if (dow === 0) { score += 1.6; reasons.push("dimanche"); }
  else if (dow === 3) { score += 0.6; reasons.push("mercredi après-midi sans école"); }
  else reasons.push("jour de semaine");
  const h = holiday(date);
  if (h) { score += 1.4; reasons.push(h); }
  if (opts.sunny) { score += 0.7; reasons.push("grand beau temps annoncé"); }
  if ((opts.freshSnow ?? 0) >= 10) { score += 0.7; reasons.push("neige fraîche"); }
  if (opts.size === 3) score += 0.4;
  const level = (score >= 3.3 ? 3 : score >= 2.2 ? 2 : score >= 1 ? 1 : 0) as Crowd["level"];
  return { level, label: ["Calme", "Modérée", "Forte", "Très forte"][level], reasons };
}

// ---------------------------------------------------------------------------
// Pistes OpenStreetMap

export const DIFFICULTY: Record<string, { label: string; color: string }> = {
  novice: { label: "Débutant", color: "#22c55e" },
  easy: { label: "Facile (bleue)", color: "#2563eb" },
  intermediate: { label: "Moyenne (rouge)", color: "#dc2626" },
  advanced: { label: "Difficile (noire)", color: "#111827" },
  expert: { label: "Experte", color: "#111827" },
  freeride: { label: "Itinéraire (non damé)", color: "#f59e0b" },
  extreme: { label: "Extrême", color: "#f59e0b" },
};

export const AERIALWAY: Record<string, string> = {
  cable_car: "Téléphérique",
  gondola: "Télécabine",
  mixed_lift: "Télémix",
  chair_lift: "Télésiège",
  drag_lift: "Téléski",
  "t-bar": "Téléski (perche double)",
  "j-bar": "Téléski",
  platter: "Téléski (assiette)",
  rope_tow: "Fil neige",
  magic_carpet: "Tapis roulant",
  funicular: "Funiculaire",
  zip_line: "Tyrolienne",
};

export type DomaineFeature = GeoJSON.Feature<GeoJSON.LineString | GeoJSON.Point, {
  kind: "piste" | "lift" | "resto" | "webcam";
  name?: string;
  /** Piste : novice/easy/intermediate/advanced…, remontée : chair_lift…, resto : restaurant/cafe/alpine_hut… */
  type?: string;
  hours?: string;
  url?: string;
  phone?: string;
  /** Piste : damée, éclairée… ; remontée : places, durée. */
  extra?: string;
}>;

export type DomaineResponse = { features: DomaineFeature[]; error?: string };

/** Une sonde MétéoSuisse (station de mesure). */
export type Sonde = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  alt: number | null;
  temp?: number | null;
  snow?: number | null;
  /** Hauteur de neige manuelle du matin (cm). */
  snowManual?: number | null;
  fresh?: number | null;
  wind?: number | null;
  sun?: number | null;
  /** Heure de la mesure de température (ISO). */
  at?: string;
};


// ---------------------------------------------------------------------------
// Avalanches : région d'alerte SLF de chaque station (polygones EAWS « micro-regions », point dans polygone).

export const SLF_REGION: Record<string, string> = {
  leysin: "CH-1113",
  mosses: "CH-1113",
  diablerets: "CH-1114",
  glacier3000: "CH-1114",
  villars: "CH-1114",
  chateaudoex: "CH-1112",
  rougemont: "CH-1112",
  naye: "CH-1111",
  pleiades: "CH-1111",
  dole: "CH-8111",
  joux: "CH-8112",
  saintecroix: "CH-8113",
  champery: "CH-1312",
  torgon: "CH-1311",
  marecottes: "CH-4111",
  verbier: "CH-4115",
  bruson: "CH-4115",
  tzoumaz: "CH-4115",
  nendaz: "CH-4115",
  veysonnaz: "CH-4115",
  thyon: "CH-4115",
  champex: "CH-4113",
  lafouly: "CH-4113",
  ovronnaz: "CH-4114",
  anzere: "CH-4121",
  nax: "CH-4122",
  crans: "CH-4121",
  vercorin: "CH-4122",
  evolene: "CH-4122",
  arolla: "CH-4123",
  grimentz: "CH-4124",
  zinal: "CH-4124",
  stluc: "CH-4124",
  leukerbad: "CH-4211",
  lauchernalp: "CH-4211",
  belalp: "CH-4214",
  aletsch: "CH-4214",
  grachen: "CH-4221",
  saasfee: "CH-4223",
  zermatt: "CH-4222",
};

export type AvalancheInfo = {
  /** Degré de danger 1 à 5 (le plus haut de la journée). */
  level: number;
  /** Degré sous / au-dessus de la limite d'altitude quand le bulletin les distingue. */
  below?: number;
  above?: number;
  /** Limite d'altitude (m) ou "treeline". */
  bound?: string;
  aspects?: string[];
  problems?: string[];
  validUntil?: string;
};

export const DANGER: Record<number, { label: string; color: string }> = {
  1: { label: "1 – faible", color: "#ccff66" },
  2: { label: "2 – limité", color: "#ffff00" },
  3: { label: "3 – marqué", color: "#ff9900" },
  4: { label: "4 – fort", color: "#ff0000" },
  5: { label: "5 – très fort", color: "#9a0000" },
};

// ---------------------------------------------------------------------------
// Neige mesurée (SLF IMIS, placettes SLF, MétéoSuisse) et limite de la neige autour d'un point.

export type SnowPoint = { name: string; lat: number; lon: number; elev: number; hs: number; hn?: number | null; src: "SLF" | "MétéoSuisse" };

/**
 * Limite inférieure de la neige (m) autour d'un point : l'altitude qui sépare le mieux les mesures
 * sans neige (< 5 cm) de celles avec neige, pondérée par la distance. null s'il n'y a pas assez de mesures.
 */
export function snowline(points: SnowPoint[], at: { lat: number; lon: number }, radiusKm = 45) {
  const near = points
    .map((p) => ({ ...p, d: distanceKm(at, p) }))
    .filter((p) => p.d <= radiusKm)
    .map((p) => ({ ...p, w: 1 / (1 + p.d / 10) }));
  if (near.length < 3) return null;
  const withSnow = near.filter((p) => p.hs >= 5);
  const elevs = [...new Set(near.map((p) => p.elev))].sort((a, b) => a - b);
  let best = { e: elevs[0] - 150, err: Infinity };
  const cands = [elevs[0] - 150, ...elevs.slice(1).map((e, i) => (e + elevs[i]) / 2), elevs[elevs.length - 1] + 150];
  for (const e of cands) {
    let err = 0;
    for (const p of near) if ((p.elev >= e) !== (p.hs >= 5)) err += p.w;
    if (err < best.err - 1e-9) best = { e, err };
  }
  const above = withSnow.filter((p) => p.elev >= best.e).map((p) => p.hs).sort((a, b) => a - b);
  const depth = above.length ? above[Math.floor(above.length / 2)] : 0;
  return { line: Math.round(best.e / 10) * 10, depth, count: near.length };
}
