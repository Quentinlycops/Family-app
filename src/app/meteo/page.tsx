"use client";
import { useEffect, useState } from "react";
import { addDoc, deleteDoc, doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useFamily } from "@/lib/family";
import { familyCol, useCollection } from "@/lib/useCollection";
import { useMeteo } from "@/lib/useMeteo";
import { WEEKDAYS, fmtLong, fromISO, relativeDay, today } from "@/lib/dates";
import {
  DEFAULT_PLACE, POINT_TYPES, deg, mm, symbolEmoji, symbolText,
  type MeteoDay, type MeteoHour, type MeteoPlace, type MeteoPoint,
} from "@/lib/meteo";
import PageHeader from "@/components/PageHeader";
import Modal from "@/components/Modal";

const SELECTED = "meteo:lieu";

function dayLabel(date: string, short = false) {
  const rel = relativeDay(date);
  if (rel === "Aujourd'hui" || rel === "Demain") return rel;
  if (short) {
    const d = fromISO(date);
    return `${WEEKDAYS[(d.getDay() + 6) % 7].replace(/^./, (c) => c.toUpperCase())}. ${d.getDate()}`;
  }
  return fmtLong(date).replace(/\s\d{4}$/, "").replace(/^./, (c) => c.toUpperCase());
}

/** Ajout d'un lieu en favori : recherche parmi les lieux de prévision MétéoSuisse. */
function AddPlace({ onPick, onClose }: { onPick: (p: MeteoPoint) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; results: MeteoPoint[]; error?: string } | null>(null);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const t = setTimeout(() => {
      fetch(`/api/meteo/lieux?q=${encodeURIComponent(term)}`)
        .then((r) => r.json())
        .then((j) => setRes({ q: term, results: j.results ?? [], error: j.error }))
        .catch(() => setRes({ q: term, results: [], error: "Recherche impossible pour le moment." }));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const shown = q.trim().length >= 2 && res?.q === q.trim() ? res : null;
  return (
    <Modal title="Ajouter un lieu" onClose={onClose}>
      <input autoFocus className="input w-full" placeholder="Ville, NPA ou montagne (ex. Les Diablerets)"
        value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="mt-3 space-y-1">
        {shown?.error && <li className="py-2 text-sm text-red-600">{shown.error}</li>}
        {shown && !shown.error && shown.results.length === 0 && <li className="py-2 text-sm text-stone-400">Aucun lieu trouvé.</li>}
        {shown?.results.map((p) => (
          <li key={p.key}>
            <button onClick={() => onPick(p)}
              className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition hover:bg-stone-100 active:scale-[0.98]">
              <span className="text-xl">{p.type === 3 ? "🏔️" : p.type === 1 ? "📡" : "📍"}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{p.name}</span>
                <span className="block text-xs text-stone-500">
                  {[POINT_TYPES[p.type], p.postalCode && `NPA ${p.postalCode}`, p.altitude != null && `${p.altitude} m`].filter(Boolean).join(" · ")}
                </span>
              </span>
              <span className="text-lg font-bold text-teal-700">＋</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-stone-400">Les lieux sont ceux pour lesquels MétéoSuisse publie une prévision locale.</p>
    </Modal>
  );
}

function Hours({ hours }: { hours: MeteoHour[] }) {
  if (!hours.length) return <p className="py-3 text-sm text-stone-400">Pas de détail heure par heure pour ce jour.</p>;
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
      {hours.map((h) => (
        <div key={h.time} className="flex w-14 shrink-0 flex-col items-center gap-0.5 rounded-2xl bg-stone-100/70 py-2">
          <span className="text-xs font-bold text-stone-500">{h.time.slice(11, 13)}h</span>
          <span className="text-xl leading-tight" title={symbolText(h.symbol)}>{symbolEmoji(h.symbol)}</span>
          <span className="text-sm font-extrabold">{deg(h.temp)}</span>
          <span className={`text-[11px] font-bold ${h.rainProb != null && h.rainProb >= 30 ? "text-sky-600" : "text-stone-400"}`}>
            💧{h.rainProb == null ? "–" : `${Math.round(h.rainProb)}%`}
          </span>
          <span className="text-[11px] text-stone-400">{h.wind == null ? "" : `${Math.round(h.wind)} km/h`}</span>
        </div>
      ))}
    </div>
  );
}

function DayRow({ day, lo, hi, active, onClick }: { day: MeteoDay; lo: number; hi: number; active: boolean; onClick: () => void }) {
  const span = Math.max(1, hi - lo);
  const left = day.tmin == null ? 0 : ((day.tmin - lo) / span) * 100;
  const right = day.tmax == null ? 100 : ((day.tmax - lo) / span) * 100;
  return (
    <li>
      <button onClick={onClick}
        className={`flex w-full items-center gap-2 rounded-2xl px-2 py-2 text-left transition ${active ? "bg-sky-50 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:ring-sky-900" : "hover:bg-stone-100"}`}>
        <span className="w-[4.5rem] shrink-0 text-sm font-extrabold sm:w-24">{dayLabel(day.date, true)}</span>
        <span className="w-7 shrink-0 text-center text-2xl leading-none" title={symbolText(day.symbol)}>{symbolEmoji(day.symbol)}</span>
        <span className="hidden min-w-0 flex-1 truncate text-sm text-stone-500 first-letter:uppercase sm:block">{symbolText(day.symbol)}</span>
        <span className="min-w-0 flex-1 whitespace-nowrap text-right text-xs font-bold text-sky-600 sm:w-20 sm:flex-none">{mm(day.rain) && `💧 ${mm(day.rain)}`}</span>
        <span className="flex w-28 shrink-0 items-center gap-1.5 sm:w-40">
          <span className="w-7 shrink-0 text-right text-sm font-bold text-stone-400 tabular-nums">{deg(day.tmin)}</span>
          <span className="relative h-1.5 flex-1 rounded-full bg-stone-200">
            <span className="absolute inset-y-0 rounded-full bg-gradient-to-r from-sky-400 to-amber-400"
              style={{ left: `${left}%`, right: `${100 - right}%` }} />
          </span>
          <span className="w-7 shrink-0 text-sm font-extrabold tabular-nums">{deg(day.tmax)}</span>
        </span>
      </button>
    </li>
  );
}

export default function MeteoPage() {
  const { family } = useFamily();
  const { items: favs } = useCollection<MeteoPlace>("meteoPlaces");
  const [selected, setSelected] = useState<string>(DEFAULT_PLACE.key);
  const [day, setDay] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { const s = localStorage.getItem(SELECTED); if (s) setSelected(s); } catch { /* rien */ }
  }, []);

  const places = [{ key: DEFAULT_PLACE.key, name: DEFAULT_PLACE.name, id: "" },
    ...[...favs].sort((a, b) => a.createdAt - b.createdAt)];
  const current = places.find((p) => p.key === selected) ?? places[0];

  // Résumé léger de tous les lieux (pour les pastilles), détail heure par heure du lieu choisi.
  const all = useMeteo(places.map((p) => p.key));
  const detail = useMeteo([current.key], true);

  if (!family) return null;

  const pick = (key: string) => {
    setSelected(key);
    setDay(null);
    try { localStorage.setItem(SELECTED, key); } catch { /* rien */ }
  };
  async function addFav(p: MeteoPoint) {
    setAdding(false);
    if (!places.some((x) => x.key === p.key))
      await addDoc(familyCol(family!.id, "meteoPlaces"), { key: p.key, name: p.name, createdAt: Date.now() });
    pick(p.key);
  }
  async function removeFav(p: MeteoPlace) {
    if (!confirm(`Retirer ${p.name} des favoris ?`)) return;
    await deleteDoc(doc(db, "families", family!.id, "meteoPlaces", p.id));
    pick(DEFAULT_PLACE.key);
  }

  const summary = (key: string) => all.data?.forecasts.find((f) => f.requested === key);
  const fc = detail.data?.forecasts[0] ?? summary(current.key);
  const days = fc?.days ?? [];
  const now = today();
  const shownDay = day ?? days[0]?.date ?? now;
  const todayDay = days[0];
  const hours = detail.data?.forecasts[0]?.hours ?? [];
  const nowHour = hours[0];
  const dayHours = hours.filter((h) => h.time.slice(0, 10) === shownDay);
  const lo = Math.min(...days.map((d) => d.tmin ?? Infinity));
  const hi = Math.max(...days.map((d) => d.tmax ?? -Infinity));
  const run = detail.data?.run ?? all.data?.run;
  const fav = favs.find((f) => f.key === current.key);
  const point = fc?.point;

  return (
    <div className="space-y-5">
      <PageHeader title="Météo"
        subtitle={run ? `Prévisions MétéoSuisse · calculées à ${new Date(run).toLocaleTimeString("fr-CH", { hour: "2-digit", minute: "2-digit" })}` : "Prévisions MétéoSuisse"} />

      {/* Les lieux : Rolle par défaut, puis les favoris de la famille. */}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {places.map((p) => {
          const d = summary(p.key)?.days[0];
          const active = p.key === current.key;
          return (
            <button key={p.key} onClick={() => pick(p.key)}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-bold transition active:scale-95 ${active ? "bg-sky-600 text-white shadow-sm" : "bg-surface text-stone-700 ring-1 ring-stone-200 hover:bg-stone-100"}`}>
              {d && <span>{symbolEmoji(d.symbol)}</span>}
              {p.name}
              {d && <span className={active ? "text-white/80" : "text-stone-400"}>{deg(d.tmax)}</span>}
            </button>
          );
        })}
        <button onClick={() => setAdding(true)}
          className="shrink-0 rounded-full border-2 border-dashed border-stone-300 px-3.5 py-1.5 text-sm font-bold text-stone-500 transition hover:border-sky-400 hover:text-sky-700">
          ＋ Ajouter un lieu
        </button>
      </div>

      {detail.error && !fc && (
        <p className="card text-sm text-red-600">{detail.error} Réessaie dans un moment.</p>
      )}

      {/* Maintenant. */}
      <section className="overflow-hidden rounded-[2rem] bg-gradient-to-br from-sky-400 to-sky-700 p-5 text-white shadow-lg shadow-sky-600/20 dark:from-sky-700 dark:to-sky-950">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-wider text-white/70">
              {point?.name ?? current.name}{point?.altitude != null && ` · ${point.altitude} m`}
            </p>
            <p className="mt-1 text-6xl font-extrabold leading-none tracking-tight">
              {nowHour ? deg(nowHour.temp) : todayDay ? deg(todayDay.tmax) : "…"}
            </p>
            <p className="mt-2 text-lg font-bold leading-snug first-letter:uppercase">
              {todayDay ? symbolText(todayDay.symbol) : "Chargement…"}
            </p>
            {todayDay && (
              <p className="mt-1 text-sm text-white/80">
                Min {deg(todayDay.tmin)} · Max {deg(todayDay.tmax)}
                {mm(todayDay.rain) && ` · 💧 ${mm(todayDay.rain)}`}
                {nowHour?.wind != null && ` · 💨 ${Math.round(nowHour.wind)} km/h`}
              </p>
            )}
          </div>
          <span className="text-7xl leading-none">{symbolEmoji(todayDay?.symbol ?? nowHour?.symbol)}</span>
        </div>
      </section>

      {/* Heure par heure pour le jour choisi. */}
      <section className="card">
        <h2 className="mb-3 text-lg font-extrabold">
          {dayLabel(shownDay)} <span className="text-sm font-semibold text-stone-400">heure par heure</span>
        </h2>
        {detail.loading && !hours.length
          ? <p className="py-3 text-sm text-stone-400">Chargement du détail…</p>
          : <Hours hours={dayHours} />}
      </section>

      {/* Les jours à venir. */}
      <section className="card">
        <h2 className="mb-2 text-lg font-extrabold">Les prochains jours</h2>
        {!days.length && <p className="py-2 text-sm text-stone-400">{all.loading || detail.loading ? "Chargement…" : "Pas de prévision."}</p>}
        <ul className="space-y-0.5">
          {days.map((d) => (
            <DayRow key={d.date} day={d} lo={lo} hi={hi} active={d.date === shownDay} onClick={() => setDay(d.date)} />
          ))}
        </ul>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400">
        <span>
          Source : <a className="underline" href="https://www.meteosuisse.admin.ch" target="_blank" rel="noreferrer">MétéoSuisse</a>
        </span>
        {fav && (
          <button onClick={() => removeFav(fav)} className="rounded-full px-3 py-1 font-bold text-stone-500 hover:bg-stone-100">
            Retirer {fav.name} des favoris
          </button>
        )}
      </div>

      {adding && <AddPlace onPick={addFav} onClose={() => setAdding(false)} />}
    </div>
  );
}
