"use client";
import { useEffect, useRef, useState } from "react";
import type { GeoJSONSource, Map as MlMap, Marker, Popup, StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  AERIALWAY, DIFFICULTY, angleDiff, bbox, sunPosition,
  type DomaineFeature, type DomaineResponse, type SkiStation, type Sonde,
} from "@/lib/ski";

export type Basemap = "hiver" | "photo";

/** Ce que la carte a calculé sur le domaine (exposition des pistes, soleil, équipements). */
export type DomaineStats = {
  stationId: string;
  pistes: number;
  lifts: number;
  /** Part des pistes (pondérée par la longueur) par orientation : 8 secteurs depuis le nord. */
  aspects: number[];
  /** Part des pistes au soleil à l'heure choisie (0–1), null la nuit. */
  sunny: number | null;
  restos: DomaineFeature[];
  webcams: DomaineFeature[];
  error?: string;
};

const WMTS = (layer: string, ext: string) =>
  `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
const TERRAIN = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeUrl = (u?: string) => (u && /^https?:\/\//.test(u) ? u : undefined);

const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    hiver: { type: "raster", tiles: [WMTS("ch.swisstopo.pixelkarte-farbe-winter", "jpeg")], tileSize: 256, maxzoom: 18,
      attribution: '<a href="https://www.swisstopo.admin.ch" target="_blank">© swisstopo</a>' },
    photo: { type: "raster", tiles: [WMTS("ch.swisstopo.swissimage", "jpeg")], tileSize: 256, maxzoom: 19,
      attribution: '<a href="https://www.swisstopo.admin.ch" target="_blank">© swisstopo SWISSIMAGE</a>' },
    remontees: { type: "raster", tiles: [WMTS("ch.swisstopo.bahnen-winter", "png")], tileSize: 256, minzoom: 9, maxzoom: 18 },
    dem: { type: "raster-dem", tiles: [TERRAIN], encoding: "terrarium", tileSize: 256, maxzoom: 15,
      attribution: '<a href="https://registry.opendata.aws/terrain-tiles/" target="_blank">Relief Terrain Tiles (AWS)</a>' },
    demShade: { type: "raster-dem", tiles: [TERRAIN], encoding: "terrarium", tileSize: 256, maxzoom: 15 },
    domaine: { type: "geojson", data: { type: "FeatureCollection", features: [] },
      attribution: '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>' },
  },
  layers: [
    { id: "fond-hiver", type: "raster", source: "hiver" },
    { id: "fond-photo", type: "raster", source: "photo", layout: { visibility: "none" } },
    { id: "ombres", type: "hillshade", source: "demShade",
      paint: { "hillshade-exaggeration": 0.35, "hillshade-illumination-anchor": "map", "hillshade-shadow-color": "#1e1b4b", "hillshade-highlight-color": "#fff7d6" } },
    { id: "remontees-swisstopo", type: "raster", source: "remontees", paint: { "raster-opacity": 0.9 } },
    { id: "pistes-halo", type: "line", source: "domaine", filter: ["==", ["get", "kind"], "piste"],
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 2.5, 15, 7], "line-opacity": 0.8 },
      layout: { "line-cap": "round", "line-join": "round" } },
    { id: "pistes", type: "line", source: "domaine", filter: ["==", ["get", "kind"], "piste"],
      paint: {
        "line-color": ["match", ["get", "type"], ...Object.entries(DIFFICULTY).flatMap(([k, v]) => [k, v.color]), "#6b7280"] as never,
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.5, 15, 4.5],
        "line-dasharray": ["match", ["get", "type"], ["freeride", "extreme"], ["literal", [2, 1.5]], ["literal", [1, 0]]] as never,
      },
      layout: { "line-cap": "round", "line-join": "round" } },
    { id: "lifts", type: "line", source: "domaine", filter: ["==", ["get", "kind"], "lift"],
      paint: { "line-color": "#111827", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.2, 15, 3], "line-dasharray": [3, 1] } },
    { id: "restos", type: "circle", source: "domaine", filter: ["==", ["get", "kind"], "resto"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3.5, 15, 8], "circle-color": "#f97316", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } },
    { id: "webcams", type: "circle", source: "domaine", filter: ["==", ["get", "kind"], "webcam"],
      paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4, 15, 8], "circle-color": "#7c3aed", "circle-stroke-color": "#fff", "circle-stroke-width": 2 } },
  ],
  sky: {
    "sky-color": "#7cb7f2", "horizon-color": "#e6f1fb", "fog-color": "#ffffff",
    "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.6, "fog-ground-blend": 0.75,
  },
};

function popupHtml(p: DomaineFeature["properties"]) {
  if (p.kind === "piste") {
    const d = DIFFICULTY[p.type ?? ""];
    return `<b>${esc(p.name ?? "Piste")}</b><br><span style="color:${d?.color ?? "#6b7280"}">●</span> ${esc(d?.label ?? "Difficulté non renseignée")}`
      + (p.extra ? `<br>${esc(p.extra)}` : "")
      + `<br><small>Ouverture du jour : voir le bulletin de la station</small>`;
  }
  if (p.kind === "lift")
    return `<b>${esc(p.name ?? "Remontée")}</b><br>${esc(AERIALWAY[p.type ?? ""] ?? p.type ?? "Remontée mécanique")}`
      + (p.extra ? `<br>${esc(p.extra)}` : "") + (p.hours ? `<br>🕘 ${esc(p.hours)}` : "");
  if (p.kind === "webcam") {
    const u = safeUrl(p.url);
    return `<b>📷 ${esc(p.name ?? "Webcam")}</b>` + (u ? `<br><a href="${esc(u)}" target="_blank" rel="noopener">Voir la webcam</a>` : "");
  }
  const u = safeUrl(p.url);
  const kind = p.type === "alpine_hut" ? "Cabane" : p.type === "cafe" ? "Café" : p.type === "bar" ? "Bar" : p.type === "fast_food" ? "Snack" : "Restaurant";
  return `<b>${esc(p.name)}</b><br>${kind}` + (p.hours ? `<br>🕘 ${esc(p.hours)}` : "")
    + (p.phone ? `<br>📞 <a href="tel:${esc(p.phone.replace(/\s/g, ""))}">${esc(p.phone)}</a>` : "")
    + (u ? `<br><a href="${esc(u)}" target="_blank" rel="noopener">Site web</a>` : "");
}

function bearing(a: number[], b: number[]) {
  const toR = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * toR) * Math.cos(b[1] * toR);
  const x = Math.cos(a[1] * toR) * Math.sin(b[1] * toR) - Math.sin(a[1] * toR) * Math.cos(b[1] * toR) * Math.cos((b[0] - a[0]) * toR);
  return ((Math.atan2(y, x) / toR) + 360) % 360;
}
const lengthOf = (c: number[][]) => c.slice(1).reduce((s, p, i) => s + Math.hypot((p[0] - c[i][0]) * 0.69, p[1] - c[i][1]), 0);

export default function SkiMap({ stations, selected, onSelect, basemap, showSondes, sondes, when, onStats }: {
  stations: SkiStation[];
  selected: SkiStation | null;
  onSelect: (id: string | null) => void;
  basemap: Basemap;
  showSondes: boolean;
  sondes: Sonde[];
  when: Date;
  onStats: (s: DomaineStats | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const libRef = useRef<typeof import("maplibre-gl") | null>(null);
  const stationMarkers = useRef<Marker[]>([]);
  const sondeMarkers = useRef<Marker[]>([]);
  const popup = useRef<Popup | null>(null);
  const features = useRef<DomaineFeature[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const onSelectRef = useRef(onSelect);
  const onStatsRef = useRef(onStats);
  useEffect(() => { onSelectRef.current = onSelect; onStatsRef.current = onStats; });

  // Création de la carte, une seule fois.
  useEffect(() => {
    let cancelled = false;
    let map: MlMap | null = null;
    import("maplibre-gl").then((lib) => {
      if (cancelled || !box.current) return;
      libRef.current = lib;
      // Le worker est copié dans public/ au moment du build (scripts/copy-maplibre-worker.mjs).
      lib.setWorkerUrl(`/maplibre/maplibre-gl-worker.mjs?v=${lib.getVersion()}`);
      try {
        map = new lib.Map({
          container: box.current,
          style: STYLE,
          center: [7.25, 46.25],
          zoom: 8.1,
          pitch: 45,
          maxPitch: 80,
          maxBounds: [[5.0, 45.3], [9.5, 47.6]],
          attributionControl: { compact: true },
        });
      } catch {
        setFailed("Cet appareil n'arrive pas à afficher la carte 3D (WebGL indisponible).");
        return;
      }
      mapRef.current = map;
      map.addControl(new lib.NavigationControl({ visualizePitch: true }), "top-right");
      map.addControl(new lib.GeolocateControl({ trackUserLocation: false }), "top-right");
      map.addControl(new lib.ScaleControl({ unit: "metric" }), "bottom-left");
      // Vue d'ensemble : les noms des stations n'apparaissent qu'en se rapprochant.
      const compact = () => box.current?.classList.toggle("ski-compact", map!.getZoom() < 9.2);
      map.on("zoomend", compact);
      map.on("load", () => {
        map!.setTerrain({ source: "dem", exaggeration: 1.3 });
        compact();
        setReady(true);
      });
      for (const layer of ["pistes", "lifts", "restos", "webcams"]) {
        map.on("click", layer, (e) => {
          const f = e.features?.[0];
          if (!f) return;
          popup.current?.remove();
          popup.current = new lib.Popup({ maxWidth: "260px", closeButton: true })
            .setLngLat(e.lngLat).setHTML(popupHtml(f.properties as DomaineFeature["properties"])).addTo(map!);
        });
        map.on("mouseenter", layer, () => { map!.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", layer, () => { map!.getCanvas().style.cursor = ""; });
      }
    }).catch(() => setFailed("La carte n'a pas pu se charger."));
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  // Fond de carte.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setLayoutProperty("fond-hiver", "visibility", basemap === "hiver" ? "visible" : "none");
    map.setLayoutProperty("fond-photo", "visibility", basemap === "photo" ? "visible" : "none");
  }, [basemap, ready]);

  // Marqueurs des stations.
  useEffect(() => {
    const map = mapRef.current, lib = libRef.current;
    if (!ready || !map || !lib) return;
    stationMarkers.current.forEach((m) => m.remove());
    stationMarkers.current = stations.map((s) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "ski-pin" + (selected?.id === s.id ? " ski-pin--on" : "");
      el.dataset.canton = s.canton;
      el.innerHTML = `<span>🎿</span><b>${esc(s.name)}</b>`;
      el.title = s.name;
      el.addEventListener("click", (ev) => { ev.stopPropagation(); onSelectRef.current(s.id); });
      return new lib.Marker({ element: el, anchor: "bottom" }).setLngLat([s.lon, s.lat]).addTo(map);
    });
  }, [stations, selected, ready]);

  // Sondes MétéoSuisse : température mesurée, et neige quand il y en a.
  useEffect(() => {
    const map = mapRef.current, lib = libRef.current;
    if (!ready || !map || !lib) return;
    sondeMarkers.current.forEach((m) => m.remove());
    sondeMarkers.current = [];
    if (!showSondes) return;
    sondeMarkers.current = sondes.filter((s) => s.temp != null).map((s) => {
      const el = document.createElement("div");
      el.className = "ski-sonde";
      const t = s.temp;
      el.dataset.cold = t != null && t <= 0 ? "1" : "0";
      el.textContent = `${Math.round(t!)}°`;
      const snow = s.snow ?? s.snowManual;
      const html = `<b>📡 ${esc(s.name)}</b>${s.alt != null ? ` · ${s.alt} m` : ""}`
        + (t != null ? `<br>🌡️ ${t.toFixed(1)} °C` : "")
        + (snow != null ? `<br>❄️ ${Math.round(snow)} cm de neige` : "")
        + (s.fresh != null && s.fresh > 0 ? ` (+${Math.round(s.fresh)} cm frais)` : "")
        + (s.wind != null ? `<br>💨 ${Math.round(s.wind)} km/h` : "")
        + (s.sun != null ? `<br>☀️ ${Math.round(s.sun / 6) / 10} h de soleil aujourd'hui` : "")
        + `<br><small>Mesure MétéoSuisse${s.at ? `, ${new Date(s.at).toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" })}` : ""}</small>`;
      return new lib.Marker({ element: el })
        .setLngLat([s.lon, s.lat])
        .setPopup(new lib.Popup({ maxWidth: "240px", offset: 12 }).setHTML(html))
        .addTo(map);
    });
  }, [sondes, showSondes, ready]);

  // Soleil : l'ombrage du relief suit la vraie position du soleil à l'heure choisie.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const c = map.getCenter();
    const sun = sunPosition(when, c.lat, c.lng);
    const night = sun.altitude <= 0;
    map.setPaintProperty("ombres", "hillshade-illumination-direction", sun.azimuth);
    map.setPaintProperty("ombres", "hillshade-illumination-altitude", Math.max(2, Math.min(80, sun.altitude)));
    map.setPaintProperty("ombres", "hillshade-exaggeration", night ? 0.15 : sun.altitude < 15 ? 0.55 : 0.35);
    for (const id of ["fond-hiver", "fond-photo"])
      map.setPaintProperty(id, "raster-brightness-max", night ? 0.45 : sun.altitude < 8 ? 0.8 : 1);
    map.setSky({ ...STYLE.sky, "sky-color": night ? "#0b1a3a" : sun.altitude < 8 ? "#f6b17a" : "#7cb7f2" });
    computeStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [when, ready]);

  function computeStats() {
    const map = mapRef.current;
    if (!map || !selected) return;
    const feats = features.current;
    const pistes = feats.filter((f) => f.properties.kind === "piste");
    const aspects = new Array(8).fill(0);
    const sun = sunPosition(when, selected.lat, selected.lon);
    let total = 0, lit = 0;
    for (const p of pistes) {
      const c = (p.geometry as GeoJSON.LineString).coordinates;
      if (c.length < 2) continue;
      const a = c[0], b = c[c.length - 1];
      const ea = map.queryTerrainElevation([a[0], a[1]]), eb = map.queryTerrainElevation([b[0], b[1]]);
      if (ea == null || eb == null || ea === eb) continue;
      // La piste descend du point haut vers le point bas : c'est l'orientation de la pente.
      const [hi, lo] = ea > eb ? [a, b] : [b, a];
      const asp = bearing(hi, lo);
      const len = lengthOf(c);
      aspects[Math.round(asp / 45) % 8] += len;
      total += len;
      if (sun.altitude > 3 && angleDiff(asp, sun.azimuth) < 80) lit += len;
    }
    onStatsRef.current({
      stationId: selected.id,
      pistes: pistes.length,
      lifts: feats.filter((f) => f.properties.kind === "lift").length,
      aspects: total ? aspects.map((v) => v / total) : aspects,
      sunny: total && sun.altitude > 0 ? lit / total : null,
      restos: feats.filter((f) => f.properties.kind === "resto"),
      webcams: feats.filter((f) => f.properties.kind === "webcam"),
    });
  }

  // Station choisie : vol en 3D, puis pistes, remontées et restaurants depuis OpenStreetMap.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    popup.current?.remove();
    const src = map.getSource("domaine") as GeoJSONSource | undefined;
    features.current = [];
    src?.setData({ type: "FeatureCollection", features: [] });
    if (!selected) {
      onStatsRef.current(null);
      map.flyTo({ center: [7.25, 46.25], zoom: 8.1, pitch: 45, bearing: 0, duration: 1800 });
      return;
    }
    const [w, s, e, n] = bbox(selected);
    map.fitBounds([[w, s], [e, n]], { pitch: 62, bearing: -15, duration: 2200, padding: 20 });
    const ctrl = new AbortController();
    fetch(`/api/ski/domaine?s=${selected.id}`, { signal: ctrl.signal })
      .then((r) => r.json() as Promise<DomaineResponse>)
      .then((j) => {
        features.current = j.features ?? [];
        src?.setData({ type: "FeatureCollection", features: features.current });
        if (j.error) {
          onStatsRef.current({ stationId: selected.id, pistes: 0, lifts: 0, aspects: [], sunny: null, restos: [], webcams: [], error: j.error });
          return;
        }
        computeStats();
        // Le relief finit de se charger après le vol : on relit alors les altitudes des pistes.
        map.once("idle", computeStats);
        map.triggerRepaint();
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        onStatsRef.current({ stationId: selected.id, pistes: 0, lifts: 0, aspects: [], sunny: null, restos: [], webcams: [], error: String(err) });
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, ready]);

  return (
    <div className="relative h-full w-full">
      <div ref={box} className="h-full w-full" />
      {failed && (
        <div className="absolute inset-0 flex items-center justify-center bg-stone-100 p-6 text-center text-sm text-stone-500">{failed}</div>
      )}
      {!ready && !failed && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-stone-500">
          <span className="animate-pulse text-4xl">🏔️</span>
        </div>
      )}
    </div>
  );
}

