"use client";
import type * as GeoJSON from "geojson";
import { useEffect, useRef, useState } from "react";
import type * as CesiumNS from "cesium";
import {
  AERIALWAY, DIFFICULTY, angleDiff, sunPosition,
  type DomaineFeature, type DomaineResponse, type SkiStation, type Sonde,
} from "@/lib/ski";

/**
 * Globe 3D photo-réaliste (CesiumJS) avec les données officielles de swisstopo :
 * relief swissALTI3D (le même que map.geo.admin.ch en 3D), images aériennes SWISSIMAGE,
 * bâtiments 3D, et l'éclairage réel du soleil avec les ombres portées des montagnes.
 * CesiumJS est copié dans public/cesium au build (scripts/copy-cesium.mjs) et chargé à la demande.
 */

type C = typeof CesiumNS;
export type Basemap = "photo" | "hiver";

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

declare global {
  interface Window { Cesium?: C; CESIUM_BASE_URL?: string }
}

let loading: Promise<C> | null = null;
function loadCesium(): Promise<C> {
  if (window.Cesium) return Promise.resolve(window.Cesium);
  loading ??= new Promise<C>((resolve, reject) => {
    window.CESIUM_BASE_URL = "/cesium/";
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/cesium/Widgets/widgets.css";
    document.head.appendChild(css);
    const s = document.createElement("script");
    s.src = "/cesium/Cesium.js";
    s.async = true;
    s.onload = () => (window.Cesium ? resolve(window.Cesium) : reject(new Error("Cesium absent")));
    s.onerror = () => { loading = null; reject(new Error("Cesium n'a pas pu se charger")); };
    document.head.appendChild(s);
  });
  return loading;
}

const WMTS = (layer: string, ext: string) =>
  `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${ext}`;
const TERRAIN = "https://3d.geo.admin.ch/ch.swisstopo.terrain.3d/v1";
const BUILDINGS = "https://3d.geo.admin.ch/ch.swisstopo.swissbuildings3d.3d/v1/tileset.json";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeUrl = (u?: string) => (u && /^https?:\/\//.test(u) ? u : undefined);

function infoHtml(p: DomaineFeature["properties"]) {
  if (p.kind === "piste") {
    const d = DIFFICULTY[p.type ?? ""];
    return `<b>${esc(p.name ?? "Piste")}</b><br><span style="color:${d?.color ?? "#6b7280"}">●</span> ${esc(d?.label ?? "Difficulté non renseignée")}`
      + (p.extra ? ` · ${esc(p.extra)}` : "")
      + `<br><small>Ouverture du jour : voir le bulletin de la station</small>`;
  }
  if (p.kind === "lift")
    return `<b>🚡 ${esc(p.name ?? "Remontée")}</b><br>${esc(AERIALWAY[p.type ?? ""] ?? p.type ?? "Remontée mécanique")}`
      + (p.extra ? ` · ${esc(p.extra)}` : "") + (p.hours ? `<br>🕘 ${esc(p.hours)}` : "");
  if (p.kind === "webcam") {
    const u = safeUrl(p.url);
    return `<b>📷 ${esc(p.name ?? "Webcam")}</b>` + (u ? `<br><a href="${esc(u)}" target="_blank" rel="noopener">Voir la webcam</a>` : "");
  }
  const u = safeUrl(p.url);
  const kind = p.type === "alpine_hut" || p.type === "wilderness_hut" ? "Cabane" : p.type === "cafe" ? "Café" : p.type === "bar" ? "Bar" : p.type === "fast_food" ? "Snack" : "Restaurant";
  return `<b>🍽️ ${esc(p.name)}</b><br>${kind}` + (p.hours ? `<br>🕘 ${esc(p.hours)}` : "")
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
const midpoint = (c: number[][]) => c[Math.floor(c.length / 2)];

const LIFT_EMOJI: Record<string, string> = { cable_car: "🚡", gondola: "🚠", mixed_lift: "🚠", chair_lift: "🪑", funicular: "🚞" };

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
  const cRef = useRef<C | null>(null);
  const viewerRef = useRef<CesiumNS.Viewer | null>(null);
  const layers = useRef<{ photo?: CesiumNS.ImageryLayer; hiver?: CesiumNS.ImageryLayer }>({});
  const sources = useRef<{ stations?: CesiumNS.CustomDataSource; sondes?: CesiumNS.CustomDataSource; domaine?: CesiumNS.CustomDataSource }>({});
  const features = useRef<DomaineFeature[]>([]);
  const slopes = useRef<{ aspect: number; len: number }[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const cb = useRef({ onSelect, onStats, selected, when });
  useEffect(() => { cb.current = { onSelect, onStats, selected, when }; });

  // Création du globe, une seule fois.
  useEffect(() => {
    let cancelled = false;
    let viewer: CesiumNS.Viewer | null = null;
    loadCesium().then(async (Cs) => {
      if (cancelled || !box.current) return;
      cRef.current = Cs;
      try {
        viewer = new Cs.Viewer(box.current, {
          baseLayer: false, animation: false, timeline: false, baseLayerPicker: false, geocoder: false,
          homeButton: false, sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false,
          infoBox: false, selectionIndicator: false, shadows: true, terrainShadows: Cs.ShadowMode.ENABLED,
          requestRenderMode: true, maximumRenderTimeChange: Infinity,
        });
      } catch {
        setFailed("Cet appareil n'arrive pas à afficher le globe 3D (WebGL indisponible).");
        return;
      }
      viewerRef.current = viewer;
      const scene = viewer.scene;
      scene.globe.enableLighting = true;
      scene.globe.depthTestAgainstTerrain = true;
      scene.globe.maximumScreenSpaceError = 1.5;
      scene.globe.baseColor = Cs.Color.fromCssColorString("#d9dde3");
      scene.fog.density = 0.00012;
      viewer.shadowMap.size = 2048;
      viewer.shadowMap.softShadows = false;
      viewer.shadowMap.darkness = 0.45;
      viewer.clock.shouldAnimate = false;
      viewer.clock.currentTime = Cs.JulianDate.fromDate(cb.current.when);

      // Relief swisstopo (swissALTI3D), images aériennes, carte d'hiver, bâtiments 3D.
      const credit = new Cs.Credit('<a href="https://www.swisstopo.admin.ch" target="_blank">© swisstopo</a>', true);
      const swiss = Cs.Rectangle.fromDegrees(5.7, 45.6, 10.7, 47.95);
      viewer.imageryLayers.addImageryProvider(new Cs.UrlTemplateImageryProvider({
        url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", maximumLevel: 12,
        credit: new Cs.Credit('<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a>'),
      }));
      layers.current.photo = viewer.imageryLayers.addImageryProvider(new Cs.UrlTemplateImageryProvider({
        url: WMTS("ch.swisstopo.swissimage", "jpeg"), maximumLevel: 19, credit, rectangle: swiss,
      }));
      layers.current.hiver = viewer.imageryLayers.addImageryProvider(new Cs.UrlTemplateImageryProvider({
        url: WMTS("ch.swisstopo.pixelkarte-farbe-winter", "jpeg"), maximumLevel: 18, credit, rectangle: swiss,
      }));
      layers.current.hiver.show = false;
      viewer.imageryLayers.addImageryProvider(new Cs.UrlTemplateImageryProvider({
        url: WMTS("ch.swisstopo.bahnen-winter", "png"), minimumLevel: 10, maximumLevel: 18, credit, rectangle: swiss,
      }));
      scene.setTerrain(new Cs.Terrain(Cs.CesiumTerrainProvider.fromUrl(TERRAIN, { requestVertexNormals: true })));
      Cs.Cesium3DTileset.fromUrl(BUILDINGS, { maximumScreenSpaceError: 24 })
        .then((t) => { if (viewer && !viewer.isDestroyed()) { scene.primitives.add(t); scene.requestRender(); } })
        .catch(() => { /* les bâtiments sont un plus */ });

      for (const k of ["stations", "sondes", "domaine"] as const) {
        const ds = new Cs.CustomDataSource(k);
        sources.current[k] = ds;
        await viewer.dataSources.add(ds);
      }

      // Toucher un élément : une station ouvre sa fiche, le reste affiche ses infos.
      const handler = new Cs.ScreenSpaceEventHandler(scene.canvas);
      handler.setInputAction((e: { position: CesiumNS.Cartesian2 }) => {
        const picked = scene.pick(e.position);
        const ent = picked?.id as CesiumNS.Entity | undefined;
        const props = ent?.properties;
        if (!props) { setInfo(null); return; }
        const kind = props.kind?.getValue();
        if (kind === "station") { setInfo(null); cb.current.onSelect(props.stationId.getValue()); return; }
        setInfo(props.html?.getValue() ?? null);
      }, Cs.ScreenSpaceEventType.LEFT_CLICK);

      viewer.camera.setView({
        destination: Cs.Cartesian3.fromDegrees(7.25, 45.35, 95000),
        orientation: { heading: 0, pitch: Cs.Math.toRadians(-38), roll: 0 },
      });
      setReady(true);
    }).catch((e) => setFailed(`Le globe 3D n'a pas pu se charger (${e.message}).`));
    return () => {
      cancelled = true;
      if (viewer && !viewer.isDestroyed()) viewer.destroy();
      viewerRef.current = null;
    };
  }, []);

  // Fond : photo aérienne ou carte nationale d'hiver.
  useEffect(() => {
    const v = viewerRef.current;
    if (!ready || !v || !layers.current.photo || !layers.current.hiver) return;
    layers.current.photo.show = basemap === "photo";
    layers.current.hiver.show = basemap === "hiver";
    v.scene.requestRender();
  }, [basemap, ready]);

  // Stations.
  useEffect(() => {
    const Cs = cRef.current, ds = sources.current.stations, v = viewerRef.current;
    if (!ready || !Cs || !ds || !v) return;
    ds.entities.removeAll();
    for (const s of stations) {
      const on = selected?.id === s.id;
      ds.entities.add({
        position: Cs.Cartesian3.fromDegrees(s.lon, s.lat),
        properties: { kind: "station", stationId: s.id },
        point: {
          pixelSize: on ? 12 : 9, color: Cs.Color.WHITE, outlineColor: Cs.Color.fromCssColorString(s.canton === "VD" ? "#2563eb" : "#dc2626"),
          outlineWidth: 3, heightReference: Cs.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `🎿 ${s.name}`, font: "bold 14px Nunito, system-ui, sans-serif", fillColor: Cs.Color.WHITE,
          showBackground: true, backgroundColor: Cs.Color.fromCssColorString(on ? "#1e293b" : s.canton === "VD" ? "#2563ebdd" : "#dc2626dd"),
          backgroundPadding: new Cs.Cartesian2(8, 5), verticalOrigin: Cs.VerticalOrigin.BOTTOM, pixelOffset: new Cs.Cartesian2(0, -10),
          heightReference: Cs.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          scaleByDistance: new Cs.NearFarScalar(15000, 1, 200000, 0.55),
          // En vue d'ensemble, seuls les points ; les noms apparaissent en se rapprochant (sauf la station choisie).
          distanceDisplayCondition: on ? undefined : new Cs.DistanceDisplayCondition(0, 260000),
        },
      });
    }
    v.scene.requestRender();
  }, [stations, selected, ready]);

  // Sondes MétéoSuisse : température mesurée en direct.
  useEffect(() => {
    const Cs = cRef.current, ds = sources.current.sondes, v = viewerRef.current;
    if (!ready || !Cs || !ds || !v) return;
    ds.entities.removeAll();
    if (showSondes) for (const s of sondes) {
      if (s.temp == null) continue;
      const snow = s.snow ?? s.snowManual;
      const html = `<b>📡 ${esc(s.name)}</b>${s.alt != null ? ` · ${s.alt} m` : ""}`
        + `<br>🌡️ ${s.temp.toFixed(1)} °C`
        + (snow != null ? `<br>❄️ ${Math.round(snow)} cm de neige` : "")
        + (s.fresh != null && s.fresh > 0 ? ` (+${Math.round(s.fresh)} cm frais)` : "")
        + (s.wind != null ? `<br>💨 ${Math.round(s.wind)} km/h` : "")
        + (s.sun != null ? `<br>☀️ ${Math.round(s.sun / 6) / 10} h de soleil aujourd'hui` : "")
        + `<br><small>Mesure MétéoSuisse${s.at ? `, ${new Date(s.at).toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" })}` : ""}</small>`;
      ds.entities.add({
        position: Cs.Cartesian3.fromDegrees(s.lon, s.lat),
        properties: { kind: "sonde", html },
        label: {
          text: `${Math.round(s.temp)}°`, font: "800 12px Nunito, system-ui, sans-serif",
          fillColor: Cs.Color.fromCssColorString(s.temp <= 0 ? "#0369a1" : "#b45309"),
          showBackground: true, backgroundColor: Cs.Color.fromCssColorString("#ffffffe6"), backgroundPadding: new Cs.Cartesian2(5, 3),
          heightReference: Cs.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cs.DistanceDisplayCondition(0, 220000),
        },
      });
    }
    v.scene.requestRender();
  }, [sondes, showSondes, ready]);

  function emitStats() {
    const { selected: s, when: w, onStats: out } = cb.current;
    if (!s) return;
    const sun = sunPosition(w, s.lat, s.lon);
    const aspects = new Array(8).fill(0);
    let total = 0, lit = 0;
    for (const { aspect, len } of slopes.current) {
      aspects[Math.round(aspect / 45) % 8] += len;
      total += len;
      if (sun.altitude > 3 && angleDiff(aspect, sun.azimuth) < 80) lit += len;
    }
    const f = features.current;
    out({
      stationId: s.id,
      pistes: f.filter((x) => x.properties.kind === "piste").length,
      lifts: f.filter((x) => x.properties.kind === "lift").length,
      aspects: total ? aspects.map((v) => v / total) : aspects,
      sunny: total && sun.altitude > 0 ? lit / total : null,
      restos: f.filter((x) => x.properties.kind === "resto"),
      webcams: f.filter((x) => x.properties.kind === "webcam"),
    });
  }

  // Soleil : position réelle à l'heure choisie, avec les ombres des montagnes.
  useEffect(() => {
    const Cs = cRef.current, v = viewerRef.current;
    if (!ready || !Cs || !v) return;
    v.clock.currentTime = Cs.JulianDate.fromDate(when);
    v.scene.requestRender();
    emitStats();
     
  }, [when, ready]);

  // Station choisie : vol en 3D, puis pistes, remontées (avec leurs noms) et restaurants d'OpenStreetMap.
  useEffect(() => {
    const Cs = cRef.current, v = viewerRef.current, ds = sources.current.domaine;
    if (!ready || !Cs || !v || !ds) return;
    setInfo(null);
    ds.entities.removeAll();
    features.current = [];
    slopes.current = [];
    if (!selected) {
      cb.current.onStats(null);
      v.camera.flyTo({
        destination: Cs.Cartesian3.fromDegrees(7.25, 45.35, 95000),
        orientation: { heading: 0, pitch: Cs.Math.toRadians(-38), roll: 0 }, duration: 2,
      });
      return;
    }
    const r = (selected.radius ?? 5) * 1000;
    const center = Cs.Cartesian3.fromDegrees(selected.lon, selected.lat, (selected.alt[0] + selected.alt[1]) / 2);
    v.camera.flyToBoundingSphere(new Cs.BoundingSphere(center, r * 0.6), {
      offset: new Cs.HeadingPitchRange(Cs.Math.toRadians(-15), Cs.Math.toRadians(-30), r * 1.25), duration: 3,
    });
    const ctrl = new AbortController();
    fetch(`/api/ski/domaine?s=${selected.id}`, { signal: ctrl.signal })
      .then((res) => res.json() as Promise<DomaineResponse>)
      .then(async (j) => {
        if (j.error) {
          cb.current.onStats({ stationId: selected.id, pistes: 0, lifts: 0, aspects: [], sunny: null, restos: [], webcams: [], error: j.error });
          return;
        }
        features.current = j.features ?? [];
        drawDomaine(Cs, ds, features.current);
        v.scene.requestRender();
        emitStats();
        // Orientation des pistes : altitude des deux bouts de chaque piste sur le relief swisstopo.
        const pistes = features.current.filter((f) => f.properties.kind === "piste" && f.geometry.type === "LineString");
        const ends = pistes.flatMap((p) => {
          const c = (p.geometry as GeoJSON.LineString).coordinates;
          return [c[0], c[c.length - 1]].map(([x, y]) => Cs.Cartographic.fromDegrees(x, y));
        });
        if (!ends.length) return;
        const h = await Cs.sampleTerrainMostDetailed(v.terrainProvider, ends).catch(() => null);
        if (!h || ctrl.signal.aborted) return;
        slopes.current = pistes.flatMap((p, i) => {
          const c = (p.geometry as GeoJSON.LineString).coordinates;
          const ea = h[2 * i].height, eb = h[2 * i + 1].height;
          if (ea == null || eb == null || Math.abs(ea - eb) < 5) return [];
          const [hi, lo] = ea > eb ? [c[0], c[c.length - 1]] : [c[c.length - 1], c[0]];
          return [{ aspect: bearing(hi, lo), len: lengthOf(c) }];
        });
        emitStats();
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        cb.current.onStats({ stationId: selected.id, pistes: 0, lifts: 0, aspects: [], sunny: null, restos: [], webcams: [], error: String(err) });
      });
    return () => ctrl.abort();
     
  }, [selected, ready]);

  return (
    <div className="relative h-full w-full">
      <div ref={box} className="ski-globe h-full w-full" />
      {failed && <div className="absolute inset-0 flex items-center justify-center bg-stone-100 p-6 text-center text-sm text-stone-500">{failed}</div>}
      {!ready && !failed && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-sky-100 text-stone-500">
          <span className="animate-pulse text-4xl">🏔️</span>
          <span className="text-sm">Chargement du relief swisstopo…</span>
        </div>
      )}
      {info && (
        <div className="absolute inset-x-2 bottom-2 z-10 rounded-2xl bg-white/95 p-3 pr-9 text-sm text-slate-800 shadow-lg sm:left-auto sm:max-w-xs">
          <div className="[&_a]:text-violet-700 [&_a]:underline" dangerouslySetInnerHTML={{ __html: info }} />
          <button onClick={() => setInfo(null)} className="absolute right-2 top-2 rounded-full px-2 text-lg leading-none text-slate-400" aria-label="Fermer">×</button>
        </div>
      )}
    </div>
  );
}

/** Pistes collées au relief, remontées avec leur nom, restaurants et webcams. */
function drawDomaine(Cs: C, ds: CesiumNS.CustomDataSource, feats: DomaineFeature[]) {
  const label = (text: string, color: string, far: number, size = 12) => ({
    text, font: `bold ${size}px Nunito, system-ui, sans-serif`, fillColor: Cs.Color.WHITE,
    showBackground: true, backgroundColor: Cs.Color.fromCssColorString(color), backgroundPadding: new Cs.Cartesian2(6, 3),
    heightReference: Cs.HeightReference.CLAMP_TO_GROUND, verticalOrigin: Cs.VerticalOrigin.BOTTOM,
    pixelOffset: new Cs.Cartesian2(0, -6), disableDepthTestDistance: Number.POSITIVE_INFINITY,
    distanceDisplayCondition: new Cs.DistanceDisplayCondition(0, far),
  });
  for (const f of feats) {
    const p = f.properties;
    const html = infoHtml(p);
    if (f.geometry.type === "LineString") {
      const c = f.geometry.coordinates;
      if (c.length < 2) continue;
      const positions = Cs.Cartesian3.fromDegreesArray(c.flat());
      const mid = midpoint(c);
      if (p.kind === "piste") {
        const css = DIFFICULTY[p.type ?? ""]?.color ?? "#6b7280";
        const color = Cs.Color.fromCssColorString(css);
        ds.entities.add({
          properties: { kind: "piste", html },
          polyline: {
            positions, clampToGround: true, width: 5,
            material: p.type === "freeride" || p.type === "extreme"
              ? new Cs.PolylineDashMaterialProperty({ color, dashLength: 14 })
              : new Cs.PolylineOutlineMaterialProperty({ color, outlineColor: Cs.Color.WHITE.withAlpha(0.8), outlineWidth: 1.5 }),
          },
        });
        if (p.name) ds.entities.add({
          position: Cs.Cartesian3.fromDegrees(mid[0], mid[1]),
          properties: { kind: "piste", html },
          label: label(p.name, `${css}cc`, 7000, 11),
        });
      } else if (p.kind === "lift") {
        ds.entities.add({
          properties: { kind: "lift", html },
          polyline: { positions, clampToGround: true, width: 3, material: new Cs.PolylineDashMaterialProperty({ color: Cs.Color.fromCssColorString("#111827"), dashLength: 10 }) },
        });
        ds.entities.add({
          position: Cs.Cartesian3.fromDegrees(mid[0], mid[1]),
          properties: { kind: "lift", html },
          label: label(`${LIFT_EMOJI[p.type ?? ""] ?? "⛷️"} ${p.name ?? AERIALWAY[p.type ?? ""] ?? "Remontée"}`, "#111827d9", 16000),
        });
      }
    } else {
      const [x, y] = f.geometry.coordinates;
      const resto = p.kind === "resto";
      ds.entities.add({
        position: Cs.Cartesian3.fromDegrees(x, y),
        properties: { kind: p.kind, html },
        point: {
          pixelSize: 9, color: Cs.Color.fromCssColorString(resto ? "#f97316" : "#7c3aed"), outlineColor: Cs.Color.WHITE, outlineWidth: 2,
          heightReference: Cs.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cs.DistanceDisplayCondition(0, 12000),
        },
        label: label(resto ? (p.name ?? "") : `📷 ${p.name ?? "Webcam"}`, resto ? "#c2410cd9" : "#6d28d9d9", 5000, 11),
      });
    }
  }
}
