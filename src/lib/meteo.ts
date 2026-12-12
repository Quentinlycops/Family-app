/** Météo MétéoSuisse : types et libellés partagés entre le serveur (/api/meteo) et les pages. */

export type MeteoPoint = {
  /** Identifiant « type:id » d'un point de prévision MétéoSuisse (ex. 2:118000). */
  key: string;
  name: string;
  /** 1 = station météo, 2 = localité (NPA), 3 = montagne (sommet, col, cabane). */
  type: number;
  postalCode?: string;
  altitude?: number;
};

export type MeteoDay = {
  /** Jour local, AAAA-MM-JJ. */
  date: string;
  symbol: number | null;
  tmin: number | null;
  tmax: number | null;
  /** Précipitations du jour, en mm. */
  rain: number | null;
};

export type MeteoHour = {
  /** Heure locale de fin de l'intervalle, ISO sans fuseau (AAAA-MM-JJTHH:00). */
  time: string;
  temp: number | null;
  /** Pictogramme des 3 heures précédentes. */
  symbol: number | null;
  /** Probabilité de précipitations sur 3 heures, en %. */
  rainProb: number | null;
  /** Vent moyen, en km/h. */
  wind: number | null;
};

export type MeteoForecast = {
  point: MeteoPoint;
  /** La clé demandée à l'API (« plz:1180 » ou « 2:186500 »). */
  requested?: string;
  days: MeteoDay[];
  hours?: MeteoHour[];
};

export type MeteoResponse = {
  /** Heure de calcul de la prévision (ISO, UTC). */
  run: string;
  forecasts: MeteoForecast[];
  missing: string[];
};

/** Le lieu par défaut : Rolle (NPA 1180). */
export const DEFAULT_PLACE = { key: "plz:1180", name: "Rolle" };

/** Pictogrammes MétéoSuisse : texte officiel (FR) et emoji (les dessins officiels ne sont pas réutilisables). */
export const SYMBOLS: Record<number, [string, string]> = {
  1: ["ensoleillé", "☀️"],
  2: ["assez ensoleillé, quelques passages nuageux", "🌤️"],
  3: ["en partie ensoleillé, passages nuageux parfois denses", "⛅"],
  4: ["nuageux", "🌥️"],
  5: ["très nuageux", "☁️"],
  6: ["éclaircies, averses isolées", "🌦️"],
  7: ["éclaircies, averses isolées de pluie et neige mêlées", "🌦️"],
  8: ["éclaircies, giboulées de neige", "🌨️"],
  9: ["nuageux, quelques averses", "🌧️"],
  10: ["nuageux, quelques averses de pluie et neige mêlées", "🌨️"],
  11: ["nuageux, quelques averses de neige", "🌨️"],
  12: ["éclaircies, faiblement orageux", "⛈️"],
  13: ["éclaircies, orageux", "⛈️"],
  14: ["très nuageux, faibles pluies", "🌧️"],
  15: ["très nuageux, faibles chutes de pluie et neige mêlées", "🌨️"],
  16: ["très nuageux, faibles chutes de neige", "🌨️"],
  17: ["très nuageux, pluies intermittentes", "🌧️"],
  18: ["très nuageux, chutes intermittentes de pluie et neige mêlées", "🌨️"],
  19: ["très nuageux, chutes de neige intermittentes", "🌨️"],
  20: ["très nuageux, pluie continue", "🌧️"],
  21: ["très nuageux, fréquentes chutes de pluie et neige mêlées", "🌨️"],
  22: ["très nuageux, fortes chutes de neige", "❄️"],
  23: ["très nuageux, faiblement orageux", "⛈️"],
  24: ["très nuageux, orageux", "⛈️"],
  25: ["très nuageux, très orageux", "⛈️"],
  26: ["nuages élevés", "🌤️"],
  27: ["stratus", "☁️"],
  28: ["brouillard", "🌫️"],
  29: ["belles éclaircies, averses éparses", "🌦️"],
  30: ["belles éclaircies, giboulées de neige", "🌨️"],
  31: ["belles éclaircies, giboulées de pluie et de neige mêlées", "🌨️"],
  32: ["éclaircies, quelques averses", "🌦️"],
  33: ["rares éclaircies, fréquentes averses", "🌧️"],
  34: ["rares éclaircies, fréquentes averses de neige", "🌨️"],
  35: ["couvert et sec", "☁️"],
  36: ["partiellement ensoleillé, orageux", "⛈️"],
  37: ["partiellement ensoleillé, averses de neige orageuses", "⛈️"],
  38: ["nuageux, averses orageuses", "⛈️"],
  39: ["nuageux, averses de neige orageuses", "⛈️"],
  40: ["très nuageux, faiblement orageux", "⛈️"],
  41: ["nuageux, faiblement orageux", "⛈️"],
  42: ["très nuageux, averses de neige orageuses", "⛈️"],
  101: ["ciel dégagé", "🌙"],
  102: ["peu nuageux", "🌙"],
  103: ["en partie nuageux", "☁️"],
  104: ["nuageux", "☁️"],
  105: ["très nuageux", "☁️"],
  106: ["quelques éclaircies, averses par moments", "🌧️"],
  107: ["quelques éclaircies, par moments averses de pluie et neige mêlées", "🌧️"],
  108: ["quelques éclaircies, giboulées de neige", "🌨️"],
  109: ["nuageux, quelques averses", "🌧️"],
  110: ["nuageux, quelques averses de pluie et neige mêlées", "🌨️"],
  111: ["nuageux, quelques averses de neige", "🌨️"],
  112: ["faiblement orageux", "⛈️"],
  113: ["orageux", "⛈️"],
  114: ["très nuageux, faibles pluies", "🌧️"],
  115: ["très nuageux, faibles chutes de pluie et neige mêlées", "🌨️"],
  116: ["très nuageux, faibles chutes de neige", "🌨️"],
  117: ["très nuageux, pluies intermittentes", "🌧️"],
  118: ["très nuageux, chutes intermittentes de pluie et neige mêlées", "🌨️"],
  119: ["très nuageux, chutes de neige intermittentes", "🌨️"],
  120: ["très nuageux, pluie continue", "🌧️"],
  121: ["très nuageux, fréquentes chutes de pluie et neige mêlées", "🌨️"],
  122: ["très nuageux, fortes chutes de neige", "❄️"],
  123: ["très nuageux, faiblement orageux", "⛈️"],
  124: ["très nuageux, orageux", "⛈️"],
  125: ["très nuageux, très orageux", "⛈️"],
  126: ["nuages élevés", "🌙"],
  127: ["stratus", "☁️"],
  128: ["brouillard", "🌫️"],
  129: ["peu nuageux, averses éparses", "🌧️"],
  130: ["peu nuageux, giboulées de neige", "🌨️"],
  131: ["peu nuageux, giboulées de pluie et neige mêlées", "🌨️"],
  132: ["peu nuageux, quelques averses", "🌧️"],
  133: ["nuageux, fréquentes averses", "🌧️"],
  134: ["nuageux, fréquentes averses de neige", "🌨️"],
  135: ["couvert et sec", "☁️"],
  136: ["en partie nuageux, orageux", "⛈️"],
  137: ["en partie nuageux, averses de neige orageuses", "⛈️"],
  138: ["nuageux, averses orageuses", "⛈️"],
  139: ["nuageux, averses de neige orageuses", "⛈️"],
  140: ["très nuageux, faiblement orageux", "⛈️"],
  141: ["nuageux, faiblement orageux", "⛈️"],
  142: ["très nuageux, averses de neige orageuses", "⛈️"],
};

export const symbolText = (s: number | null | undefined) => (s && SYMBOLS[s]?.[0]) || "";
export const symbolEmoji = (s: number | null | undefined) => (s && SYMBOLS[s]?.[1]) || "🌡️";

/** « 3° » ou « – » si la valeur manque. */
export const deg = (t: number | null | undefined) => (t == null ? "–" : `${Math.round(t)}°`);

/** « 2,5 mm », « < 0,5 mm » ou rien quand il ne pleut pas. */
export function mm(v: number | null | undefined) {
  if (v == null || v < 0.1) return "";
  if (v < 0.5) return "< 0,5 mm";
  return `${(v < 10 ? Math.round(v * 2) / 2 : Math.round(v)).toLocaleString("fr-CH")} mm`;
}

export const POINT_TYPES: Record<number, string> = { 1: "Station", 2: "Localité", 3: "Montagne" };

/** Un lieu mis en favori par la famille (collection families/{fid}/meteoPlaces). */
export type MeteoPlace = { id: string; key: string; name: string; createdAt: number };
