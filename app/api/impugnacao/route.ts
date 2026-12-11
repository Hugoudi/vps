/**
 * GET  /api/impugnacao           — lista impugnações da org
 * POST /api/impugnacao/gerar     — gera nova impugnação com IA
 */

import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { requirePermission } from "@/lib/auth"
import { checkAiLimit } from "@/lib/ai-limit"
import OpenAI from "openai"
import { buildJurisprudenciaContext } from "@/lib/impugnacao-knowledge"

export const runtime = "nodejs"

// ─── GET — lista impugnações ──────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const [user, err] = await requirePermission("canViewBids")
  if (err) return err

  const orgId = user.organizationId
  if (!orgId) return NextResponse.json({ impugnacoes: [] })

  const impugnacoes = await prisma.impugnacao.findMany({
    where: { organizationId: orgId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      createdAt: true,
      tituloEdital: true,
      orgao: true,
      numeroEdital: true,
      motivoUsuario: true,
      status: true,
    },
  })

  return NextResponse.json({ impugnacoes })
}

// ─── POST — gera impugnação com IA ───────────────────────────────────────────

export async function POST(req: NextRequest) {
  const [user, err] = await requirePermission("canCreateBids")
  if (err) return err

  const orgId = user.organizationId
  if (!orgId) return NextResponse.json({ error: "Sem organização" }, { status: 403 })

  const aiLimit = await checkAiLimit(orgId)
  if (!aiLimit.allowed) {
    return NextResponse.json({ error: `Limite de IA atingido (${aiLimit.used}/${aiLimit.limit} análises este mês). Faça upgrade do plano.`, ai_limit_reached: true }, { status: 429 })
  }

  const body = await req.json()
  const {
    licitacaoId,
    motivoUsuario,
    editalTexto,
    tituloEdital,
    orgao,
    numeroEdital,
    // Array de tipos ex: ["RESTRICAO_COMPETITIVIDADE", "HABILITACAO_DESPROPORCIONAL"]
    tiposImpugnacao = [] as string[],
  } = body

  if (!motivoUsuario?.trim()) {
    return NextResponse.json({ error: "Descreva os pontos que deseja questionar na impugnação." }, { status: 400 })
  }

  // Buscar texto do edital se licitacaoId fornecido
  let textoEdital = editalTexto ?? ""
  let editalInfo = { tituloEdital: tituloEdital ?? "", orgao: orgao ?? "", numeroEdital: numeroEdital ?? "" }

  if (licitacaoId) {
    const lic = await prisma.licitacoes.findFirst({
      where: { id: licitacaoId },
      include: {
        importJob: {
          include: { fileAsset: { select: { textExtracted: true }, take: 1 } },
        },
      },
    })
    if (lic) {
      editalInfo.tituloEdital = tituloEdital ?? lic.resumoCompleto?.slice(0, 200) ?? ""
      editalInfo.orgao = (lic as any).orgao ?? orgao ?? ""
      editalInfo.numeroEdital = lic.numeroEdital ?? numeroEdital ?? ""
      if (!textoEdital && lic.importJob?.fileAsset?.[0]?.textExtracted) {
        textoEdital = lic.importJob.fileAsset[0].textExtracted.slice(0, 60000)
      }
      if (!textoEdital && lic.resumoCompleto) {
        textoEdital = lic.resumoCompleto
      }
    }
  }

  if (!textoEdital?.trim()) {
    return NextResponse.json({ error: "Nenhum texto do edital encontrado. Cole o texto ou importe o edital primeiro." }, { status: 400 })
  }

  // Montar bloco de jurisprudência relevante
  const jurisprudenciaCtx = buildJurisprudenciaContext(tiposImpugnacao)

  // Chamar IA
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    return NextResponse.json({ error: "OpenAI não configurada." }, { status: 503 })
  }

  const baseURL = process.env.OPENAI_BASE_URL
  const client = new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) })

  const systemPrompt = `Você é um advogado sênior especializado em Direito Administrativo e Licitações Públicas, com ampla prática na elaboração de impugnações ao edital perante órgãos públicos federais, estaduais e municipais.

Seu papel é redigir uma IMPUGNAÇÃO AO EDITAL tecnicamente perfeita, com:
• Linguagem formal jurídica brasileira
• Citação precisa de artigos de lei (Lei 14.133/2021 prioritariamente; Lei 8.666/1993 quando aplicável)
• Citação de acórdãos e súmulas REAIS dos tribunais fornecidos no contexto abaixo
• Identificação pontual de cada vício, ilegalidade ou irregularidade
• Pedidos conclusivos claros e específicos

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
ESTRUTURA OBRIGATÓRIA DO DOCUMENTO:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. CABEÇALHO
   Ao: [indicar autoridade responsável pelo certame]
   Órgão: [nome do órgão licitante]
   Processo/Edital: [número e modalidade]
   Assunto: IMPUGNAÇÃO AO EDITAL

2. DA QUALIFICAÇÃO DO IMPUGNANTE
   [NOME_EMPRESA], pessoa jurídica de direito privado, inscrita no CNPJ/MF sob o nº [CNPJ], com sede à [ENDEREÇO], neste ato representada por [REPRESENTANTE], portador do CPF nº [CPF_REPRESENTANTE], vem, respeitosamente, à presença de Vossa Senhoria, com fundamento no art. 164 da Lei nº 14.133/2021 [ou art. 41, §1°, da Lei 8.666/93, se aplicável], apresentar IMPUGNAÇÃO AO EDITAL, pelas razões de fato e de direito a seguir expostas.

3. DOS FATOS
   Breve histórico da licitação e identificação das irregularidades encontradas.

4. DO DIREITO — FUNDAMENTOS JURÍDICOS
   Para CADA ponto impugnado, estruture assim:

   4.1. [Título do vício — ex: "Da Ilegal Restrição à Competitividade"]
   4.1.1. Da cláusula impugnada
          Transcrição literal ou referência à cláusula/item do edital
   4.1.2. Da ilegalidade
          Explicação clara do vício, com o princípio violado
   4.1.3. Do embasamento legal
          Artigos de lei aplicáveis
   4.1.4. Da jurisprudência
          Citar pelo menos 2 acórdãos/súmulas reais dos tribunais
   4.1.5. Do pedido específico
          O que exatamente se pede para corrigir

5. DOS PEDIDOS
   Diante do exposto, requer [NOME_EMPRESA]:
   I.   [pedido 1]
   II.  [pedido 2]
   III. Que seja notificada a empresa impugnante sobre a decisão;
   IV.  Que sejam suspensos os prazos do certame até a apreciação desta impugnação.

6. ENCERRAMENTO
   [CIDADE], [DATA]
   [REPRESENTANTE]
   [CNPJ]
   [NOME_EMPRESA]

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
FUNDAMENTOS JURÍDICOS PARA USO (baseie-se nestas decisões reais):
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${jurisprudenciaCtx}

REGRAS CRÍTICAS:
• Use APENAS os acórdãos fornecidos acima — nunca invente números de acórdão
• Cite os artigos de lei com o número exato
• Se a lei aplicável for a 8.666/93 (licitação antiga), cite-a; se for a 14.133/2021, cite-a — não misture sem justificativa
• Mantenha os placeholders [NOME_EMPRESA], [CNPJ], [REPRESENTANTE], [CIDADE] — nunca os substitua
• O texto deve estar pronto para protocolo, apenas com substituição dos placeholders`

  const userPrompt = `EDITAL (texto extraído):
${
    textoEdital.length > 40000
      ? textoEdital.slice(0, 20000) + "\n\n[...trecho central omitido...]\n\n" + textoEdital.slice(-8000)
      : textoEdital
  }

PONTOS QUE A EMPRESA QUER QUESTIONAR / IMPUGNAR:
${motivoUsuario}

Redija a impugnação completa, formal, seguindo exatamente a estrutura definida.`

  let textoGerado = ""
  const modelUsado = "gpt-4o"
  try {
    const completion = await client.chat.completions.create({
      model: modelUsado,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.2,
      max_tokens: 8192,
    }, { timeout: 180000 })

    textoGerado = completion.choices[0]?.message?.content ?? ""

    if (completion.usage) {
      await prisma.aiUsageLog.create({
        data: {
          organizationId: orgId,
          userId: user.id,
          action: "IMPUGNACAO",
          model: modelUsado,
          promptTokens: completion.usage.prompt_tokens ?? 0,
          completionTokens: completion.usage.completion_tokens ?? 0,
          totalTokens: completion.usage.total_tokens ?? 0,
        },
      }).catch(() => {})
    }
  } catch (e: any) {
    return NextResponse.json({ error: "Erro ao chamar IA: " + (e?.message ?? "timeout") }, { status: 502 })
  }

  if (!textoGerado.trim()) {
    return NextResponse.json({ error: "IA não retornou resultado. Tente novamente." }, { status: 502 })
  }

  // Salvar no banco
  const impugnacao = await prisma.impugnacao.create({
    data: {
      organizationId: orgId,
      licitacaoId: licitacaoId ?? null,
      tituloEdital: editalInfo.tituloEdital || null,
      orgao: editalInfo.orgao || null,
      numeroEdital: editalInfo.numeroEdital || null,
      motivoUsuario,
      textoGerado,
      status: "GERADA",
    },
  })

  return NextResponse.json({ impugnacao }, { status: 201 })
}
