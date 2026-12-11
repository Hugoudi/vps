import { NextResponse } from "next/server";
import { readFileSync, existsSync, statSync } from "fs";
import { join } from "path";

export const runtime = "nodejs";

/**
 * GET /api/phone/version → { versionCode, versionName, size }
 * O app compara com o próprio versionCode e baixa /api/phone/apk se maior.
 * Auth: x-phone-key.
 * O APK fica em /opt/liciteagora/app/phone-pipeline.apk (fora do public/,
 * pra não expor o binário com a chave embutida).
 */

const APK_PATH = join(process.cwd(), "phone-pipeline.apk");
const VERSION_FILE = join(process.cwd(), "phone-version.json");

function authed(req: Request): boolean {
  const key = process.env.PHONE_API_KEY;
  return !!key && req.headers.get("x-phone-key") === key;
}

export async function GET(req: Request) {
  if (!authed(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let meta: Record<string, unknown> = { versionCode: 1, versionName: "1.0" };
  try {
    if (existsSync(VERSION_FILE)) meta = { ...meta, ...JSON.parse(readFileSync(VERSION_FILE, "utf8")) };
  } catch {}
  const size = existsSync(APK_PATH) ? statSync(APK_PATH).size : 0;
  return NextResponse.json({ ...meta, size });
}
