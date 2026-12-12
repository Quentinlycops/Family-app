import { NextResponse, type NextRequest } from "next/server";
import { allPoints, forecasts, resolve } from "@/lib/meteo-server";
import type { MeteoPoint, MeteoResponse } from "@/lib/meteo";

// Le détail lit quelques gros fichiers MétéoSuisse (≈ 30 Mo chacun) : on laisse le temps.
export const maxDuration = 60;

/**
 * GET /api/meteo?p=plz:1180,2:186500[&detail=1]
 * Prévisions MétéoSuisse jour par jour ; avec `detail`, aussi heure par heure (un seul lieu).
 */
export async function GET(req: NextRequest) {
  const specs = (req.nextUrl.searchParams.get("p") ?? "")
    .split(",").map((s) => s.trim()).filter((s) => /^(plz:\d{4}|\d:\d{1,8})$/.test(s));
  const detail = req.nextUrl.searchParams.get("detail") === "1";
  if (!specs.length || specs.length > 8 || (detail && specs.length > 1))
    return NextResponse.json({ error: "Lieux invalides." }, { status: 400 });

  try {
    const points = await allPoints();
    const found: MeteoPoint[] = [];
    const asked: string[] = [];
    const missing: string[] = [];
    for (const s of specs) {
      const p = resolve(points, s);
      if (p) { found.push(p); asked.push(s); } else missing.push(s);
    }
    const { run, forecasts: list } = found.length
      ? await forecasts(found, detail)
      : { run: new Date().toISOString(), forecasts: [] };
    // On rend aussi la clé demandée (« plz:1180 ») pour que la page retrouve son lieu.
    const body: MeteoResponse = {
      run,
      forecasts: list.map((f, i) => ({ ...f, requested: asked[i] })),
      missing,
    };
    return NextResponse.json(body, {
      headers: { "Cache-Control": "public, max-age=600, s-maxage=1800, stale-while-revalidate=3600" },
    });
  } catch (e) {
    console.error("meteo", e);
    return NextResponse.json({ error: "MétéoSuisse ne répond pas pour le moment." }, { status: 502 });
  }
}
