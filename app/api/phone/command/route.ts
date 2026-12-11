import { NextResponse } from "next/server";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";

export const runtime = "nodejs";

/**
 * Fila de comando remoto para o app (controle pelo servidor).
 *  GET  → retorna o comando pendente: {id, action, tier} | {id:0}
 *  POST → o app confirma execução {id} → apaga o arquivo
 * O comando é enfileirado escrevendo phone-command.json no servidor
 * (via SSH ou futuro botão no painel). Auth: x-phone-key.
 */

const CMD_FILE = join(process.cwd(), "phone-command.json");

function authed(req: Request): boolean {
  const key = process.env.PHONE_API_KEY;
  return !!key && req.headers.get("x-phone-key") === key;
}

export async function GET(req: Request) {
  if (!authed(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    if (existsSync(CMD_FILE)) {
      return NextResponse.json(JSON.parse(readFileSync(CMD_FILE, "utf8")));
    }
  } catch {}
  return NextResponse.json({ id: 0 });
}

export async function POST(req: Request) {
  if (!authed(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const body = await req.json();
    if (existsSync(CMD_FILE)) {
      const cmd = JSON.parse(readFileSync(CMD_FILE, "utf8"));
      if (cmd.id === body.id) {
        writeFileSync(CMD_FILE, JSON.stringify({ id: 0, acked: body.id, at: new Date().toISOString() }));
      }
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
}
