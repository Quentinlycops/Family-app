import { NextResponse, type NextRequest } from "next/server";
import { allPoints, search } from "@/lib/meteo-server";

/** GET /api/meteo/lieux?q=diablerets : les lieux de prévision MétéoSuisse qui correspondent. */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 60);
  try {
    const results = search(await allPoints(), q);
    return NextResponse.json({ results }, {
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" },
    });
  } catch (e) {
    console.error("meteo lieux", e);
    return NextResponse.json({ error: "MétéoSuisse ne répond pas pour le moment." }, { status: 502 });
  }
}
