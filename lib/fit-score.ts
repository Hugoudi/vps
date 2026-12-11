/**
 * lib/fit-score.ts
 * Calcula o Score de Fit (0–100) entre um edital e o perfil da organização.
 * Quanto maior, mais adequado o edital para a empresa.
 */

export interface FitProfile {
  /** Palavras-chave dos produtos/serviços da empresa (ex: "notebook", "serviços de TI") */
  keywords:  string[];
  /** UFs de preferência (ex: ["SP", "RJ"]) — vazio = qualquer UF */
  ufs:       string[];
  /** Valor mínimo de interesse (R$) — null = sem limite */
  valorMin:  number | null;
  /** Valor máximo de interesse (R$) — null = sem limite */
  valorMax:  number | null;
  /** Porte: "ME" | "EPP" | "GRANDE" | null */
  porte:     "ME" | "EPP" | "GRANDE" | null;
  /** Modalidades preferidas (ex: ["pregão", "dispensa"]) — vazio = qualquer */
  modalidades: string[];
}

export interface FitInput {
  objeto:         string | null;
  uf:             string | null;
  valorEstimado:  number | null;
  modalidade?:    string | null;
  modoDisputa?:   string | null;
}

export interface FitResult {
  score: number;  // 0–100
  tags:  string[];
  breakdown: {
    keywords:   number;
    uf:         number;
    valor:      number;
    porte:      number;
    modalidade: number;
  };
}

// ─── Pesos ────────────────────────────────────────────────────────────────────
const W = {
  keywords:   40,
  uf:         20,
  valor:      20,
  porte:      15,
  modalidade:  5,
};

export function calcFitScore(input: FitInput, profile: FitProfile): FitResult {
  const tags: string[] = [];
  let kwPts = 0, ufPts = 0, valPts = 0, portePts = 0, modPts = 0;

  const objeto = (input.objeto ?? "").toLowerCase();

  // ── Keywords (40 pts) ─────────────────────────────────────────────────────
  if (profile.keywords.length > 0) {
    const matched = profile.keywords.filter((kw) =>
      objeto.includes(kw.toLowerCase())
    );
    kwPts = Math.min(W.keywords, Math.round((matched.length / profile.keywords.length) * W.keywords));
    if (kwPts >= W.keywords * 0.5) tags.push("Match de produto");
    if (kwPts === W.keywords) tags.push("Match perfeito");
  } else {
    kwPts = W.keywords * 0.5; // sem keywords configuradas → neutro
  }

  // ── UF (20 pts) ───────────────────────────────────────────────────────────
  if (profile.ufs.length === 0) {
    ufPts = W.uf; // sem preferência → sempre 100%
  } else {
    const ufNorm = (input.uf ?? "").toUpperCase();
    if (profile.ufs.map((u) => u.toUpperCase()).includes(ufNorm)) {
      ufPts = W.uf;
      tags.push(`UF preferida (${ufNorm})`);
    } else {
      ufPts = 0;
    }
  }

  // ── Valor (20 pts) ────────────────────────────────────────────────────────
  const val = input.valorEstimado ?? null;
  if (val === null) {
    valPts = W.valor * 0.5; // valor desconhecido → neutro
  } else {
    const aboveMin = profile.valorMin == null || val >= profile.valorMin;
    const belowMax = profile.valorMax == null || val <= profile.valorMax;
    if (aboveMin && belowMax) {
      valPts = W.valor;
      if (val > 100_000) tags.push("Alto valor");
    } else if (!aboveMin) {
      valPts = 5; // abaixo do mínimo — baixo interesse
      tags.push("Valor abaixo do mínimo");
    } else {
      valPts = 0; // acima do máximo
      tags.push("Valor acima do máximo");
    }
  }

  // ── Porte (15 pts) ────────────────────────────────────────────────────────
  const mod = (input.modalidade ?? "").toLowerCase();
  const modoDisp = (input.modoDisputa ?? "").toLowerCase();
  const isExclusiveME = /exclusiv|me\/epp|micro|pequena/i.test(objeto + " " + mod);
  const isAberto = /aberto|amplo/i.test(modoDisp);

  if (profile.porte === "ME" || profile.porte === "EPP") {
    if (isExclusiveME) {
      portePts = W.porte;
      tags.push("Exclusivo ME/EPP");
    } else {
      portePts = Math.round(W.porte * 0.6); // concorre com grandes, mas pode participar
    }
  } else if (profile.porte === "GRANDE") {
    if (!isExclusiveME) {
      portePts = W.porte;
    } else {
      portePts = 0;
      tags.push("Exclusivo ME/EPP");
    }
  } else {
    portePts = Math.round(W.porte * 0.6);
  }

  // ── Modalidade (5 pts) ────────────────────────────────────────────────────
  if (profile.modalidades.length === 0) {
    modPts = W.modalidade;
  } else {
    const matchMod = profile.modalidades.some((m) => mod.includes(m.toLowerCase()));
    modPts = matchMod ? W.modalidade : 0;
  }

  if (isAberto) tags.push("Disputa aberta");

  const score = Math.min(100, kwPts + ufPts + valPts + portePts + modPts);

  if (score >= 80) tags.push("Alta prioridade");
  else if (score >= 50) tags.push("Prioridade média");

  return {
    score,
    tags: [...new Set(tags)],
    breakdown: { keywords: kwPts, uf: ufPts, valor: valPts, porte: portePts, modalidade: modPts },
  };
}

export const DEFAULT_FIT_PROFILE: FitProfile = {
  keywords:   [],
  ufs:        [],
  valorMin:   null,
  valorMax:   null,
  porte:      null,
  modalidades: [],
};
