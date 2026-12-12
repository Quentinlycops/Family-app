"use client";
import { useEffect, useState } from "react";
import type { MeteoResponse } from "./meteo";

/**
 * Prévisions MétéoSuisse via /api/meteo. La dernière réponse est gardée sur l'appareil :
 * elle s'affiche tout de suite, puis est remplacée dès que la nouvelle arrive.
 */
export function useMeteo(keys: string[], detail = false) {
  const query = keys.length ? `p=${encodeURIComponent(keys.join(","))}${detail ? "&detail=1" : ""}` : "";
  const storeKey = `meteo:${query}`;
  const [state, setState] = useState<{ query: string; data?: MeteoResponse; error?: string; loading: boolean }>({ query, loading: true });

  useEffect(() => {
    if (!query) return;
    let cancelled = false;
    let cached: MeteoResponse | undefined;
    try {
      const raw = localStorage.getItem(storeKey);
      if (raw) cached = JSON.parse(raw);
    } catch { /* rien en cache */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setState({ query, data: cached, loading: true });
    fetch(`/api/meteo?${query}`)
      .then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error ?? "Météo indisponible.");
        return json as MeteoResponse;
      })
      .then((data) => {
        if (cancelled) return;
        setState({ query, data, loading: false });
        try { localStorage.setItem(storeKey, JSON.stringify(data)); } catch { /* stockage plein */ }
      })
      .catch((e: Error) => !cancelled && setState({ query, data: cached, error: e.message, loading: false }));
    return () => { cancelled = true; };
  }, [query, storeKey]);

  const current = state.query === query ? state : { query, loading: true };
  return current as { data?: MeteoResponse; error?: string; loading: boolean };
}
