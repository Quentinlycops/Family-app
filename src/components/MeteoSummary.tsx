"use client";
import Link from "next/link";
import { DEFAULT_PLACE, deg, mm, symbolEmoji, symbolText, type MeteoDay } from "@/lib/meteo";
import { useMeteo } from "@/lib/useMeteo";

function Row({ label, day }: { label: string; day?: MeteoDay }) {
  const rain = mm(day?.rain);
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="w-7 shrink-0 text-center text-2xl leading-none">{day ? symbolEmoji(day.symbol) : "·"}</span>
      <span className="w-[5.25rem] shrink-0 text-sm font-extrabold">{label}</span>
      <span className="block min-w-0 flex-1 truncate text-sm first-letter:uppercase text-sky-950/70 dark:text-white/70">
        {day ? symbolText(day.symbol) : "…"}
      </span>
      {rain && <span className="hidden shrink-0 text-xs font-bold text-sky-700 sm:inline dark:text-sky-300">💧 {rain}</span>}
      <span className="shrink-0 text-sm font-extrabold tabular-nums">
        {day ? <><span className="text-sky-700/70 dark:text-sky-200/70">{deg(day.tmin)}</span> / {deg(day.tmax)}</> : ""}
      </span>
    </div>
  );
}

/** Accueil : la météo de Rolle aujourd'hui et demain, en deux lignes. Un appui ouvre la page Météo. */
export default function MeteoSummary() {
  const { data, error } = useMeteo([DEFAULT_PLACE.key]);
  const days = data?.forecasts[0]?.days ?? [];
  if (error && !days.length) return null;
  return (
    <Link href="/meteo" title={`Météo à ${data?.forecasts[0]?.point.name ?? DEFAULT_PLACE.name} · Source : MétéoSuisse`}
      className="block space-y-1.5 rounded-3xl bg-sky-50 px-4 py-3 text-sky-950 ring-1 ring-sky-100 transition active:scale-[0.98] hover:bg-sky-100/70 dark:bg-sky-950/40 dark:text-white dark:ring-sky-900">
      <Row label="Aujourd'hui" day={days[0]} />
      <Row label="Demain" day={days[1]} />
    </Link>
  );
}
