import { NextResponse } from "next/server";
import { createReadStream, existsSync } from "fs";
import { join } from "path";
import { Readable } from "stream";

export const runtime = "nodejs";

/**
 * GET /api/phone/apk — serve o binário pro auto-update do app.
 * Auth: x-phone-key (header) OU ?key= (o DownloadManager do Android
 * não manda header customizado fácil — aceita os dois).
 */

const APK_PATH = join(process.cwd(), "phone-pipeline.apk");

function authed(req: Request): boolean {
  const key = process.env.PHONE_API_KEY;
  if (!key) return false;
  const u = new URL(req.url);
  return req.headers.get("x-phone-key") === key || u.searchParams.get("key") === key;
}

export async function GET(req: Request) {
  if (!authed(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!existsSync(APK_PATH)) {
    return NextResponse.json({ error: "apk not found" }, { status: 404 });
  }
  const stream = Readable.toWeb(createReadStream(APK_PATH)) as ReadableStream;
  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="phone-pipeline.apk"',
      "Cache-Control": "no-store",
    },
  });
}
