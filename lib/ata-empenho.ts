/**
 * Filtro "Atas & Empenhos" — recorte de documentos com lastro para prospecção.
 *
 * Inclui:
 *   - Empenho (tipoContratoId=7) — despesa empenhada, venda real
 *   - Ata de Registro de Preços sincronizada (tipoContratoId=99, via sync-atas)
 *   - Termo de Adesão (tipoContratoId=5) — carona formal
 *   - Qualquer doc cujo objeto indique ata/carona (formação de ata publicada
 *     como Contrato/Outros, ou acionamento por adesão)
 *
 * Exclui: Contrato puro (redundante com empenho), Outros genéricos,
 * Carta Contrato e demais tipos sem lastro claro.
 */

export const ATA_EMPENHO_OR = [
  { tipoContratoId: { in: [7, 99, 5] } },
  { objeto: { contains: "registro de pre", mode: "insensitive" as const } },
  { objeto: { contains: "ata de registro", mode: "insensitive" as const } },
  { objeto: { contains: "adesão", mode: "insensitive" as const } },
  { objeto: { contains: "adesao", mode: "insensitive" as const } },
  { objeto: { contains: "carona", mode: "insensitive" as const } },
  { tipoContratoNome: { contains: "ades", mode: "insensitive" as const } },
];

/** Mesmo recorte em JS — usado no fallback que filtra itens da API PNCP em memória. */
export function isAtaOuEmpenho(objeto: string | null | undefined, tipoId: number | null | undefined, tipoNome: string | null | undefined): boolean {
  if (tipoId === 7 || tipoId === 99 || tipoId === 5) return true;
  const obj = (objeto ?? "").toLowerCase();
  if (obj.includes("registro de pre") || obj.includes("ata de registro")) return true;
  if (obj.includes("adesão") || obj.includes("adesao") || obj.includes("carona")) return true;
  return (tipoNome ?? "").toLowerCase().includes("ades");
}

// ── Filtro multi-select por grupo de tipo (checkboxes da UI) ─────────────────
// IDs reais no cache PNCP: 7=Empenho, 1=Contrato, 8=Outros, 99=Ata (sync),
// 5=Termo de Adesão, 12=Carta Contrato.
const GRUPO_ATAS = [
  { tipoContratoId:   { in: [99, 5] } },
  { tipoContratoNome: { contains: "ata de registro", mode: "insensitive" as const } },
  { tipoContratoNome: { contains: "ades",            mode: "insensitive" as const } },
];
const GRUPO_EMPENHOS = [
  { tipoContratoId:   { in: [7, 9] } },
  { tipoContratoNome: { contains: "empenho", mode: "insensitive" as const } },
];
const GRUPO_CONTRATOS = [
  { tipoContratoId:   { in: [1, 12] } },
  { tipoContratoNome: { contains: "contrato", mode: "insensitive" as const } },
];

export const TIPO_GRUPOS = ["atas", "empenhos", "contratos", "outros"] as const;
export type TipoGrupo = (typeof TIPO_GRUPOS)[number];

/**
 * Converte `tipos=atas,contratos,...` em condição Prisma.
 * "outros" = tudo que não cai em atas/empenhos/contratos (tipo 8 e desconhecidos).
 * Retorna null quando vazio ou quando todos os grupos estão marcados (= sem filtro).
 */
export function tiposFilter(param: string | null | undefined): any | null {
  const sel = (param ?? "").split(",").map((s) => s.trim()).filter(Boolean) as TipoGrupo[];
  const valid = sel.filter((s) => (TIPO_GRUPOS as readonly string[]).includes(s));
  if (valid.length === 0 || valid.length === TIPO_GRUPOS.length) return null;

  const or: any[] = [];
  if (valid.includes("atas"))      or.push(...GRUPO_ATAS);
  if (valid.includes("empenhos"))  or.push(...GRUPO_EMPENHOS);
  if (valid.includes("contratos")) or.push(...GRUPO_CONTRATOS);
  if (valid.includes("outros"))    or.push({ NOT: { OR: [...GRUPO_ATAS, ...GRUPO_EMPENHOS, ...GRUPO_CONTRATOS] } });
  return { OR: or };
}
