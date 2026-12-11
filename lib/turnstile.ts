/**
 * lib/turnstile.ts
 * Verificação server-side do Cloudflare Turnstile.
 *
 * Setup:
 *  1. Acesse https://dash.cloudflare.com → Turnstile → Add site
 *  2. Adicione ao .env:
 *       NEXT_PUBLIC_TURNSTILE_SITE_KEY=<site key>
 *       TURNSTILE_SECRET_KEY=<secret key>
 *  3. Chaves de teste (desenvolvimento sem variáveis):
 *       Site key  : 1x00000000000000000000AA  → sempre passa
 *       Secret key: 1x0000000000000000000000000000000AA → sempre passa
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/**
 * Verifica o token Turnstile retornado pelo widget no cliente.
 * Retorna `true` se válido, `false` se inválido.
 * Se TURNSTILE_SECRET_KEY não estiver configurada, retorna `true` (modo dev/bypass).
 */
export async function verifyTurnstile(token: string | undefined | null, ip?: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;

  // Sem configuração → bypass (desenvolvimento local)
  if (!secret) return true;
  // Token ausente → bloqueia
  if (!token) return false;

  try {
    const res = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json();
    return data?.success === true;
  } catch {
    // Se a API do Cloudflare estiver fora, deixa passar para não bloquear usuários legítimos
    return true;
  }
}
