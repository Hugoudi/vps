/**
 * Lead Scoring — pontuação de potencial de CNPJ fornecedor
 *
 * Calcula um score 0-100 baseado em:
 *  1. Volume de homologações (0-30 pts)
 *  2. Valor total ganho      (0-25 pts)
 *  3. Recência da última     (0-20 pts)
 *  4. Frequência             (0-15 pts)
 *  5. Diversidade de UFs     (0-10 pts)
 *
 * Tier:
 *  A (75-100) → ouro   — contactar com prioridade
 *  B (50-74)  → prata  — contactar
 *  C (25-49)  → bronze — não contactar agora
 *  D (0-24)   → ruim   — descartar / marcar inativo
 *
 * Função pura — roda igual no frontend e no backend.
 */

export type ProspectData = {
  totalContratos?: number | null | any;
  valorTotal?:     number | null | any;
  ultimoContrato?: string | null | any; // ISO date string
  ufsAtuacao?:     string[] | null | any;
  dataAbertura?:   string | null | any; // opcional, pra frequência real
};

export type Tier = "A" | "B" | "C" | "D";

export type ScoreBreakdown = {
  volume:      number; // 0-30
  valor:       number; // 0-25
  recencia:    number; // 0-20
  frequencia:  number; // 0-15
  diversidade: number; // 0-10
  bonusVolume: number; // 0-5
};

export type ScoreResult = {
  score: number; // 0-100
  tier:  Tier;
  breakdown: ScoreBreakdown;
};

export const TIER_CONFIG: Record<Tier, {
  label: string;
  color: string;
  bg:    string;
  emoji: string;
  description: string;
}> = {
  A: { label: "A", color: "text-amber-700",  bg: "bg-amber-100",  emoji: "🥇", description: "Alto potencial" },
  B: { label: "B", color: "text-blue-700",   bg: "bg-blue-100",   emoji: "🥈", description: "Potencial médio" },
  C: { label: "C", color: "text-slate-600",  bg: "bg-slate-100",  emoji: "🥉", description: "Baixo potencial" },
  D: { label: "D", color: "text-red-600",    bg: "bg-red-50",     emoji: "⚠️", description: "Sem potencial" },
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/** Calcula score de potencial de um CNPJ fornecedor (0-100) + tier */
export function calculateScore(p: ProspectData): ScoreResult {
  const contratos = p.totalContratos ?? 0;
  const valor     = p.valorTotal ?? 0;
  const ufs       = p.ufsAtuacao ?? [];

  // 1. Volume (0-30)
  const volume =
    contratos === 0  ? 0 :
    contratos <= 3   ? 5 :
    contratos <= 10  ? 15 :
    contratos <= 30  ? 25 : 30;

  // 2. Valor total (0-25)
  const valorPts =
    valor < 50_000      ? 0 :
    valor < 500_000     ? 8 :
    valor < 2_000_000   ? 15 :
    valor < 10_000_000  ? 22 : 25;

  // 3. Recência (0-20)
  let recencia = 0;
  if (p.ultimoContrato) {
    const dataUlt = new Date(p.ultimoContrato);
    if (!isNaN(dataUlt.getTime())) {
      const dias = (Date.now() - dataUlt.getTime()) / 86_400_000;
      recencia =
        dias < 30   ? 20 :
        dias < 90   ? 15 :
        dias < 180  ? 10 :
        dias < 365  ? 5  : 0;
    }
  }

  // 4. Frequência (0-15) — contratos/ano
  //    Se tiver dataAbertura, calcula real; senão estima do totalContratos
  let frequencia = 0;
  if (p.dataAbertura) {
    const dataAb = new Date(p.dataAbertura);
    if (!isNaN(dataAb.getTime())) {
      const anos = Math.max(0.5, (Date.now() - dataAb.getTime()) / (365 * 86_400_000));
      const porAno = contratos / anos;
      frequencia =
        porAno < 1   ? 0 :
        porAno < 3   ? 5 :
        porAno < 10  ? 10 : 15;
    }
  } else {
    // Estimativa sem dataAbertura
    frequencia =
      contratos < 1   ? 0 :
      contratos < 4   ? 5 :
      contratos < 10  ? 10 : 15;
  }

  // 5. Diversidade de UFs (0-10)
  const diversidade =
    ufs.length >= 4 ? 10 :
    ufs.length >= 2 ? 5  : 0;

  // 6. Bonus de volume (0-5) — recompensa fornecedores com muito historico
  //    50+ contratos = +3, 100+ contratos = +5 (track record comprovado)
  const bonusVolume =
    contratos >= 100 ? 5 :
    contratos >= 50  ? 3 : 0;

  const score = clamp(volume + valorPts + recencia + frequencia + diversidade + bonusVolume, 0, 100);
  const tier: Tier = score >= 75 ? "A" : score >= 50 ? "B" : score >= 25 ? "C" : "D";

  return {
    score,
    tier,
    breakdown: { volume, valor: valorPts, recencia, frequencia, diversidade, bonusVolume },
  };
}

/** Versão simplificada pra usar em sort/filter — retorna só o número */
export function scoreOf(p: ProspectData): number {
  return calculateScore(p).score;
}

/** Converte score numérico em tier */
export function scoreToTier(score: number): Tier {
  if (score >= 75) return "A";
  if (score >= 50) return "B";
  if (score >= 25) return "C";
  return "D";
}
