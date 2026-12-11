/**
 * scripts/discover-portais.ts
 *
 * Descobre automaticamente portais de licitação de cada plataforma
 * e insere no banco via Prisma.
 *
 * Estratégias:
 *  - BLL:            scraping da lista pública de entidades
 *  - Licitar Digital: scraping do sitemap / página de municípios
 *  - Licitanet:      API pública de municípios
 *  - Betha:          teste de slug via lista IBGE
 *  - BbmNet:         scraping da lista de portais
 *
 * Execute: npx tsx scripts/discover-portais.ts [--plataforma BLL] [--uf SP] [--dry-run]
 */

import dotenv from "dotenv"
import { existsSync } from "fs"
import { PrismaClient } from "@prisma/client"

function loadEnvFiles() {
  const files = [".env.local", ".env", ".env.production"]
  for (const file of files) {
    if (!existsSync(file)) continue
    dotenv.config({ path: file })
  }
}
loadEnvFiles()

const prisma = new PrismaClient()

// ─── Argumentos CLI ────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
const DRY_RUN    = args.includes("--dry-run")
const UF_FILTER  = args.find(a => a.startsWith("--uf="))?.split("=")[1]?.toUpperCase()
const PLAT_FILTER = args.find(a => a.startsWith("--plataforma="))?.split("=")[1]?.toUpperCase()

// ─── Tipos ─────────────────────────────────────────────────────────────────────
interface PortalDiscovered {
  plataforma: string
  nome: string
  municipio?: string
  uf?: string
  baseUrl: string
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
async function fetchHtml(url: string, timeoutMs = 15_000): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    return await res.text()
  } catch {
    return null
  }
}

async function fetchJson(url: string, timeoutMs = 15_000): Promise<any> {
  try {
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim()
}

// ─── IBGE: lista de municípios ─────────────────────────────────────────────────
interface IbgeMunicipio {
  id: number
  nome: string
  microrregiao?: { mesorregiao?: { UF?: { sigla?: string } } } | null
  "regiao-imediata"?: { "regiao-intermediaria"?: { UF?: { sigla?: string } } } | null
}

async function getMunicipiosIBGE(uf?: string): Promise<Array<{ nome: string; uf: string; slug: string }>> {
  const url = uf
    ? `https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`
    : `https://servicodados.ibge.gov.br/api/v1/localidades/municipios`

  console.log(`  📡 Buscando municípios IBGE${uf ? ` (${uf})` : " (todos)"}...`)
  const data: IbgeMunicipio[] = await fetchJson(url, 30_000) ?? []

  return data
    .map(m => {
      const sigla =
        m.microrregiao?.mesorregiao?.UF?.sigla ??
        m["regiao-imediata"]?.["regiao-intermediaria"]?.UF?.sigla ??
        uf ?? ""
      return { nome: m.nome, uf: sigla, slug: slugify(m.nome) }
    })
    .filter(m => m.uf !== "")
}

// ─── BLL ───────────────────────────────────────────────────────────────────────
async function discoverBLL(ufFilter?: string): Promise<PortalDiscovered[]> {
  console.log("\n🔵 Descobrindo portais BLL Compras...")
  const found: PortalDiscovered[] = []

  // BLL tem uma API pública de entidades cadastradas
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

    console.log(`  ✓ API BLL respondeu: ${lista.length} entidades`)

    for (const ent of lista) {
      const nome    = ent.nomeEntidade ?? ent.nome ?? ent.razaoSocial ?? ""
      const uf      = (ent.uf ?? ent.estado ?? "").toUpperCase()
      const municipio = ent.municipio ?? ent.cidade ?? ""
      const cod     = ent.codigoEntidade ?? ent.id ?? ent.codigo ?? ""

      if (!nome || !cod) continue
      if (ufFilter && uf !== ufFilter) continue

      found.push({
        plataforma: "BLL",
        nome: `BLL – ${municipio || nome}/${uf}`,
        municipio: municipio || nome,
        uf,
        baseUrl: `https://bllcompras.com/Home/Licitacoes?codigoEntidade=${cod}`,
      })
    }
    break
  }

  // Fallback: scraping da página de busca de entidades
  if (found.length === 0) {
    console.log("  ⚠ API não respondeu, tentando scraping HTML...")
    const html = await fetchHtml("https://bllcompras.com/Home/Entidades")
    if (html) {
      // Extrai padrão: href="/Home/Licitacoes?codigoEntidade=XXXX"
      const re = /codigoEntidade=(\d+)[^"]*"[^>]*>([^<]+)</gi
      let m: RegExpExecArray | null
      while ((m = re.exec(html)) !== null) {
        const cod  = m[1]
        const nome = m[2].trim()
        if (!nome || nome.length < 3) continue
        found.push({
          plataforma: "BLL",
          nome: `BLL – ${nome}`,
          baseUrl: `https://bllcompras.com/Home/Licitacoes?codigoEntidade=${cod}`,
        })
      }
      console.log(`  ✓ Scraping HTML BLL: ${found.length} entidades`)
    }
  }

  return found
}

// ─── Licitar Digital ───────────────────────────────────────────────────────────
async function discoverLicitarDigital(ufFilter?: string): Promise<PortalDiscovered[]> {
  console.log("\n🟦 Descobrindo portais Licitar Digital...")
  const found: PortalDiscovered[] = []

  // Tenta API de clientes/portais públicos
  const apiEndpoints = [
    "https://www.licitardigital.com.br/api/v1/portais",
    "https://www.licitardigital.com.br/api/municipios",
    "https://www.licitardigital.com.br/api/clientes",
    "https://www.licitardigital.com.br/sitemap.xml",
  ]

  for (const url of apiEndpoints) {
    if (url.endsWith(".xml")) {
      // Parseia sitemap para extrair slugs de municípios
      const xml = await fetchHtml(url)
      if (!xml) continue
      const re = /https:\/\/www\.licitardigital\.com\.br\/([a-z0-9-]+)\/licitacoes/gi
      const slugs = new Set<string>()
      let m: RegExpExecArray | null
      while ((m = re.exec(xml)) !== null) slugs.add(m[1])

      if (slugs.size > 0) {
        console.log(`  ✓ Sitemap Licitar Digital: ${slugs.size} slugs`)
        for (const slug of slugs) {
          found.push({
            plataforma: "LICITAR_DIGITAL",
            nome: `Licitar Digital – ${slug}`,
            baseUrl: `https://www.licitardigital.com.br/${slug}`,
          })
        }
        break
      }
      continue
    }

    const data = await fetchJson(url)
    if (!data) continue
    const lista = Array.isArray(data) ? data : (data.data ?? data.portais ?? data.municipios ?? data.clientes ?? [])
    if (!Array.isArray(lista) || lista.length === 0) continue

    console.log(`  ✓ API Licitar Digital: ${lista.length} registros`)
    for (const item of lista) {
      const nome     = item.nome ?? item.municipio ?? item.nomeEntidade ?? ""
      const uf       = (item.uf ?? item.estado ?? "").toUpperCase()
      const slug     = item.slug ?? item.url ?? slugify(nome)
      const municipio = item.municipio ?? nome

      if (!nome || !slug) continue
      if (ufFilter && uf !== ufFilter) continue

      found.push({
        plataforma: "LICITAR_DIGITAL",
        nome: `Licitar Digital – ${municipio}${uf ? `/${uf}` : ""}`,
        municipio,
        uf: uf || undefined,
        baseUrl: `https://www.licitardigital.com.br/${slug}`,
      })
    }
    break
  }

  // Fallback: usa lista IBGE + testa existência do slug em paralelo
  if (found.length === 0) {
    console.log("  ⚠ API não respondeu. Testando slugs via IBGE (pode demorar)...")
    const municipios = await getMunicipiosIBGE(ufFilter)

    const CONCORRENCIA = 20
    let ok = 0
    for (let i = 0; i < municipios.length; i += CONCORRENCIA) {
      const lote = municipios.slice(i, i + CONCORRENCIA)
      const results = await Promise.all(lote.map(async (mun) => {
        const url = `https://www.licitardigital.com.br/${mun.slug}/licitacoes`
        try {
          const res = await fetch(url, {
            method: "HEAD",
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
            signal: AbortSignal.timeout(5_000),
          })
          if (res.ok || res.status === 200) {
            found.push({
              plataforma: "LICITAR_DIGITAL",
              nome: `Licitar Digital – ${mun.nome}/${mun.uf}`,
              municipio: mun.nome,
              uf: mun.uf,
              baseUrl: `https://www.licitardigital.com.br/${mun.slug}`,
            })
            return true
          }
        } catch { /* timeout — pula */ }
        return false
      }))
      ok += results.filter(Boolean).length
      process.stdout.write(`\r  ✓ ${ok} municípios encontrados... (${Math.min(i + CONCORRENCIA, municipios.length)}/${municipios.length})`)
    }
    console.log(`\n  ✓ Probe IBGE: ${found.length} municípios Licitar Digital`)
  }

  return found
}

// ─── Licitanet ─────────────────────────────────────────────────────────────────
async function discoverLicitanet(ufFilter?: string): Promise<PortalDiscovered[]> {
  console.log("\n🟣 Descobrindo portais Licitanet...")
  const found: PortalDiscovered[] = []

  const endpoints = [
    "https://www.licitanet.com.br/api/v1/municipios",
    "https://www.licitanet.com.br/api/entidades",
    "https://www.licitanet.com.br/api/clientes",
  ]

  for (const url of endpoints) {
    const data = await fetchJson(url)
    if (!data) continue
    const lista = Array.isArray(data) ? data : (data.data ?? data.municipios ?? data.entidades ?? [])
    if (!Array.isArray(lista) || lista.length === 0) continue

    console.log(`  ✓ API Licitanet: ${lista.length} registros`)
    for (const item of lista) {
      const nome      = item.nome ?? item.municipio ?? item.nomeEntidade ?? ""
      const uf        = (item.uf ?? item.estado ?? "").toUpperCase()
      const municipio = item.municipio ?? nome
      if (!nome) continue
      if (ufFilter && uf !== ufFilter) continue

      found.push({
        plataforma: "LICITANET",
        nome: `Licitanet – ${municipio}${uf ? `/${uf}` : ""}`,
        municipio,
        uf: uf || undefined,
        baseUrl: "https://www.licitanet.com.br",
      })
    }
    break
  }

  // Fallback: scraping do HTML da página principal
  if (found.length === 0) {
    const html = await fetchHtml("https://www.licitanet.com.br/municipios")
    if (html) {
      const re = /<option[^>]*value="([^"]+)"[^>]*>([^<]+)<\/option>/gi
      let m: RegExpExecArray | null
      while ((m = re.exec(html)) !== null) {
        const val  = m[1].trim()
        const nome = m[2].trim()
        if (!val || val === "" || nome.length < 3) continue
        const [municipio, uf] = nome.includes("/") ? nome.split("/") : [nome, ""]
        if (ufFilter && uf.trim().toUpperCase() !== ufFilter) continue
        found.push({
          plataforma: "LICITANET",
          nome: `Licitanet – ${nome.trim()}`,
          municipio: municipio.trim(),
          uf: uf.trim().toUpperCase() || undefined,
          baseUrl: "https://www.licitanet.com.br",
        })
      }
      console.log(`  ✓ Scraping HTML Licitanet: ${found.length} registros`)
    }
  }

  return found
}

// ─── Betha e-Compras ───────────────────────────────────────────────────────────
async function discoverBetha(ufFilter?: string): Promise<PortalDiscovered[]> {
  console.log("\n🟢 Descobrindo portais Betha e-Compras (Transparência Fly)...")
  const found: PortalDiscovered[] = []

  const BASE = "https://e-gov.betha.com.br/transparencia"
  const mainHtml = await fetchHtml(BASE + "/")
  if (!mainHtml) {
    console.log("  ⚠ Portal Betha não respondeu")
    return found
  }

  // Extrai código/canonical do portal após redirect
  const canonicalMatch = mainHtml.match(/action="\/transparencia\/([0-9]+-[0-9]+)\/main\.faces[^"]*"/)
  const portalCode = canonicalMatch?.[1] ?? "01037-173"
  const portalBase = `${BASE}/${portalCode}/`

  // Extrai valores dos estados: <option value="22">SC - Santa Catarina</option>
  const stateRe = /<option value="(\d+)">([A-Z]{2}) - [^<]+<\/option>/gi
  const states: Array<{ value: string; uf: string }> = []
  let m: RegExpExecArray | null
  while ((m = stateRe.exec(mainHtml)) !== null) {
    const value = m[1]
    const uf = m[2]
    if (ufFilter && uf !== ufFilter) continue
    states.push({ value, uf })
  }
  if (states.length === 0) {
    console.log("  ⚠ Não encontrou dropdown de estados")
    return found
  }

  // Extrai parâmetros fixos do form
  const viewState = mainHtml.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/)?.[1] ?? "j_id1"
  const jsfTree = mainHtml.match(/name="jsf_tree"[^>]*value="([^"]+)"/)?.[1] ?? "j_id1"
  const jsfViewId = mainHtml.match(/name="jsf_viewid"[^>]*value="([^"]+)"/)?.[1] ?? "/main.jsp"
  const bethaData = mainHtml.match(/name="BETHA_SERIALIZABLE_DATA"[^>]*value="([^"]+)"/)?.[1] ?? ""

  // ID dinâmico do botão A4J (ex: mainForm:j_id_jsp_873652077_7)
  const ajaxIdMatch = mainHtml.match(/A4J\.AJAX\.Submit\('mainForm',event,\{[^}]*'parameters':\{'([^']+)'/)
  const ajaxParam = ajaxIdMatch?.[1] ?? ""

  const actionMatch = mainHtml.match(/action="(\/transparencia\/[^"]+)"/)
  const actionUrl = actionMatch?.[1] ?? `/transparencia/${portalCode}/main.faces`
  const postUrl = actionUrl.startsWith("http") ? actionUrl : `https://e-gov.betha.com.br${actionUrl}`

  for (const state of states) {
    try {
      const body = new URLSearchParams({
        mainForm: "mainForm",
        "mainForm:estados": state.value,
        ...(ajaxParam ? { [ajaxParam]: ajaxParam } : {}),
        ...(bethaData ? { BETHA_SERIALIZABLE_DATA: bethaData } : {}),
        "javax.faces.ViewState": viewState,
        jsf_tree: jsfTree,
        jsf_viewid: jsfViewId,
      })

      const res = await fetch(postUrl, {
        method: "POST",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Content-Type": "application/x-www-form-urlencoded",
          "Faces-Request": "partial/ajax",
        },
        body: body.toString(),
        signal: AbortSignal.timeout(15_000),
      })
      if (!res.ok) continue
      const html = await res.text()

      // Extrai municípios: <option value="4446">Abdon Batista</option>
      const munRe = /<option value="(\d+)">([^<]+)<\/option>/gi
      let munMatch: RegExpExecArray | null
      while ((munMatch = munRe.exec(html)) !== null) {
        const nome = munMatch[2].trim()
        // Pula placeholders
        if (nome.toLowerCase().includes("selecione")) continue
        found.push({
          plataforma: "BETHA",
          nome: `Betha – ${nome}/${state.uf}`,
          municipio: nome,
          uf: state.uf,
          baseUrl: portalBase,
        })
      }
    } catch {
      /* timeout/erro de estado — continua */
    }
  }

  console.log(`\n  ✓ Betha: ${found.length} municípios encontrados`)
  return found
}

// ─── BbmNet ────────────────────────────────────────────────────────────────────
async function discoverBbmNet(ufFilter?: string): Promise<PortalDiscovered[]> {
  console.log("\n🟠 Descobrindo portais BbmNet...")
  const found: PortalDiscovered[] = []

  const endpoints = [
    "https://www.novobbmnet.com.br/api/municipios",
    "https://www.novobbmnet.com.br/api/portais",
    "https://www.novobbmnet.com.br/municipios",
  ]

  for (const url of endpoints) {
    const data = await fetchJson(url)
    if (!data) continue
    const lista = Array.isArray(data) ? data : (data.data ?? data.municipios ?? data.portais ?? [])
    if (!Array.isArray(lista) || lista.length === 0) continue

    console.log(`  ✓ API BbmNet: ${lista.length} registros`)
    for (const item of lista) {
      const nome      = item.nome ?? item.municipio ?? item.nomeEntidade ?? ""
      const uf        = (item.uf ?? item.estado ?? "").toUpperCase()
      const municipio = item.municipio ?? nome
      if (!nome) continue
      if (ufFilter && uf !== ufFilter) continue
      found.push({
        plataforma: "BBMNET",
        nome: `BbmNet – ${municipio}${uf ? `/${uf}` : ""}`,
        municipio,
        uf: uf || undefined,
        baseUrl: item.url ?? "https://www.novobbmnet.com.br",
      })
    }
    break
  }

  if (found.length === 0) {
    const html = await fetchHtml("https://www.novobbmnet.com.br")
    if (html) {
      const re = /href="(https?:\/\/[^"]*bbmnet[^"]*)"[^>]*>([^<]{3,})<\/a>/gi
      let m: RegExpExecArray | null
      while ((m = re.exec(html)) !== null) {
        found.push({
          plataforma: "BBMNET",
          nome: `BbmNet – ${m[2].trim()}`,
          baseUrl: m[1],
        })
      }
      console.log(`  ✓ Scraping HTML BbmNet: ${found.length} portais`)
    }
  }

  return found
}

// ─── DOU (Diário Oficial da União) ────────────────────────────────────────────
async function discoverDOU(): Promise<PortalDiscovered[]> {
  console.log("\n🔴 Descobrindo portal DOU (Diário Oficial da União)...")
  // O DOU é um único portal federal — não tem múltiplas instâncias por município
  return [{
    plataforma: "DOU",
    nome: "Diário Oficial da União — Seção 3",
    baseUrl: "https://www.in.gov.br/consulta/-/busca_avancada",
  }]
}

// ─── Comprasnet BA ────────────────────────────────────────────────────────────
async function discoverComprasnetBA(): Promise<PortalDiscovered[]> {
  console.log("\n🟢 Descobrindo portal Comprasnet BA...")
  return [{
    plataforma: "COMPRASNET_BA",
    nome: "Comprasnet Bahia",
    municipio: "Estado da Bahia",
    uf: "BA",
    baseUrl: "https://www.comprasnet.ba.gov.br",
  }]
}

// ─── Persistir no banco ────────────────────────────────────────────────────────
async function upsertPortais(portais: PortalDiscovered[]): Promise<{ criados: number; existentes: number }> {
  let criados = 0
  let existentes = 0

  for (const p of portais) {
    const existing = await prisma.portalScraperConfig.findFirst({
      where: { plataforma: p.plataforma as any, baseUrl: p.baseUrl },
    })
    if (existing) {
      existentes++
      continue
    }
    if (!DRY_RUN) {
      await prisma.portalScraperConfig.create({
        data: {
          plataforma: p.plataforma as any,
          nome:       p.nome,
          municipio:  p.municipio,
          uf:         p.uf,
          baseUrl:    p.baseUrl,
          isActive:   true,
        },
      })
    }
    criados++
    if (criados % 25 === 0) process.stdout.write(`\r  💾 ${criados} portais inseridos...`)
  }
  return { criados, existentes }
}

// ─── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  console.log("🚀 Descoberta automática de portais de licitação")
  console.log(`   Modo: ${DRY_RUN ? "DRY RUN (não insere)" : "PRODUÇÃO"}`)
  if (UF_FILTER)   console.log(`   Filtro UF: ${UF_FILTER}`)
  if (PLAT_FILTER) console.log(`   Filtro Plataforma: ${PLAT_FILTER}`)
  console.log()

  const totais: Record<string, { criados: number; existentes: number; descobertos: number }> = {}

  const run = async (nome: string, fn: () => Promise<PortalDiscovered[]>) => {
    if (PLAT_FILTER && !nome.includes(PLAT_FILTER)) return
    const portais = await fn()
    if (portais.length === 0) {
      console.log(`  ⚠ Nenhum portal encontrado para ${nome}`)
      totais[nome] = { descobertos: 0, criados: 0, existentes: 0 }
      return
    }
    console.log(`  → ${portais.length} portais descobertos`)
    const { criados, existentes } = await upsertPortais(portais)
    console.log(`  💾 ${criados} novos | ${existentes} já existiam`)
    totais[nome] = { descobertos: portais.length, criados, existentes }
  }

  await run("BLL",             () => discoverBLL(UF_FILTER))
  await run("LICITAR_DIGITAL", () => discoverLicitarDigital(UF_FILTER))
  await run("LICITANET",       () => discoverLicitanet(UF_FILTER))
  await run("BETHA",           () => discoverBetha(UF_FILTER))
  await run("BBMNET",          () => discoverBbmNet(UF_FILTER))
  await run("DOU",             () => discoverDOU())
  await run("COMPRASNET_BA",   () => discoverComprasnetBA())

  // ── Relatório final ──────────────────────────────────────────────────────────
  console.log("\n" + "═".repeat(60))
  console.log("📊 RELATÓRIO FINAL")
  console.log("═".repeat(60))
  let totalCriados = 0
  for (const [plat, stats] of Object.entries(totais)) {
    console.log(`  ${plat.padEnd(20)} descobertos: ${String(stats.descobertos).padStart(4)}  novos: ${String(stats.criados).padStart(4)}  existentes: ${stats.existentes}`)
    totalCriados += stats.criados
  }
  console.log("─".repeat(60))
  console.log(`  ${"TOTAL".padEnd(20)} novos inseridos: ${totalCriados}`)

  if (!DRY_RUN && totalCriados > 0) {
    const total = await prisma.portalScraperConfig.count()
    const ativos = await prisma.portalScraperConfig.count({ where: { isActive: true } })
    console.log(`\n  📦 Banco agora: ${total} portais (${ativos} ativos)`)
  }
  console.log(DRY_RUN ? "\n⚠ DRY RUN — nada foi inserido" : "\n✅ Concluído!")
}

main()
  .catch(e => { console.error("❌ Erro:", e); process.exit(1) })
  .finally(() => prisma.$disconnect())
