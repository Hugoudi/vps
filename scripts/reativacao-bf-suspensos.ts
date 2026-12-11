/**
 * Reativação Black Friday — dispara e-mail via Brevo para orgs SUSPENDED
 * que ainda abrem nossos e-mails (evento email:opened/clicked no funil).
 *
 * Uso:
 *   npx tsx scripts/reativacao-bf-suspensos.ts           → dry-run (lista + amostra)
 *   npx tsx scripts/reativacao-bf-suspensos.ts --apply   → envia de verdade
 *
 * BREVO_API_KEY vem de .env.local ou de /tmp/vercel-env.txt (vercel env pull).
 */

import { Client } from "pg";
import * as fs from "fs";
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
if (!process.env.BREVO_API_KEY && fs.existsSync(".env.vercel")) {
  dotenv.config({ path: ".env.vercel" });
}

const APPLY   = process.argv.includes("--apply");
const WA_NUM  = "5569981097833";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.liciteagora.com.br";

function buildHtml(nome: string): string {
  const waText = encodeURIComponent("Olá! Vi a Black Friday do LiciteAgora e quero reativar minha conta por R$ 97/mês.");
  const waLink = `https://wa.me/${WA_NUM}?text=${waText}`;
  const monthly = `${APP_URL}/checkout/empresarial?period=monthly`;
  const annual  = `${APP_URL}/checkout/empresarial?period=annual`;
  const primeiro = (nome || "").split(" ")[0] || "Olá";

  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f6fa;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;background:#0b2545;border-radius:12px;overflow:hidden">
  <div style="background:#071a33;padding:22px 28px">
    <span style="color:#fff;font-size:17px;font-weight:700">Licite<span style="color:#f07a0a">Agora</span></span>
    <span style="float:right;background:#ffd54f;color:#111;font-size:11px;font-weight:700;padding:4px 10px;border-radius:20px">BLACK FRIDAY · ATÉ 30/11</span>
  </div>
  <div style="padding:28px;color:#e8ecf4">
    <p style="margin:0 0 14px;font-size:15px">${primeiro}, sua conta LiciteAgora está suspensa.</p>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.6;color:#b9c2d4">
      Esta semana dá pra voltar pagando <b style="color:#fff">menos de um terço</b>:
      o plano <b style="color:#ffd54f">Empresarial completo</b> saindo de
      <span style="text-decoration:line-through">R$ 397</span> por
      <b style="color:#ffd54f;font-size:18px">R$ 97/mês</b> — ou <b style="color:#ffd54f">R$ 780/ano</b>.
    </p>
    <div style="background:#0f3058;border:1px solid rgba(255,255,255,0.1);border-radius:10px;padding:16px 18px;margin-bottom:20px">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#8a93a8;letter-spacing:1px">TUDO LIBERADO NO EMPRESARIAL</p>
      <p style="margin:0;font-size:13px;line-height:1.8;color:#cdd6e6">
        ✓ ATAs de Registro de Preço &nbsp; ✓ Empenhos e Contratos<br>
        ✓ Módulo Financeiro / BI &nbsp; ✓ Monitor de chat do pregão<br>
        ✓ Até 10 usuários &nbsp; ✓ Radar de licitações ilimitado<br>
        <span style="color:#8a93a8">Análises de IA: 10 por mês</span>
      </p>
    </div>
    <a href="${monthly}" style="display:block;text-align:center;background:#f07a0a;color:#fff;font-weight:700;font-size:16px;padding:14px;border-radius:10px;text-decoration:none;margin-bottom:10px">
      Reativar por R$ 97/mês
    </a>
    <a href="${annual}" style="display:block;text-align:center;border:1px solid #f07a0a;color:#f07a0a;font-weight:700;font-size:14px;padding:12px;border-radius:10px;text-decoration:none;margin-bottom:20px">
      ou R$ 780 por ano
    </a>
    <p style="margin:0 0 6px;font-size:13px;text-align:center;color:#b9c2d4">
      Prefere conversar primeiro?
      <a href="${waLink}" style="color:#38d9a9;font-weight:700;text-decoration:none">WhatsApp (69) 98109-7833</a>
    </p>
    <p style="margin:0;font-size:11px;text-align:center;color:#5c6a85">
      Oferta válida até 30/11. Pagamento via Mercado Pago · cancele quando quiser.
    </p>
  </div>
</div>
<p style="text-align:center;font-size:10px;color:#98a2b8;margin-top:14px">
  LiciteAgora · <a href="${APP_URL}/unsubscribe" style="color:#98a2b8">descadastrar</a>
</p>
</body></html>`;
}

async function main() {
  const client = new Client({
    connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  const { rows } = await client.query(`
    SELECT DISTINCT ON (u.email)
           o.name AS org, o."updatedAt" AS susp, u.email, u.name AS uname,
           MAX(f."createdAt") FILTER (WHERE f.event='email:opened') AS last_open
    FROM "Organization" o
    JOIN "User" u ON u."organizationId" = o.id
    JOIN "FunnelEvent" f ON f.email = u.email
    WHERE o.status = 'SUSPENDED' AND f.event IN ('email:opened','email:clicked')
      AND u.email NOT ILIKE '%@liciteagora.com.br'
    GROUP BY o.name, o."updatedAt", u.email, u.name
    ORDER BY u.email, last_open DESC`);
  await client.end();

  console.log(`${rows.length} suspensos engajados`);
  rows.forEach((r: any) =>
    console.log(`  ${r.last_open ? new Date(r.last_open).toISOString().slice(0, 10) : "-"} | ${r.email} | ${(r.org || "").slice(0, 40)}`));

  if (!APPLY) {
    console.log("\n── amostra do HTML ──");
    console.log(buildHtml(rows[0]?.uname || rows[0]?.org || "").slice(0, 500));
    console.log("\n(dry-run — rode com --apply para enviar)");
    return;
  }

  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) { console.error("BREVO_API_KEY não configurada"); process.exit(1); }

  const subject = "Black Friday: sua conta volta ao Empresarial completo por R$ 97/mês — até 30/11";
  const fromName  = process.env.EMAIL_REMETENTE_NOME  || "LiciteAgora";
  const fromEmail = process.env.EMAIL_REMETENTE_EMAIL || "noreply@liciteagora.com.br";

  let ok = 0, fail = 0;
  for (const r of rows as any[]) {
    const unsub = `${APP_URL}/api/email/unsubscribe?e=${Buffer.from(r.email, "utf-8").toString("base64url")}`;
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", "api-key": apiKey },
        body: JSON.stringify({
          sender:      { name: fromName, email: fromEmail },
          to:          [{ email: r.email, name: r.uname || r.org }],
          subject,
          htmlContent: buildHtml(r.uname || r.org || ""),
          headers:     { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        }),
      });
      if (res.ok) { ok++; console.log("OK  →", r.email); }
      else { fail++; console.log("ERR →", r.email, await res.text().catch(() => "")); }
    } catch (e: any) {
      fail++; console.log("ERR →", r.email, e?.message);
    }
    await new Promise((s) => setTimeout(s, 400));
  }
  console.log(`\nEnviados: ${ok} | Falhas: ${fail}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
