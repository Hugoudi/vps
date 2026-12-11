/**
 * lib/cidades.ts
 *
 * Canonização de nomes de municípios contra o cadastro IBGE (tabela Cidade).
 *
 * O PNCP envia `unidadeOrgao.municipioNome` com grafia inconsistente —
 * "Ji-parana", "Guajara-mirim", "Santos/sp", "Sao Miguel D'oeste",
 * "Ministro Andreaza". Os filtros de cidade do sistema usam o nome oficial
 * IBGE, então qualquer variante fazia o filtro parecer vazio.
 *
 * O match é em camadas (da mais segura à mais tolerante):
 *  1. Exato normalizado            — "Campos do Jordão" ≡ "campos do jordao"
 *  2. Sem sufixo UF                — "Santos/sp" → "santos"
 *  3. Sem conectores (de/do/da/e)  — "Sao Miguel D'oeste" ≡ "sao miguel do oeste"
 *  4. Fuzzy distância ≤1, único candidato na UF — "andreaza" → "andreazza"
 *
 * Se nada casar, devolve o valor original (secretarias tipo "Saude"/"Educacao"
 * não são municípios — manter o texto é mais honesto que inventar cidade).
 */

import { prisma } from "@/lib/db"

/** Normaliza para comparação: minúsculas, sem acentos, sem pontuação. */
export function normalizeCidadeNome(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

const CONNECTOR_TOKENS = new Set(["de", "do", "da", "dos", "das", "e", "di", "d"])

/** Remove artigos/preposições — "sao miguel d oeste" ≡ "sao miguel do oeste" */
function stripConnectors(norm: string): string {
  return norm.split(" ").filter((t) => t && !CONNECTOR_TOKENS.has(t)).join(" ")
}

/** Levenshtein com early-exit em `max`. */
function levenshtein(a: string, b: string, max: number): number {
  if (a === b) return 0
  const m = a.length, n = b.length
  if (!m || !n) return Math.max(m, n)
  if (Math.abs(m - n) > max) return max + 1
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur: number[] = [i]
    let rowMin = i
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      if (cur[j] < rowMin) rowMin = cur[j]
    }
    if (rowMin > max) return max + 1
    prev = cur
  }
  return prev[n]
}

interface CidadeEntry { nome: string; norm: string; normNoConn: string }

interface CidadeIndex {
  exact:    Map<string, string>          // "UF|norm"        → nome oficial
  noConn:   Map<string, string | null>   // "UF|normNoConn"  → nome (null = ambíguo)
  porUf:    Map<string, CidadeEntry[]>   // UF → candidatos p/ fuzzy
}

let cachePromise: Promise<CidadeIndex> | null = null

function loadIndex(): Promise<CidadeIndex> {
  if (!cachePromise) {
    cachePromise = prisma.cidade
      .findMany({ select: { nome: true, uf: true } })
      .then((rows) => {
        const idx: CidadeIndex = { exact: new Map(), noConn: new Map(), porUf: new Map() }
        for (const r of rows) {
          const uf = r.uf.toUpperCase()
          const norm = normalizeCidadeNome(r.nome)
          const normNoConn = stripConnectors(norm)
          idx.exact.set(`${uf}|${norm}`, r.nome)

          const k = `${uf}|${normNoConn}`
          if (idx.noConn.has(k) && idx.noConn.get(k) !== r.nome) {
            idx.noConn.set(k, null) // duas cidades colidem sem conectores → ambíguo
          } else {
            idx.noConn.set(k, r.nome)
          }

          const list = idx.porUf.get(uf) ?? []
          list.push({ nome: r.nome, norm, normNoConn })
          idx.porUf.set(uf, list)
        }
        return idx
      })
      .catch((e) => {
        cachePromise = null // permite retry na próxima chamada
        throw e
      })
  }
  return cachePromise
}

/**
 * Retorna o nome oficial IBGE do município para a UF informada.
 * Se não encontrar, devolve o valor original — nunca descarta informação.
 */
export async function canonicalCidade(
  uf: string | null | undefined,
  raw: string | null | undefined,
): Promise<string | null> {
  if (!raw) return raw ?? null
  if (!uf) return raw

  try {
    const idx = await loadIndex()
    const ufUp  = uf.toUpperCase()
    const ufTok = ufUp.toLowerCase()
    const n0    = normalizeCidadeNome(raw)

    // Variantes: com e sem sufixo " /UF" ("santos sp" → "santos")
    const variants = [n0]
    if (n0.endsWith(` ${ufTok}`) && n0.length > ufTok.length + 1) {
      variants.unshift(n0.slice(0, -(ufTok.length + 1)))
    }

    for (const v of variants) {
      const hit = idx.exact.get(`${ufUp}|${v}`)
      if (hit) return hit
    }
    for (const v of variants) {
      const hit = idx.noConn.get(`${ufUp}|${stripConnectors(v)}`)
      if (hit) return hit // null = ambíguo → segue p/ fuzzy
    }

    // Fuzzy: distância ≤1 sobre a forma sem conectores, candidato único na UF
    const candidatos = idx.porUf.get(ufUp) ?? []
    for (const v of variants) {
      const base = stripConnectors(v)
      if (base.length < 4) continue
      let best: string | null = null
      let ambiguo = false
      for (const cand of candidatos) {
        if (levenshtein(base, cand.normNoConn, 1) <= 1) {
          if (best !== null && best !== cand.nome) { ambiguo = true; break }
          best = cand.nome
        }
      }
      if (best && !ambiguo) return best
    }

    return raw
  } catch {
    return raw
  }
}
