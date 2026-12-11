/**
 * GET /api/declaracoes/html
 *
 * Retorna uma página HTML completa e formatada para impressão contendo
 * as declarações selecionadas, pré-preenchidas com os dados da empresa
 * e, opcionalmente, da licitação.
 *
 * Query params:
 *   companyId  — ID da empresa (obrigatório)
 *   bidId      — ID do Bid (opcional, para preencher dados do pregão)
 *   tipos      — lista separada por vírgula dos tipos de declaração:
 *                menor | habilitacao | proposta_independente | idoneidade |
 *                meeppe | servidor | vistoria_nao | lei_anticorrupcao
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"

export const runtime = "nodejs"

// ─── Helpers ──────────────────────────────────────────────────────────────────

function f(v: string | null | undefined) {
  return v ?? ""
}

function hoje(): string {
  return new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  })
}

// ─── Templates de declaração ──────────────────────────────────────────────────

function decl_menor(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE PROTEÇÃO AO TRABALHO DO MENOR</h2>
  <p>
    ${f(c.name)}, inscrita no CNPJ/MF sob o nº ${f(c.cnpj)}, com sede
    ${endCompl(c)}, doravante denominada simplesmente LICITANTE,
    por intermédio de seu representante legal, o(a) Sr.(a) <strong>${f(c.representanteNome)}</strong>,
    ${f(c.representanteNacionalidade) ? f(c.representanteNacionalidade) + ", " : ""}${f(c.representanteEstadoCivil) ? f(c.representanteEstadoCivil) + ", " : ""}portador(a) da Carteira de Identidade
    nº ${f(c.representanteRg)}${f(c.representanteRgOrgao) ? " " + f(c.representanteRgOrgao) : ""} e do CPF/MF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong>, para fins do disposto no inciso V do art. 68 da Lei nº 14.133/2021,
    em cumprimento ao Edital do <em>${edital}</em> promovido por ${orgao}, que:
  </p>
  <p style="margin-left:20px">
    I – não emprega menor de dezoito anos em trabalho noturno, perigoso ou insalubre;<br>
    II – não emprega menor de dezesseis anos.
  </p>
  <p>
    Ressalva: o emprega menor, a partir de quatorze anos, na condição de aprendiz?
    ( ) Sim &nbsp;&nbsp; ( ) Não.
  </p>
  ${assinatura(c)}
</div>`
}

function decl_habilitacao(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE HABILITAÇÃO E VERACIDADE DE INFORMAÇÕES</h2>
  <p>
    ${f(c.name)}, inscrita no CNPJ/MF sob o nº ${f(c.cnpj)}, com sede
    ${endCompl(c)}, por intermédio de seu representante legal,
    Sr.(a) <strong>${f(c.representanteNome)}</strong>,
    portador(a) da Carteira de Identidade nº ${f(c.representanteRg)}${f(c.representanteRgOrgao) ? " " + f(c.representanteRgOrgao) : ""}
    e do CPF/MF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong>, sob as penas da lei, que:
  </p>
  <p style="margin-left:20px">
    a) cumpre plenamente os requisitos de habilitação exigidos no Edital do <em>${edital}</em> promovido por ${orgao};<br>
    b) as informações e documentos apresentados são verdadeiros e autênticos;<br>
    c) não está impedida de contratar com a Administração Pública, não foi declarada inidônea
       por qualquer ente da Federação, não está suspensa de participar de licitações ou de
       contratar com o órgão promotor do certame;<br>
    d) não possui, em seu quadro de pessoal, servidor público do órgão ou entidade contratante
       exercendo funções de gerência, administração ou tomada de decisão.
  </p>
  ${assinatura(c)}
</div>`
}

function decl_proposta_independente(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE ELABORAÇÃO INDEPENDENTE DE PROPOSTA</h2>
  <p>
    ${f(c.name)}, CNPJ nº ${f(c.cnpj)}, por intermédio de seu representante legal
    Sr.(a) <strong>${f(c.representanteNome)}</strong>, CPF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong>, para fins do <em>${edital}</em> – ${orgao}, que:
  </p>
  <p style="margin-left:20px">
    a) a proposta foi elaborada de forma independente, que seu conteúdo não foi comunicado,
       combinado, discutido ou de qualquer forma ajustado com outros participantes, potenciais
       participantes ou terceiros, com o objetivo de limpar, restringir ou eliminar a competição;<br>
    b) a proposta apresentada é legítima e que não há acordo que configure prática colusiva,
       combinação ou ajuste de propostas, preços, condições, vantagens, entre os participantes
       desta ou de qualquer outra licitação, passada, presente ou futura;<br>
    c) o representante legal da empresa está autorizado a assinar esta declaração e a proposta
       comercial em nome da empresa.
  </p>
  ${assinatura(c)}
</div>`
}

function decl_idoneidade(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE IDONEIDADE E AUSÊNCIA DE FATOS IMPEDITIVOS</h2>
  <p>
    ${f(c.name)}, inscrita no CNPJ/MF sob o nº ${f(c.cnpj)}, com sede
    ${endCompl(c)}, por intermédio de seu representante legal,
    Sr.(a) <strong>${f(c.representanteNome)}</strong>,
    portador(a) da Carteira de Identidade nº ${f(c.representanteRg)}${f(c.representanteRgOrgao) ? " " + f(c.representanteRgOrgao) : ""}
    e do CPF/MF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong>, sob as penas da lei, para os fins do <em>${edital}</em> promovido por ${orgao}, que:
  </p>
  <p style="margin-left:20px">
    a) não foi declarada inidônea para licitar ou contratar com nenhum órgão público federal,
       estadual, distrital ou municipal;<br>
    b) não está suspensa de participar de licitação ou de contratar com a Administração Pública;<br>
    c) não tem impedimento legal para licitar ou contratar com a Administração Pública;<br>
    d) inexiste fato superveniente impeditivo à habilitação;<br>
    e) até a presente data, inexistem fatos impeditivos para sua habilitação no presente processo
       licitatório, estando ciente da obrigatoriedade de declarar ocorrências posteriores.
  </p>
  ${assinatura(c)}
</div>`
}

function decl_meeppe(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE ENQUADRAMENTO COMO ME/EPP</h2>
  <p>
    ${f(c.name)}, CNPJ nº ${f(c.cnpj)}, com sede ${endCompl(c)},
    por intermédio de seu administrador e representante legal, Sr.(a) <strong>${f(c.representanteNome)}</strong>,
    portador(a) do CPF/MF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong>, sob as penas da lei, para os fins do <em>${edital}</em> – ${orgao}, que:
  </p>
  <p style="margin-left:20px">
    a) é Microempresa (ME) ou Empresa de Pequeno Porte (EPP) nos termos da Lei Complementar
       nº 123, de 14 de dezembro de 2006, e suas alterações, tendo direito aos benefícios
       previstos nesta lei nos procedimentos licitatórios;<br>
    b) não se enquadra em nenhuma das hipóteses de exclusão do regime diferenciado previstas
       no art. 3º, § 4º da referida lei;<br>
    c) não possui nenhum dos impedimentos previstos no § 4º do artigo 3º da LC 123/2006.
  </p>
  ${assinatura(c)}
</div>`
}

function decl_servidor(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE AUSÊNCIA DE VÍNCULO COM SERVIDOR PÚBLICO</h2>
  <p>
    ${f(c.name)}, CNPJ nº ${f(c.cnpj)}, com sede ${endCompl(c)},
    por intermédio de seu representante legal, Sr.(a) <strong>${f(c.representanteNome)}</strong>,
    portador(a) do CPF/MF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong>, para fins do <em>${edital}</em> promovido por ${orgao}, que:
  </p>
  <p style="margin-left:20px">
    a) não possui em seus quadros societários, técnicos ou funcionais, servidor(es) do quadro
       de pessoal de órgãos ou entidades da Administração Pública direta ou indireta,
       inclusive os pertencentes ao quadro do órgão promotor do certame, nem parentes em
       linha reta ou colateral até o 3º grau desses servidores;<br>
    b) não existe qualquer relação de parentesco entre os sócios, administradores ou
       colaboradores desta empresa e membros da comissão de licitação, do pregoeiro,
       de sua equipe de apoio ou de dirigentes do órgão contratante.
  </p>
  ${assinatura(c)}
</div>`
}

function decl_vistoria_nao(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE DISPENSA DE VISTORIA</h2>
  <p>
    ${f(c.name)}, CNPJ nº ${f(c.cnpj)}, por intermédio de seu representante legal
    Sr.(a) <strong>${f(c.representanteNome)}</strong>, CPF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong> para fins do <em>${edital}</em> promovido por ${orgao} que:
  </p>
  <p style="margin-left:20px">
    a) tem pleno conhecimento das condições para execução do objeto licitado,
       estando ciente de todas as peculiaridades e detalhes do local da prestação
       dos serviços/fornecimento, optando por declinar da realização de vistoria;<br>
    b) assume inteira responsabilidade por quaisquer erros ou omissões decorrentes
       da falta de vistoria, não cabendo qualquer acréscimo de preço por
       desconhecimento das condições do local.
  </p>
  ${assinatura(c)}
</div>`
}

function decl_lei_anticorrupcao(c: any, edital: string, orgao: string) {
  return `
<div class="declaracao">
  <h2>DECLARAÇÃO DE CONFORMIDADE COM A LEI ANTICORRUPÇÃO</h2>
  <p>
    ${f(c.name)}, CNPJ nº ${f(c.cnpj)}, com sede ${endCompl(c)},
    por intermédio de seu representante legal, Sr.(a) <strong>${f(c.representanteNome)}</strong>,
    portador(a) do CPF/MF nº ${f(c.representanteCpf)},
    <strong>DECLARA</strong>, para fins do <em>${edital}</em> – ${orgao}, que:
  </p>
  <p style="margin-left:20px">
    a) conhece e cumpre a Lei nº 12.846/2013 (Lei Anticorrupção) e seus regulamentos;<br>
    b) não praticou, não pratica e compromete-se a não praticar atos lesivos à Administração
       Pública, previstos no art. 5º da Lei nº 12.846/2013;<br>
    c) não há investigação, processo administrativo ou judicial em curso, transitado em
       julgado ou concluído, enquadrando-se nas condutas descritas nessa lei;<br>
    d) possui políticas internas de integridade, compliance e combate à corrupção adequadas
       ao porte e às atividades da empresa.
  </p>
  ${assinatura(c)}
</div>`
}

// ─── Auxiliares de formatting ─────────────────────────────────────────────────

function endCompl(c: any): string {
  const partes = [
    f(c.endereco),
    f(c.numero) ? `nº ${f(c.numero)}` : null,
    f(c.bairro),
    f(c.cep) ? `CEP ${f(c.cep)}` : null,
    f(c.cidade)
      ? `${f(c.cidade)}${f(c.uf) ? "/" + f(c.uf) : ""}`
      : f(c.uf) || null,
  ]
    .filter(Boolean)
    .join(", ")
  return partes || "endereço não informado"
}

function assinatura(c: any) {
  return `
  <div class="assinatura">
    <p>${f(c.cidade) || "_______________________"}, ${hoje()}.</p>
    <br><br>
    <div class="linha-assinatura">________________________________________</div>
    <p><strong>${f(c.representanteNome) || f(c.name)}</strong></p>
    <p>${f(c.representanteCargo) || "Representante Legal"}</p>
    <p>${f(c.name)}</p>
    <p>CNPJ: ${f(c.cnpj)}</p>
  </div>`
}

// ─── Mapa de tipos → funções ──────────────────────────────────────────────────

const TIPOS: Record<string, (c: any, edital: string, orgao: string) => string> = {
  menor: decl_menor,
  habilitacao: decl_habilitacao,
  proposta_independente: decl_proposta_independente,
  idoneidade: decl_idoneidade,
  meeppe: decl_meeppe,
  servidor: decl_servidor,
  vistoria_nao: decl_vistoria_nao,
  lei_anticorrupcao: decl_lei_anticorrupcao,
}

// ─── CSS base ─────────────────────────────────────────────────────────────────

const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 11pt;
  color: #000;
  padding: 15mm 20mm;
  line-height: 1.6;
}
h2 {
  font-size: 12pt;
  text-align: center;
  text-transform: uppercase;
  margin-bottom: 14px;
  letter-spacing: .5px;
}
.declaracao {
  margin-bottom: 0;
  padding: 20px 0;
}
p {
  margin-bottom: 10px;
  text-align: justify;
}
.assinatura {
  margin-top: 40px;
  text-align: center;
}
.linha-assinatura {
  display: inline-block;
  margin-bottom: 4px;
}
@media print {
  body { padding: 8mm 12mm; }
  @page { margin: 10mm; size: A4; }
  .declaracao { page-break-after: always; }
  .declaracao:last-child { page-break-after: avoid; }
}
`

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const { searchParams } = req.nextUrl
  const companyId = searchParams.get("companyId")
  const bidId = searchParams.get("bidId") ?? undefined
  const tiposRaw = searchParams.get("tipos") ?? ""

  if (!companyId) {
    return NextResponse.json({ error: "companyId obrigatório" }, { status: 400 })
  }

  const tipos = tiposRaw
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t in TIPOS)

  if (tipos.length === 0) {
    return NextResponse.json({ error: "Nenhum tipo válido selecionado" }, { status: 400 })
  }

  // Buscar empresa (verificar que pertence à org do usuário)
  const company = await prisma.company.findFirst({
    where: { id: companyId, organizationId: user.organizationId ?? undefined },
  })
  if (!company) {
    return NextResponse.json({ error: "Empresa não encontrada" }, { status: 404 })
  }

  // Buscar bid opcional
  let edital = "PREGÃO ELETRÔNICO"
  let orgao = "ÓRGÃO LICITANTE"
  if (bidId) {
    const bid = await prisma.bid.findFirst({
      where: { id: bidId, organizationId: user.organizationId ?? undefined },
    })
    if (bid) {
      const partes: string[] = []
      if (bid.numeroEdital) partes.push(`Edital nº ${bid.numeroEdital}`)
      if (bid.ano) partes.push(`/${bid.ano}`)
      if (bid.numeroProcesso) partes.push(` – Proc. ${bid.numeroProcesso}`)
      edital = partes.length ? partes.join("") : edital
      orgao = bid.orgao || orgao
    }
  }

  // Gerar blocos HTML de cada declaração
  const blocos = tipos
    .map((tipo) => TIPOS[tipo](company, edital, orgao))
    .join('\n<hr style="border:none;border-top:2px dashed #ccc;margin:10px 0">\n')

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Declarações – ${f(company.name)}</title>
  <style>${CSS}</style>
</head>
<body>
  ${blocos}
  <script>
    // Auto-abre diálogo de impressão ao carregar
    window.addEventListener('load', () => window.print());
  </script>
</body>
</html>`

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  })
}
