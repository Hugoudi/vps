/**
 * lib/platforms.ts
 *
 * Mapa de plataformas/portais de licitação → label amigável + logo.
 * O PNCP não retorna o nome da plataforma, apenas `linkSistemaOrigem`,
 * então o match é feito por fragmentos do hostname da URL de origem
 * (ou pelo nome da plataforma, quando disponível).
 *
 * Ordem importa: entradas mais específicas devem vir antes das genéricas
 * (ex.: "compras.mg.gov.br" antes de "compras").
 */

export interface PortalInfo {
  key: string
  label: string
  /** Caminho em /public (pode ser null quando ainda não temos o logo) */
  logo: string | null
  /** Fragmentos (lowercase) casados contra hostname ou nome da plataforma */
  matches: string[]
}

const PORTALS: PortalInfo[] = [
  {
    key: "compras-mg",
    label: "Compras MG",
    logo: "/portais/comprasmg.jpg",
    matches: ["compras.mg.gov.br"],
  },
  {
    key: "licitacoes-e-bb",
    label: "Licitações-E BB",
    logo: "/portais/licitacoes-e-bb.jpg",
    matches: ["licitacoes-e.bb.com.br", "licitacoes-e"],
  },
  {
    key: "comprasnet",
    label: "ComprasNet",
    logo: "/portais/comprasnet.ico",
    matches: ["comprasnet.gov.br", "comprasnet"],
  },
  {
    key: "compras-gov",
    label: "Compras.gov.br",
    logo: "/portais/comprasgov.jpg",
    matches: ["compras.gov.br", "compras.datasus", "cnetmobile"],
  },
  {
    key: "portal-compras-publicas",
    label: "Portal de Compras Públicas",
    logo: "/portais/portalcompraspublicas.jpg",
    matches: ["portaldecompraspublicas", "portal de compras publicas"],
  },
  {
    key: "bec-sp",
    label: "BEC/SP",
    logo: "/portais/becsp.ico",
    matches: ["bec.sp.gov.br"],
  },
  {
    key: "bbmnet",
    label: "BBMNET",
    logo: "/portais/bbmnet.jpg",
    matches: ["bbmnet"],
  },
  {
    key: "bll",
    label: "BLL Compras",
    logo: "/portais/bll.jpg",
    matches: ["bllcompras", "bll"],
  },
  {
    key: "licitar-digital",
    label: "Licitar Digital",
    logo: "/portais/licitardigital.jpg",
    matches: ["licitardigital", "licitar digital"],
  },
  {
    key: "licitanet",
    label: "Licitanet",
    logo: "/portais/licitanet.jpg",
    matches: ["licitanet"],
  },
  {
    key: "licita-mais-brasil",
    label: "Licita + Brasil",
    logo: "/portais/licitamaisbrasil.jpg",
    matches: ["licitamaisbrasil", "licitabrasil", "licita + brasil", "licita+brasil"],
  },
  {
    key: "br-conectado",
    label: "BR Conectado",
    logo: "/portais/brconectado.jpg",
    matches: ["brconectado", "br conectado"],
  },
  {
    key: "bnc",
    label: "BNC",
    logo: "/portais/bnc.jpg",
    matches: ["bnccompras", "bolsa nacional de compras"],
  },
  {
    key: "licitacon",
    label: "LicitaCon - TCE-RS",
    logo: "/portais/licitacon.jpg",
    matches: ["licitacon"],
  },
  {
    key: "procergs",
    label: "PROCERGS",
    logo: "/portais/procergs.png",
    matches: ["procergs"],
  },
  {
    key: "fiorilli",
    label: "Fiorilli",
    logo: "/portais/fiorilli.png",
    matches: ["fiorilli"],
  },
  {
    key: "betha",
    label: "Betha",
    logo: null,
    matches: ["betha"],
  },
  {
    key: "pncp",
    label: "PNCP",
    logo: "/portais/pncp.ico",
    matches: ["pncp.gov.br", "pncp"],
  },
  {
    key: "dou",
    label: "Diário Oficial da União",
    logo: "/portais/dou.png",
    matches: ["in.gov.br", "imprensa nacional", "dou"],
  },
  {
    key: "comprasnet-ba",
    label: "Comprasnet BA",
    logo: "/portais/comprasnetba.jpg",
    matches: ["comprasnet3.ba.gov.br", "comprasnet ba"],
  },
  {
    key: "transparencia-municipal",
    label: "Transparência Municipal",
    logo: null,
    matches: ["megasofttransparencia", "sigmix", "transparencia.municipal", "portaltransparencia"],
  },
  {
    key: "compras-rs",
    label: "Compras RS",
    logo: null,
    matches: ["compras.rs.gov.br", "compras rs"],
  },
  {
    key: "compras-es",
    label: "Compras ES",
    logo: null,
    matches: ["compras.es.gov.br", "compras es"],
  },
  {
    key: "compras-go",
    label: "Compras GO",
    logo: null,
    matches: ["compras.go.gov.br", "compras go"],
  },
  {
    key: "siga-rj",
    label: "SIGA-RJ",
    logo: null,
    matches: ["compras.rj.gov.br", "siga rj", "siga-rj"],
  },
  {
    key: "portal-caixa",
    label: "Portal Caixa",
    logo: null,
    matches: ["caixa.gov.br", "portal caixa"],
  },

  {
    key: "publicenter",
    label: "Publicenter",
    logo: "/portais/publicenter.png",
    matches: ["publicenter"],
  },
  {
    key: "campo-florido",
    label: "Campo Florido",
    logo: null,
    matches: ["campoflorido.mg.gov.br"],
  },
  {
    key: "rio-paranaiba",
    label: "Rio Paranaíba",
    logo: null,
    matches: ["rioparanaiba.mg.gov.br"],
  },
  {
    key: "patos-de-minas",
    label: "Patos de Minas",
    logo: null,
    matches: ["patosdeminas.mg.gov.br"],
  },
  {
    key: "conquista-mg",
    label: "Conquista MG",
    logo: null,
    matches: ["conquista.mg.gov.br"],
  },
  {
    key: "coromandel",
    label: "Coromandel",
    logo: null,
    matches: ["coromandel.mg.gov.br"],
  },
  {
    key: "tupaciguara",
    label: "Tupaciguara",
    logo: null,
    matches: ["tupaciguara.mg.gov.br"],
  },
]

function normalize(source: string): string {
  let s = source.trim().toLowerCase()
  // Se parecer URL, extrai o hostname
  if (s.includes("://") || s.startsWith("www.")) {
    try {
      s = new URL(s.includes("://") ? s : `https://${s}`).hostname
    } catch {
      /* mantém string original */
    }
  }
  return s.replace(/^www\./, "")
}

/** Remove tudo que não é letra/número (para casar "LICITAR_DIGITAL", "licitacoes-e", etc.) */
function squash(s: string): string {
  return s.replace(/[^a-z0-9]/g, "")
}

/**
 * Resolve informações do portal a partir de uma URL (linkSistemaOrigem),
 * do nome da plataforma ou do enum PortalPlataforma. Retorna null se não reconhecer.
 */
export function getPortalInfo(source: string | null | undefined): PortalInfo | null {
  if (!source) return null
  const s = normalize(source)
  if (!s) return null
  const sq = squash(s)
  for (const portal of PORTALS) {
    if (portal.matches.some((m) => s.includes(m) || sq.includes(squash(m)))) return portal
  }
  return null
}

/**
 * Label de fallback a partir do hostname (comportamento antigo do alerts).
 */
export function getPortalFallbackLabel(source: string): string {
  try {
    const host = normalize(source)
    return host.split(".")[0].toUpperCase() || "Portal"
  } catch {
    return "Portal"
  }
}
