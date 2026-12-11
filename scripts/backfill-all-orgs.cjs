/**
 * Backfill universal — para TODAS as organizações:
 * 
 * 1. Re-busca itens no PNCP para contratos cacheados sem itens
 * 2. Sincroniza ATAs (cria Bid → BidItem → Proposal → Ata → AtaItem)
 * 
 * Uso: node scripts/backfill-all-orgs.cjs
 * 
 * Funciona de forma resumível: só processa o que está faltando.
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_V1     = "https://pncp.gov.br/api/pncp/v1";
const UA          = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

// ── Helpers de fetch com retry ─────────────────────────────────────────────

async function fetchWithRetry(url, opts = {}, retries = 3) {
  const { timeoutMs = 15000, ...fetchOpts } = opts;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...fetchOpts,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429) {
        await new Promise(r => setTimeout(r, 2000 * attempt));
        continue;
      }
      if (res.status >= 500) {
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, 1000 * attempt));
          continue;
        }
      }
      return res;
    } catch (e) {
      if (attempt === retries) return null;
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
  return null;
}

// ── Buscar itens de uma compra no PNCP ─────────────────────────────────────

async function fetchItensCompra(compraKey) {
  const m = compraKey.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const base = `${PNCP_V1}/orgaos/${m[1]}/compras/${m[4]}/${parseInt(m[3], 10)}/itens`;
  const all = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const res = await fetchWithRetry(`${base}?pagina=${pagina}&tamanhoPagina=50`, {
      headers: { Accept: "application/json", "User-Agent": UA },
      timeoutMs: 15000,
    });
    if (!res || !res.ok) break;
    const j = await res.json().catch(() => null);
    if (!j) break;
    const pageItems = Array.isArray(j) ? j : (j?.itens ?? j?.data ?? []);
    if (pageItems.length === 0) break;
    all.push(...pageItems);
    if (pageItems.length < 50) break;
  }
  return all.length > 0 ? all : null;
}

// ── Buscar detail de um contrato ───────────────────────────────────────────

async function fetchContratoDetail(ctrl) {
  const m = ctrl.match(/^(\d{14})-(\d+)-(\d+)\/(\d{4})$/);
  if (!m) return null;
  const url = `${PNCP_V1}/orgaos/${m[1]}/contratos/${m[4]}/${parseInt(m[3], 10)}`;
  const res = await fetchWithRetry(url, {
    headers: { Accept: "application/json", "User-Agent": UA },
    timeoutMs: 12000,
  });
  if (!res || !res.ok) return null;
  return await res.json().catch(() => null);
}

// ── Extrair marca/modelo (simplificado) ────────────────────────────────────

function extractMarcaModelo(texto) {
  if (!texto) return { marca: null, modelo: null };
  const marcas = ["dell", "hp", "lenovo", "acer", "asus", "samsung", "lg", "positivo", "intelbras", "apple", "logitech", "epson", "brother", "canon", "xerox"];
  const lower = texto.toLowerCase();
  for (const m of marcas) {
    if (lower.includes(m)) return { marca: m.charAt(0).toUpperCase() + m.slice(1), modelo: null };
  }
  return { marca: null, modelo: null };
}

// ── Etapa 1: Re-buscar itens para contratos sem itens ──────────────────────

async function backfillItensCache() {
  console.log("\n=== Etapa 1: Re-buscar itens no PNCP ===\n");
  
  const semItens = await prisma.pncpContratoCache.findMany({
    where: {
      OR: [
        { totalItensCompra: null },
        { totalItensCompra: 0 },
      ],
      numeroControlePncpCompra: { not: null },
    },
    select: {
      id: true, numeroControlePNCP: true, numeroControlePncpCompra: true,
      nomeOrgao: true, cnpjFornecedor: true,
    },
    take: 5000,
  });

  console.log(`Contratos sem itens no cache: ${semItens.length}`);

  if (semItens.length === 0) return;

  let atualizados = 0, falhas = 0;
  const BATCH = 3; // Paralelismo baixo para não sobrecarregar PNCP

  for (let i = 0; i < semItens.length; i += BATCH) {
    const batch = semItens.slice(i, i + BATCH);
    const results = await Promise.allSettled(batch.map(async (c) => {
      if (!c.numeroControlePncpCompra) return null;
      const itens = await fetchItensCompra(c.numeroControlePncpCompra);
      if (!itens || itens.length === 0) return null;
      
      await prisma.pncpContratoCache.update({
        where: { id: c.id },
        data: {
          itensCompra: itens,
          totalItensCompra: itens.length,
          itensFetchedAt: new Date(),
        },
      });
      return itens.length;
    }));

    for (const r of results) {
      if (r.status === "fulfilled" && r.value) atualizados++;
      else falhas++;
    }

    process.stdout.write(`\r  Processados ${Math.min(i + BATCH, semItens.length)}/${semItens.length} (atualizados: ${atualizados}, falhas: ${falhas})`);

    // Pausa entre lotes
    if (i + BATCH < semItens.length) {
      await new Promise(r => setTimeout(r, 500));
    }
  }

  console.log(`\n  Itens atualizados: ${atualizados}, Falhas: ${falhas}`);
}

// ── Etapa 2: Sincronizar ATAs para todas as organizações ───────────────────

async function syncAtasForOrg(orgId, cnpj) {
  const atasCache = await prisma.pncpContratoCache.findMany({
    where: { cnpjFornecedor: cnpj, categoriaObjeto: "ATA" },
    select: {
      id: true, numeroControlePNCP: true, numeroControlePncpCompra: true,
      nomeOrgao: true, cnpjOrgao: true, ufOrgao: true, municipioOrgao: true,
      objeto: true, valorGlobal: true, dataPublicacao: true,
      dataVigenciaInicio: true, dataVigenciaFim: true,
      numeroContratoEmpenho: true, processo: true, tipoContratoNome: true,
      urlContrato: true, itensCompra: true, totalItensCompra: true,
    },
    orderBy: { dataPublicacao: "desc" },
    take: 200,
  });

  if (atasCache.length === 0) return { criadas: 0, atualizadas: 0, itens: 0 };

  let criadas = 0, atualizadas = 0, itensCriados = 0;

  for (const ata of atasCache) {
    try {
      const pncpControle = ata.numeroControlePNCP;
      if (!pncpControle) continue;

      let itens = [];
      try {
        itens = typeof ata.itensCompra === "string"
          ? JSON.parse(ata.itensCompra)
          : (ata.itensCompra ?? []);
      } catch { itens = []; }

      const ano = ata.dataPublicacao ? new Date(ata.dataPublicacao).getFullYear() : new Date().getFullYear();
      const numeroEdital = ata.numeroContratoEmpenho ?? ata.processo ?? pncpControle.split("-").pop() ?? "";
      const orgao = ata.nomeOrgao ?? "Órgão";
      const dataInicio = ata.dataVigenciaInicio ?? ata.dataPublicacao ?? new Date();
      const dataFim = ata.dataVigenciaFim ?? new Date(Date.now() + 365 * 86400000);
      const valorHomologado = ata.valorGlobal ?? 0;
      const ataStatus = dataFim < new Date() ? "VENCIDA" : "ATIVA";

      // Verificar se já existe Bid
      const existingBid = await prisma.bid.findFirst({
        where: { organizationId: orgId, pncpControle },
        include: { proposal: { take: 1, include: { ata: true } } },
      });

      if (existingBid) {
        // ATUALIZAR
        await prisma.bid.update({
          where: { id: existingBid.id },
          data: {
            valorHomologado: valorHomologado || existingBid.valorHomologado,
            dataHomologacao: ata.dataPublicacao ?? existingBid.dataHomologacao,
            pncpSyncedAt: new Date(),
            srp: true,
          },
        });

        // Criar BidItems se não existirem
        const existingBidItemCount = await prisma.bidItem.count({ where: { bidId: existingBid.id } });
        if (existingBidItemCount === 0 && itens.length > 0) {
          for (const item of itens) {
            try {
              await prisma.bidItem.create({
                data: {
                  bidId: existingBid.id,
                  description: item.descricao ?? `Item ${item.numeroItem ?? "?"}`,
                  quantity: item.quantidade ?? 1,
                  unit: item.unidadeMedida ?? null,
                  referencePrice: item.valorUnitarioEstimado ?? item.valorUnitario ?? null,
                },
              });
              itensCriados++;
            } catch (e) {}
          }
        }

        // Atualizar Ata se existir
        const existingProposal = existingBid.proposal[0];
        if (existingProposal?.ata.length) {
          for (const existingAta of existingProposal.ata) {
            await prisma.ata.update({
              where: { id: existingAta.id },
              data: {
                dataInicio, dataFim,
                numero: ata.numeroContratoEmpenho ?? existingAta.numero,
                secretaria: orgao,
                departamento: ata.municipioOrgao ?? existingAta.departamento,
                pncpControle, pncpSyncedAt: new Date(),
                status: ataStatus,
              },
            });

            // Criar AtaItems se não existirem
            const existingAtaItemCount = await prisma.ataItem.count({ where: { ataId: existingAta.id } });
            if (existingAtaItemCount === 0 && itens.length > 0) {
              const bidItems = await prisma.bidItem.findMany({ where: { bidId: existingBid.id } });
              for (let i = 0; i < bidItems.length && i < itens.length; i++) {
                try {
                  const item = itens[i];
                  const { marca, modelo } = extractMarcaModelo(item?.descricao ?? "");
                  await prisma.ataItem.create({
                    data: {
                      ataId: existingAta.id,
                      bidItemId: bidItems[i].id,
                      quantidadeContratada: item?.quantidade ?? 1,
                      valorUnitario: item?.valorUnitarioEstimado ?? item?.valorUnitario ?? 0,
                      marca, modelo,
                    },
                  });
                } catch (e) {}
              }
            }
          }
        }
        atualizadas++;
        continue;
      }

      // Verificar duplicata por orgao+numeroEdital+ano
      const duplicateBid = await prisma.bid.findFirst({
        where: { organizationId: orgId, orgao, numeroEdital, ano },
        include: { proposal: { take: 1, include: { ata: true } } },
      });

      if (duplicateBid) {
        await prisma.bid.update({
          where: { id: duplicateBid.id },
          data: {
            valorHomologado: valorHomologado || duplicateBid.valorHomologado,
            pncpControle, pncpSyncedAt: new Date(), srp: true,
          },
        });

        // Criar BidItems se não existirem
        const dupBidItemCount = await prisma.bidItem.count({ where: { bidId: duplicateBid.id } });
        if (dupBidItemCount === 0 && itens.length > 0) {
          for (const item of itens) {
            try {
              await prisma.bidItem.create({
                data: {
                  bidId: duplicateBid.id,
                  description: item.descricao ?? `Item ${item.numeroItem ?? "?"}`,
                  quantity: item.quantidade ?? 1,
                  unit: item.unidadeMedida ?? null,
                  referencePrice: item.valorUnitarioEstimado ?? item.valorUnitario ?? null,
                },
              });
              itensCriados++;
            } catch (e) {}
          }
        }

        const dupProposal = duplicateBid.proposal[0];
        if (dupProposal?.ata.length) {
          for (const dupAta of dupProposal.ata) {
            await prisma.ata.update({
              where: { id: dupAta.id },
              data: {
                dataInicio, dataFim,
                numero: ata.numeroContratoEmpenho ?? dupAta.numero,
                secretaria: orgao, pncpControle, pncpSyncedAt: new Date(),
                status: ataStatus,
              },
            });

            const dupAtaItemCount = await prisma.ataItem.count({ where: { ataId: dupAta.id } });
            if (dupAtaItemCount === 0 && itens.length > 0) {
              const bidItems = await prisma.bidItem.findMany({ where: { bidId: duplicateBid.id } });
              for (let i = 0; i < bidItems.length && i < itens.length; i++) {
                try {
                  const item = itens[i];
                  const { marca, modelo } = extractMarcaModelo(item?.descricao ?? "");
                  await prisma.ataItem.create({
                    data: {
                      ataId: dupAta.id,
                      bidItemId: bidItems[i].id,
                      quantidadeContratada: item?.quantidade ?? 1,
                      valorUnitario: item?.valorUnitarioEstimado ?? item?.valorUnitario ?? 0,
                      marca, modelo,
                    },
                  });
                } catch (e) {}
              }
            }
          }
        }
        atualizadas++;
        continue;
      }

      // CRIAR — cadeia completa
      const licitacao = await prisma.licitacoes.create({
        data: { ano, numeroEdital, numeroProcesso: ata.processo ?? null, orgao },
      });

      const bid = await prisma.bid.create({
        data: {
          orgao, numeroEdital, numeroProcesso: ata.processo ?? null, ano,
          title: ata.objeto?.slice(0, 255) ?? null,
          description: ata.objeto ?? null,
          openDate: ata.dataPublicacao ?? null,
          closeDate: ata.dataVigenciaFim ?? null,
          licitacaoId: licitacao.id, organizationId: orgId,
          bidStatus: "ATA_PUBLICADA",
          pncpCompraKey: ata.numeroControlePncpCompra ?? null,
          pncpControle, cnpjVencedor: cnpj,
          valorHomologado, dataHomologacao: ata.dataPublicacao ?? null,
          srp: true, pncpSyncedAt: new Date(),
        },
      });

      const bidItemIds = [];
      for (const item of itens) {
        try {
          const bi = await prisma.bidItem.create({
            data: {
              bidId: bid.id,
              description: item.descricao ?? `Item ${item.numeroItem ?? "?"}`,
              quantity: item.quantidade ?? 1,
              unit: item.unidadeMedida ?? null,
              referencePrice: item.valorUnitarioEstimado ?? item.valorUnitario ?? null,
            },
          });
          bidItemIds.push(bi.id);
          itensCriados++;
        } catch (e) {}
      }

      const proposal = await prisma.proposal.create({
        data: { bidId: bid.id, status: "HOMOLOGADA" },
      });

      const ataRecord = await prisma.ata.create({
        data: {
          proposalId: proposal.id, dataInicio, dataFim,
          numero: ata.numeroContratoEmpenho ?? null,
          secretaria: orgao, departamento: ata.municipioOrgao ?? null,
          observacao: ata.objeto ?? null,
          pncpCompraKey: ata.numeroControlePncpCompra ?? null,
          pncpControle, pncpSyncedAt: new Date(), status: ataStatus,
        },
      });

      for (let i = 0; i < bidItemIds.length && i < itens.length; i++) {
        try {
          const item = itens[i];
          const { marca, modelo } = extractMarcaModelo(item?.descricao ?? "");
          await prisma.ataItem.create({
            data: {
              ataId: ataRecord.id, bidItemId: bidItemIds[i],
              quantidadeContratada: item?.quantidade ?? 1,
              valorUnitario: item?.valorUnitarioEstimado ?? item?.valorUnitario ?? 0,
              marca, modelo,
            },
          });
        } catch (e) {}
      }

      criadas++;
    } catch (e) {
      // Ignora erro individual
    }
  }

  return { criadas, atualizadas, itens: itensCriados };
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log("=== Backfill Universal — Todas as Organizações ===\n");

  // Etapa 1: Re-buscar itens no PNCP
  await backfillItensCache();

  // Etapa 2: Sincronizar ATAs para cada organização
  console.log("\n=== Etapa 2: Sincronizar ATAs ===\n");

  const orgs = await prisma.organization.findMany({
    where: { cnpj: { not: null } },
    select: { id: true, name: true, cnpj: true },
  });

  console.log(`Organizações com CNPJ: ${orgs.length}\n`);

  let totalCriadas = 0, totalAtualizadas = 0, totalItens = 0;

  for (let i = 0; i < orgs.length; i++) {
    const org = orgs[i];
    const cnpj = org.cnpj?.replace(/\D/g, "");
    if (!cnpj || cnpj.length < 14) continue;

    // Contar contratos no cache
    const cacheCount = await prisma.pncpContratoCache.count({
      where: { cnpjFornecedor: cnpj },
    });

    if (cacheCount === 0) {
      console.log(`  ${i+1}/${orgs.length} ${org.name?.substring(0, 30)} — sem contratos no cache, pulando`);
      continue;
    }

    process.stdout.write(`  ${i+1}/${orgs.length} ${org.name?.substring(0, 30)} (${cacheCount} contratos)... `);

    try {
      const result = await syncAtasForOrg(org.id, cnpj);
      totalCriadas += result.criadas;
      totalAtualizadas += result.atualizadas;
      totalItens += result.itens;
      console.log(`criadas: ${result.criadas}, atualizadas: ${result.atualizadas}, itens: ${result.itens}`);
    } catch (e) {
      console.log(`ERRO: ${e.message.slice(0, 60)}`);
    }
  }

  console.log(`\n=== Resultado Final ===`);
  console.log(`ATAs criadas: ${totalCriadas}`);
  console.log(`ATAs atualizadas: ${totalAtualizadas}`);
  console.log(`Itens criados: ${totalItens}`);

  // Stats globais
  const totalBids = await prisma.bid.count();
  const totalAtas = await prisma.ata.count();
  const totalBidItems = await prisma.bidItem.count();
  const totalAtaItems = await prisma.ataItem.count();
  const totalCacheComItens = await prisma.pncpContratoCache.count({
    where: { totalItensCompra: { gt: 0 } },
  });
  const totalCache = await prisma.pncpContratoCache.count();

  console.log(`\n=== Stats Globais ===`);
  console.log(`Cache: ${totalCache} contratos (${totalCacheComItens} com itens)`);
  console.log(`Bids: ${totalBids}, Atas: ${totalAtas}`);
  console.log(`BidItems: ${totalBidItems}, AtaItems: ${totalAtaItems}`);

  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
