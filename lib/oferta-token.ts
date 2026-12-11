import { createHmac } from "crypto";

// Token do link /oferta — identifica o destinatário dos emails de lifecycle
// sem expor o email em claro na URL. NÃO expira de propósito: quem decide o
// que a página mostra é o status atual da org no momento do clique
// (trial ativo → dados reais; vencido → redirect pro WhatsApp comercial).
const secret = () =>
  process.env.OFERTA_SECRET || process.env.CRON_SECRET || "oferta-dev-secret";

const norm = (email: string) => email.toLowerCase().trim();

export function ofertaToken(email: string): string {
  const e = norm(email);
  const b64 = Buffer.from(e, "utf8").toString("base64url");
  const sig = createHmac("sha256", secret()).update(e).digest("hex").slice(0, 32);
  return `${b64}.${sig}`;
}

export function parseOfertaToken(t: string | null | undefined): string | null {
  if (!t) return null;
  const dot = t.lastIndexOf(".");
  if (dot <= 0) return null;
  const b64 = t.slice(0, dot);
  const sig = t.slice(dot + 1);
  if (!/^[0-9a-f]{32}$/.test(sig)) return null;
  try {
    const email = Buffer.from(b64, "base64url").toString("utf8");
    const expected = createHmac("sha256", secret())
      .update(norm(email))
      .digest("hex")
      .slice(0, 32);
    if (expected !== sig) return null;
    return email.includes("@") ? norm(email) : null;
  } catch {
    return null;
  }
}
