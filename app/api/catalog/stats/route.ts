/**
 * app/api/catalog/stats/route.ts
 *
 * Estatísticas do catálogo central — total, abertas, por fonte, por UF.
 */

import { NextResponse } from "next/server";
import { getCatalogStats } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const stats = await getCatalogStats();
    return NextResponse.json({ ok: true, stats });
  } catch (err: any) {
    console.error("[catalog/stats] Erro:", err);
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 });
  }
}
