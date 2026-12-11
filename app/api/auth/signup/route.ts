import { NextRequest, NextResponse, after } from "next/server";
import { prisma } from "@/lib/db";
import bcrypt from "bcryptjs";
import { randomBytes, randomUUID } from "crypto";
import {
  generateSessionToken,
  sessionCookieOptions,
  sessionExpiresAt,
} from "@/lib/auth";
import { sendVerificationEmail, sendWelcomeEmail, sendSignupSetPasswordEmail } from "@/lib/email";
import { verifyTurnstile } from "@/lib/turnstile";
import { generateSlug } from "@/lib/utils";
import { importarContratoPNCP } from "@/lib/pncp-import";
import { triggerPncpCacheFetch } from "@/lib/pncp-contrato-cache";
import { cleanKeyword, isJunkKeyword } from "@/lib/keyword-filter";
import { isMobileBR } from "@/lib/whatsapp-notify";
import { KEYWORD_STOPWORDS, isKeywordJunk, normalizeKeywordTerm } from "@/lib/keyword-stopwords";
import { z } from "zod";

// Campos de contexto (homologação/prospecção) usam .nullish() e não .optional():
// o signup-token normaliza campos ausentes com `?? null`, então o frontend
// reenvia null (e não undefined). .optional() rejeita null e derrubava o
// cadastro com 500 (ZodError) em vez de aceitar o contexto vazio.
const signupSchema = z.object({
  name: z.string().nullish(),
  email: z.string().nullish(),
  password: z.string().nullish(),
  confirmPassword: z.string().nullish(),
  orgName: z.string().nullish(),
  cfTurnstileToken: z.string().nullish(),
  acceptedTerms: z.any().optional(),
  whatsapp: z.string().nullish(),
  orgao: z.string().nullish(),
  uf: z.string().nullish(),
  pncp: z.any().optional(),
  valor: z.any().optional(),
  vigenciaFim: z.any().optional(),
  cnpjForn: z.string().nullish(),
  cnpj: z.string().nullish(),
  objeto: z.string().nullish(),
  compraKey: z.string().nullish(),
  nomeForn: z.string().nullish(),
  emailForn: z.string().nullish(),
  telForn: z.string().nullish(),
  cnaeForn: z.string().nullish(),
  campaignId: z.string().nullish(),
  t: z.string().nullish(), // SignupToken da página /convite (fluxo de email)
}).passthrough();

/**
 * Extrai palavras-chave de busca PNCP a partir do texto do objeto de um contrato.
 * Remove palavras genéricas e retorna os termos mais relevantes.
 */
function extractKeywordsFromObjeto(objeto: string | null | undefined): string[] {
  if (!objeto) return [];
  const texto = objeto.toLowerCase();
  // Palavras genéricas a ignorar
  const stopWords = new Set([
    "aquisicao","aquisi","aquis","compra","contratacao","contrata","fornecimento",
    "prestacao","presta","servico","servicos","material","materiais","produto","produtos",
    "fornecedora","do","de","da","das","dos","para","a","o","os","as","e","em",
    "no","na","nos","nas","por","com","sem","sob","sobre","entre","ate","após",
    "antes","durante","desde","até","pela","pelo","pelas","pelos","ao","aos",
    "referente","relativo","destinado","destinada","visando","objetivando",
    "necessidade","necessidades","demanda","demandas","suprimento","suprimentos",
    "aquisição","contratação","prestação","serviço","serviços","fornecedora","fornecedor",
    "instituição","instituicao","secretaria","prefeitura","municipio","universidade",
    "federal","estadual","municipal","distrito","regiao","administracao","publica",
    "orgao","orgaos","entidade","setor","setores","departamento","diretoria",
    // Substantivos genéricos que casam com qualquer edital — ruído puro
    "equipamento","equipamentos","motor","pregao","pregão","edital","licitacao",
    "licitação","atacado","varejo","distribuicao","distribuição","permanente",
    "permanentes","saude","saúde","aparelho","aparelhos","maquina","máquina",
  ]);
  // Regex para capturar expressões de 1-3 palavras relevantes
  const tokens = texto.split(/[\s,;./\-–—()\[\]]+/).filter(t => t.length > 2 && !/^\d+$/.test(t));
  // Conta frequência (normalizado: minúsculas, sem acentos)
  const freq = new Map<string, number>();
  for (const token of tokens) {
    const norm = normalizeKeywordTerm(token);
    if (!norm || norm.length <= 3) continue;
    if (stopWords.has(token) || stopWords.has(norm) || isKeywordJunk(norm)) continue;
    freq.set(norm, (freq.get(norm) || 0) + 1);
  }
  // Pega os termos mais frequentes, limita a 3
  const sorted = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  // Também tenta extrair bigramas/trigramas que aparecem no texto original
  const phrases: string[] = [];
  const cleanText = texto.replace(/[\s,;./\-–—()\[\]]+/g, " ").trim();
  // Heurística: procura por padrões tipo "X de Y" ou "X para Y"
  const patternMatches = cleanText.match(/\b([a-zçáéíóúâêîôûãõàèìòùäëïöü]{3,}(?:\s+(?:de|do|da|para|com|sem)\s+[a-zçáéíóúâêîôûãõàèìòùäëïöü]{3,})?)\b/g);
  if (patternMatches) {
    for (const m of patternMatches.slice(0, 3)) {
      const phrase = normalizeKeywordTerm(m);
      // Rejeita frase se contém palavra de conteúdo (>=5) que é junk/stopword
      const temLixo = phrase.split(/\s+/).some((w) => w.length >= 5 && KEYWORD_STOPWORDS.has(w));
      if (phrase.length > 5 && !stopWords.has(phrase) && !temLixo) phrases.push(phrase);
    }
  }
  // Junta: phrases primeiro, depois single words — passa pelo filtro
  // central: strip de cabeças genéricas ("aquisição de X" → "X") e
  // rejeição do que sobra como lixo puro ("conforme", "material de consumo")
  const results = [...new Set([...phrases, ...sorted])].slice(0, 6);
  return [...new Set(
    results.map((r) => cleanKeyword(r)).filter((r): r is string => Boolean(r))
  )].slice(0, 3);
}


async function uniqueSlug(base: string): Promise<string> {
  let slug = base;
  let attempt = 0;
  while (true) {
    const existing = await prisma.organization.findUnique({ where: { slug } });
    if (!existing) return slug;
    attempt++;
    slug = `${base}-${attempt}`;
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      "unknown";

    const body = signupSchema.parse(await request.json());
    const { name, email, password, confirmPassword, orgName, cfTurnstileToken, acceptedTerms, whatsapp, orgao, uf, pncp, valor, vigenciaFim, cnpjForn, cnpj, objeto, compraKey, nomeForn, emailForn, telForn, cnaeForn, campaignId } = body;
    
    // Flag para saber se veio da página de homologação (tem dados de contrato)
    const fromHomologacao = Boolean(orgao && pncp);

    // Se veio da /convite, o próprio token é a prova de legitimidade do email.
    // Token válido → fluxo confiável (sem captcha, passwordless permitido)
    // mesmo quando o token não carrega orgao/pncp (ex.: cadência PVP).
    let fromConviteToken = false;
    let tokenData: Record<string, any> | null = null;
    if (body.t) {
      const rec = await prisma.signupToken.findUnique({ where: { token: body.t } });
      // Registro existente = fluxo confiável, mesmo expirado (o GET renova;
      // o signup pode chegar com token ainda não renovado).
      if (rec) {
        fromConviteToken = true;
        tokenData = (rec.data as Record<string, any>) ?? null;
      }
    }
    const trustedFlow = fromHomologacao || fromConviteToken;

    // Não exige captcha no pré-cadastro da homologação/convite (fluxo confiável)
    if (!trustedFlow) {
      const captchaOk = await verifyTurnstile(cfTurnstileToken, ip);
      if (!captchaOk) {
        return NextResponse.json(
          { error: "Verificação de segurança falhou. Recarregue a página e tente novamente." },
          { status: 400 }
        );
      }
    }

    // Normaliza dados — campos do body têm prioridade; token serve de fallback
    const effOrgao     = orgao     ?? tokenData?.orgao     ?? null;
    const effUf        = uf        ?? tokenData?.uf        ?? null;
    const effPncp      = pncp      ?? tokenData?.pncp      ?? null;
    const effObjeto    = objeto    ?? tokenData?.objeto    ?? null;
    const effCompraKey = compraKey ?? tokenData?.compraKey ?? null;
    const effCnpjForn  = cnpjForn  ?? tokenData?.cnpjForn  ?? null;
    const effNomeForn  = nomeForn  ?? tokenData?.nomeForn  ?? null;
    const effEmailForn = emailForn ?? tokenData?.emailForn ?? null;
    const effTelForn   = telForn   ?? tokenData?.telForn   ?? null;
    const effCnaeForn  = cnaeForn  ?? tokenData?.cnaeForn  ?? null;
    const effCampaignId = campaignId ?? tokenData?.campaignId ?? null;

    const emailNorm = email?.trim() || effEmailForn?.trim() || "";
    const cnpjNorm = cnpj?.replace(/\D/g, "") || effCnpjForn?.replace(/\D/g, "") || "";

    // Fluxo sem senha (veio de email com token): gera senha aleatória e marca mustSetPassword
    const passwordlessFlow = trustedFlow && !password;
    const finalPassword = passwordlessFlow ? randomBytes(24).toString("hex") : password;

    // Validações básicas
    if (!emailNorm || !finalPassword) {
      return NextResponse.json(
        { error: "Preencha todos os campos obrigatórios." },
        { status: 400 }
      );
    }

    // Se name/orgName vierem vazios (cadastro otimizado 3 campos), buscar nome real da empresa
    const finalName = name?.trim() || "Usuário";
    let finalOrgName = orgName?.trim() || effNomeForn?.trim() || "";

    // Busca dados cadastrais do fornecedor na Receita (razão social + UF/município
    // do estabelecimento). A `uf` do token/homologação é a UF do ÓRGÃO — usá-la
    // aqui grava a UF errada na empresa e nos alertas do usuário.
    let fornUf:     string | null = null;
    let fornCidade: string | null = null;
    if (cnpjNorm) {
      try {
        const res = await fetch(`https://publica.cnpj.ws/cnpj/${cnpjNorm}`, {
          headers: { Accept: "application/json", "User-Agent": "LiciteAgora/1.0" },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = await res.json();
          if (!finalOrgName) {
            finalOrgName = data.razao_social || data.nome || "";
          }
          fornUf     = data.estabelecimento?.estado?.sigla ?? null;
          fornCidade = data.estabelecimento?.cidade?.nome  ?? null;
        }
      } catch {}
      // Fallback: BrasilAPI (mesma base da Receita, outra API)
      if (!fornUf) {
        try {
          const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpjNorm}`, {
            headers: { Accept: "application/json", "User-Agent": "LiciteAgora/1.0" },
            signal: AbortSignal.timeout(8000),
          });
          if (res.ok) {
            const data = await res.json();
            if (!data.message) {
              if (!finalOrgName) {
                finalOrgName = data.razao_social || data.nome_fantasia || "";
              }
              fornUf     = data.uf        ?? null;
              fornCidade = data.municipio ?? null;
            }
          }
        } catch {}
      }
      // Fallback: se nao conseguiu buscar, usa o CNPJ
      if (!finalOrgName) {
        finalOrgName = `Empresa ${cnpjNorm.slice(0, 8) || 'Nova'}`;
      }
    }
    if (!finalOrgName) finalOrgName = "Minha Empresa";

    if (!acceptedTerms) {
      return NextResponse.json(
        { error: "É necessário aceitar os Termos de Uso para criar uma conta." },
        { status: 400 }
      );
    }

    // Validações de senha só se o usuário digitou a senha (fluxo normal)
    if (!passwordlessFlow) {
      if (password !== confirmPassword) {
        return NextResponse.json({ error: "As senhas não coincidem." }, { status: 400 });
      }

      if (!password || password.length < 8) {
        return NextResponse.json(
          { error: "A senha deve ter pelo menos 8 caracteres." },
          { status: 400 }
        );
      }
    }

    const emailRegex = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
    if (!emailRegex.test(emailNorm)) {
      return NextResponse.json({ error: "E-mail inválido." }, { status: 400 });
    }

    // Verificar e-mail duplicado (global — cada e-mail só pode ter 1 org própria)
    const existingEmail = await prisma.user.findFirst({ where: { email: emailNorm } });
    if (existingEmail) {
      // Token do /convite + email igual ao do token = prova de acesso à caixa
      // (o link foi enviado pra lá). Cobre: scanner criou a conta antes do
      // humano, lead que voltou depois, senha aleatória do fluxo passwordless.
      // Só auto-loga quando o email bate com o do token — senão seria vetor
      // de takeover (digitar email alheio dentro de um token válido).
      const tokenEmail = typeof effEmailForn === "string" ? effEmailForn.trim().toLowerCase() : "";
      if (fromConviteToken && tokenEmail && emailNorm.toLowerCase() === tokenEmail && existingEmail.organizationId) {
        const sessionToken = generateSessionToken();
        const sessionExp   = sessionExpiresAt();
        await prisma.session.create({
          data: {
            id:             randomUUID(),
            token:          sessionToken,
            userId:         existingEmail.id,
            organizationId: existingEmail.organizationId,
            expiresAt:      sessionExp,
          },
        });
        const { trackFunnelEvent } = await import("@/lib/funnel-db");
        trackFunnelEvent({
          stage:      "acquisition",
          event:      "signup:returned",
          email:      emailNorm,
          source:     "email_token",
          campaignId: effCampaignId ?? undefined,
          data:       { t: body.t ?? null },
        }).catch(() => {});
        const response = NextResponse.json(
          { user: { id: existingEmail.id, email: existingEmail.email, organizationId: existingEmail.organizationId }, returning: true },
          { status: 200 }
        );
        response.cookies.set({ ...sessionCookieOptions(sessionExp), value: sessionToken });
        return response;
      }
      return NextResponse.json(
        { error: "Já existe uma conta com este e-mail." },
        { status: 409 }
      );
    }

    const hashedPassword = await bcrypt.hash(finalPassword, 12);
    const emailVerificationToken = randomBytes(32).toString("hex");

    // Criar organização em TRIAL de 7 dias — expira às 00:00 BRT do dia
    // seguinte ao 7º dia (BRT = UTC-3, sem DST desde 2019), não na hora
    // exata do cadastro. Cadastro em 13/10 → acesso 13–19/10 → corta
    // 20/10 00:00.
    const slug = await uniqueSlug(generateSlug(finalOrgName));

    const brtNow = new Date(Date.now() - 3 * 3600 * 1000);
    const trialEndsAt = new Date(Date.UTC(
      brtNow.getUTCFullYear(), brtNow.getUTCMonth(), brtNow.getUTCDate() + 7,
      3, 0, 0
    ));

    const org = await prisma.organization.create({
      data: {
        name: finalOrgName,
        slug,
        // Trial demonstra o produto vendido: plano PROFESSIONAL por 7 dias.
        // FREE capado (3 keywords, sem IA/propostas) não convencia a pagar.
        plan: "PROFESSIONAL",
        status: "TRIAL",
        trialEndsAt,
        maxUsers: 3,
        maxBids: 0,
        updatedAt: new Date(),
        // CNPJ e razão social para auto-setup e rastreio PNCP
        cnpj:        cnpjNorm || null,
        razaoSocial: effNomeForn || finalOrgName || null,
        // Black Friday: quem chega pelo email de prospecção (token /convite)
        // até 30/11 ganha o Professional mensal a R$97 — vitalício na assinatura.
        bfPromo: fromConviteToken && new Date() < new Date("2026-12-01T00:00:00-03:00"),
        // Dados do órgão que trouxe o usuário (via página de homologação)
        onboardingOrgao: effOrgao || null,
        // UF usada para personalizar alertas do usuário: prioriza a UF do
        // fornecedor (Receita); a UF do órgão é fallback (ele atua lá).
        onboardingUf: fornUf ?? effUf ?? null,
      },
    });

    // C2: registrar atribuição de campanha (campaignId) via AuditLog
    if (effCampaignId) {
      try {
        await prisma.auditLog.create({
          data: {
            organizationId: org.id,
            userId: null,
            action: "OTHER",
            entityType: "Organization",
            entityId: org.id,
            description: "signup_campaign_attribution",
            newValues: { campaignId: effCampaignId, orgao: effOrgao, uf: effUf, pncp: effPncp, source: "email" } as any,
          },
        });
      } catch (err) {
        console.error("[signup] Erro ao registrar campaignId:", err);
      }
    }

    // Criar usuário ADMIN da organização
    const user = await prisma.user.create({
      data: {
        name: finalName,
        email: emailNorm,
        password: hashedPassword,
        role: "ADMIN",
        isActive: true,
        organizationId: org.id,
        emailVerificationToken,
        acceptedTermsAt: new Date(),
        updatedAt: new Date(),
        // Se veio do fluxo sem senha (email token), marca para definir senha depois
        mustSetPassword: passwordlessFlow,
        // Token do /convite já prova acesso à caixa — email nasce verificado
        // e não mandamos "confirme seu email" (passo morto que perdia usuário).
        emailVerifiedAt: passwordlessFlow ? new Date() : null,
        // whatsappNumber só recebe celular real (DDD+9+8 dígitos): fixo do
        // CNPJ/Receita chegava aqui pré-preenchido e a jornada do Gabriel
        // mandava mensagem que nunca entregava. Fixo segue pra company.telefone.
        ...(isMobileBR(whatsapp) ? { whatsappNumber: whatsapp } : {}),
        // emailVerifiedAt fica null até verificar
      },
      include: {
        organization: {
          select: { id: true, name: true, slug: true, plan: true, status: true },
        },
      },
    });

    // Criar empresa exemplo para a organização
    // Usa dados reais do fornecedor se vieram da homologação
    const company = await prisma.company.create({
      data: {
        name: effNomeForn || finalOrgName || "Minha Empresa",
        cnpj: cnpjNorm || "00.000.000/0001-00",
        email: effEmailForn || emailNorm,
        telefone: effTelForn || whatsapp || "(00) 0000-0000",
        endereco: "Rua Exemplo",
        numero: "123",
        bairro: "Centro",
        cidade: fornCidade,
        uf: fornUf,
        cep: "70000-000",
        representanteNome: finalName,
        representanteCpf: "000.000.000-00",
        representanteCargo: "Sócio-Administrador",
        banco: "Banco do Brasil",
        agencia: "0001",
        conta: "12345-6",
        validadeProposta: "60",
        organizationId: org.id,
        updatedAt: new Date(),
      },
    });

    // Se veio com contexto de contrato, criar keywords de monitoramento automaticamente
    if (effObjeto) {
      try {
        const keywords = extractKeywordsFromObjeto(effObjeto);
        for (const keyword of keywords) {
          if (keyword.length < 3 || isJunkKeyword(keyword)) continue;
          const existing = await prisma.pncpKeyword.findFirst({
            where: {
              organizationId: org.id,
              keyword: { equals: keyword, mode: "insensitive" },
            },
          });
          if (!existing) {
            await prisma.pncpKeyword.create({
              data: {
                organizationId: org.id,
                keyword,
                // Nasce nacional — UF do cadastro não é mais default.
                // O usuário restringe por UF/cidade explicitamente se quiser.
                uf: null,
                isActive: true,
              },
            });
          }
        }
      } catch (err) {
        console.error("[signup] Erro ao criar keywords automáticas:", err);
      }
    }

    // Se veio com contrato, importar o contrato completo do PNCP (fire-and-forget, não bloqueia o cadastro)
    if (effCompraKey) {
      importarContratoPNCP(effCompraKey, org.id, company.id, user.id)
        .then((importado) => {
          if (importado) {
            console.log("[signup] Contrato importado (async):", importado.bidId, "-", importado.itensCount, "itens");
          }
        })
        .catch((err) => {
          console.error("[signup] Erro ao importar contrato do PNCP (async):", err);
        });
    }

    // Criar LicitanteProspecto automaticamente com dados do fornecedor
    if (effCnpjForn) {
      try {
        await prisma.licitanteProspecto.upsert({
          where: {
            cnpj_organizationId: {
              cnpj: effCnpjForn,
              organizationId: org.id,
            },
          },
          update: {
            nome: effNomeForn || finalOrgName,
            email: effEmailForn || undefined,
            telefone: effTelForn || undefined,
            cnaeDescricao: effCnaeForn || undefined,
            uf: fornUf ?? undefined,
            municipio: fornCidade ?? undefined,
            source: "pncp",
          },
          create: {
            organizationId: org.id,
            cnpj: effCnpjForn,
            nome: effNomeForn || finalOrgName,
            email: effEmailForn || undefined,
            telefone: effTelForn || undefined,
            cnaeDescricao: effCnaeForn || undefined,
            uf: fornUf,
            municipio: fornCidade,
            ufsAtuacao: effUf ? [effUf] : [],
            source: "pncp",
            status: "NOVO",
          },
        });
      } catch (err) {
        console.error("[signup] Erro ao criar LicitanteProspecto:", err);
      }
    }

    // Enviar emails (não bloquear o cadastro se falhar)
    if (passwordlessFlow) {
      // Veio do convite: em vez de verificação redundante, manda o email de
      // "defina sua senha" — é acesso durável real (sessão pode morrer) e
      // já é um email de boas-vindas com contexto de trial.
      const resetToken = randomBytes(32).toString("hex");
      await prisma.user.update({
        where: { id: user.id },
        data: {
          passwordResetToken:     resetToken,
          passwordResetExpiresAt: new Date(Date.now() + 72 * 3600 * 1000),
        },
      }).catch(() => {});
      Promise.allSettled([
        sendSignupSetPasswordEmail(emailNorm, finalName, finalOrgName, resetToken),
      ]).catch(() => {});
    } else {
      Promise.allSettled([
        sendVerificationEmail(emailNorm, finalName, emailVerificationToken),
        sendWelcomeEmail(emailNorm, finalName, finalOrgName),
      ]).catch(() => {});
    }

    // Dispara busca PNCP em background (fire-and-forget) para popular cache
    if (cnpjNorm && cnpjNorm.length >= 14) {
      triggerPncpCacheFetch(cnpjNorm);
    }

    // WhatsApp: alerta o dono + boas-vindas ao cadastrado (fire-and-forget;
    // no-op se WHATSAPP_API_URL não estiver configurada)
    import("@/lib/whatsapp-notify")
      .then(({ notifySignupWhatsApp }) =>
        notifySignupWhatsApp({
          name: finalName,
          orgName: finalOrgName,
          cnpj: cnpjNorm || effCnpjForn || null,
          whatsapp: whatsapp || effTelForn || null,
          source: trustedFlow ? "homologation" : "direct",
        }),
      )
      .catch(() => {});

    // Jornada WhatsApp imediata: enfileira a 1ª mensagem no signup — o
    // service local drena em ~60s em vez de esperar o cron diário.
    // after() garante que a lambda não morre antes do INSERT na fila.
    if (isMobileBR(whatsapp) || isMobileBR(effTelForn)) {
      after(async () => {
        const { enqueueSignupJourney } = await import("@/lib/wa-journey");
        await enqueueSignupJourney(org.id);
      });
    }

    // Criar sessão imediatamente (usuário usa o sistema mas vê aviso de verificação)
    const token = generateSessionToken();
    const expiresAt = sessionExpiresAt();

    await prisma.session.create({
      data: {
        id: randomUUID(),
        token,
        userId: user.id,
        organizationId: org.id,
        expiresAt,
      },
    });

    // Tracking de funil: signup completado + trial iniciado
    // Loga erro em vez de silenciar — bug de FK em campaignId já passou despercebido
    const { trackSignupComplete, trackTrialStarted } = await import("@/lib/funnel-db");
    trackSignupComplete({
      email: emailNorm,
      organizationId: org.id,
      userId: user.id,
      source: trustedFlow ? "homologation" : "direct",
      campaignId: effCampaignId ?? undefined,
      hasBidAuto: Boolean(effCompraKey),
      signupToken: body.t ?? undefined,
      cnpj: cnpjNorm || undefined,
    }).catch((err) => {
      console.error("[signup] Erro ao trackear signup:complete:", err?.message ?? err);
    });
    trackTrialStarted(org.id, "PROFESSIONAL").catch((err) => {
      console.error("[signup] Erro ao trackear trial:started:", err?.message ?? err);
    });

    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          organizationId: user.organizationId,
          organization: user.organization,
          emailVerified: false,
        },
      },
      { status: 201 }
    );

    response.cookies.set({ ...sessionCookieOptions(expiresAt), value: token });

    return response;
  } catch (error: any) {
    // Erro de validação do payload = 400 (não é erro interno do servidor)
    if (error instanceof z.ZodError) {
      console.warn("[signup] Payload inválido:", JSON.stringify(error.issues));
      return NextResponse.json(
        { error: "Dados inválidos. Recarregue a página e tente novamente." },
        { status: 400 }
      );
    }
    console.error("[signup] Erro 500 detalhado:", error?.message || error, error?.stack);
    return NextResponse.json({ error: "Erro interno. Tente novamente." }, { status: 500 });
  }
}
