/**
 * lib/email-preflight.ts
 *
 * Pré-validação obrigatória antes de qualquer disparo de prospecção.
 * Objetivo: manter bounce < 4% (limite de suspensão do Resend).
 *
 * Camadas (serverless-friendly, sem porta 25):
 *   1. Sintaxe RFC 5322 (subset prático)
 *   2. Domínio descartável (blocklist de ~5.300 domínios)
 *   3. MX do domínio (dns.resolveMx, cache em memória de 10 min)
 *
 * O que NÃO bloqueia de propósito:
 *   - Role accounts (fiscal@, contabilidade@) — maior parte da base Tier B
 *   - Mailbox-level (SMTP RCPT) — exige porta 25, fica com o script local
 *     scripts/validar-emails-local.cjs como camada extra
 *   - Erros transitórios de DNS (SERVFAIL, timeout) — só ENOTFOUND/ENODATA
 *     são definitivos. Um soluço de DNS não pode suprimir um lead para sempre.
 */

import { promises as dns } from "dns";
import { checkSyntax } from "@/lib/email-verifier/syntaxChecker";
import { isDisposable } from "@/lib/email-verifier/disposableChecker";

export interface PreflightResult {
  ok: boolean;
  reason?: "syntax" | "disposable" | "no_mx";
}

const MX_CACHE_TTL_MS = 10 * 60 * 1000;
const DEFINITIVE_DNS_ERRORS = new Set(["ENOTFOUND", "ENODATA"]);
const mxCache = new Map<string, { hasMx: boolean; expiresAt: number }>();

/** true = tem MX; false = definitivamente sem MX; null = indeterminado (erro transitório) */
async function hasMx(domain: string): Promise<boolean | null> {
  const cached = mxCache.get(domain);
  if (cached && cached.expiresAt > Date.now()) return cached.hasMx;

  let result: boolean | null;
  try {
    const records = await dns.resolveMx(domain);
    result = records.length > 0;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code ?? "";
    result = DEFINITIVE_DNS_ERRORS.has(code) ? false : null;
  }

  if (result !== null) mxCache.set(domain, { hasMx: result, expiresAt: Date.now() + MX_CACHE_TTL_MS });
  return result;
}

export async function preflightEmail(email: string): Promise<PreflightResult> {
  const syntax = checkSyntax(email);
  if (!syntax.valid || !syntax.domain) {
    return { ok: false, reason: "syntax" };
  }

  if (isDisposable(syntax.domain)) {
    return { ok: false, reason: "disposable" };
  }

  if ((await hasMx(syntax.domain)) === false) {
    return { ok: false, reason: "no_mx" };
  }

  return { ok: true };
}
