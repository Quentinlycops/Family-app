"use client";
import { useEffect, useMemo, useState } from "react";
import PageHeader from "@/components/PageHeader";
import SkiMap, { type Basemap, type DomaineStats, type Overlays, type SnowState } from "@/components/SkiMap";
import {
  DANGER, DIFFICULTY, SLF_REGION, STATIONS, compass, distanceKm, estimateCrowd, sscUrl, stationById, sunPosition,
  type AvalancheInfo, type Canton, type SkiStation, type SnowPoint, type Sonde,
} from "@/lib/ski";

// ---------------------------------------------------------------------------
// Prévisions en altitude (Open-Meteo), au bas et au haut du domaine.

type Alt = {
  elevation: number;
  current?: { temperature_2m: number; weather_code: number; wind_speed_10m: number };
  hourly?: { time: string[]; snow_depth: (number | null)[]; freezing_level_height: (number | null)[] };
  daily?: {
    time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[];
    snowfall_sum: number[]; sunshine_duration: number[]; sunrise: string[]; sunset: string[];
  };
};

const WMO: Record<number, [string, string]> = {
  0: ["☀️", "Grand beau"], 1: ["🌤️", "Plutôt ensoleillé"], 2: ["⛅", "Partiellement nuageux"], 3: ["☁️", "Couvert"],
  45: ["🌫️", "Brouillard"], 48: ["🌫️", "Brouillard givrant"],
  51: ["🌦️", "Bruine"], 53: ["🌦️", "Bruine"], 55: ["🌦️", "Bruine"], 56: ["🌧️", "Bruine verglaçante"], 57: ["🌧️", "Bruine verglaçante"],
  61: ["🌧️", "Pluie faible"], 63: ["🌧️", "Pluie"], 65: ["🌧️", "Forte pluie"], 66: ["🌧️", "Pluie verglaçante"], 67: ["🌧️", "Pluie verglaçante"],
  71: ["🌨️", "Neige faible"], 73: ["🌨️", "Neige"], 75: ["❄️", "Forte neige"], 77: ["🌨️", "Grains de neige"],
  80: ["🌦️", "Averses"], 81: ["🌦️", "Averses"], 82: ["⛈️", "Fortes averses"], 85: ["🌨️", "Averses de neige"], 86: ["❄️", "Fortes averses de neige"],
  95: ["⛈️", "Orage"], 96: ["⛈️", "Orage et grêle"], 99: ["⛈️", "Orage et grêle"],
};
const wmo = (c?: number) => (c != null && WMO[c]) || ["🌡️", "—"];

function useAltitudeForecast(s: SkiStation | null) {
  const [state, setState] = useState<{ id?: string; data?: Alt[]; error?: string }>({});
  useEffect(() => {
    if (!s) return;
    const ctrl = new AbortController();
    const q = new URLSearchParams({
      latitude: `${s.lat},${s.lat}`, longitude: `${s.lon},${s.lon}`, elevation: `${s.alt[0]},${s.alt[1]}`,
      current: "temperature_2m,weather_code,wind_speed_10m",
      hourly: "snow_depth,freezing_level_height",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,sunshine_duration,sunrise,sunset",
      forecast_days: "3", timezone: "Europe/Zurich",
    });
    // Modèle officiel de MétéoSuisse (ICON-CH, maille 1 à 2 km), sinon le meilleur modèle choisi par Open-Meteo.
    const get = (models?: string) => {
      const qq = new URLSearchParams(q);
      if (models) qq.set("models", models);
      return fetch(`https://api.open-meteo.com/v1/forecast?${qq}`, { signal: ctrl.signal }).then((r) => r.json()).then((j) => {
        if (j?.error) throw new Error(j.reason ?? "Prévisions indisponibles.");
        const arr: Alt[] = Array.isArray(j) ? j : [j];
        if (models && !arr.every((a) => a.daily?.weather_code?.some((c) => c != null))) throw new Error("modèle incomplet");
        return arr;
      });
    };
    get("meteoswiss_icon_seamless")
      .catch((e) => { if (ctrl.signal.aborted) throw e; return get(); })
      .then((data) => setState({ id: s.id, data }))
      .catch((e) => !ctrl.signal.aborted && setState({ id: s.id, error: String(e.message ?? e) }));
    return () => ctrl.abort();
  }, [s]);
  return s && state.id === s.id ? state : { data: undefined, error: undefined };
}

type Activite = { id: string; kind: "attraction" | "tour"; name: string; abstract?: string; image?: string; url?: string; tags?: string[] };

function useActivites(s: SkiStation | null) {
  const [state, setState] = useState<{ id?: string; items?: Activite[]; error?: string }>({});
  useEffect(() => {
    if (!s) return;
    const ctrl = new AbortController();
    fetch(`/api/ski/activites?s=${s.id}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then((j) => setState({ id: s.id, items: j.items ?? [], error: j.items?.length ? undefined : j.error ?? (j.errors ? "indisponible" : undefined) }))
      .catch((e) => !ctrl.signal.aborted && setState({ id: s.id, items: [], error: String(e.message ?? e) }));
    return () => ctrl.abort();
  }, [s]);
  return s && state.id === s.id ? state : { items: undefined, error: undefined };
}

const hourIndex = (a?: Alt) => {
  if (!a?.hourly) return -1;
  const now = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
    .format(new Date()).replace(" ", "T").slice(0, 13);
  return a.hourly.time.findIndex((t) => t.startsWith(now));
};
const hm = (iso?: string) => (iso ? iso.slice(11, 16).replace(":", "h") : "—");

// ---------------------------------------------------------------------------

function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-extrabold">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Rose({ aspects }: { aspects: number[] }) {
  // Petite rose des vents : longueur de piste par orientation.
  const max = Math.max(...aspects, 0.01);
  return (
    <svg viewBox="-50 -50 100 100" className="h-24 w-24 shrink-0" aria-hidden>
      <circle r="44" fill="none" stroke="currentColor" className="text-stone-200" />
      {aspects.map((v, i) => {
        const a = ((i * 45 - 90) * Math.PI) / 180, r = 8 + (36 * v) / max, w = 0.33;
        const p = (ang: number, rr: number) => `${(Math.cos(ang) * rr).toFixed(1)},${(Math.sin(ang) * rr).toFixed(1)}`;
        return <path key={i} d={`M0,0 L${p(a - w, r)} L${p(a + w, r)} Z`} className="fill-teal-500/70" />;
      })}
      {["N", "E", "S", "O"].map((l, i) => {
        const a = ((i * 90 - 90) * Math.PI) / 180;
        return <text key={l} x={Math.cos(a) * 40} y={Math.sin(a) * 40 + 3} textAnchor="middle" className="fill-stone-500 text-[9px] font-bold">{l}</text>;
      })}
    </svg>
  );
}

function StationPanel({ s, stats, sondes, when, avalanche, snow, snowPoints }: {
  s: SkiStation; stats: DomaineStats | null; sondes: Sonde[]; when: Date; avalanche?: AvalancheInfo; snow: SnowState; snowPoints: SnowPoint[];
}) {
  const slfNear = useMemo(
    () => snowPoints.map((p) => ({ ...p, d: distanceKm(s, p) })).filter((p) => p.d < 15).sort((a, b) => a.d - b.d).slice(0, 3),
    [snowPoints, s],
  );
  const { data, error } = useAltitudeForecast(s);
  const [base, top] = data ?? [];
  const hi = hourIndex(top);
  const hb = hourIndex(base);
  const snowTop = hi >= 0 ? top?.hourly?.snow_depth[hi] : null;
  const snowBase = hb >= 0 ? base?.hourly?.snow_depth[hb] : null;
  const freezing = hi >= 0 ? top?.hourly?.freezing_level_height[hi] : null;
  const fresh = top?.daily?.snowfall_sum?.[0];
  const sunH = top?.daily?.sunshine_duration?.[0];
  const near = useMemo(
    () => sondes.map((x) => ({ ...x, d: distanceKm(s, x) })).filter((x) => x.d < 25).sort((a, b) => a.d - b.d).slice(0, 5),
    [sondes, s],
  );
  // Neige mesurée : la sonde proche la plus haute qui mesure la neige (les sondes de plaine n'en ont pas).
  const measuredSnow = near.filter((x) => (x.snow ?? x.snowManual) != null).sort((a, b) => (b.alt ?? 0) - (a.alt ?? 0))[0];
  const crowd = estimateCrowd(when, { sunny: (top?.daily?.weather_code?.[0] ?? 99) <= 1, freshSnow: fresh, size: s.size });
  const sun = sunPosition(when, s.lat, s.lon);
  const st = stats?.stationId === s.id ? stats : null;
  const mainAspect = st && st.aspects.length ? st.aspects.indexOf(Math.max(...st.aspects)) : -1;
  const ssc = sscUrl(s);
  const cams = st?.webcams ?? [];
  const acts = useActivites(s);

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Section title={`${s.name}`} right={<span className="chip">{s.canton === "VD" ? "Vaud" : "Valais"} · {s.alt[0]}–{s.alt[1]} m</span>}>
        <div className="flex flex-wrap gap-2">
          {s.site && <a className="btn !px-4 !py-2 text-sm" href={s.site} target="_blank" rel="noopener">🌐 Site de la station</a>}
          {s.live && <a className="btn-ghost text-sm ring-1 ring-stone-200" href={s.live} target="_blank" rel="noopener">🟢 Pistes ouvertes (live)</a>}
          {ssc && <a className="btn-ghost text-sm ring-1 ring-stone-200" href={ssc} target="_blank" rel="noopener">📷 Webcams & plan</a>}
        </div>
        <p className="mt-3 text-sm text-stone-500">
          Ouverture et état des pistes du jour : les stations ne publient pas ces informations en données ouvertes,
          les boutons ci-dessus mènent à leurs bulletins officiels. Horaires habituels des remontées : environ 8h30–16h30
          (plus tôt en fin de saison), à vérifier sur le site.
        </p>
        <div className="mt-3 flex items-center gap-3 rounded-2xl bg-stone-100/70 p-3">
          <span className="text-2xl">{["🙂", "😊", "😬", "🥵"][crowd.level]}</span>
          <div className="min-w-0 text-sm">
            <p className="font-bold">Affluence estimée : {crowd.label}</p>
            <p className="text-stone-500">{crowd.reasons.join(", ")}. Estimation de l&apos;app, pas une mesure.</p>
          </div>
        </div>
      </Section>

      <Section title="Météo en altitude" right={<span className="text-xs text-stone-400">MétéoSuisse ICON-CH via Open-Meteo</span>}>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!data && !error && <p className="text-sm text-stone-400">Chargement…</p>}
        {data && (
          <div className="space-y-2">
            {[["En haut", top, s.alt[1]], ["En bas", base, s.alt[0]]].map(([label, a, alt]) => {
              const x = a as Alt | undefined;
              const [emo, txt] = wmo(x?.current?.weather_code);
              return (
                <div key={label as string} className="flex items-center gap-3">
                  <span className="text-3xl">{emo}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{label as string} · {alt as number} m</p>
                    <p className="text-sm text-stone-500">{txt}, vent {Math.round(x?.current?.wind_speed_10m ?? 0)} km/h</p>
                  </div>
                  <span className="text-2xl font-extrabold">{x?.current ? `${Math.round(x.current.temperature_2m)}°` : "—"}</span>
                </div>
              );
            })}
            <div className="grid grid-cols-3 gap-2 pt-1 text-center text-sm">
              {top?.daily?.time.map((d, i) => (
                <div key={d} className="rounded-2xl bg-stone-100/70 py-2">
                  <p className="text-xs font-bold text-stone-500">{i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : new Date(d).toLocaleDateString("fr-CH", { weekday: "long" })}</p>
                  <p className="text-xl">{wmo(top.daily!.weather_code[i])[0]}</p>
                  <p className="font-bold">{Math.round(top.daily!.temperature_2m_min[i])}° / {Math.round(top.daily!.temperature_2m_max[i])}°</p>
                  {top.daily!.snowfall_sum[i] > 0 && <p className="text-xs text-sky-600">❄️ {Math.round(top.daily!.snowfall_sum[i])} cm</p>}
                </div>
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section title="Neige">
        <ul className="space-y-1 text-sm">
          <li>🏔️ En haut (modèle) : <b>{snowTop != null ? `${Math.round(snowTop * 100)} cm` : "—"}</b></li>
          <li>🏡 En bas (modèle) : <b>{snowBase != null ? `${Math.round(snowBase * 100)} cm` : "—"}</b></li>
          {measuredSnow && (
            <li>📡 Mesuré à {measuredSnow.name} ({measuredSnow.alt} m) : <b>{Math.round((measuredSnow.snow ?? measuredSnow.snowManual)!)} cm</b>
              {measuredSnow.fresh ? ` (+${Math.round(measuredSnow.fresh)} cm frais)` : ""}</li>
          )}
          {slfNear.map((p) => (
            <li key={p.name}>📡 {p.name} ({p.elev} m, SLF) : <b>{p.hs} cm</b>{p.hn ? ` (+${Math.round(p.hn)} cm frais)` : ""}</li>
          ))}
          {snow && <li>❄️ Limite inférieure de la neige mesurée autour : <b>≈ {snow.line} m</b></li>}
          <li>🌡️ Limite du 0 °C : <b>{freezing != null ? `${Math.round(freezing / 50) * 50} m` : "—"}</b></li>
          {fresh != null && fresh > 0 && <li>🌨️ Neige fraîche prévue aujourd&apos;hui : <b>{Math.round(fresh)} cm</b></li>}
        </ul>
        {snowBase != null && snowBase < 0.15 && (
          <p className="mt-2 rounded-2xl bg-amber-50 p-2 text-sm text-amber-800">Peu de neige naturelle en bas du domaine : les pistes basses dépendent de la neige de culture.</p>
        )}
        <p className="mt-2 text-xs text-stone-400">
          Bulletin d&apos;avalanches et cartes de neige : <a className="underline" href="https://whiterisk.ch/fr/conditions/bulletin" target="_blank" rel="noopener">SLF / White Risk</a>
        </p>
      </Section>

      <Section title="Soleil et exposition">
        <div className="flex items-center gap-3">
          {st && st.aspects.length > 0 && st.aspects.some((v) => v > 0) && <Rose aspects={st.aspects} />}
          <ul className="space-y-1 text-sm">
            <li>🌅 Lever {hm(top?.daily?.sunrise?.[0])} · coucher {hm(top?.daily?.sunset?.[0])}</li>
            {sunH != null && <li>☀️ Ensoleillement prévu : <b>{Math.round(sunH / 360) / 10} h</b></li>}
            <li>🧭 Soleil à {when.toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" })} : {sun.altitude > 0 ? `plein ${compass(sun.azimuth)}, ${Math.round(sun.altitude)}° au-dessus de l'horizon` : "couché"}</li>
            {mainAspect >= 0 && <li>⛷️ Pistes surtout orientées <b>{compass(mainAspect * 45)}</b></li>}
            {st?.sunny != null && <li>🌞 Environ <b>{Math.round(st.sunny * 100)} %</b> des pistes face au soleil à cette heure</li>}
          </ul>
        </div>
        <p className="mt-2 text-xs text-stone-400">Sur le globe, la lumière et les ombres des montagnes suivent la position réelle du soleil (curseur de l&apos;heure).</p>
      </Section>

      <Section title="Avalanches" right={<a className="text-xs text-stone-400 underline" href="https://whiterisk.ch/fr/conditions/bulletin" target="_blank" rel="noopener">SLF</a>}>
        {avalanche ? (
          <>
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl text-xl font-black text-stone-900 ring-1 ring-stone-300" style={{ background: DANGER[avalanche.level]?.color }}>
                {avalanche.level}
              </span>
              <div className="text-sm">
                <p className="font-bold">Danger {DANGER[avalanche.level]?.label.split("– ")[1] ?? ""}</p>
                {avalanche.bound && avalanche.below != null && avalanche.above != null && avalanche.below !== avalanche.above && (
                  <p className="text-stone-600">{avalanche.below} sous {avalanche.bound === "treeline" ? "la limite des forêts" : `${avalanche.bound} m`}, {avalanche.above} au-dessus</p>
                )}
                {avalanche.problems && <p className="text-stone-600">{avalanche.problems.join(", ")}</p>}
                {avalanche.aspects && <p className="text-xs text-stone-400">Pentes : {avalanche.aspects.join(" ")}</p>}
              </div>
            </div>
            <p className="mt-2 text-xs text-stone-400">Bulletin officiel du SLF pour la région de la station, valable {avalanche.validUntil ? `jusqu'au ${new Date(avalanche.validUntil).toLocaleString("fr-CH", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" })}` : "aujourd'hui"}. Concerne le hors-piste : les pistes ouvertes sont sécurisées.</p>
          </>
        ) : (
          <p className="text-sm text-stone-400">Pas de bulletin d&apos;avalanches disponible en ce moment (le SLF le publie en hiver).</p>
        )}
      </Section>

      <Section title="Sondes météo à proximité" right={<span className="text-xs text-stone-400">MétéoSuisse</span>}>
        {near.length === 0 ? <p className="text-sm text-stone-400">Aucune station de mesure à moins de 25 km.</p> : (
          <ul className="space-y-1.5 text-sm">
            {near.map((x) => (
              <li key={x.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">📡 <b>{x.name}</b> <span className="text-stone-400">{x.alt} m · {x.d.toFixed(0)} km</span></span>
                {x.temp != null && <span className="font-bold">{x.temp.toFixed(1)}°</span>}
                {(x.snow ?? x.snowManual) != null && <span className="chip">❄️ {Math.round((x.snow ?? x.snowManual)!)} cm</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Domaine" right={<span className="text-xs text-stone-400">OpenStreetMap</span>}>
        {!st && <p className="text-sm text-stone-400">Chargement des pistes…</p>}
        {st?.error && <p className="text-sm text-red-600">{st.error.includes("OpenStreetMap") ? st.error : "Pistes indisponibles pour le moment."}</p>}
        {st && !st.error && (
          <>
            <p className="text-sm">{st.pistes} pistes et {st.lifts} remontées dessinées sur le relief, avec leurs noms en se rapprochant. Touchez-en une pour le détail.</p>
            {st.restos.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm font-bold">🍽️ {st.restos.length} restaurants, cafés et cabanes</summary>
                <ul className="mt-1 max-h-56 space-y-1 overflow-y-auto text-sm">
                  {st.restos.map((r, i) => (
                    <li key={i}>
                      <b>{r.properties.name}</b>
                      {r.properties.type === "alpine_hut" && <span className="text-stone-400"> · cabane</span>}
                      {r.properties.hours && <span className="text-stone-500"> · 🕘 {r.properties.hours}</span>}
                      {r.properties.url && /^https?:/.test(r.properties.url) && <> · <a className="text-teal-700 underline" href={r.properties.url} target="_blank" rel="noopener">site</a></>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {cams.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {cams.map((c, i) => (
                  <li key={i}>📷 {c.properties.url ? <a className="text-teal-700 underline" href={c.properties.url} target="_blank" rel="noopener">{c.properties.name ?? "Webcam"}</a> : (c.properties.name ?? "Webcam")}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </Section>

      <Section
        title="Activités d’hiver autour"
        right={<a className="text-xs text-stone-400 underline" href="https://www.myswitzerland.com/fr-ch/" target="_blank" rel="noopener">MySwitzerland</a>}
      >
        {!acts.items && <p className="text-sm text-stone-400">Chargement des activités…</p>}
        {acts.items && acts.items.length === 0 && (
          <p className="text-sm text-stone-400">{acts.error ? "Activités indisponibles pour le moment." : "Aucune activité référencée autour de la station."}</p>
        )}
        {acts.items && acts.items.length > 0 && (
          <ul className="grid max-h-96 gap-2 overflow-y-auto sm:grid-cols-2">
            {acts.items.map((a) => {
              const body = (
                <>
                  {a.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.image} alt="" loading="lazy" className="h-24 w-full rounded-lg object-cover" />
                  ) : (
                    <div className="flex h-24 w-full items-center justify-center rounded-lg bg-sky-50 text-3xl">{a.kind === "tour" ? "🥾" : "❄️"}</div>
                  )}
                  <p className="mt-1 text-sm font-bold leading-tight">{a.kind === "tour" ? "🥾 " : ""}{a.name}</p>
                  {a.tags && <p className="text-xs text-stone-400">{a.tags.join(" · ")}</p>}
                  {a.abstract && <p className="mt-0.5 line-clamp-3 text-xs text-stone-600">{a.abstract}</p>}
                </>
              );
              return (
                <li key={a.id} className="rounded-xl border border-stone-200 p-2">
                  {a.url ? <a href={a.url} target="_blank" rel="noopener" className="block">{body}</a> : body}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-xs text-stone-400">
          Source : <a className="underline" href="https://www.myswitzerland.com/fr-ch/" target="_blank" rel="noopener">MySwitzerland.com</a> (Suisse Tourisme), licence CC BY-SA 4.0.
        </p>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------

const zurichHour = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d);
  const v = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return v("hour") + v("minute") / 60;
};

export default function SkiPage() {
  const [canton, setCanton] = useState<Canton | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [basemap, setBasemap] = useState<Basemap>("photo");
  const [showSondes, setShowSondes] = useState(true);
  const [sondes, setSondes] = useState<Sonde[]>([]);
  const [stats, setStats] = useState<DomaineStats | null>(null);
  const [snowPoints, setSnowPoints] = useState<SnowPoint[]>([]);
  const [showSnow, setShowSnow] = useState(true);
  const [overlays, setOverlays] = useState<Overlays>({ itineraires: false, pentes: false });
  const [snow, setSnow] = useState<SnowState>(null);
  const [avalanches, setAvalanches] = useState<Record<string, AvalancheInfo>>({});
  // Heure du soleil : décalage en heures depuis maintenant (curseur).
  const [now] = useState(() => new Date());
  const startHour = zurichHour(now);
  // Avant 8h30 ou après le coucher du soleil, on montre la montagne à midi (on garde le curseur pour changer).
  const daytime = startHour >= 8.5 && startHour <= 16;
  const [offset, setOffset] = useState(daytime ? 0 : 12 - startHour);
  const when = useMemo(() => new Date(now.getTime() + offset * 3600000), [now, offset]);

  useEffect(() => {
    fetch("/api/ski/sondes").then((r) => r.json()).then((j) => setSondes(j.sondes ?? [])).catch(() => {});
    fetch("/api/ski/neige").then((r) => r.json()).then((j) => setSnowPoints(j.points ?? [])).catch(() => {});
    fetch("/api/ski/avalanches").then((r) => r.json()).then((j) => setAvalanches(j.regions ?? {})).catch(() => {});
  }, []);

  const stations = useMemo(() => STATIONS.filter((s) => canton === "all" || s.canton === canton), [canton]);
  const selected = stationById(selectedId) ?? null;

  return (
    <div className="space-y-4">
      <PageHeader subtitle="Stations vaudoises et valaisannes en 3D réaliste">
        {selected && <button className="btn-ghost text-sm" onClick={() => setSelectedId(null)}>← Toutes les stations</button>}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2">
        {(["all", "VD", "VS"] as const).map((c) => (
          <button key={c} onClick={() => setCanton(c)}
            className={`rounded-full px-3 py-1.5 text-sm font-bold transition ${canton === c ? "bg-teal-600 text-white" : "bg-stone-100 text-stone-600"}`}>
            {c === "all" ? "Toutes" : c === "VD" ? "Vaud" : "Valais"}
          </button>
        ))}
        <select className="input !w-auto !py-1.5 text-sm" value={selectedId ?? ""} onChange={(e) => setSelectedId(e.target.value || null)}>
          <option value="">Choisir une station…</option>
          {stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      <div className="relative h-[62vh] min-h-[380px] overflow-hidden rounded-3xl ring-1 ring-stone-200">
        <SkiMap stations={stations} selected={selected} onSelect={setSelectedId} basemap={basemap}
          showSondes={showSondes} sondes={sondes} when={when} onStats={setStats}
          snowPoints={snowPoints} showSnow={showSnow} onSnow={setSnow} overlays={overlays} />
        <div className="absolute left-2 top-2 flex flex-col gap-1.5">
          <div className="flex overflow-hidden rounded-full bg-white/90 text-xs font-bold shadow">
            {(["photo", "hiver"] as const).map((b) => (
              <button key={b} onClick={() => setBasemap(b)} className={`px-3 py-1.5 ${basemap === b ? "bg-teal-600 text-white" : "text-stone-700"}`}>
                {b === "hiver" ? "Carte hiver" : "Vue réelle"}
              </button>
            ))}
          </div>
          <button onClick={() => setShowSondes((v) => !v)}
            className={`self-start rounded-full px-3 py-1.5 text-xs font-bold shadow ${showSondes ? "bg-sky-600 text-white" : "bg-white/90 text-stone-700"}`}>
            📡 Sondes {showSondes ? "affichées" : "masquées"}
          </button>
          <button onClick={() => setShowSnow((v) => !v)}
            className={`self-start rounded-full px-3 py-1.5 text-xs font-bold shadow ${showSnow ? "bg-sky-600 text-white" : "bg-white/90 text-stone-700"}`}>
            ❄️ Neige {showSnow ? "affichée" : "masquée"}
          </button>
          <button onClick={() => setOverlays((o) => ({ ...o, itineraires: !o.itineraires }))}
            className={`self-start rounded-full px-3 py-1.5 text-xs font-bold shadow ${overlays.itineraires ? "bg-sky-600 text-white" : "bg-white/90 text-stone-700"}`}>
            🥾 Randonnée & raquettes
          </button>
          <button onClick={() => setOverlays((o) => ({ ...o, pentes: !o.pentes }))}
            className={`self-start rounded-full px-3 py-1.5 text-xs font-bold shadow ${overlays.pentes ? "bg-sky-600 text-white" : "bg-white/90 text-stone-700"}`}>
            ⚠️ Pentes &gt; 30°
          </button>
        </div>
        <div className="pointer-events-none absolute right-2 top-2 max-w-[55%] rounded-xl bg-white/90 px-2.5 py-1.5 text-right text-[11px] leading-tight text-stone-600 shadow">
          {snow ? (
            <>❄️ Neige dès <b>{snow.line} m</b>{snow.depth > 0 && <> · ~{snow.depth} cm plus haut</>}<br /><span className="text-stone-400">{snow.count} mesures SLF et MétéoSuisse proches</span></>
          ) : (
            <>❄️ Limite de la neige : mesures en cours de chargement…</>
          )}
        </div>
      </div>

      <div className="card flex flex-wrap items-center gap-3 !py-3">
        <span className="text-sm font-bold">☀️ Soleil à {when.toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" })}</span>
        <input type="range" className="min-w-40 flex-1 accent-amber-500" min={7 - startHour} max={18 - startHour} step={0.25}
          value={offset} onChange={(e) => setOffset(Number(e.target.value))} aria-label="Heure du soleil" />
        {offset !== 0 && daytime && <button className="btn-ghost text-xs" onClick={() => setOffset(0)}>Maintenant</button>}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
        {["novice", "easy", "intermediate", "advanced", "freeride"].map((k) => (
          <span key={k} className="flex items-center gap-1"><span className="inline-block h-1.5 w-4 rounded" style={{ background: DIFFICULTY[k].color }} />{DIFFICULTY[k].label}</span>
        ))}
        <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-stone-800" />Remontée (avec son nom)</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-orange-500" />Restaurant</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-violet-600" />Webcam</span>
      </div>

      {selected ? (
        <StationPanel s={selected} stats={stats} sondes={sondes} when={when} avalanche={avalanches[SLF_REGION[selected.id]]} snow={snow} snowPoints={snowPoints} />
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {stations.map((s) => (
            <button key={s.id} onClick={() => setSelectedId(s.id)}
              className="card flex items-center gap-2 !p-3 text-left transition hover:ring-teal-300 active:scale-[0.98]">
              <span className="text-xl">🎿</span>
              <span className="min-w-0">
                <span className="block truncate font-bold">{s.name}</span>
                <span className="block text-xs text-stone-500">{s.canton === "VD" ? "Vaud" : "Valais"} · {s.alt[0]}–{s.alt[1]} m</span>
              </span>
            </button>
          ))}
        </div>
      )}

      <p className="text-xs text-stone-400">
        Sources : relief 3D swissALTI3D, images aériennes SWISSIMAGE, bâtiments 3D et cartes © swisstopo, pistes, remontées et restaurants © OpenStreetMap,
        mesures MétéoSuisse, neige et bulletin d&apos;avalanches © SLF (CC BY 4.0), prévisions Open-Meteo, activités MySwitzerland (CC BY-SA). Altitudes des domaines approximatives. L&apos;affluence est une estimation (jour,
        vacances, météo, neige fraîche) : aucune station ne la publie en données ouvertes.
      </p>
    </div>
  );
}
