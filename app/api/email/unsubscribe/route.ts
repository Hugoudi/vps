/**
 * POST /api/email/unsubscribe
 *
 * Descadastro de emails de prospecção (LGPD + Gmail one-click unsubscribe).
 * Body JSON: { email: string, source?: string, reason?: string, feedback?: string }
 * Query:     ?e=<base64(email)>   (suporte a List-Unsubscribe-Post one-click)
 *
 * Idempotente: se já existe em EmailOptOut, atualiza reason/feedback se fornecidos.
 * Resposta sempre 200 (não vaza se email existe ou não na base).
 */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { trackOptOut } from "@/lib/funnel-db";

export const runtime = "nodejs";

function decodeEmail(raw: string | null): string | null {
  if (!raw) return null;
  try {
    // base64url → base64
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(b64, "base64").toString("utf-8").trim().toLowerCase();
  } catch {
    return null;
  }
}

const VALID_REASONS = [
  "expectativas",
  "nao_vende_governo",
  "muitos_emails",
  "nao_relevante",
  "outro",
];

export async function POST(req: NextRequest) {
  let email: string | null = null;
  let source: string | null = null;
  let reason: string | null = null;
  let feedback: string | null = null;

  // Suporte a List-Unsubscribe-Post: One-Click (Gmail)
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("application/x-www-form-urlencoded")) {
    const form = await req.formData().catch(() => null);
    if (form) {
      email = (form.get("recipient") as string) || (form.get("email") as string);
      source = "list_unsubscribe_post";
    }
  }

  if (!email) {
    try {
      const body = await req.json();
      email = body?.email ?? null;
      source = body?.source ?? "manual";
      reason = body?.reason ?? null;
      feedback = body?.feedback ?? null;
    } catch {}
  }

  // Fallback: query string ?e=base64url(email)
  if (!email) {
    const url = new URL(req.url);
    email = decodeEmail(url.searchParams.get("e"));
    source = source ?? "link";
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { ok: false, error: "Email inválido" },
      { status: 400 },
    );
  }

  email = email.toLowerCase().trim();

  // Valida reason se fornecido
  if (reason && !VALID_REASONS.includes(reason)) {
    reason = null;
  }
  if (feedback && feedback.length > 500) {
    feedback = feedback.slice(0, 500);
  }

  try {
    await prisma.emailOptOut.upsert({
      where: { email },
      create: { email, source: source ?? "manual", reason, feedback },
      update: {
        // Atualiza reason/feedback se fornecidos (permite re-descadastro com motivo)
        ...(reason ? { reason } : {}),
        ...(feedback ? { feedback } : {}),
      },
    });
    console.log(`[unsubscribe] ${email} descadastrado (source=${source}, reason=${reason})`);
    trackOptOut(email, source ?? "manual").catch(() => {});
  } catch (err) {
    console.error("[unsubscribe] erro:", err);
    // Mesmo com erro, retorna 200 para Gmail não penalizar
  }

  return NextResponse.json({ ok: true });
}

export async function GET(req: NextRequest) {
  // Página de descadastro com formulário de motivo
  const url = new URL(req.url);
  const email = decodeEmail(url.searchParams.get("e"));

  if (!email) {
    return new NextResponse(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Descadastrar</title></head>` +
        `<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:40px;text-align:center;background:#f8fafc">` +
        `<div style="max-width:480px;margin:auto;background:#fff;border-radius:12px;padding:32px;box-shadow:0 1px 4px rgba(0,0,0,0.08)">` +
        `<h2 style="color:#0f172a">Descadastro de emails</h2>` +
        `<p style="color:#64748b">Link inválido. Responda a este email com "descadastrar" no assunto.</p>` +
        `</div></body></html>`,
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  // NÃO registra opt-out no GET — scanners de email security (Gmail, Outlook,
  // Proofpoint, Mimecast) seguem links automaticamente. Se registrarmos no GET,
  // descadastramos prospects sem o usuário ter clicado.
  // O opt-out só é registrado no POST (confirmação do usuário ou List-Unsubscribe-Post).
  // Página com formulário de motivo
  const emailB64 = Buffer.from(email, "utf-8").toString("base64url");

  return new NextResponse(
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Descadastrar — LiciteAgora</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#f8fafc;color:#0f172a;padding:20px;min-height:100vh;display:flex;align-items:center;justify-content:center}
.card{background:#fff;border-radius:12px;max-width:480px;width:100%;padding:32px;box-shadow:0 1px 4px rgba(0,0,0,0.08)}
h2{font-size:22px;margin-bottom:8px}
.ok{color:#16a34a;font-size:48px;margin-bottom:8px}
p{color:#475569;line-height:1.6;margin-bottom:16px;font-size:14px}
label{display:block;font-size:13px;font-weight:600;color:#0f172a;margin-bottom:8px;margin-top:20px}
.radio-group{display:flex;flex-direction:column;gap:10px}
.radio-label{display:flex;align-items:center;gap:10px;font-size:14px;color:#475569;cursor:pointer;padding:10px;border:1px solid #e2e8f0;border-radius:8px;transition:all 0.15s}
.radio-label:hover{border-color:#94a3b8;background:#f8fafc}
.radio-label input{width:18px;height:18px;accent-color:#2563eb}
.radio-label:has(input:checked){border-color:#2563eb;background:#eff6ff}
textarea{width:100%;border:1px solid #e2e8f0;border-radius:8px;padding:10px;font-size:14px;font-family:inherit;resize:vertical;min-height:80px;margin-top:8px}
textarea:focus{outline:none;border-color:#2563eb}
button{width:100%;background:#2563eb;color:#fff;border:none;border-radius:8px;padding:12px;font-size:14px;font-weight:600;cursor:pointer;margin-top:20px;transition:background 0.15s}
button:hover{background:#1d4ed8}
button:disabled{background:#94a3b8;cursor:not-allowed}
.feedback-sent{display:none;color:#16a34a;font-size:14px;text-align:center;margin-top:16px}
.email-display{color:#94a3b8;font-size:12px;word-break:break-all}
</style>
</head><body>
<div class="card">
<div class="ok">✉️</div>
<h2>Confirmar descadastro</h2>
<p>Tem certeza que deseja descadastrar <strong>${email}</strong> dos emails do LiciteAgora?</p>
<p style="margin-top:12px;color:#64748b">Você não receberá mais alertas de licitações, oportunidades de contrato e análises de editais.</p>
<form id="reasonForm">
<label style="margin-top:16px">Por que você está cancelando? (opcional)</label>
<div class="radio-group">
<label class="radio-label"><input type="radio" name="reason" value="expectativas"> Aplicação não atendeu suas expectativas</label>
<label class="radio-label"><input type="radio" name="reason" value="nao_vende_governo"> Não vendo para governo</label>
<label class="radio-label"><input type="radio" name="reason" value="muitos_emails"> Muitos emails</label>
<label class="radio-label"><input type="radio" name="reason" value="nao_relevante"> Não relevante para mim</label>
<label class="radio-label"><input type="radio" name="reason" value="outro"> Outro</label>
</div>
<div id="feedbackBox" style="display:none">
<label>Conte-nos mais (opcional)</label>
<textarea name="feedback" placeholder="Digite aqui..." maxlength="500"></textarea>
</div>
<button type="button" id="confirmBtn" style="background:#dc2626">Confirmar descadastro</button>
<button type="button" id="cancelBtn" style="background:#e2e8f0;color:#475569;margin-top:8px">Cancelar</button>
</form>
<p class="feedback-sent" id="feedbackSent">✓ Email descadastrado com sucesso. Não enviaremos mais emails.</p>
<p style="margin-top:24px;font-size:12px;color:#94a3b8">Se quiser reativar, acesse sua conta ou entre em contato.<br>© ${new Date().getFullYear()} LiciteAgora · <a href="https://www.liciteagora.com.br/privacidade" style="color:#94a3b8">Privacidade</a></p>
</div>
<script>
document.querySelectorAll('input[name="reason"]').forEach(function(r){
r.addEventListener('change',function(){
document.getElementById('feedbackBox').style.display = (this.value==='outro')?'block':'none';
});
});
document.getElementById('cancelBtn').addEventListener('click',function(){
  window.location.href = 'https://www.liciteagora.com.br';
});
document.getElementById('confirmBtn').addEventListener('click',function(){
  var btn = document.getElementById('confirmBtn');
  btn.disabled = true;
  btn.textContent = 'Descadastrando...';
  var formData = new FormData(document.getElementById('reasonForm'));
  var reason = formData.get('reason') || '';
  var feedback = formData.get('feedback') || '';
  fetch('/api/email/unsubscribe', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email: '${email}', source: 'confirm_page', reason: reason || undefined, feedback: feedback || undefined})
  }).then(function() {
    document.getElementById('reasonForm').style.display = 'none';
    document.getElementById('confirmBtn').style.display = 'none';
    document.getElementById('cancelBtn').style.display = 'none';
    document.getElementById('feedbackSent').style.display = 'block';
  }).catch(function() {
    btn.disabled = false;
    btn.textContent = 'Confirmar descadastro';
    alert('Erro ao descadastrar. Tente novamente.');
  });
});
</script>
</body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}
