/**
 * Integração com a API do Mailthentic para verificação de email (bounce check).
 *
 * Docs: https://mailthentic.com/email-verification-api/
 *
 * Fluxo:
 *   1. POST /api/verify/single  → cria job (HTTP 202, retorna job_id)
 *   2. GET  /api/jobs/{id}/status → poll até "done" (1-3s típico)
 *   3. GET  /api/jobs/{id}/results → resultado completo
 *
 * Statuses do resultado:
 *   - "valid"   → email existe e pode receber
 *   - "risky"   → catch-all ou free provider (incerto)
 *   - "invalid" → bounce (não existe / domínio morto / descartável)
 *   - "unknown" → não foi possível verificar
 *
 * Auth: Bearer token (MAILTHENTIC_API_KEY env var)
 */

const MAILTHENTIC_BASE = "https://mailthentic.com/api";

export type MailthenticStatus = "valid" | "risky" | "invalid" | "unknown";

export type MailthenticResult = {
  email: string;
  status: MailthenticStatus;
  reason?: string;
  smtp_code?: number;
  confidence?: number;
  is_disposable?: boolean;
  is_role_based?: boolean;
  is_catch_all?: boolean;
  has_mx?: boolean;
  domain?: string;
};

export type MailthenticVerifyResponse = {
  job_id: string;
  status_url: string;
  results_url: string;
};

function getApiKey(): string {
  const key = process.env.MAILTHENTIC_API_KEY;
  if (!key) {
    throw new Error("MAILTHENTIC_API_KEY não configurada");
  }
  return key;
}

function authHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${getApiKey()}`,
    "Content-Type": "application/json",
  };
}

/**
 * Submete um email para verificação. Retorna o job_id.
 */
export async function submitVerification(email: string): Promise<MailthenticVerifyResponse> {
  const resp = await fetch(`${MAILTHENTIC_BASE}/verify/single`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({ email }),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Mailthentic submit ${resp.status}: ${text || resp.statusText}`);
  }

  return resp.json();
}

/**
 * Consulta o status de um job. Não consome créditos.
 */
export async function getJobStatus(jobId: string): Promise<{
  status: "queued" | "running" | "analyzing" | "done" | "failed";
  progress?: number;
}> {
  const resp = await fetch(`${MAILTHENTIC_BASE}/jobs/${jobId}/status`, {
    headers: authHeaders(),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Mailthentic status ${resp.status}: ${text || resp.statusText}`);
  }

  return resp.json();
}

/**
 * Busca o resultado completo de um job concluído.
 */
export async function getJobResults(jobId: string): Promise<MailthenticResult> {
  const resp = await fetch(`${MAILTHENTIC_BASE}/jobs/${jobId}/results`, {
    headers: authHeaders(),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    throw new Error(`Mailthentic results ${resp.status}: ${text || resp.statusText}`);
  }

  return resp.json();
}

/**
 * Verifica um email completo: submete, faz poll até "done", retorna resultado.
 *
 * @param email Email a verificar
 * @param maxAttempts Tentativas de poll (default 30, ~30s)
 * @param intervalMs Intervalo entre polls (default 1000ms)
 */
export async function verifyEmail(
  email: string,
  maxAttempts = 30,
  intervalMs = 1000,
): Promise<MailthenticResult> {
  const { job_id } = await submitVerification(email);

  for (let i = 0; i < maxAttempts; i++) {
    await sleep(intervalMs);
    const status = await getJobStatus(job_id);

    if (status.status === "done") {
      return getJobResults(job_id);
    }

    if (status.status === "failed") {
      throw new Error(`Mailthentic job ${job_id} falhou`);
    }
  }

  // Timeout — retorna unknown em vez de falhar
  return {
    email,
    status: "unknown",
    reason: "Timeout ao aguardar verificação",
  };
}

/**
 * Verifica uma lista de emails em batch (sequencial com concorrência limitada).
 *
 * @param emails Lista de emails
 * @param concurrency Quantas verificações em paralelo (default 3)
 * @param onProgress Callback chamado a cada email verificado
 */
export async function verifyEmailBatch(
  emails: string[],
  concurrency = 3,
  onProgress?: (done: number, total: number, result: MailthenticResult) => void,
): Promise<MailthenticResult[]> {
  const results: MailthenticResult[] = [];
  const queue = [...emails];
  const workers: Promise<void>[] = [];

  for (let w = 0; w < concurrency; w++) {
    workers.push(
      (async () => {
        while (queue.length > 0) {
          const email = queue.shift();
          if (!email) break;
          try {
            const result = await verifyEmail(email);
            results.push(result);
            onProgress?.(results.length, emails.length, result);
          } catch (err: any) {
            results.push({
              email,
              status: "unknown",
              reason: err?.message ?? "Erro na verificação",
            });
            onProgress?.(results.length, emails.length, results[results.length - 1]);
          }
        }
      })(),
    );
  }

  await Promise.all(workers);
  return results;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Verifica se a API está configurada e funcionando.
 */
export async function checkMailthenticHealth(): Promise<{ ok: boolean; credits?: number; error?: string }> {
  try {
    const resp = await fetch(`${MAILTHENTIC_BASE}/me`, { headers: authHeaders() });
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}` };
    }
    const data = await resp.json();
    return { ok: true, credits: data.credits ?? data.credits_remaining };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? "Erro desconhecido" };
  }
}
