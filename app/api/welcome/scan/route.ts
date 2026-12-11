import { NextRequest, NextResponse } from "next/server";
import { fetchPncpOpenProposals, buildPncpId, buildPncpUrl, type PncpContratacao } from "@/lib/pncp";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  // Permite acesso público para página de welcome
  const user = await getCurrentUser();

  const { searchParams } = new URL(req.url);
  // Aceita múltiplos parâmetros termo (OR entre eles)
  const termos = searchParams.getAll("termo").map(t => t.trim()).filter(t => t.length >= 2);
  // uf="*"     → nacional explícito (pula o fallback para onboardingUf)
  // uf="RO,AC" → até 3 UFs (o config-radar permite seleção múltipla)
  // uf vazio   → fallback para a UF da organização
  const ufParam = (searchParams.get("uf") ?? "").trim().toUpperCase();

  if (termos.length === 0) {
    return NextResponse.json({ error: "Informe um termo de busca (mín. 2 caracteres)" }, { status: 400 });
  }

  // Normaliza todos os termos e seus tokens
  const normalize = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  const termosNorm = termos.map(t => ({
    full: normalize(t),
    tokens: t.split(/[\s,;]+/).map(normalize).filter((tt: string) => tt.length >= 2),
  }));

  // Resolve lista de UFs: "*" = nacional, lista = até 3, vazio = UF da org
  let ufs: string[] = ufParam === "*"
    ? []
    : ufParam.split(",").map((s) => s.trim()).filter((s) => s.length === 2).slice(0, 3);
  if (ufs.length === 0 && !ufParam && user?.organizationId) {
    const org = await prisma.organization.findUnique({
      where: { id: user.organizationId },
      select: { onboardingUf: true, cnpj: true },
    });
    if (org?.onboardingUf) ufs = [org.onboardingUf];
  }

  try {
    // 1 UF (ou nacional): 7 páginas (~350 resultados) — com UF é rápido
    // Multi-UF: 4 páginas por UF em paralelo (~200 por estado)
    let contratacoes: PncpContratacao[] = [];
    if (ufs.length <= 1) {
      contratacoes = await fetchPncpOpenProposals(7, ufs[0], 90, 1);
    } else {
      const batches = await Promise.allSettled(
        ufs.map((u) => fetchPncpOpenProposals(4, u, 90, 1)),
      );
      contratacoes = batches.flatMap((b) => (b.status === "fulfilled" ? b.value : []));
    }

    // Retry: se voltou 0, tenta novamente sem UF (nacional) para não deixar o welcome vazio
    if (contratacoes.length === 0) {
      console.warn("[welcome/scan] PNCP retornou 0 com UF — tentando sem UF (nacional)");
      contratacoes = await fetchPncpOpenProposals(7, undefined, 90, 1);
    }

    // Filtra localmente — OR entre todos os termos
    const matches = contratacoes.filter((c: PncpContratacao) => {
      const obj = normalize(c.objetoCompra ?? "");
      const kw = normalize(c.palavrasChave ?? "");
      return termosNorm.some(t =>
        obj.includes(t.full) ||
        kw.includes(t.full) ||
        t.tokens.some((tt: string) => obj.includes(tt) || kw.includes(tt))
      );
    });

    // Ordena por data de publicação desc
    matches.sort((a, b) => {
      const da = a.dataPublicacaoPncp ? new Date(a.dataPublicacaoPncp).getTime() : 0;
      const db = b.dataPublicacaoPncp ? new Date(b.dataPublicacaoPncp).getTime() : 0;
      return db - da;
    });

    // Limita a 20 resultados
    const limited = matches.slice(0, 20);

    // Persiste os matches no radar (PncpNotification): o welcome mostra os
    // editais, mas sem gravar eles o app nasce vazio e o usuário nunca volta
    // ("0 retornos >12h" do funil). skipDuplicates torna idempotente —
    // o scan roda mais de uma vez durante o onboarding.
    if (user?.organizationId && limited.length > 0) {
      const rows = limited
        .filter((c) => c.dataPublicacaoPncp && c.orgaoEntidade?.cnpj)
        .map((c) => {
          const obj = normalize(c.objetoCompra ?? "");
          const kwTxt = normalize(c.palavrasChave ?? "");
          const hit = termosNorm.find(t =>
            obj.includes(t.full) || kwTxt.includes(t.full) ||
            t.tokens.some(tt => obj.includes(tt) || kwTxt.includes(tt))
          );
          const cnpj = c.orgaoEntidade!.cnpj;
          return {
            organizationId: user.organizationId!,
            keyword: hit?.full ?? termosNorm[0]?.full ?? "onboarding",
            pncpId: buildPncpId(cnpj, c.anoCompra, c.sequencialCompra),
            orgaoNome: c.orgaoEntidade?.razaoSocial ?? "Órgão não informado",
            orgaoCnpj: cnpj,
            objeto: c.objetoCompra ?? "",
            valorEstimado: c.valorTotalEstimado ?? null,
            uf: c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade?.ufSigla ?? null,
            cidade: c.unidadeOrgao?.municipioNome ?? null,
            dataPublicacao: new Date(c.dataPublicacaoPncp!),
            dataEncerramentoProposta: c.dataEncerramentoProposta ? new Date(c.dataEncerramentoProposta) : null,
            pncpUrl: buildPncpUrl(cnpj, c.anoCompra, c.sequencialCompra),
            modalidadeNome: c.modalidadeNome ?? null,
            tags: ["onboarding"],
          };
        });
      await prisma.pncpNotification.createMany({ data: rows, skipDuplicates: true }).catch(() => {});
    }

    // Formata para o frontend
    const results = limited.map((c) => ({
      orgao: c.orgaoEntidade?.razaoSocial ?? "",
      orgaoCnpj: c.orgaoEntidade?.cnpj ?? "",
      objeto: c.objetoCompra ?? "",
      valorEstimado: c.valorTotalEstimado ?? null,
      dataPublicacao: c.dataPublicacaoPncp ?? null,
      dataEncerramento: c.dataEncerramentoProposta ?? null,
      modalidade: c.modalidadeNome ?? "",
      uf: c.unidadeOrgao?.ufSigla ?? c.orgaoEntidade?.ufSigla ?? null,
      pncpUrl: `https://pncp.gov.br/app/editais/${c.orgaoEntidade?.cnpj}/${c.anoCompra}/${String(c.sequencialCompra).padStart(8, "0")}`,
    }));

    return NextResponse.json({
      termos,
      ufs,
      totalEncontrado: matches.length,
      totalAmostrado: contratacoes.length,
      results,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Erro ao buscar PNCP: ${msg}` }, { status: 502 });
  }
}
