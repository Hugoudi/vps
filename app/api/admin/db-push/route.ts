import { NextRequest, NextResponse } from "next/server";
import { execSync } from "child_process";
import { requireSuperAdmin } from "@/lib/auth";

export const runtime     = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const [, err] = await requireSuperAdmin();
  if (err) return err;

  // Bloqueia execução em produção: db push --accept-data-loss pode causar perda de dados.
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { ok: false, error: "db-push desativado em produção" },
      { status: 403 }
    );
  }

  try {
    const output = execSync("npx prisma db push --accept-data-loss", {
      cwd: process.cwd(),
      timeout: 50000,
      encoding: "utf-8",
      env: { ...process.env },
    });

    return NextResponse.json({
      ok: true,
      output: output.substring(0, 2000),
    });
  } catch (e: any) {
    return NextResponse.json({
      ok: false,
      error: e.message?.substring(0, 500),
      stdout: e.stdout?.substring(0, 500),
      stderr: e.stderr?.substring(0, 500),
    }, { status: 500 });
  }
}
