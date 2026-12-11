import { z } from "zod";

const envSchema = z.object({
  // ─── Banco de Dados (OBRIGATÓRIA) ──────────────────────────────────────────────────
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatória"),

  // ─── URL da Aplicação (OBRIGATÓRIA) ───────────────────────────────────────────
  NEXT_PUBLIC_APP_URL: z.string().url("NEXT_PUBLIC_APP_URL deve ser uma URL válida"),

  // ─── Email via Resend (OBRIGATÓRIA) ───────────────────────────────────────────
  RESEND_API_KEY: z.string().min(1, "RESEND_API_KEY é obrigatória"),

  // ─── Mercado Pago — Gateway de pagamento (OBRIGATÓRIAS em produção) ───────────────
  MP_ACCESS_TOKEN: z.string().optional(),
  MP_WEBHOOK_SECRET: z.string().optional(),
  NEXT_PUBLIC_MP_PUBLIC_KEY: z.string().optional(),

  // ─── IA (OPCIONAL — funciona em modo stub sem ela) ────────────────────────────
  OPENAI_API_KEY: z.string().optional(),

  // ─── Email remetente (OPCIONAL — tem fallback) ────────────────────────────────
  EMAIL_FROM: z.string().email("EMAIL_FROM deve ser um email válido").optional(),

  // ─── Proteção de Crons (OBRIGATÓRIA em produção) ────────────────────────
  CRON_SECRET: z
    .string()
    .min(16, "CRON_SECRET deve ter no mínimo 16 caracteres")
    .optional(),

  // ─── Redis para rate limiting distribuído (RECOMENDADO para múltiplas instâncias)
  UPSTASH_REDIS_REST_URL: z.string().url("UPSTASH_REDIS_REST_URL deve ser uma URL válida").optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

  // ─── Runtime ───────────────────────────────────────────────────────────────────────
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),

  NEXT_PUBLIC_API_BASE_URL: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

function validateEnv(): Env {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.flatten().fieldErrors;
    const messages = Object.entries(errors)
      .map(([field, msgs]) => `  - ${field}: ${msgs?.join(", ")}`)
      .join("\n");

    const errorMessage = [
      "",
      "❌ Variáveis de ambiente inválidas ou ausentes:",
      messages,
      "",
      "Verifique o arquivo .env.example para a lista completa.",
      "",
    ].join("\n");

    console.error(errorMessage);

    if (process.env.NODE_ENV === "production") {
      process.exit(1);
    }

    throw new Error(errorMessage);
  }

  return result.data;
}

// Executado uma vez no import — falha rápido se configuração incompleta
export const env = validateEnv();
