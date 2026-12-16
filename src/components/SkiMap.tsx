"use client";
import type * as GeoJSON from "geojson";
import { useEffect, useRef, useState } from "react";
import type * as CesiumNS from "cesium";
import {
  AERIALWAY, DIFFICULTY, STATIONS, angleDiff, distanceKm, snowline, sunPosition,
  type DomaineFeature, type DomaineResponse, type SkiStation, type SnowPoint, type Sonde,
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

const LIFT_EMOJI: Record<string, string> = { cable_car: "🚡", gondola: "🚠", mixed_lift: "🚠", chair_lift: "🪑", funicular: "🚞" };

export type SnowState = { line: number; depth: number; count: number } | null;

/** Neige sur le relief : blanc au-dessus de la limite de la neige mesurée, moins sur les pentes raides (rochers). */
const SNOW_SHADER = `
uniform float snowline;
uniform float cover;
czm_material czm_getMaterial(czm_materialInput materialInput)
{
  czm_material m = czm_getDefaultMaterial(materialInput);
  float h = materialInput.height - 50.0; // hauteur ellipsoïdale -> altitude (géoïde suisse ~ +50 m)
  float a = smoothstep(snowline - 80.0, snowline + 260.0, h);
  float steep = smoothstep(0.72, 1.05, materialInput.slope); // ~41° à 60°
  a *= (1.0 - 0.8 * steep) * cover;
  m.diffuse = vec3(0.96, 0.975, 1.0);
  m.alpha = a;
  return m;
}`;

type Loaded = { features: DomaineFeature[]; entities: CesiumNS.Entity[] };

export type Overlays = { itineraires: boolean; pentes: boolean };

export default function SkiMap({ stations, selected, onSelect, basemap, showSondes, sondes, when, onStats, snowPoints, showSnow, onSnow, overlays }: {
  overlays: Overlays;
  stations: SkiStation[];
  selected: SkiStation | null;
  onSelect: (id: string | null) => void;
  basemap: Basemap;
  showSondes: boolean;
  sondes: Sonde[];
  when: Date;
  onStats: (s: DomaineStats | null) => void;
  snowPoints: SnowPoint[];
  showSnow: boolean;
  onSnow: (s: SnowState) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const cRef = useRef<C | null>(null);
  const viewerRef = useRef<CesiumNS.Viewer | null>(null);
  const layers = useRef<{ photo?: CesiumNS.ImageryLayer; hiver?: CesiumNS.ImageryLayer; itineraires?: CesiumNS.ImageryLayer[]; pentes?: CesiumNS.ImageryLayer }>({});
  const sources = useRef<{ stations?: CesiumNS.CustomDataSource; sondes?: CesiumNS.CustomDataSource; domaine?: CesiumNS.CustomDataSource; soleil?: CesiumNS.CustomDataSource }>({});
  const features = useRef<DomaineFeature[]>([]);
  const slopes = useRef<{ aspect: number; len: number }[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [heading, setHeading] = useState(0);
  const [domaineMsg, setDomaineMsg] = useState<string | null>(null);
  const loaded = useRef(new Map<string, Loaded | "loading">());
  const sunEnt = useRef<CesiumNS.Entity[]>([]);
  const snowMat = useRef<CesiumNS.Material | null>(null);
  const terrainReady = useRef(false);
  const cb = useRef({ onSelect, onStats, selected, when, snowPoints, showSnow, onSnow, sondes });
  useEffect(() => { cb.current = { onSelect, onStats, selected, when, snowPoints, showSnow, onSnow, sondes }; });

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
      scene.globe.dynamicAtmosphereLighting = true;
      // Ombres portées : carte d'ombre large pour que les sommets voisins projettent leur ombre sur les pistes.
      const big = !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
      viewer.shadowMap.size = big ? 4096 : 2048;
      viewer.shadowMap.softShadows = big;
      viewer.shadowMap.darkness = 0.5;
      viewer.shadowMap.maximumDistance = 30000;
      viewer.shadowMap.normalOffset = true;
      scene.screenSpaceCameraController.minimumZoomDistance = 150;
      scene.screenSpaceCameraController.maximumZoomDistance = 400000;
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
      const terrain = new Cs.Terrain(Cs.CesiumTerrainProvider.fromUrl(TERRAIN, { requestVertexNormals: true }));
      terrain.readyEvent.addEventListener(() => { setTimeout(() => { terrainReady.current = true; onViewChange(); }, 0); });
      scene.setTerrain(terrain);
      // Calques swisstopo à la demande : itinéraires de ski de randonnée et de raquettes, pentes de plus de 30°.
      const overlay = (layer: string, alpha = 1) => {
        const l = viewer!.imageryLayers.addImageryProvider(new Cs.UrlTemplateImageryProvider({
          url: WMTS(layer, "png"), minimumLevel: 8, maximumLevel: 17, credit, rectangle: swiss,
        }));
        l.alpha = alpha;
        l.show = false;
        return l;
      };
      layers.current.pentes = overlay("ch.swisstopo.hangneigung-ueber_30", 0.55);
      layers.current.itineraires = [overlay("ch.swisstopo-karto.skitouren"), overlay("ch.swisstopo-karto.schneeschuhrouten")];
      Cs.Cesium3DTileset.fromUrl(BUILDINGS, { maximumScreenSpaceError: 24 })
        .then((t) => { if (viewer && !viewer.isDestroyed()) { scene.primitives.add(t); scene.requestRender(); } })
        .catch(() => { /* les bâtiments sont un plus */ });

      for (const k of ["stations", "sondes", "domaine", "soleil"] as const) {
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
      viewer.camera.percentageChanged = 0.02;
      viewer.camera.changed.addEventListener(() => setHeading(Cs.Math.toDegrees(viewer!.camera.heading)));
      viewer.camera.moveEnd.addEventListener(() => onViewChange());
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

  // Calques : itinéraires hiver et pentes raides.
  useEffect(() => {
    const v = viewerRef.current;
    if (!ready || !v) return;
    layers.current.itineraires?.forEach((l) => { l.show = overlays.itineraires; });
    if (layers.current.pentes) layers.current.pentes.show = overlays.pentes;
    v.scene.requestRender();
  }, [overlays, ready]);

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
    drawSun();
     
  }, [when, ready]);

  /** Point du relief au centre de l'écran (ou null si on regarde le ciel). */
  function target(): CesiumNS.Cartesian3 | null {
    const Cs = cRef.current, v = viewerRef.current;
    if (!Cs || !v) return null;
    const c = v.scene.canvas;
    const ray = v.camera.getPickRay(new Cs.Cartesian2(c.clientWidth / 2, c.clientHeight / 2));
    return (ray && v.scene.globe.pick(ray, v.scene)) ?? null;
  }

  /** Après chaque mouvement : pistes de la station la plus proche, soleil, limite de la neige. */
  function onViewChange() {
    const Cs = cRef.current, v = viewerRef.current;
    if (!Cs || !v) return;
    const t = target();
    if (t) {
      const c = Cs.Cartographic.fromCartesian(t);
      const at = { lat: Cs.Math.toDegrees(c.latitude), lon: Cs.Math.toDegrees(c.longitude) };
      const range = Cs.Cartesian3.distance(v.camera.positionWC, t);
      // En se rapprochant d'un domaine (moins de 40 km), ses pistes et remontées se chargent toutes seules.
      if (range < 40000) {
        const near = STATIONS.map((s) => ({ s, d: distanceKm(s, at) })).filter((x) => x.d < (x.s.radius ?? 5) + 8).sort((a, b) => a.d - b.d);
        for (const { s } of near.slice(0, 2)) void loadDomaine(s);
      }
      updateSnow(at);
    } else {
      updateSnow(null);
    }
    drawSun();
  }

  /** Pistes, remontées (avec leurs noms), restaurants et webcams d'une station, posés sur le relief. */
  async function loadDomaine(s: SkiStation): Promise<Loaded | null> {
    const Cs = cRef.current, v = viewerRef.current, ds = sources.current.domaine;
    if (!Cs || !v || !ds) return null;
    const have = loaded.current.get(s.id);
    if (have === "loading") return null;
    if (have) return have;
    loaded.current.set(s.id, "loading");
    try {
      const res = await fetch(`/api/ski/domaine?s=${s.id}`);
      const j = (await res.json()) as DomaineResponse;
      if (j.error || !res.ok) throw new Error(j.error ?? `Erreur ${res.status}`);
      const feats = j.features ?? [];
      // Sur la carte, seules les remontées (avec leur nom) sont dessinées : pistes, restaurants et webcams
      // restent dans la fiche de la station, pour garder une vue lisible.
      const entities = await drawDomaine(Cs, v, ds, feats.filter((f) => f.properties.kind === "lift"));
      const l = { features: feats, entities };
      loaded.current.set(s.id, l);
      // On garde au plus 5 domaines en mémoire.
      const ids = [...loaded.current.keys()];
      for (const old of ids.slice(0, Math.max(0, ids.length - 5))) {
        const o = loaded.current.get(old);
        if (old === cb.current.selected?.id || !o || o === "loading") continue;
        o.entities.forEach((e) => ds.entities.remove(e));
        loaded.current.delete(old);
      }
      v.scene.requestRender();
      if (cb.current.selected?.id === s.id) setDomaineMsg(null);
      return l;
    } catch (e) {
      loaded.current.delete(s.id);
      if (cb.current.selected?.id === s.id) setDomaineMsg("Pistes indisponibles pour le moment (OpenStreetMap ne répond pas). Réessayez dans un instant.");
      throw e;
    }
  }

  /** Le soleil dans le ciel, au-dessus du point regardé, avec un rayon jusqu'au sol. */
  function drawSun() {
    const Cs = cRef.current, v = viewerRef.current, ds = sources.current.soleil;
    if (!Cs || !v || !ds) return;
    sunEnt.current.forEach((e) => ds.entities.remove(e));
    sunEnt.current = [];
    const t = target();
    if (!t) { v.scene.requestRender(); return; }
    const c = Cs.Cartographic.fromCartesian(t);
    const sun = sunPosition(cb.current.when, Cs.Math.toDegrees(c.latitude), Cs.Math.toDegrees(c.longitude));
    if (sun.altitude <= -1) { v.scene.requestRender(); return; }
    const range = Cs.Cartesian3.distance(v.camera.positionWC, t);
    const d = Math.min(Math.max(range * 0.7, 2500), 60000);
    const az = Cs.Math.toRadians(sun.azimuth), al = Cs.Math.toRadians(Math.max(sun.altitude, 1));
    const enu = Cs.Transforms.eastNorthUpToFixedFrame(t);
    const local = new Cs.Cartesian3(Math.sin(az) * Math.cos(al) * d, Math.cos(az) * Math.cos(al) * d, Math.sin(al) * d);
    const pos = Cs.Matrix4.multiplyByPoint(enu, local, new Cs.Cartesian3());
    const html = `<b>☀️ Soleil</b><br>${Math.round(sun.altitude)}° au-dessus de l'horizon, direction ${Math.round(sun.azimuth)}°`
      + `<br><small>Les ombres des montagnes suivent l'heure choisie sous la carte.</small>`;
    sunEnt.current.push(ds.entities.add({
      position: pos, properties: { kind: "soleil", html },
      label: {
        text: "☀️", font: "44px system-ui, sans-serif", disableDepthTestDistance: Number.POSITIVE_INFINITY,
        verticalOrigin: Cs.VerticalOrigin.CENTER, horizontalOrigin: Cs.HorizontalOrigin.CENTER,
      },
    }));
    sunEnt.current.push(ds.entities.add({
      properties: { kind: "soleil", html },
      polyline: {
        positions: [pos, t], width: 3, arcType: Cs.ArcType.NONE,
        material: new Cs.PolylineGlowMaterialProperty({ color: Cs.Color.fromCssColorString("#fbbf24").withAlpha(0.9), glowPower: 0.25 }),
      },
    }));
    v.scene.requestRender();
  }

  /** Neige sur la montagne : limite de la neige calculée autour du point regardé. */
  function updateSnow(at: { lat: number; lon: number } | null) {
    const Cs = cRef.current, v = viewerRef.current;
    if (!Cs || !v) return;
    const { snowPoints: pts, sondes: so, showSnow: on, onSnow, selected: sel } = cb.current;
    if (!terrainReady.current || !v.scene.globe.terrainProvider) return;
    const all: SnowPoint[] = [
      ...pts,
      ...so.filter((x) => x.alt != null && (x.snow ?? x.snowManual) != null)
        .map((x) => ({ name: x.name, lat: x.lat, lon: x.lon, elev: x.alt as number, hs: (x.snow ?? x.snowManual) as number, src: "MétéoSuisse" as const })),
    ];
    const here = at ?? (sel ? { lat: sel.lat, lon: sel.lon } : { lat: 46.2, lon: 7.3 });
    const sl = snowline(all, here, at ? 45 : 120);
    onSnow(sl);
    if (!on || !sl) { v.scene.globe.material = undefined; snowMat.current = null; v.scene.requestRender(); return; }
    const cover = sl.depth <= 0 ? 0.35 : Math.min(1, 0.45 + sl.depth / 120);
    if (!snowMat.current) {
      snowMat.current = new Cs.Material({ fabric: { type: "NeigeMesuree", uniforms: { snowline: sl.line, cover }, source: SNOW_SHADER } });
      v.scene.globe.material = snowMat.current;
    } else {
      snowMat.current.uniforms.snowline = sl.line;
      snowMat.current.uniforms.cover = cover;
    }
    v.scene.requestRender();
  }

  // Neige : quand les mesures arrivent ou que l'on active / désactive l'affichage.
  useEffect(() => {
    if (!ready) return;
    onViewChange();
  }, [snowPoints, sondes, showSnow, ready]);

  // Station choisie : vol en 3D, puis son domaine (pistes, remontées, restaurants) et ses statistiques.
  useEffect(() => {
    const Cs = cRef.current, v = viewerRef.current;
    if (!ready || !Cs || !v) return;
    setInfo(null);
    setDomaineMsg(null);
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
      offset: new Cs.HeadingPitchRange(Cs.Math.toRadians(-15), Cs.Math.toRadians(-32), r * 1.35), duration: 3,
    });
    let stop = false;
    const wait = async (): Promise<Loaded | null> => {
      for (let i = 0; i < 60 && !stop; i++) {
        const l = loaded.current.get(selected.id);
        if (l && l !== "loading") return l;
        if (!l) return loadDomaine(selected);
        await new Promise((res) => setTimeout(res, 250));
      }
      return null;
    };
    wait().then(async (l) => {
      if (stop || !l) return;
      features.current = l.features;
      emitStats();
      // Orientation des pistes : altitude des deux bouts de chaque piste sur le relief swisstopo.
      const pistes = l.features.filter((f) => f.properties.kind === "piste" && f.geometry.type === "LineString");
      const ends = pistes.flatMap((p) => {
        const c = (p.geometry as GeoJSON.LineString).coordinates;
        return [c[0], c[c.length - 1]].map(([x, y]) => Cs.Cartographic.fromDegrees(x, y));
      });
      if (!ends.length) return;
      const h = await Cs.sampleTerrain(v.terrainProvider, 13, ends).catch(() => null);
      if (!h || stop) return;
      slopes.current = pistes.flatMap((p, i) => {
        const c = (p.geometry as GeoJSON.LineString).coordinates;
        const ea = h[2 * i].height, eb = h[2 * i + 1].height;
        if (ea == null || eb == null || Math.abs(ea - eb) < 5) return [];
        const [hi, lo] = ea > eb ? [c[0], c[c.length - 1]] : [c[c.length - 1], c[0]];
        return [{ aspect: bearing(hi, lo), len: lengthOf(c) }];
      });
      emitStats();
    }).catch((err) => {
      if (stop) return;
      cb.current.onStats({ stationId: selected.id, pistes: 0, lifts: 0, aspects: [], sunny: null, restos: [], webcams: [], error: String(err?.message ?? err) });
    });
    return () => { stop = true; };

  }, [selected, ready]);

  // Commandes de la caméra : zoom, rotation autour du point regardé, inclinaison.
  function orbit(dHeading: number, dPitch: number, zoom = 1) {
    const Cs = cRef.current, v = viewerRef.current;
    if (!Cs || !v) return;
    const t = target();
    if (!t) {
      if (zoom < 1) v.camera.zoomIn(v.camera.positionCartographic.height * 0.4);
      else if (zoom > 1) v.camera.zoomOut(v.camera.positionCartographic.height * 0.6);
      return;
    }
    const range = Cs.Cartesian3.distance(v.camera.positionWC, t);
    const pitch = Cs.Math.clamp(v.camera.pitch + Cs.Math.toRadians(dPitch), Cs.Math.toRadians(-89), Cs.Math.toRadians(-4));
    const hpr = new Cs.HeadingPitchRange(v.camera.heading + Cs.Math.toRadians(dHeading), pitch, Cs.Math.clamp(range * zoom, 300, 380000));
    const sphere = new Cs.BoundingSphere(t, 1);
    v.camera.flyToBoundingSphere(sphere, { offset: hpr, duration: 0.45 });
  }
  function north() {
    const Cs = cRef.current, v = viewerRef.current;
    if (!Cs || !v) return;
    orbit(-Cs.Math.toDegrees(v.camera.heading), 0);
  }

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
      {ready && !failed && (
        <div className="absolute bottom-3 right-2 z-10 flex flex-col items-center gap-1.5">
          <button onClick={north} title="Remettre le nord en haut" aria-label="Nord en haut"
            className="grid h-11 w-11 place-items-center rounded-full bg-white/95 shadow-lg">
            <svg viewBox="-20 -20 40 40" className="h-9 w-9" style={{ transform: `rotate(${-heading}deg)` }} aria-hidden>
              <polygon points="0,-16 5,0 -5,0" fill="#dc2626" /><polygon points="0,16 5,0 -5,0" fill="#94a3b8" />
                          </svg>
          </button>
          <div className="flex overflow-hidden rounded-2xl bg-white/95 text-lg font-bold text-slate-700 shadow-lg">
            <button className="h-10 w-10" onClick={() => orbit(-25, 0)} aria-label="Tourner à gauche" title="Tourner à gauche">⟲</button>
            <button className="h-10 w-10" onClick={() => orbit(25, 0)} aria-label="Tourner à droite" title="Tourner à droite">⟳</button>
          </div>
          <div className="flex flex-col overflow-hidden rounded-2xl bg-white/95 text-lg font-bold text-slate-700 shadow-lg">
            <button className="h-10 w-10" onClick={() => orbit(0, 0, 0.55)} aria-label="Zoomer" title="Zoomer">＋</button>
            <button className="h-10 w-10 border-t border-slate-200" onClick={() => orbit(0, 0, 1.8)} aria-label="Dézoomer" title="Dézoomer">－</button>
          </div>
          <div className="flex flex-col overflow-hidden rounded-2xl bg-white/95 text-xs font-bold text-slate-700 shadow-lg">
            <button className="h-9 w-10" onClick={() => orbit(0, 10)} aria-label="Vue plus à plat" title="Vue plus rasante">⤒</button>
            <button className="h-9 w-10 border-t border-slate-200" onClick={() => orbit(0, -10)} aria-label="Vue plus du dessus" title="Vue plus du dessus">⤓</button>
          </div>
        </div>
      )}
      {domaineMsg && (
        <div className="absolute inset-x-2 top-14 z-10 rounded-xl bg-amber-50/95 p-2 text-center text-xs text-amber-800 shadow sm:left-auto sm:max-w-xs">{domaineMsg}</div>
      )}
      {info && (
        <div className="absolute bottom-2 left-2 right-16 z-20 rounded-2xl bg-white/95 p-3 pr-9 text-sm text-slate-800 shadow-lg sm:right-auto sm:max-w-xs">
          <div className="[&_a]:text-violet-700 [&_a]:underline" dangerouslySetInnerHTML={{ __html: info }} />
          <button onClick={() => setInfo(null)} className="absolute right-2 top-2 rounded-full px-2 text-lg leading-none text-slate-400" aria-label="Fermer">×</button>
        </div>
      )}
    </div>
  );
}

/**
 * Pistes et remontées posées sur le relief swisstopo (altitudes lues sur le terrain, légèrement relevées pour
 * rester visibles), avec leur nom ; restaurants et webcams. Retourne les entités créées.
 */
async function drawDomaine(Cs: C, v: CesiumNS.Viewer, ds: CesiumNS.CustomDataSource, feats: DomaineFeature[]) {
  const out: CesiumNS.Entity[] = [];
  const add = (e: CesiumNS.Entity.ConstructorOptions) => { const x = ds.entities.add(e); out.push(x); return x; };
  // Altitude du terrain pour tous les sommets des lignes et les points (niveau 13 : tuiles d'environ 1,7 km).
  const cartos: CesiumNS.Cartographic[] = [];
  const index: number[] = [];
  for (const f of feats) {
    index.push(cartos.length);
    const pts = f.geometry.type === "LineString" ? f.geometry.coordinates : [f.geometry.coordinates];
    for (const [x, y] of pts) cartos.push(Cs.Cartographic.fromDegrees(x, y));
  }
  let heights: (number | undefined)[] | null = null;
  try {
    const sampled = await Cs.sampleTerrain(v.terrainProvider, 13, cartos);
    heights = sampled.map((c) => c.height);
  } catch {
    heights = null; // repli : lignes collées au sol par Cesium
  }
  const pos = (fi: number, k: number, x: number, y: number, lift = 0) => {
    const h = heights?.[index[fi] + k];
    return Cs.Cartesian3.fromDegrees(x, y, h != null && Number.isFinite(h) ? h + lift : 0);
  };
  const clamp = !heights;

  const label = (text: string, color: string, far: number, size = 12) => ({
    text, font: `bold ${size}px Nunito, system-ui, sans-serif`, fillColor: Cs.Color.WHITE,
    showBackground: true, backgroundColor: Cs.Color.fromCssColorString(color), backgroundPadding: new Cs.Cartesian2(6, 3),
    heightReference: clamp ? Cs.HeightReference.CLAMP_TO_GROUND : Cs.HeightReference.NONE, verticalOrigin: Cs.VerticalOrigin.BOTTOM,
    pixelOffset: new Cs.Cartesian2(0, -6), disableDepthTestDistance: Number.POSITIVE_INFINITY,
    distanceDisplayCondition: new Cs.DistanceDisplayCondition(0, far),
    scaleByDistance: new Cs.NearFarScalar(2000, 1.05, far, 0.75),
  });

  feats.forEach((f, fi) => {
    const p = f.properties;
    const html = infoHtml(p);
    if (f.geometry.type === "LineString") {
      const c = f.geometry.coordinates;
      if (c.length < 2) return;
      const lift = p.kind === "lift" ? 14 : 6;
      const positions = c.map(([x, y], k) => pos(fi, k, x, y, lift));
      const mi = Math.floor(c.length / 2);
      const mid = pos(fi, mi, c[mi][0], c[mi][1], lift + 20);
      if (p.kind === "piste") {
        const css = DIFFICULTY[p.type ?? ""]?.color ?? "#6b7280";
        const color = Cs.Color.fromCssColorString(css);
        const material = p.type === "freeride" || p.type === "extreme"
          ? new Cs.PolylineDashMaterialProperty({ color, dashLength: 14 })
          : new Cs.PolylineOutlineMaterialProperty({ color, outlineColor: Cs.Color.WHITE.withAlpha(0.85), outlineWidth: 1.5 });
        add({
          properties: { kind: "piste", html },
          polyline: {
            positions, clampToGround: clamp, width: 5, material, arcType: clamp ? Cs.ArcType.GEODESIC : Cs.ArcType.NONE,
            // Derrière une bosse du relief, la piste reste visible en transparence.
            depthFailMaterial: clamp ? undefined : new Cs.ColorMaterialProperty(color.withAlpha(0.45)),
          },
        });
        if (p.name) add({ position: mid, properties: { kind: "piste", html }, label: label(p.name, `${css}cc`, 9000, 11) });
      } else if (p.kind === "lift") {
        const dark = Cs.Color.fromCssColorString("#111827");
        add({
          properties: { kind: "lift", html },
          polyline: {
            positions, clampToGround: clamp, width: 3.5, arcType: clamp ? Cs.ArcType.GEODESIC : Cs.ArcType.NONE,
            material: new Cs.PolylineDashMaterialProperty({ color: dark, gapColor: Cs.Color.WHITE.withAlpha(0.9), dashLength: 12 }),
            depthFailMaterial: clamp ? undefined : new Cs.ColorMaterialProperty(dark.withAlpha(0.4)),
          },
        });
        add({
          position: mid, properties: { kind: "lift", html },
          label: label(`${LIFT_EMOJI[p.type ?? ""] ?? "⛷️"} ${p.name ?? AERIALWAY[p.type ?? ""] ?? "Remontée"}`, "#111827e0", 22000, 13),
        });
      }
    } else {
      const [x, y] = f.geometry.coordinates;
      const resto = p.kind === "resto";
      add({
        position: pos(fi, 0, x, y, 3), properties: { kind: p.kind, html },
        point: {
          pixelSize: 9, color: Cs.Color.fromCssColorString(resto ? "#f97316" : "#7c3aed"), outlineColor: Cs.Color.WHITE, outlineWidth: 2,
          heightReference: clamp ? Cs.HeightReference.CLAMP_TO_GROUND : Cs.HeightReference.NONE, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          distanceDisplayCondition: new Cs.DistanceDisplayCondition(0, 12000),
        },
        label: label(resto ? (p.name ?? "") : `📷 ${p.name ?? "Webcam"}`, resto ? "#c2410cd9" : "#6d28d9d9", 5000, 11),
      });
    }
  });
  return out;
}
