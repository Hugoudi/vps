import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import fs from "fs";

const KNOWN_IPS_FILE = process.env.SSH_KNOWN_IPS_FILE ?? "/opt/liciteagora/.ssh-known-ips";

function sigFor(ip: string): string {
  const secret = process.env.CRON_SECRET ?? "";
  return crypto.createHmac("sha256", secret).update(`ssh-ip:${ip}`).digest("hex");
}

function html(msg: string, ok: boolean) {
  return new NextResponse(
    `<!doctype html><html><body style="font-family:system-ui;background:#0b0f14;color:#e6edf3;display:flex;align-items:center;justify-content:center;min-height:100vh"><div style="max-width:420px;text-align:center"><h2>${ok ? "✅" : "⚠️"} ${msg}</h2><p style="color:#8b949e">Alertas de login SSH desse IP ${ok ? "foram silenciados." : "permanecem ativos."}</p></div></body></html>`,
    { status: ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

export async function GET(req: NextRequest) {
  const ip = req.nextUrl.searchParams.get("ip") ?? "";
  const sig = req.nextUrl.searchParams.get("sig") ?? "";
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return html("IP inválido", false);
  const expected = sigFor(ip);
  const a = Buffer.from(sig), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return html("Link inválido ou expirado", false);
  try {
    const existing = fs.existsSync(KNOWN_IPS_FILE) ? fs.readFileSync(KNOWN_IPS_FILE, "utf8").split("\n") : [];
    if (!existing.includes(ip)) fs.appendFileSync(KNOWN_IPS_FILE, ip + "\n");
    return html(`IP ${ip} aprovado`, true);
  } catch {
    return html("Falha ao gravar whitelist", false);
  }
}
