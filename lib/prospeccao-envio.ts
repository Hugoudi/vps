/**
 * Núcleo de prospecção por email — compartilhado entre:
 *   - POST /api/licitantes/prospeccao-pncp/enviar-emails (disparo manual pela UI)
 *   - POST /api/cron/prospeccao-diaria (disparo automático diário)
 *
 * Envia emails de parabéns para fornecedores homologados em contratos de uma data.
 * Usa os dados enriquecidos (email do CNPJ ou email extraído do PDF).
 *
 * Requer configuração de envio via variáveis de ambiente:
 *   - EMAIL_PROVIDER: "resend" | "brevo" | "mock" (padrão: resend)
 *   - RESEND_API_KEY: chave da API do Resend (free tier: 100 emails/dia)
 *   - BREVO_API_KEY: chave da API do Brevo (fallback)
 *   - EMAIL_REMETENTE_NOME: nome do remetente (padrão: "LiciteAgora")
 *   - EMAIL_REMETENTE_EMAIL: email do remetente (padrão: onboarding@liciteagora.com.br)
 */

import { prisma } from "@/lib/db";
import { trackEmailSent } from "@/lib/funnel-db";
import { prospectFrom, prospectReplyTo } from "@/lib/prospect-sender";
import { preflightEmail } from "@/lib/email-preflight";
import { tiposFilter } from "@/lib/ata-empenho";
import { extractPncpPdfData } from "@/lib/enrich-cnpj";

// ── helpers ────────────────────────────────────────────────────────────────────

function fmtCurrency(v?: number | null) {
  if (v == null || Number.isNaN(v)) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(v);
}

// A4: throttle entre disparos para proteger reputação de envio.
// Padrão 400ms (~150 emails/min). Ajustável via EMAIL_THROTTLE_MS.
const THROTTLE_MS = Math.max(100, parseInt(process.env.EMAIL_THROTTLE_MS ?? "400", 10));
// Limite diário de disparos (proteção contra free tier). 0 = sem limite.
const DAILY_LIMIT = Math.max(0, parseInt(process.env.EMAIL_DAILY_LIMIT ?? "0", 10));

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Probe SMTP real (RCPT handshake) — só funciona local, porta 25.
// Retorna: "ok" (mailbox confirmado) | "bounce" | "catchall" |
// "disposable" | "transient" (timeout/bloqueio — retry depois)
async function verificarMailboxSmtp(email: string): Promise<string> {
  try {
    const { createRequire } = await import("module");
    const req = createRequire(process.cwd() + "/lib/x.js");
    const { verifyEmail } = req("./email-verifier/verifyEmail.js");
    const r = await verifyEmail(email);
    if (!r?.checks) return "transient";
    if (r.checks.disposable) return "disposable";
    if (r.checks.catch_all) return "catchall";
    if (r.checks.mailbox_exists === true || r.checks.mailbox_exists === "true") return "ok";
    if (r.checks.mailbox_exists === false || r.checks.mailbox_exists === "false") return "bounce";
    if (!r.checks.mx_found || !r.checks.smtp_connectable) return "bounce";
    return "transient";
  } catch {
    return "transient"; // falha do probe não é prova de mailbox morto
  }
}

function fmtDate(s?: Date | string | null) {
  if (!s) return "—";
  const d = typeof s === "string" ? new Date(s) : s;
  return d.toLocaleDateString("pt-BR");
}

function fmtCnpj(cnpj: string): string {
  const c = cnpj.replace(/\D/g, "");
  if (c.length !== 14) return cnpj;
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12, 14)}`;
}

// ── template de email ─────────────────────────────────────────────────────────

interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
  campaign?: string;
  source?: string;
  provider?: string;
}

export async function buildEmail(row: any, signupLink: string, todosDocs: any[] = [row]): Promise<EmailPayload | null> {
  const email = row.pdfEmailExtraido || row.emailFornecedor;
  if (!email) return null;

  // Documentos extras do mesmo fornecedor no dia (row = maior valor, em destaque)
  const extras        = todosDocs.filter((d) => d.id !== row.id);
  const totalDocs     = todosDocs.length;
  const valorTotalDocs = todosDocs.reduce((s, d) => s + (d.valorGlobal ?? 0), 0);

  const nomeEmpresa   = row.nomeFornecedor || "Empresa";
  const orgaoNome     = row.nomeOrgao || "Órgão Público";
  const orgaoUf       = row.ufOrgao || "";
  const orgaoMunicipio = row.municipioOrgao || "";
  const valor         = row.valorGlobal ?? 0;
  const objeto        = (row.objeto || "Contrato público").substring(0, 300) + ((row.objeto || "").length > 300 ? "..." : "");
  const dataPub       = fmtDate(row.dataPublicacao);

  // ── DADOS REAIS DO ÓRGÃO (geram urgência e credibilidade) ──
  const cnpjOrgao = row.cnpjOrgao || null;
  const anoAtual = new Date().getFullYear();
  const inicioAno = new Date(`${anoAtual}-01-01T00:00:00.000Z`);

  // Busca todos os contratos do mesmo órgão no cache PNCP
  const [contratosOrgao, contratosEmpresaOrgao, fornecedoresConcorrentes] = await Promise.all([
    // Total de contratos e valor comprado pelo órgão no ano
    cnpjOrgao ? prisma.pncpContratoCache.aggregate({
      where: { cnpjOrgao, dataPublicacao: { gte: inicioAno } },
      _count: { _all: true },
      _sum: { valorGlobal: true },
    }) : Promise.resolve({ _count: { _all: 0 }, _sum: { valorGlobal: 0 } }),

    // Quantos contratos esta empresa ja tem com este órgão
    cnpjOrgao && row.cnpjFornecedor ? prisma.pncpContratoCache.aggregate({
      where: {
        cnpjOrgao,
        cnpjFornecedor: row.cnpjFornecedor,
      },
      _count: { _all: true },
      _sum: { valorGlobal: true },
    }) : Promise.resolve({ _count: { _all: 0 }, _sum: { valorGlobal: 0 } }),

    // Quantos fornecedores diferentes vendem para o mesmo órgão (concorrentes)
    cnpjOrgao ? prisma.pncpContratoCache.groupBy({
      by: ["cnpjFornecedor"],
      where: {
        cnpjOrgao,
        cnpjFornecedor: { not: null },
        NOT: row.cnpjFornecedor ? { cnpjFornecedor: row.cnpjFornecedor } : undefined,
        dataPublicacao: { gte: inicioAno },
      },
      _count: { _all: true },
      _sum: { valorGlobal: true },
      orderBy: { _sum: { valorGlobal: "desc" } },
      take: 5,
    }) : Promise.resolve([]),
  ]);

  const totalContratosOrgao = contratosOrgao._count._all || 0;
  const valorTotalOrgao = contratosOrgao._sum.valorGlobal || 0;
  const contratosEmpresa = contratosEmpresaOrgao._count._all || 0;
  const valorEmpresa = contratosEmpresaOrgao._sum.valorGlobal || 0;
  const totalConcorrentes = fornecedoresConcorrentes.length;
  // Nomes dos concorrentes não vão mais no primeiro contato (soa como vigilância) — só o total agregado.

  // Trunca nome do orgao para o card azul (evita quebrar layout)
  const orgaoNomeCurto = orgaoNome.length > 40 ? orgaoNome.substring(0, 37) + "..." : orgaoNome;
  // CTA único — curiosidade direta ("ver tudo" = o painel pronto que o email promete)
  const ctaTexto = "Quero ver tudo →";
  // Saudação por primeiro nome (nome fantasia quando houver)
  const primeiroNome = (row.nomeFantasiaFornecedor || nomeEmpresa)
    .trim().split(/\s+/)[0]
    .toLowerCase()
    .replace(/^./, (c: string) => c.toUpperCase());
  // B2: subject segmentado por contexto do contrato
  // Math.max(0,…) — empenho de vigência de 1 dia chegava como "-1 dias"
  const diasVigencia = row.dataVigenciaFim
    ? Math.max(0, Math.ceil((new Date(row.dataVigenciaFim).getTime() - Date.now()) / 86400000))
    : null;
  const venceEmTxt = diasVigencia === 0 ? "hoje" : `${diasVigencia} dias`;
  const valorFmt = fmtCurrency(valor);

  // Copy condicional por tipo de documento:
  // Ata (99) = habilitação, não venda — "homologada em contrato" seria enganoso
  // e perderia a melhor isca (carona sem nova licitação).
  // Empenho (9) = reserva orçamentária confirmando a compra.
  const tipoNomeLower = (row.tipoContratoNome || row.pdfTipoDocumento || "").toLowerCase();
  // IDs reais do PNCP neste endpoint: 7=Empenho, 8=Outros, 5=Termo de Adesão
  // (carona em ata). O nome é a fonte de verdade — IDs variam por endpoint.
  const isAta     = tipoNomeLower.includes("ata de registro")
                 || tipoNomeLower.includes("adesão") || tipoNomeLower.includes("adesao");
  const isEmpenho = row.tipoContratoId === 7 || row.tipoContratoId === 9
                 || tipoNomeLower.includes("empenho");
  const docFrase  = isAta
    ? `acaba de ser habilitada em uma Ata de Registro de Preços — a partir de agora, qualquer órgão público pode comprar de vocês por carona, sem nova licitação`
    : isEmpenho
      ? `acaba de receber uma Nota de Empenho — o órgão reservou o orçamento e a compra está confirmada`
      : `acaba de ser homologada em um contrato público`;
  const cardTitulo = isAta
    ? "Dados da Ata de Registro de Preços"
    : isEmpenho ? "Dados do Empenho" : "Dados do Contrato Homologado";
  const valorLabel = isAta ? "Valor total da Ata" : isEmpenho ? "Valor empenhado" : "Valor do Contrato";

  const subject =
    extras.length > 0
      ? `${nomeEmpresa}: ${totalDocs} registros publicados hoje no PNCP — total ${fmtCurrency(valorTotalDocs)}`
      : isAta
        ? `${nomeEmpresa} entrou na Ata de Registro de Preços de ${orgaoNome}`
        : isEmpenho
          ? `${orgaoNome} emitiu empenho de ${valorFmt} para ${nomeEmpresa}`
          : diasVigencia !== null && diasVigencia <= 60
            ? `Contrato de ${nomeEmpresa} com ${orgaoNome} vence ${venceEmTxt === "hoje" ? "hoje" : `em ${venceEmTxt}`}`
            : valor >= 100000
              ? `${nomeEmpresa} foi homologada em contrato de ${valorFmt} com ${orgaoNome}`
              : `${nomeEmpresa} foi homologada em contrato público com ${orgaoNome}`;
  const numContrato   = row.numeroContratoEmpenho || row.pdfNumeroDocumento || row.numeroControlePNCP;
  const tipoContrato  = row.tipoContratoNome || row.pdfTipoDocumento || "Contrato";
  const vigenciaInicio = fmtDate(row.dataVigenciaInicio || row.pdfVigenciaInicio);
  const vigenciaFim   = fmtDate(row.dataVigenciaFim || row.pdfVigenciaFim);
  const cnpjFornecedor = row.cnpjFornecedor ? fmtCnpj(row.cnpjFornecedor) : "";
  const cnaeDescricao = row.cnaeDescricaoFornecedor || "";
  const totalItens    = row.totalItensCompra ?? 0;
  const appUrl        = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";
  const unsubLink     = `${appUrl}/api/email/unsubscribe?e=${Buffer.from(email, "utf-8").toString("base64url")}`;
  // Honeypot anti-scanner: link invisível — hit marca o email como scanner
  const hpLink        = `${appUrl}/api/email/hp?e=${Buffer.from(email, "utf-8").toString("base64url")}`;

  // Formata local do órgão
  const localOrgao = [orgaoMunicipio, orgaoUf].filter(Boolean).join(" / ");

  const text = `Olá, ${primeiroNome} —

Somos uma empresa de gestão de licitações e contratos públicos: monitoramos o PNCP todos os dias, encontramos os editais do seu segmento e entregamos tudo num painel — atas, empenhos, concorrentes e preços praticados.

Escrevi porque vimos que a ${nomeEmpresa} ${docFrase}.

Os dados são públicos (Lei 14.133/2021) — seu e-mail consta do cadastro. Não compramos listas.

${cardTitulo.toUpperCase()}:
Órgão: ${orgaoNome}${localOrgao ? ` (${localOrgao})` : ""}
Tipo: ${tipoContrato}
Valor: ${valorFmt}
Objeto: ${objeto}
${numContrato ? `Nº: ${numContrato}\n` : ""}${vigenciaInicio !== "—" || vigenciaFim !== "—" ? `Vigência: ${vigenciaInicio} a ${vigenciaFim}\n` : ""}${diasVigencia !== null && diasVigencia <= 60 ? `Vence ${venceEmTxt === "hoje" ? "hoje" : `em ${venceEmTxt}`}\n` : ""}Publicado em: ${dataPub}
${cnpjFornecedor ? `CNPJ: ${cnpjFornecedor}\n` : ""}
${extras.length > 0 ? `E não foi só esse — hoje saíram ${totalDocs} registros pra sua empresa, ${fmtCurrency(valorTotalDocs)} no total:
${extras.slice(0, 8).map((d) => {
  const tipo = d.tipoContratoNome || d.pdfTipoDocumento || "Documento";
  const num = d.numeroContratoEmpenho || d.pdfNumeroDocumento;
  return `- ${tipo} | ${(d.nomeOrgao || "Órgão público").substring(0, 60)} | ${fmtCurrency(d.valorGlobal)}${num ? ` | Nº ${num}` : ""}`;
}).join("\n")}
` : ""}
${contratosEmpresa > 1 ? `Sua empresa já tem ${contratosEmpresa} contratos com este órgão (${fmtCurrency(valorEmpresa)} no total). ` : ""}${totalContratosOrgao > 0 ? `Só em ${anoAtual}, ${orgaoNomeCurto} publicou ${totalContratosOrgao} contratos — ${fmtCurrency(valorTotalOrgao)} em compras, divididos entre ${totalConcorrentes} fornecedores.` : ""}

Organizamos tudo isso num painel pronto pra você: os próximos editais deste e de outros órgãos, concorrentes e preços praticados.

QUERO VER TUDO (dossiê completo aberto por 24 horas):
${signupLink}

Dúvida? Responde este email que a gente ajuda.

Abraço,
Equipe LiciteAgora

---
LiciteAgora · CNPJ 59.829.237/0001-22 · Cacoal/RO · contato@liciteagora.com.br
${appUrl}

Descadastrar: ${unsubLink}
`.trim();

  // Helper para linhas do card de dados
  const cardRow = (label: string, value: string, isLarge = false) => `
    <tr>
      <td style="padding:12px 0;border-top:1px solid rgba(255,255,255,0.08);">
        <p style="margin:0;color:#8a93a8;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;font-weight:600;">${label}</p>
        <p style="margin:4px 0 0;color:#e8ecf4;font-size:${isLarge ? "24px" : "14px"};${isLarge ? "font-weight:700;color:#38d9a9;" : "line-height:1.5;"}">${value}</p>
      </td>
    </tr>
  `;

  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background:#033872;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#033872;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="background:#02264b;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.08);">
          <!-- Header com logo (navy = fundo oficial da logo, se funde) -->
          <tr>
            <td style="background:#033872;padding:28px 40px;text-align:center;border-bottom:1px solid rgba(255,255,255,0.08);">
              <img src="${appUrl}/logo_oficial.png" alt="LiciteAgora" style="max-width:200px;height:auto;margin:0 auto;display:block;" />
            </td>
          </tr>
          <tr>
            <td style="background:#011d3a;padding:16px 40px;text-align:center;">
              <p style="margin:0;color:#38d9a9;font-size:12px;font-weight:500;letter-spacing:0.5px;text-transform:uppercase;">Inteligencia de Licitacoes Publicas</p>
            </td>
          </tr>
          <!-- Banner Black Friday -->
          <tr>
            <td style="padding:0;line-height:0;">
              <a href="${signupLink}">
                <img src="${appUrl}/black-friday-banner.jpg" alt="Black Friday LiciteAgora: plano completo de R$ 197 por R$ 97/mes ou R$ 780/ano - promocao valida ate 30/11" width="600" style="width:100%;max-width:600px;height:auto;display:block;border:0;" />
              </a>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px 40px;">

              <!-- Saudação + gancho: o dado real vem primeiro -->
              <p style="margin:0 0 16px;color:#e8ecf4;font-size:16px;font-weight:700;line-height:1.4;">
                Olá, ${primeiroNome} —
              </p>
              <!-- Apresentação: quem somos e o que fazemos, antes do dossiê -->
              <p style="margin:0 0 20px;color:#c3cad9;font-size:14px;line-height:1.7;">
                Somos uma <strong style="color:#e8ecf4;">empresa de gestão de licitações e contratos públicos</strong>: monitoramos o PNCP todos os dias, encontramos os editais do seu segmento e entregamos tudo num painel — atas, empenhos, concorrentes e preços praticados.
              </p>
              <p style="margin:0 0 20px;color:#c3cad9;font-size:14px;line-height:1.7;">
                Escrevemos porque vimos que a <strong style="color:#38d9a9;">${nomeEmpresa}</strong> ${docFrase}.
                ${extras.length > 0
                  ? `E não foi só esse: hoje saíram <strong>${totalDocs} registros</strong> pra sua empresa, somando <strong style="color:#38d9a9;">${fmtCurrency(valorTotalDocs)}</strong>.`
                  : ""}
              </p>
              <p style="margin:0 0 24px;color:#8a93a8;font-size:12px;line-height:1.6;">
                Os dados são públicos do PNCP (Lei 14.133/2021) — seu e-mail consta do cadastro. Não compramos listas.
              </p>

              <!-- Card Dados do Contrato -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#011d3a;border-radius:12px;padding:24px;margin-bottom:24px;border:1px solid rgba(255,255,255,0.08);">
                <tr>
                  <td style="padding:0 0 12px;border-bottom:1px solid rgba(255,255,255,0.08);">
                    <p style="margin:0;color:#8a93a8;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;font-weight:600;">${cardTitulo}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 0 12px;">
                    <p style="margin:0;color:#8a93a8;font-size:11px;text-transform:uppercase;letter-spacing:0.5px;font-weight:600;">Órgão Contratante</p>
                    <p style="margin:4px 0 0;color:#e8ecf4;font-size:16px;font-weight:600;">${orgaoNome}</p>
                    ${localOrgao ? `<p style="margin:4px 0 0;color:#8a93a8;font-size:13px;">${localOrgao}</p>` : ""}
                  </td>
                </tr>
                ${cardRow("Tipo", tipoContrato)}
                ${cardRow(valorLabel, fmtCurrency(valor), true)}
                ${cardRow("Objeto", objeto)}
                ${numContrato ? cardRow(isAta ? "Número da Ata" : isEmpenho ? "Número do Empenho" : "Número do Contrato", numContrato) : ""}
                ${vigenciaInicio !== "—" || vigenciaFim !== "—" ? cardRow("Vigência", `${vigenciaInicio} a ${vigenciaFim}`) : ""}
                ${diasVigencia !== null && diasVigencia <= 60 ? cardRow("⚠ Vence", venceEmTxt === "hoje" ? "hoje" : `em ${venceEmTxt}`) : ""}
                ${cardRow("Publicado em", dataPub)}
                ${cnpjFornecedor ? cardRow("CNPJ", cnpjFornecedor) : ""}
                ${cnaeDescricao ? cardRow("Atividade (CNAE)", cnaeDescricao) : ""}
                ${totalItens > 0 ? cardRow("Itens da Compra", `${totalItens} itens`) : ""}
              </table>

              ${extras.length > 0 ? `
              <!-- Outros registros do mesmo fornecedor no dia -->
              <table width="100%" cellpadding="0" cellspacing="0" style="background:rgba(56,217,169,0.07);border:1px solid rgba(56,217,169,0.22);border-radius:12px;padding:20px;margin-bottom:24px;">
                <tr>
                  <td style="padding:0 0 8px;">
                    <p style="margin:0;color:#38d9a9;font-size:14px;font-weight:700;">
                      Sua empresa teve ${totalDocs} registros publicados hoje
                    </p>
                    <p style="margin:4px 0 0;color:#9ee8cf;font-size:13px;">
                      Total do dia: <strong>${fmtCurrency(valorTotalDocs)}</strong>
                    </p>
                  </td>
                </tr>
                ${extras.slice(0, 8).map((d) => {
                  const tipo = d.tipoContratoNome || d.pdfTipoDocumento || "Documento";
                  const num = d.numeroContratoEmpenho || d.pdfNumeroDocumento;
                  return `
                <tr>
                  <td style="padding:10px 0;border-top:1px solid rgba(56,217,169,0.15);">
                    <p style="margin:0;font-size:13px;color:#e8ecf4;font-weight:600;">${tipo} — ${fmtCurrency(d.valorGlobal)}</p>
                    <p style="margin:2px 0 0;font-size:12px;color:#8a93a8;">${(d.nomeOrgao || "").substring(0, 60)}${num ? ` · Nº ${num}` : ""}</p>
                  </td>
                </tr>`;
                }).join("")}
                ${extras.length > 8 ? `
                <tr>
                  <td style="padding:10px 0 0;border-top:1px solid rgba(56,217,169,0.15);">
                    <p style="margin:0;font-size:12px;color:#8a93a8;">+ ${extras.length - 8} outros registros — todos disponíveis no seu painel</p>
                  </td>
                </tr>` : ""}
              </table>` : ""}

              ${totalContratosOrgao > 0 ? `
              <!-- Prova do órgão — texto corrido, sem card pesado -->
              <p style="margin:0 0 20px;color:#c3cad9;font-size:14px;line-height:1.7;">
                Só em ${anoAtual}, ${orgaoNomeCurto} publicou
                <strong style="color:#e8ecf4;">${totalContratosOrgao} contratos</strong> —
                <strong style="color:#38d9a9;">${fmtCurrency(valorTotalOrgao)}</strong> em compras,
                divididos entre ${totalConcorrentes} fornecedores.
                ${contratosEmpresa > 1 ? `Sua empresa já tem <strong style="color:#e8ecf4;">${contratosEmpresa}</strong> deles (${fmtCurrency(valorEmpresa)}).` : ""}
              </p>` : ""}

              <p style="margin:0 0 14px;color:#c3cad9;font-size:14px;line-height:1.7;">
                Organizamos tudo isso num painel pronto pra você — os próximos editais deste
                e de outros órgãos, concorrentes e preços praticados, direto do PNCP.
              </p>

              <!-- Arsenal do painel — o lead clica querendo ver tudo isso -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;background:#011d3a;border:1px solid rgba(255,255,255,0.08);border-radius:10px;">
                <tr><td style="padding:14px 16px;">
                  <p style="margin:0 0 10px;color:#38d9a9;font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase;">Tudo que o painel faz por você</p>
                  <table width="100%" cellpadding="0" cellspacing="0" style="font-size:12px;color:#c3cad9;line-height:1.5;">
                    ${[
                      ["Radar diário","editais do seu segmento"],
                      ["IA que lê o edital","itens, prazos e riscos"],
                      ["Preço praticado","quanto o concorrente vende"],
                      ["Mapa de concorrentes","quem ganha, onde e por quanto"],
                      ["PCA antecipado","a compra antes do edital"],
                      ["Elaboração de propostas","com preço de referência"],
                      ["Atas e empenhos","acompanhados até a entrega"],
                      ["Certidões sob controle","alerta de vencimento"],
                      ["Declarações e impugnações","peças prontas"],
                      ["Painel de desempenho","propostas e pipeline"],
                    ].map((f, i) => `${i % 2 === 0 ? "<tr>" : ""}
                      <td style="padding:3px ${i % 2 === 0 ? "6px" : "0"} 3px 0;vertical-align:top;width:50%;"><span style="display:inline-block;width:14px;height:14px;border:1.5px solid #38d9a9;border-radius:4px;color:#38d9a9;font-size:11px;font-weight:800;line-height:12px;text-align:center;vertical-align:middle;margin-right:6px;">✓</span><strong style="color:#e8ecf4;">${f[0]}</strong> — ${f[1]}</td>
                    ${i % 2 === 1 ? "</tr>" : ""}`).join("")}
                  </table>
                  <p style="margin:14px 0 0;color:#e8ecf4;font-size:13px;text-align:center;">
                    🔥 <strong style="color:#f07a0a;">BLACK FRIDAY:</strong> <s style="color:#8a93a8;">R$ 197</s> <strong style="color:#38d9a9;font-size:17px;">R$ 97/mês</strong> ou <strong style="color:#38d9a9;font-size:17px;">R$ 780/ano</strong> (R$ 65/mês) — <strong style="color:#e8ecf4;">plano completo</strong>: radar, IA, atas, empenhos e financeiro. Só até 30/11.
                  </p>
                </td></tr>
              </table>

              <!-- CTA único — depois de toda a prova -->
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;">
                <tr>
                  <td style="text-align:center;">
                    <a href="${signupLink}" style="display:inline-block;background:#f07a0a;color:#ffffff;text-decoration:none;padding:14px 36px;border-radius:10px;font-size:15px;font-weight:700;box-shadow:0 8px 24px -8px rgba(240,122,10,0.5);">
                      ${ctaTexto}
                    </a>
                    <p style="margin:10px 0 0;color:#8a93a8;font-size:11px;">
                      Seu dossiê completo fica aberto por <strong style="color:#e8ecf4;">24 horas</strong> — depois, só no painel.
                    </p>
                  </td>
                </tr>
              </table>

              <p style="margin:0 0 18px;color:#8a93a8;font-size:12px;line-height:1.6;text-align:center;">
                Dúvida? Responde este email que a gente ajuda.
              </p>

              <p style="margin:0;color:#e8ecf4;font-size:14px;line-height:1.6;">
                Abraço,<br/>
                <strong style="color:#38d9a9;">Equipe LiciteAgora</strong>
              </p>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="background:#011d3a;padding:24px 40px;text-align:center;border-top:1px solid rgba(255,255,255,0.08);">
              <img src="${appUrl}/logo_oficial.png" alt="LiciteAgora" style="max-width:120px;height:auto;margin:0 auto 12px;display:block;opacity:0.9;background:#033872;padding:6px 10px;border-radius:8px;" />
              <p style="margin:0 0 8px;color:#c3cad9;font-size:12px;line-height:1.6;">
                <strong style="color:#ffffff;">LiciteAgora</strong> · CNPJ 59.829.237/0001-22 · Cacoal/RO<br/>
                <a href="mailto:contato@liciteagora.com.br" style="color:#c3cad9;text-decoration:none;">contato@liciteagora.com.br</a>
              </p>
              <p style="margin:0 0 8px;color:#8a93a8;font-size:11px;line-height:1.5;">
                Voce recebeu este email porque sua empresa foi identificada em um contrato publico (PNCP).<br/>
                Dados publicos do Portal Nacional de Contratacoes Publicas.
              </p>
              <p style="margin:0 0 8px;color:#525b70;font-size:11px;">
                <a href="${unsubLink}" style="color:#8a93a8;text-decoration:underline;">Descadastrar</a>
                &nbsp;&middot;&nbsp; <a href="${appUrl}/privacidade" style="color:#8a93a8;text-decoration:underline;">Privacidade</a>
                &nbsp;&middot;&nbsp; <a href="${appUrl}/termos" style="color:#8a93a8;text-decoration:underline;">Termos</a>
              </p>
              <p style="margin:0;color:#525b70;font-size:11px;">&copy; ${new Date().getFullYear()} LiciteAgora - Inteligencia de Licitacoes Publicas</p>
            </td>
          </tr>
        </table>
        <a href="${hpLink}" style="display:none;mso-hide:all;font-size:0;line-height:0;max-height:0;overflow:hidden;" aria-hidden="true" tabindex="-1">.</a>
      </td>
    </tr>
  </table>
</body>
</html>
`.trim();

  return { to: email, subject, html, text };
}

// ── provedores de envio ────────────────────────────────────────────────────────

async function sendEmailBrevo(payload: EmailPayload): Promise<{ ok: boolean; id?: string; error?: string }> {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) return { ok: false, error: "BREVO_API_KEY não configurada" };

  const fromName  = process.env.EMAIL_REMETENTE_NOME  || "LiciteAgora";
  const fromEmail = process.env.EMAIL_REMETENTE_EMAIL || "onboarding@liciteagora.com.br";
  const replyTo   = prospectReplyTo();
  const appUrl    = process.env.NEXT_PUBLIC_APP_URL   || "https://www.liciteagora.com.br";
  const unsubUrl  = `${appUrl}/api/email/unsubscribe?e=${Buffer.from(payload.to, "utf-8").toString("base64url")}`;

  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify({
        sender:      { name: fromName, email: fromEmail },
        to:          [{ email: payload.to }],
        subject:     payload.subject,
        htmlContent: payload.html,
        textContent: payload.text,
        ...(replyTo ? { replyTo: { email: replyTo } } : {}),
        headers: {
          "List-Unsubscribe":        `<${unsubUrl}>`,
          "List-Unsubscribe-Post":   "List-Unsubscribe=One-Click",
        },
      }),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => "Erro Brevo");
      return { ok: false, error: err };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, id: data.messageId ?? undefined };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

async function sendEmailMock(payload: EmailPayload): Promise<{ ok: boolean; id?: string; error?: string }> {
  // Modo teste: só loga, não envia
  console.log("[MOCK EMAIL]");
  console.log("  To:", payload.to);
  console.log("  Subject:", payload.subject);
  console.log("  Text:", payload.text.slice(0, 200) + "...");
  return { ok: true, id: "mock-" + Date.now() };
}

/** Resend — API simples, free tier 100 emails/dia */
async function sendEmailResend(payload: EmailPayload): Promise<{ ok: boolean; id?: string; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { ok: false, error: "RESEND_API_KEY não configurada" };

  const appUrl    = process.env.NEXT_PUBLIC_APP_URL   || "https://www.liciteagora.com.br";
  const unsubUrl  = `${appUrl}/api/email/unsubscribe?e=${Buffer.from(payload.to, "utf-8").toString("base64url")}`;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from:    prospectFrom(),
        reply_to: prospectReplyTo(),
        to:      payload.to,
        subject: payload.subject,
        html:    payload.html,
        text:    payload.text,
        headers: {
          "List-Unsubscribe":        `<${unsubUrl}>`,
          "List-Unsubscribe-Post":   "List-Unsubscribe=One-Click",
        },
        tags: [
          { name: "campaign",   value: payload.campaign   ?? "prospeccao" },
          { name: "source",     value: payload.source     ?? "pncp_homologacao" },
        ],
      }),
    });
    if (!res.ok) {
      const err = await res.text().catch(() => "Erro Resend");
      return { ok: false, error: err };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, id: data.id ?? undefined };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

async function dispatch(payload: EmailPayload, providerOverride?: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  const provider = providerOverride || process.env.EMAIL_PROVIDER || "resend";
  switch (provider) {
    case "resend": return sendEmailResend(payload);
    case "brevo":  return sendEmailBrevo(payload);
    case "mock":   return sendEmailMock(payload);
    default:       return sendEmailResend(payload);
  }
}

// ── Provider chain: Resend primeiro, Brevo depois do teto diário ─────────────
// Resend free = 100/dia. Quando RESEND_DAILY_LIMIT (default 90) já foi usado
// hoje, os envios restantes do lote saem por Brevo. Se BREVO_API_KEY não
// existir, respeita só o Resend.
const RESEND_DAILY_LIMIT = Math.max(0, parseInt(process.env.RESEND_DAILY_LIMIT ?? "90", 10));

async function resendUsadoHoje(): Promise<number> {
  const hoje = new Date();
  hoje.setUTCHours(0, 0, 0, 0);
  const [{ c }] = await prisma.$queryRawUnsafe<{ c: number }[]>(
    `SELECT count(*)::int c FROM "FunnelEvent"
      WHERE event='email:sent' AND "createdAt" >= $1
        AND COALESCE(data->>'provider','resend') = 'resend'`,
    hoje
  ).catch(() => [{ c: 0 }]);
  return c;
}

// ── endpoint ─────────────────────────────────────────────────────────────────

export interface ProspeccaoEnvioParams {
  data?: string;        // YYYY-MM-DD; padrão = ontem
  limite?: number;      // máx contratos a enviar (padrão: 50)
  teste?: boolean;      // se true, envia só 1 email e retorna preview
  testeTo?: string;     // com teste=true, desvia o destinatário p/ este email
                        // (não marca lead como enviado nem cria cadência)
  contratos?: string[]; // seleção individual de numeroControlePNCP
  cnpjs?: string[];     // seleção individual de cnpjFornecedor
  valorMinimo?: number; // filtro de valor mínimo em R$ (padrão: 5000; 0 = sem filtro)
  valorMaximo?: number; // filtro de valor máximo em R$ (padrão: 500000 — sweet spot PME; 0 = sem teto)
  campanha?: string;    // campanha UTM para rastrear conversão
  tiposPrioritarios?: string[]; // tipoContratoNome com prioridade no lote — enche primeiro, completa com o resto
  tipos?: string;     // filtro por grupos (checkboxes UI): "atas,empenhos,contratos,outros"
  tiers?: string;     // filtro por lead score: "B" | "B,C" | ... — lê prospeccaoTier marcado no sync
  ignorarData?: boolean; // backlog: ignora recorte de dataPublicacao (lotes de teste sobre pendências antigas)
  reenvioDias?: number;  // reenvio em fato novo: linhas já contatadas voltam a
                         // valer quando o último envio tem mais de N dias
                         // (nova homologação = novo gatilho, não repetição)
  verificarSmtp?: boolean; // zero-bounce: probe SMTP real antes de cada envio (só local — porta 25)
  aceitarTransient?: boolean; // probe inconclusivo (timeout/greylist) envia mesmo assim — bounce real sobe um pouco, volume destrava
  provider?: "resend" | "brevo" | "auto"; // força provedor; "auto"/vazio = chain Resend→Brevo
  somenteValidados?: boolean; // filtro 100%: só envia a quem tem EmailValidado fresco (<30d, probe SMTP do celular)
}

export interface ProspeccaoEnvioResult {
  ok: boolean;
  data?: string;
  totalContratos?: number;
  totalPendente?: number;
  enviados?: number;
  falhas?: number;
  skippedOptOut?: number;
  skippedInvalido?: number;
  skippedDuplicados?: number;
  skippedDetalhes?: { dest: string; motivo: string }[];
  errosAmostra?: { to?: string; erro: string }[];
  modo?: string;
  provider?: string;
  msg?: string;
  detalhes?: { enviados: any[]; falhas: any[]; previewHtml?: string };
}

export async function runProspeccaoEnvio(body: ProspeccaoEnvioParams): Promise<ProspeccaoEnvioResult> {
  const dataStr = body.data;
  const limite  = Math.min(10000, Math.max(1, body.limite ?? 50));
  const teste   = body.teste === true;
  const contratosSelecionados = body.contratos;
  const cnpjsSelecionados     = body.cnpjs;
  // Filtro de valor mínimo (em R$). Default: R$ 5.000 (evita microcompras irrelevantes).
  // Para prospecção ampla: passar valorMinimo = 0 no body
  const valorMinimo = body.valorMinimo ?? 5000;
  // Teto de valor: contratos > R$ 500 mil são de grandes fornecedores que já
  // têm ferramenta enterprise — baixa conversão self-service. O convertido
  // foi R$ 14,8k; o sweet spot é PME.
  const valorMaximo = body.valorMaximo ?? 500000;
  // Campanha UTM para rastrear conversão
  const campanha = body.campanha ?? "upgrade_pro";
  const tiposCond = tiposFilter(body.tipos);
  // Filtro de tier — usa prospeccaoTier gravado pelo pipeline (score sobre
  // histórico calculado no sync, não no disparo)
  const tiersValid = (body.tiers ?? "")
    .split(",").map((s) => s.trim().toUpperCase())
    .filter((s) => ["A", "B", "C", "D"].includes(s));

  const ontem    = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const dataAlvo = dataStr ?? ontem.toISOString().slice(0, 10);
  const dataInicio = new Date(dataAlvo + "T00:00:00.000Z");

  // Auto-cria Campaign no banco para atribuição
  let campaignId: string | undefined;
  try {
    const campaign = await prisma.campaign.create({
      data: {
        name: `Outreach ${campanha} — ${dataAlvo}`,
        source: "outreach-pncp",
        medium: "email",
        utmCampaign: campanha,
        utmSource: "email",
      },
    });
    campaignId = campaign.id;
  } catch (e) {
    console.error("[enviar-emails] Erro ao criar Campaign:", e);
  }
  const dataFim    = new Date(dataAlvo + "T23:59:59.999Z");

  /**
   * Filtros de qualidade para prospecção:
   *
   * EXCLUIR pelo objeto — contratos onde o governo vende/cede (não compra):
   *   aliena, comodato, arrendamento, concess, cess, doação, leilão
   * EXCLUIR modificações de contrato existente (não é novo negócio):
   *   termo aditivo, apostila, rescis, prorrog, reajuste, aditamento
   * EXCLUIR locação de imóvel (proprietário não é fornecedor típico de licitação):
   *   locação de imóvel, aluguel de imóvel
   *
   * EXCLUIR pelo tipoContratoNome — tipos não relacionados a fornecimento:
   *   Alienação, Comodato, Arrendamento, Concessão, Cessão, Doação
   *
   * MANTER apenas contratos com valor >= R$ 5.000 (evita microcompras irrelevantes)
   */
  const EXCLUIR_OBJETO_TERMOS = [
    "aliena", "comodato", "arrendamento", "concess", "cessão de uso",
    "doação", "leilão", "termo aditivo", "apostila", "rescis",
    "prorrog", "reajuste", "aditamento", "locação de imóvel",
    "aluguel de imóvel", "locação imóvel",
  ];
  const EXCLUIR_TIPO_TERMOS = [
    "aliena", "comodato", "arrendamento", "concess", "cess", "doação",
  ];

  const filtroObjeto = EXCLUIR_OBJETO_TERMOS.map((t) => ({ objeto:           { contains: t, mode: "insensitive" as const } }));
  const filtroTipo   = EXCLUIR_TIPO_TERMOS.map((t)   => ({ tipoContratoNome: { contains: t, mode: "insensitive" as const } }));

  // Seleção manual (checkbox na UI): ignora data e valor mínimo —
  // o usuário escolheu explicitamente esses CNPJs/contratos.
  const hasSelecao = Boolean(
    (contratosSelecionados && contratosSelecionados.length > 0) ||
    (cnpjsSelecionados     && cnpjsSelecionados.length > 0)
  );

  const whereBase = {
    ...(hasSelecao || body.ignorarData ? {} : { dataPublicacao: { gte: dataInicio, lte: dataFim } }),
    cnpjFornecedor:           { not: null },
    emailProspeccaoEnviadoEm: null,
    // Filtro de grupos de tipo (checkboxes da UI) — seleção manual ignora,
    // porque o usuário já escolheu CNPJ/contrato a dedo.
    ...(tiposCond && !hasSelecao ? { AND: [tiposCond] } : {}),
    ...(tiersValid.length > 0 && !hasSelecao ? { prospeccaoTier: { in: tiersValid } } : {}),
    // Filtro de valor mínimo — evita enviar para microcompras (R$ 88, R$ 253, etc.)
    // Padrão: R$ 5.000. Para prospecção ampla: passar valorMinimo = 0 no body
    ...(!hasSelecao && ((valorMinimo != null && valorMinimo > 0) || (valorMaximo != null && valorMaximo > 0))
      ? { valorGlobal: {
          ...(valorMinimo != null && valorMinimo > 0 ? { gte: valorMinimo } : {}),
          ...(valorMaximo != null && valorMaximo > 0 ? { lte: valorMaximo } : {}),
        } } : {}),
    OR: [
      { emailFornecedor:  { not: null } },
      { pdfEmailExtraido: { not: null } },
    ],
    NOT: [...filtroObjeto, ...filtroTipo],
    // Filtro por seleção individual (quando o usuário escolhe específicos na UI)
    ...(contratosSelecionados && contratosSelecionados.length > 0
      ? { numeroControlePNCP: { in: contratosSelecionados } }
      : {}),
    ...(cnpjsSelecionados && cnpjsSelecionados.length > 0
      ? { cnpjFornecedor: { in: cnpjsSelecionados } }
      : {}),
  };

  // Reenvio em fato novo: linha já contatada volta a valer se o último envio
  // é anterior ao cooldown — a nova homologação do dia é o gatilho.
  if (!hasSelecao && body.reenvioDias != null && body.reenvioDias > 0) {
    const cutoff = new Date(Date.now() - body.reenvioDias * 86_400_000);
    delete (whereBase as Record<string, unknown>).emailProspeccaoEnviadoEm;
    (whereBase as Record<string, unknown>).AND = [
      ...(((whereBase as Record<string, unknown>).AND as unknown[]) ?? []),
      { OR: [{ emailProspeccaoEnviadoEm: null }, { emailProspeccaoEnviadoEm: { lt: cutoff } }] },
    ];
  }

  // Busca contratos do dia com email — apenas os AINDA NÃO enviados.
  // Tipos com maior justificativa de assinatura enchem o lote primeiro;
  // o resto completa por valor. Seleção manual desativa a priorização.
  // Ata primeiro: CTR 23% (3x a média) — gancho "carona sem licitação".
  // Empenho em seguida: único que gerou signup completo (urgência real).
  const TIPOS_PRIORITARIOS_DEFAULT = [
    "Ata de Registro de Preços",
    "Termo de Adesão",
    "Carta Contrato",
    "Empenho",
    "Contrato (termo inicial)",
  ];
  const tiposPrio = !hasSelecao
    ? (body.tiposPrioritarios ?? TIPOS_PRIORITARIOS_DEFAULT)
    : null;
  let rows: any[];
  if (tiposPrio) {
    // Um tipo por vez, na ordem de prioridade — `{ in: [...] } ordenado por
    // valor deixaria contratos caros atropelarem atas baratas.
    rows = [];
    const vistos = new Set<string>();
    for (const t of tiposPrio) {
      if (rows.length >= limite) break;
      const part = await prisma.pncpContratoCache.findMany({
        where: {
          ...whereBase,
          tipoContratoNome: t,
          ...(vistos.size > 0 ? { numeroControlePNCP: { notIn: [...vistos] } } : {}),
        },
        take: limite - rows.length,
        orderBy: { valorGlobal: "desc" },
      });
      for (const r of part) { vistos.add(r.numeroControlePNCP); rows.push(r); }
    }
    const resto = limite - rows.length;
    if (resto > 0) {
      const outrosRows = await prisma.pncpContratoCache.findMany({
        where: {
          ...whereBase,
          ...(vistos.size > 0 ? { numeroControlePNCP: { notIn: [...vistos] } } : {}),
        },
        take: resto,
        orderBy: { valorGlobal: "desc" },
      });
      rows.push(...outrosRows);
    }
  } else {
    rows = await prisma.pncpContratoCache.findMany({
      where: whereBase,
      take: limite,
      orderBy: { valorGlobal: "desc" },
    });
  }

  // Seleção manual: CNPJs cujas rows do cache não têm email tentam fallback no
  // LicitanteProspecto — é o email que a UI mostra na coluna "Contato".
  const skippedSemEmail: string[] = [];
  if (cnpjsSelecionados && cnpjsSelecionados.length > 0) {
    const covered = new Set(rows.map((r) => r.cnpjFornecedor));
    const faltando = cnpjsSelecionados
      .map((c) => String(c).replace(/\D/g, ""))
      .filter((c) => c && !covered.has(c));
    if (faltando.length > 0) {
      const [prospectos, semEmailRows] = await Promise.all([
        prisma.licitanteProspecto.findMany({
          where: { cnpj: { in: faltando }, email: { not: null } },
          select: { cnpj: true, email: true },
        }),
        prisma.pncpContratoCache.findMany({
          where: {
            cnpjFornecedor:           { in: faltando },
            emailProspeccaoEnviadoEm: null,
            NOT: [...filtroObjeto, ...filtroTipo],
          },
          orderBy: { valorGlobal: "desc" },
          take: limite,
        }),
      ]);
      const emailPorCnpj = new Map(
        prospectos.map((pr) => [String(pr.cnpj).replace(/\D/g, ""), pr.email!])
      );
      const fallbackCobertos = new Set<string>();
      for (const r of semEmailRows) {
        const cnpjNorm = String(r.cnpjFornecedor ?? "").replace(/\D/g, "");
        const em = emailPorCnpj.get(cnpjNorm);
        if (em) {
          r.emailFornecedor = r.emailFornecedor ?? em;
          fallbackCobertos.add(cnpjNorm);
        }
        if (r.pdfEmailExtraido || r.emailFornecedor) rows.push(r);
      }
      for (const c of faltando) {
        if (!fallbackCobertos.has(c)) skippedSemEmail.push(c);
      }
    }
  }

  // Extração on-demand: linhas que ainda não passaram pelo extrator de PDF
  // tentam agora — o email declarado no documento tem prioridade sobre o
  // email encontrado na internet (bounce menor, pessoa certa). Serial e
  // limitado: cada PDF custa 2 requests ao PNCP + parse.
  const PDF_ONDEMAND_MAX = Math.max(0, parseInt(process.env.PDF_ONDEMAND_MAX ?? "40", 10));
  const candidatasPdf = PDF_ONDEMAND_MAX > 0
    ? rows.filter((r) => !r.pdfEmailExtraido && !r.pdfParsedAt).slice(0, PDF_ONDEMAND_MAX)
    : [];
  let pdfExtraidos = 0;
  for (const row of candidatasPdf) {
    try {
      const ext = await extractPncpPdfData(row.numeroControlePNCP, row.cnpjFornecedor);
      if (ext.email) {
        row.pdfEmailExtraido = ext.email;
        pdfExtraidos++;
      }
      await prisma.pncpContratoCache.update({
        where: { id: row.id },
        data: {
          ...(ext.email           ? { pdfEmailExtraido:   ext.email }           : {}),
          ...(ext.tipoDocumento   ? { pdfTipoDocumento:   ext.tipoDocumento }   : {}),
          ...(ext.numeroDocumento ? { pdfNumeroDocumento: ext.numeroDocumento } : {}),
          ...(ext.vigenciaInicio  ? { pdfVigenciaInicio:  ext.vigenciaInicio }  : {}),
          ...(ext.vigenciaFim     ? { pdfVigenciaFim:     ext.vigenciaFim }     : {}),
          pdfParsedAt: new Date(),
        },
      }).catch(() => {});
    } catch { /* PNCP fora do ar / PDF corrompido — segue com email da internet */ }
  }
  if (candidatasPdf.length > 0) {
    console.log(`[prospeccao-envio] PDF on-demand: ${pdfExtraidos}/${candidatasPdf.length} emails extraídos`);
  }

  // Dedup por CNPJ: empresa já contatada (por QUALQUER email, em qualquer
  // data — a marcação de envio é por email, não por CNPJ) ou já na cadência
  // não recebe novo cold email.
  const cnpjsCandidatos = [...new Set(rows.map((r) => r.cnpjFornecedor).filter(Boolean))] as string[];
  if (cnpjsCandidatos.length > 0) {
    const [jaEnviados, naCadencia] = await Promise.all([
      prisma.pncpContratoCache.findMany({
        where: { cnpjFornecedor: { in: cnpjsCandidatos }, emailProspeccaoEnviadoEm: { not: null } },
        select: { cnpjFornecedor: true },
        distinct: ["cnpjFornecedor"],
      }),
      prisma.outreachSequence.findMany({
        where: { cnpjFornecedor: { in: cnpjsCandidatos } },
        select: { cnpjFornecedor: true },
        distinct: ["cnpjFornecedor"],
      }),
    ]);
    const cnpjContatado = new Set([
      ...jaEnviados.map((r) => r.cnpjFornecedor),
      ...naCadencia.map((r) => r.cnpjFornecedor),
    ]);
    // Marca as linhas de CNPJs já contatados/em cadência — sem isso elas
    // ficam "pendentes" pra sempre e o backlog nunca avança na fila.
    const mortos = rows.filter((r) => r.cnpjFornecedor && cnpjContatado.has(r.cnpjFornecedor)).map((r) => r.id);
    if (mortos.length > 0) {
      await prisma.pncpContratoCache.updateMany({
        where: { id: { in: mortos } },
        data:  { emailProspeccaoEnviadoEm: new Date() },
      }).catch(() => {});
    }
    rows = rows.filter((r) => !r.cnpjFornecedor || !cnpjContatado.has(r.cnpjFornecedor));
  }

  // Total pendente para informar o frontend (depois da marcação de mortos)
  const totalPendente = await prisma.pncpContratoCache.count({ where: whereBase });

  if (rows.length === 0) {
    return { ok: true, enviados: 0, falhas: 0, totalPendente: 0, msg: "Todos os contratos desta data já foram enviados" };
  }

  // A2: carrega supressão (opt-out + bounces + complaints) para NÃO disparar
  const allEmails = rows
    .map((r) => (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase().trim())
    .filter(Boolean);
  const optOutRows = await prisma.emailOptOut.findMany({
    where:  { email: { in: allEmails } },
    select: { email: true },
  });
  const supressed = new Set(optOutRows.map((o) => o.email.toLowerCase()));

  // Gate zero-bounce: whitelist de emails confirmados pelo probe SMTP
  // do celular nos últimos 30 dias. Ativado via body.somenteValidados.
  const validadosSet = new Set<string>();
  let skippedNaoValidado = 0;
  if (body.somenteValidados) {
    const vRows = await prisma.emailValidado.findMany({
      where: {
        email: { in: allEmails },
        validadoEm: { gt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
      },
      select: { email: true },
    });
    for (const v of vRows) validadosSet.add(v.email.toLowerCase());
  }

  const enviados: any[] = [];
  const falhas:   any[] = [];
  const skippedDetalhes: { dest: string; motivo: string }[] =
    skippedSemEmail.map((c) => ({ dest: c, motivo: "sem_email" }));
  let skippedOptOut = 0;
  let skippedInvalido = 0;
  // Emails definitivamente mortos nesta execução (optout/bounce/inválido) —
  // ao final, TODAS as linhas pendentes desses emails são marcadas como
  // processadas, senão a fila de backlog fica presa na cabeça.
  const deadEmails = new Set<string>();

  // Deduplicação: máximo 1 email por destinatário (não 1 por contrato)
  // Se a empresa tem 18 contratos, recebe apenas 1 email — o de maior valor
  // fica em destaque e os demais são listados no corpo (todos são marcados).
  const docsByDest = new Map<string, any[]>();
  for (const row of rows) {
    const dest = (row.pdfEmailExtraido || row.emailFornecedor || "").toLowerCase().trim();
    if (!dest) continue;
    const arr = docsByDest.get(dest) ?? [];
    arr.push(row);
    docsByDest.set(dest, arr);
  }
  for (const arr of docsByDest.values()) {
    arr.sort((a, b) => (b.valorGlobal ?? 0) - (a.valorGlobal ?? 0));
  }
  // Segunda dedup por CNPJ: mesma empresa com emails diferentes
  // (contato@ e financeiro@) recebe só 1 — o de maior valor.
  const seenCnpj = new Set<string>();
  const rowsDedup = Array.from(docsByDest.values())
    .map((arr) => arr[0])
    .filter((r) => {
      const c = (r.cnpjFornecedor ?? "").replace(/\D/g, "");
      if (!c) return true;
      if (seenCnpj.has(c)) return false;
      seenCnpj.add(c);
      return true;
    })
    // Multi-doc primeiro: quem apareceu várias vezes no dia tem o melhor
    // gancho ("sua empresa saiu 4x hoje") — CTR 9%, 2º maior da base
    .sort((a, b) => {
      const ka = (a.pdfEmailExtraido || a.emailFornecedor || "").toLowerCase().trim();
      const kb = (b.pdfEmailExtraido || b.emailFornecedor || "").toLowerCase().trim();
      return (docsByDest.get(kb)?.length ?? 0) - (docsByDest.get(ka)?.length ?? 0);
    });
  const skippedDuplicados = rows.length - rowsDedup.length;

  // Quanto do teto diário do Resend ainda resta (conta envios de hoje)
  let resendRestante = Math.max(0, RESEND_DAILY_LIMIT - await resendUsadoHoje());

  for (const row of rowsDedup) {
    // A2: pula emails descadastrados/bounced/complaint
    const dest = (row.pdfEmailExtraido || row.emailFornecedor || "").toLowerCase().trim();
    if (!dest) continue;
    if (supressed.has(dest)) {
      skippedOptOut++;
      skippedDetalhes.push({ dest, motivo: "optout_ou_bounce" });
      deadEmails.add(dest);
      continue;
    }
    if (body.somenteValidados && !validadosSet.has(dest)) {
      skippedNaoValidado++;
      skippedDetalhes.push({ dest, motivo: "sem_validacao_smtp" });
      continue; // fica pendente — o celular valida e libera na próxima corrida
    }

    // A5: preflight obrigatório (sintaxe + descartável + MX) — protege o
    // bounce rate do Resend (limite 4%). Inválido vira EmailOptOut.
    const pre = await preflightEmail(dest);
    if (!pre.ok) {
      await prisma.emailOptOut.upsert({
        where:  { email: dest },
        create: { email: dest, source: pre.reason === "disposable" ? "disposable" : "bounce", reason: pre.reason },
        update: { source: pre.reason === "disposable" ? "disposable" : "bounce", reason: pre.reason },
      }).catch(() => {});
      skippedInvalido++;
      skippedDetalhes.push({ dest, motivo: `email_invalido:${pre.reason}` });
      deadEmails.add(dest);
      continue;
    }

    // A6: probe SMTP real segundos antes do envio (só local — porta 25).
    // Política zero-bounce: só envia com mailbox_exists confirmado.
    // Morto/catch-all/descartável → suprime. Timeout/bloqueio → pula e
    // deixa pendente pra retry (não queima o lead num blip de rede).
    if (body.verificarSmtp) {
      const probe = await verificarMailboxSmtp(dest);
      if (probe !== "ok" && !(body.aceitarTransient && probe === "transient")) {
        if (probe === "transient") {
          skippedInvalido++;
          skippedDetalhes.push({ dest, motivo: "smtp_unverifiable" });
          continue; // permanece pendente — próxima fatia re-tenta
        }
        await prisma.emailOptOut.upsert({
          where:  { email: dest },
          create: { email: dest, source: probe === "catchall" ? "catchall" : probe === "disposable" ? "disposable" : "bounce", reason: `smtp_${probe}` },
          update: { source: probe === "catchall" ? "catchall" : probe === "disposable" ? "disposable" : "bounce", reason: `smtp_${probe}` },
        }).catch(() => {});
        skippedInvalido++;
        skippedDetalhes.push({ dest, motivo: `smtp_${probe}` });
        deadEmails.add(dest);
        continue;
      }
    }
    // Gera token com dados sensíveis — URL do email fica limpa (/convite?t=TOKEN)
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.liciteagora.com.br";
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 dias (cadência vai até D21)
    let signupLink = `${appUrl}/convite?plan=professional&from=email_homologacao&utm_source=email&utm_campaign=${campanha}&utm_medium=email`;
    let signupTokenRecord: { token: string } | null = null;
    try {
      const { randomBytes } = await import("crypto");
      const token = randomBytes(32).toString("hex");
      const signupToken = await prisma.signupToken.create({
        data: {
          token,
          expiresAt,
          data: JSON.parse(JSON.stringify({
            plan:       "professional",
            campaignId: campaignId ?? null,  // C2: atribuição de campanha (cuid real, não UTM string)
            orgao:      row.nomeOrgao      || null,
            uf:         row.ufOrgao        || null,
            valor:      row.valorGlobal    ?? null,
            cnpjForn:   row.cnpjFornecedor || null,
            emailForn:  row.pdfEmailExtraido || row.emailFornecedor || null,
            telForn:    row.telefoneFornecedor || null,
            nomeForn:   row.nomeFornecedor  || null,
            cnaeForn:   row.cnaeDescricaoFornecedor || null,
            objeto:     row.objeto          || null,
            pncp:       row.numeroControlePNCP || null,
            compraKey:  row.numeroControlePncpCompra || null,
            vigenciaFim: row.dataVigenciaFim || row.pdfVigenciaFim || null,
            // Campos exibidos nos cards da página /convite
            numeroContrato:  row.numeroContratoEmpenho || row.pdfNumeroDocumento || null,
            tipoContrato:    row.tipoContratoNome || row.pdfTipoDocumento || null,
            dataPublicacao:  row.dataPublicacao ? new Date(row.dataPublicacao).toISOString() : null,
            vigenciaInicio:  row.dataVigenciaInicio || row.pdfVigenciaInicio || null,
          })),
        },
      });
      signupTokenRecord = signupToken;
      // Email leva ao /convite (página curta para quem vem do email com token)
      signupLink = `${appUrl}/convite?t=${signupToken.token}&utm_source=email&utm_campaign=${campanha}&utm_medium=email`;

      // O histórico completo do fornecedor é pré-cacheado pelo cron
      // /api/cron/pncp-precache (a cada 30min). Fire-and-forget aqui
      // morria quando a lambda respondia — cache ficava frio no clique.
    } catch (tokenErr) {
      console.error("[enviar-emails] Erro ao criar SignupToken:", tokenErr);
    }

    // Sem token o link cai no /convite sem ?t → redirect para /signup genérico,
    // sem dossiê e sem atribuição. Melhor não enviar do que enviar quebrado.
    if (!signupTokenRecord) {
      falhas.push({ id: row.id, numeroControlePNCP: row.numeroControlePNCP, to: dest, erro: "SignupToken não criado — envio abortado" });
      continue;
    }

    const destKey = (row.pdfEmailExtraido || row.emailFornecedor || "").toLowerCase().trim();
    const payload = await buildEmail(row, signupLink, docsByDest.get(destKey) ?? [row]);
    if (!payload) {
      falhas.push({ id: row.id, numeroControlePNCP: row.numeroControlePNCP, erro: "Não foi possível gerar email" });
      continue;
    }
    payload.campaign = campanha;
    payload.source   = "pncp_homologacao";

    // Teste com destinatário desviado: o HTML/link/token são os reais do
    // lead, mas o email vai p/ testeTo e nenhum efeito colateral grava
    // no lead (marca de enviado, cadência, funil).
    const testeTo = body.testeTo?.toLowerCase().trim();
    if (testeTo) payload.to = testeTo;

    // Provider: override manual (--provider) ou chain automática —
    // Resend até o teto diário; depois Brevo (se configurado).
    const provider = body.provider && body.provider !== "auto"
      ? body.provider
      : resendRestante > 0 ? "resend" : (process.env.BREVO_API_KEY ? "brevo" : "resend");
    const result = await dispatch(payload, provider);
    if (result.ok && provider === "resend") resendRestante--;
    payload.provider = provider;

    if (result.ok && !testeTo) {
      // Marca como enviado TODOS os contratos do mesmo email E do mesmo CNPJ
      // — empresa com caixa diferente (contato@ vs financeiro@) não é
      // recontatada no próximo disparo.
      const emailDest = (row.pdfEmailExtraido || row.emailFornecedor || "").toLowerCase().trim();
      await prisma.pncpContratoCache.updateMany({
        where: {
          OR: [
            { emailFornecedor: { equals: emailDest, mode: "insensitive" } },
            { pdfEmailExtraido: { equals: emailDest, mode: "insensitive" } },
            ...(row.cnpjFornecedor ? [{ cnpjFornecedor: row.cnpjFornecedor }] : []),
          ],
          emailProspeccaoEnviadoEm: null,
        },
        data: { emailProspeccaoEnviadoEm: new Date() },
      });

      // Registra na cadência OutreachSequence (step 1 = D1 enviado)
      // Próximo follow-up (D4) agendado para daqui 4 dias
      try {
        const nextStepAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
        await prisma.outreachSequence.create({
          data: {
            email:              dest,
            cnpjFornecedor:     row.cnpjFornecedor || null,
            nomeEmpresa:        row.nomeFornecedor || null,
            nomeFantasia:       row.nomeFantasiaFornecedor || null,
            contratoCacheId:    row.id,
            numeroControlePNCP: row.numeroControlePNCP || null,
            step:               2, // próximo step a disparar (D4)
            status:             "PENDING",
            sentAt:             new Date(), // step 1 (D1) foi enviado agora
            nextStepAt,
            signupToken:        signupTokenRecord?.token ?? null,
            utmCampaign:        campanha,
            utmSource:          "email",
          },
        });
      } catch (seqErr) {
        // Não falha o envio se não conseguir registrar a sequência
        console.error("[enviar-emails] Erro ao criar OutreachSequence:", seqErr);
      }

      // Tracking de funil: email de prospecção enviado
      trackEmailSent({
        email: dest,
        messageId: result.id,
        subject: payload.subject,
        cnpjFornecedor: row.cnpjFornecedor || undefined,
        nomeEmpresa: row.nomeFornecedor || undefined,
        signupToken: signupTokenRecord?.token,
        source: "outreach-pncp",
        campaignId,
      }).catch(() => {});

      enviados.push({
        id: row.id,
        numeroControlePNCP: row.numeroControlePNCP,
        to: payload.to,
        subject: payload.subject,
        messageId: result.id,
      });
    } else {
      falhas.push({
        id: row.id,
        numeroControlePNCP: row.numeroControlePNCP,
        to: payload.to,
        erro: result.error,
      });
    }

    if (result.ok && testeTo) {
      enviados.push({
        id: row.id,
        numeroControlePNCP: row.numeroControlePNCP,
        to: payload.to,
        destReal: dest,
        subject: payload.subject,
        messageId: result.id,
      });
    }

    if (teste) break; // modo teste: envia só 1

    // A4: throttle entre disparos + limite diário
    if (DAILY_LIMIT > 0 && enviados.length >= DAILY_LIMIT) {
      console.log(`[enviar-emails] Limite diário (${DAILY_LIMIT}) atingido, parando.`);
      break;
    }
    await sleep(THROTTLE_MS);
  }

  // Consome da fila TODAS as linhas pendentes dos emails mortos (optout,
  // bounce, inválido) — inclui dups que nunca entraram no loop. Sem isso
  // o backlog re-busca as mesmas linhas mortas em toda execução.
  if (deadEmails.size > 0) {
    const emails = [...deadEmails];
    await prisma.pncpContratoCache.updateMany({
      where: {
        emailProspeccaoEnviadoEm: null,
        OR: [
          { emailFornecedor:  { in: emails, mode: "insensitive" } },
          { pdfEmailExtraido: { in: emails, mode: "insensitive" } },
        ],
      },
      data: { emailProspeccaoEnviadoEm: new Date() },
    }).catch(() => {});
  }

  return {
    ok:               true,
    data:             dataAlvo,
    totalContratos:   rows.length,
    totalPendente:    Math.max(0, totalPendente - enviados.length),
    enviados:         enviados.length,
    falhas:           falhas.length,
    skippedOptOut,
    skippedInvalido,
    skippedDuplicados,
    skippedDetalhes,
    errosAmostra: falhas.slice(0, 5).map(f => ({ to: f.to, erro: (f.erro ?? "").slice(0, 200) })),
    modo:             teste ? "teste" : "producao",
    provider:         process.env.EMAIL_PROVIDER || "mock",
    detalhes:       teste ? { enviados, falhas, previewHtml: (await buildEmail(rowsDedup[0] || rows[0], "", (() => { const r = rowsDedup[0] || rows[0]; const k = r ? (r.pdfEmailExtraido || r.emailFornecedor || "").toLowerCase().trim() : ""; return docsByDest.get(k) ?? (r ? [r] : []); })()))?.html } : undefined,
  };
}
