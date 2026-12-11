/**
 * lib/modalidades.ts
 * Fonte unica de verdade para codigos oficiais PNCP, classificacao por familia,
 * calculo de score relativo por modalidade e estilos de badge para email/UI.
 */

export const FAMILIAS = {
  DISPENSA:        'dispensa',
  INEXIGIBILIDADE: 'inexigibilidade',
  CREDENCIAMENTO:  'credenciamento',
  PREGAO:          'pregao',
  CONCORRENCIA:    'concorrencia',
  LEILAO:          'leilao',
  OUTROS:          'outros',
} as const

export type Familia = typeof FAMILIAS[keyof typeof FAMILIAS]

export function classificarModalidade(opts: {
  modalidadeCodigo?: number | null
  modalidade?: string | null
  modalidadeNome?: string | null
}): Familia {
  const cod = Number(opts.modalidadeCodigo)
  if (Number.isInteger(cod) && cod > 0) {
    if (cod === 8)               return FAMILIAS.DISPENSA
    if (cod === 9)               return FAMILIAS.INEXIGIBILIDADE
    if (cod === 12)              return FAMILIAS.CREDENCIAMENTO
    if (cod === 6 || cod === 7)  return FAMILIAS.PREGAO
    if (cod === 4 || cod === 5)  return FAMILIAS.CONCORRENCIA
    if (cod === 1 || cod === 13) return FAMILIAS.LEILAO
    return FAMILIAS.OUTROS
  }

  const txt = `${opts.modalidade || ''} ${opts.modalidadeNome || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  if (!txt.trim())                  return FAMILIAS.OUTROS
  if (txt.includes('dispensa'))      return FAMILIAS.DISPENSA
  if (txt.includes('inexig'))        return FAMILIAS.INEXIGIBILIDADE
  if (txt.includes('credencia'))     return FAMILIAS.CREDENCIAMENTO
  if (txt.includes('pregao'))        return FAMILIAS.PREGAO
  if (txt.includes('concorrencia'))  return FAMILIAS.CONCORRENCIA
  if (txt.includes('leilao'))        return FAMILIAS.LEILAO
  return FAMILIAS.OUTROS
}

const MEDIANA_POR_FAMILIA: Record<Familia, number> = {
  [FAMILIAS.DISPENSA]:        6651,
  [FAMILIAS.INEXIGIBILIDADE]: 29945,
  [FAMILIAS.CREDENCIAMENTO]:  30000,
  [FAMILIAS.PREGAO]:          315819,
  [FAMILIAS.CONCORRENCIA]:    315819,
  [FAMILIAS.LEILAO]:          48215,
  [FAMILIAS.OUTROS]:          48215,
}

const BONUS_FAMILIA: Record<Familia, number> = {
  [FAMILIAS.DISPENSA]:        25,
  [FAMILIAS.INEXIGIBILIDADE]: 20,
  [FAMILIAS.CREDENCIAMENTO]:  18,
  [FAMILIAS.PREGAO]:          8,
  [FAMILIAS.CONCORRENCIA]:    5,
  [FAMILIAS.LEILAO]:          3,
  [FAMILIAS.OUTROS]:          0,
}

function pontosDeValor(valor: number, familia: Familia): number {
  if (valor <= 0) return 0
  const mediana = MEDIANA_POR_FAMILIA[familia]
  const ratio = valor / mediana
  if (ratio >= 10) return 35
  if (ratio >= 3)  return 30
  if (ratio >= 1)  return 24
  if (ratio >= 0.3) return 16
  if (ratio >= 0.1) return 8
  return 3
}

function pontosDePrazo(dataEnc: Date | null): number {
  if (!dataEnc) return 0
  const agora = Date.now()
  const diff = dataEnc.getTime() - agora
  if (diff < 0) return 0
  const dias = diff / 86_400_000
  if (dias >= 15 && dias <= 60) return 25
  if (dias >= 7)  return 20
  if (dias >= 3)  return 12
  return 5
}

export function calcScore(opts: {
  valorEstimado?: number | null
  dataEncerramentoProposta?: Date | string | null
  uf?: string | null
  objeto?: string | null
  modalidadeCodigo?: number | null
  modalidade?: string | null
  modalidadeNome?: string | null
}): { score: number; tags: string[]; familia: Familia } {
  const familia = classificarModalidade(opts)

  const valor = Number(opts.valorEstimado ?? 0) || 0
  const dataEnc = opts.dataEncerramentoProposta
    ? opts.dataEncerramentoProposta instanceof Date
      ? opts.dataEncerramentoProposta
      : new Date(opts.dataEncerramentoProposta)
    : null

  let score = 0
  score += pontosDeValor(valor, familia)
  score += BONUS_FAMILIA[familia]
  score += pontosDePrazo(dataEnc)
  score += (opts.objeto && opts.objeto.length > 100) ? 10 : (opts.objeto && opts.objeto.length > 50) ? 5 : 0
  score += (opts.uf && opts.uf.trim()) ? 5 : 0

  score = Math.min(100, Math.max(0, Math.round(score)))

  const tags: string[] = []
  const mediana = MEDIANA_POR_FAMILIA[familia]

  if (familia === FAMILIAS.DISPENSA) {
    tags.push('Dispensa', 'Baixa Concorrência')
    if (valor / mediana >= 10) tags.push('Alto Valor')
  } else if (familia === FAMILIAS.INEXIGIBILIDADE) {
    tags.push('Inexigibilidade', 'Baixa Concorrência')
    if (valor / mediana >= 10) tags.push('Alto Valor')
  } else if (familia === FAMILIAS.CREDENCIAMENTO) {
    tags.push('Credenciamento')
    if (valor / mediana >= 10) tags.push('Alto Valor')
  } else {
    if (valor / mediana >= 10) tags.push('Alto Valor')
  }

  if (dataEnc) {
    const dias = (dataEnc.getTime() - Date.now()) / 86_400_000
    if (dias >= 0 && dias <= 3) tags.push('Urgente')
  }

  return { score, tags, familia }
}

export interface EstiloFamilia {
  rotulo: string
  bg: string
  fg: string
  border: string
}

export function estiloDaFamilia(familia: Familia): EstiloFamilia {
  const estilos: Record<Familia, EstiloFamilia> = {
    [FAMILIAS.DISPENSA]:        { rotulo: 'Dispensa',         bg: '#dcfce7', fg: '#166534', border: '#86efac' },
    [FAMILIAS.INEXIGIBILIDADE]: { rotulo: 'Inexigibilidade',  bg: '#fef9c3', fg: '#854d0e', border: '#fde047' },
    [FAMILIAS.CREDENCIAMENTO]:  { rotulo: 'Credenciamento',   bg: '#e0e7ff', fg: '#3730a3', border: '#a5b4fc' },
    [FAMILIAS.PREGAO]:          { rotulo: 'Pregão',           bg: '#dbeafe', fg: '#1e40af', border: '#93c5fd' },
    [FAMILIAS.CONCORRENCIA]:    { rotulo: 'Concorrência',     bg: '#f1f5f9', fg: '#475569', border: '#cbd5e1' },
    [FAMILIAS.LEILAO]:          { rotulo: 'Leilão',           bg: '#fce7f3', fg: '#9f1239', border: '#f9a8d4' },
    [FAMILIAS.OUTROS]:          { rotulo: 'Outros',           bg: '#f3f4f6', fg: '#6b7280', border: '#d1d5db' },
  }
  return estilos[familia]
}

export const FAMILIAS_PRIORITARIAS = new Set<Familia>([
  FAMILIAS.DISPENSA,
  FAMILIAS.INEXIGIBILIDADE,
  FAMILIAS.CREDENCIAMENTO,
])
