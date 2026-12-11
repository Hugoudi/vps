/**
 * POST /api/admin/portais/discover
 *
 * Dispara a descoberta automática de portais de licitação.
 * Parâmetros opcionais: { plataforma, uf, dryRun }
 */

import { NextRequest, NextResponse } from "next/server"
import { requireSuperAdmin } from "@/lib/auth"
import { prisma } from "@/lib/db"

export const runtime = "nodejs"
export const maxDuration = 300

type Plataforma = "BLL" | "LICITAR_DIGITAL" | "LICITANET" | "BETHA" | "BBMNET"

interface PortalDiscovered {
  plataforma: string
  nome: string
  municipio?: string
  uf?: string
  baseUrl: string
}

async function fetchJson(url: string, ms = 12_000): Promise<any> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
      signal: AbortSignal.timeout(ms),
    })
    if (!res.ok) return null
    return await res.json()
  } catch { return null }
}

async function fetchHtml(url: string, ms = 12_000): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
      signal: AbortSignal.timeout(ms),
    })
    if (!res.ok) return null
    return await res.text()
  } catch { return null }
}

function slugify(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "").trim()
}

async function getMunicipiosIBGE(uf: string): Promise<Array<{ nome: string; uf: string; slug: string }>> {
  const data = await fetchJson(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`, 20_000) ?? []
  return (data as any[]).map((m: any) => ({ nome: m.nome, uf, slug: slugify(m.nome) }))
}

// ── Descoberta por plataforma ──────────────────────────────────────────────────

async function discoverBLL(uf?: string): Promise<PortalDiscovered[]> {
  const found: PortalDiscovered[] = []
  const endpoints = [
    "https://bllcompras.com/api/entidade/listar",
    "https://bllcompras.com/Home/GetEntidades",
    "https://bllcompras.com/api/v1/entidades?pagina=1&tamanhoPagina=500",
  ]
  for (const url of endpoints) {
    const data = await fetchJson(url)
    if (!data) continue
    const lista = Array.isArray(data) ? data : (data.data ?? data.entidades ?? data.items ?? [])
    if (!Array.isArray(lista) || lista.length === 0) continue
    for (const ent of lista) {
      const nome = ent.nomeEntidade ?? ent.nome ?? ent.razaoSocial ?? ""
      const entUf = (ent.uf ?? ent.estado ?? "").toUpperCase()
      const municipio = ent.municipio ?? ent.cidade ?? nome
      const cod = ent.codigoEntidade ?? ent.id ?? ent.codigo ?? ""
      if (!nome || !cod) continue
      if (uf && entUf !== uf) continue
      found.push({ plataforma: "BLL", nome: `BLL – ${municipio}/${entUf}`, municipio, uf: entUf || undefined, baseUrl: `https://bllcompras.com/Home/Licitacoes?codigoEntidade=${cod}` })
    }
    if (found.length > 0) break
  }
  // fallback HTML
  if (found.length === 0) {
    const html = await fetchHtml("https://bllcompras.com/Home/Entidades")
    if (html) {
      const re = /codigoEntidade=(\d+)[^"]*"[^>]*>([^<]+)</gi
      let m: RegExpExecArray | null
      while ((m = re.exec(html)) !== null) {
        const cod = m[1]; const nome = m[2].trim()
        if (!nome || nome.length < 3) continue
        found.push({ plataforma: "BLL", nome: `BLL – ${nome}`, baseUrl: `https://bllcompras.com/Home/Licitacoes?codigoEntidade=${cod}` })
      }
    }
  }
  return found
}

async function discoverLicitarDigital(uf?: string): Promise<PortalDiscovered[]> {
  const found: PortalDiscovered[] = []
  const endpoints = [
    "https://www.licitardigital.com.br/api/v1/portais",
    "https://www.licitardigital.com.br/api/municipios",
    "https://www.licitardigital.com.br/api/clientes",
  ]
  for (const url of endpoints) {
    const data = await fetchJson(url)
    if (!data) continue
    const lista = Array.isArray(data) ? data : (data.data ?? data.portais ?? data.municipios ?? data.clientes ?? [])
    if (!Array.isArray(lista) || lista.length === 0) continue
    for (const item of lista) {
      const nome = item.nome ?? item.municipio ?? item.nomeEntidade ?? ""
      const itemUf = (item.uf ?? item.estado ?? "").toUpperCase()
      const slug = item.slug ?? item.url ?? slugify(nome)
      const municipio = item.municipio ?? nome
      if (!nome || !slug) continue
      if (uf && itemUf !== uf) continue
      found.push({ plataforma: "LICITAR_DIGITAL", nome: `Licitar Digital – ${municipio}${itemUf ? `/${itemUf}` : ""}`, municipio, uf: itemUf || undefined, baseUrl: `https://www.licitardigital.com.br/${slug}` })
    }
    if (found.length > 0) break
  }
  // fallback sitemap
  if (found.length === 0) {
    const xml = await fetchHtml("https://www.licitardigital.com.br/sitemap.xml")
    if (xml) {
      const re = /https:\/\/www\.licitardigital\.com\.br\/([a-z0-9-]+)\/licitacoes/gi
      const slugs = new Set<string>()
      let m: RegExpExecArray | null
      while ((m = re.exec(xml)) !== null) slugs.add(m[1])
      for (const s of slugs) found.push({ plataforma: "LICITAR_DIGITAL", nome: `Licitar Digital – ${s}`, baseUrl: `https://www.licitardigital.com.br/${s}` })
    }
  }
  return found
}

async function discoverLicitanet(uf?: string): Promise<PortalDiscovered[]> {
  const found: PortalDiscovered[] = []
  const endpoints = ["https://www.licitanet.com.br/api/v1/municipios", "https://www.licitanet.com.br/api/entidades"]
  for (const url of endpoints) {
    const data = await fetchJson(url)
    if (!data) continue
    const lista = Array.isArray(data) ? data : (data.data ?? data.municipios ?? data.entidades ?? [])
    if (!Array.isArray(lista) || lista.length === 0) continue
    for (const item of lista) {
      const nome = item.nome ?? item.municipio ?? ""
      const itemUf = (item.uf ?? item.estado ?? "").toUpperCase()
      const municipio = item.municipio ?? nome
      if (!nome) continue
      if (uf && itemUf !== uf) continue
      found.push({ plataforma: "LICITANET", nome: `Licitanet – ${municipio}${itemUf ? `/${itemUf}` : ""}`, municipio, uf: itemUf || undefined, baseUrl: "https://www.licitanet.com.br" })
    }
    if (found.length > 0) break
  }
  return found
}

async function discoverBetha(uf?: string): Promise<PortalDiscovered[]> {
  const found: PortalDiscovered[] = []
  const ufs = uf ? [uf] : ["SC", "RS", "PR", "MG"]
  for (const u of ufs) {
    const municipios = await getMunicipiosIBGE(u)
    // Testa em lotes de 10 paralelos para não sobrecarregar
    for (let i = 0; i < municipios.length; i += 10) {
      const batch = municipios.slice(i, i + 10)
      const results = await Promise.allSettled(
        batch.map(async (mun) => {
          const url = `https://${mun.slug}.e-gov.betha.com.br`
          try {
            const res = await fetch(url, { method: "HEAD", headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(4_000), redirect: "follow" })
            if (res.ok || res.status === 200 || res.status === 301 || res.status === 302) {
              return { plataforma: "BETHA", nome: `Betha – ${mun.nome}/${mun.uf}`, municipio: mun.nome, uf: mun.uf, baseUrl: url } as PortalDiscovered
            }
          } catch { /* timeout */ }
          return null
        })
      )
      for (const r of results) {
        if (r.status === "fulfilled" && r.value) found.push(r.value)
      }
    }
  }
  return found
}

// ── Upsert ────────────────────────────────────────────────────────────────────
async function upsertPortais(portais: PortalDiscovered[], dryRun: boolean) {
  let criados = 0; let existentes = 0
  for (const p of portais) {
    const exists = await prisma.portalScraperConfig.findFirst({ where: { plataforma: p.plataforma as any, baseUrl: p.baseUrl } })
    if (exists) { existentes++; continue }
    if (!dryRun) {
      await prisma.portalScraperConfig.create({ data: { plataforma: p.plataforma as any, nome: p.nome, municipio: p.municipio, uf: p.uf, baseUrl: p.baseUrl, isActive: true } })
    }
    criados++
  }
  return { criados, existentes }
}

// ── Handler ───────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const [, err] = await requireSuperAdmin()
  if (err) return err

  const body = await req.json().catch(() => ({}))
  const { plataforma, uf, dryRun = false } = body as { plataforma?: Plataforma; uf?: string; dryRun?: boolean }

  const stats: Record<string, { descobertos: number; criados: number; existentes: number }> = {}

  const run = async (nome: string, fn: () => Promise<PortalDiscovered[]>) => {
    if (plataforma && nome !== plataforma) return
    const portais = await fn()
    const { criados, existentes } = await upsertPortais(portais, dryRun)
    stats[nome] = { descobertos: portais.length, criados, existentes }
  }

  await run("BLL",             () => discoverBLL(uf))
  await run("LICITAR_DIGITAL", () => discoverLicitarDigital(uf))
  await run("LICITANET",       () => discoverLicitanet(uf))
  await run("BETHA",           () => discoverBetha(uf))

  const totalCriados = Object.values(stats).reduce((s, v) => s + v.criados, 0)
  const totalBanco   = await prisma.portalScraperConfig.count()
  const totalAtivos  = await prisma.portalScraperConfig.count({ where: { isActive: true } })

  return NextResponse.json({ ok: true, dryRun, stats, totalCriados, banco: { total: totalBanco, ativos: totalAtivos } })
}
