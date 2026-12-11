/**
 * Backfill por usuário — processa UM CNPJ por vez.
 * 
 * Uso: node scripts/backfill-org.cjs <cnpj-ou-org-id>
 * 
 * Faz:
 * 1. Busca todos os contratos do CNPJ no PNCP Search
 * 2. Para cada contrato: busca detail + itens + salva no cache
 * 3. Sincroniza ATAs (cria Bid → BidItem → Proposal → Ata → AtaItem)
 * 4. Mostra resultado final
 */

const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

const PNCP_SEARCH = "https://pncp.gov.br/api/search/";
const PNCP_V1     = "https://pncp.gov.br/api/pncp/v1";
const UA          = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

// ── Fetch com retry ────────────────────────────────────────────────────────

async function fetchWithRetry(url, opts = {}, retries = 4) {
  const { timeoutMs = 15000, ...fetchOpts } = opts;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...fetchOpts,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429) {
        const wait = 2000 * attempt;
        console.log(`  429 — aguardando ${wait}ms (tentativa ${attempt}/${retries})`);
        await new Promise(r => setTimeout(r, wait));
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
      if (attempt === retries) {
        console.log(`  ERRO após ${retries} tentativas: ${e.message.slice(0, 60)}`);
        return null;
      }
      await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
  return null;
}

// ── Buscar contratos no PNCP Search ────────────────────────────────────────

async function searchContratos(cnpj, pagina, tamPagina = 50) {
  const params = new URLSearchParams({
    q: cnpj, tipos_documento: "contrato", ordenacao: "-data",
    pagina: String(pagina), tam_pagina: String(tamPagina),
  });
  const res = await fetchWithRetry(`${PNCP_SEARCH}?${params}`, {
    headers: { Accept: "application/json", "User-Agent": UA },
    timeoutMs: 20000,
  });
  if (!res || !res.ok) return { items: [], total: 0 };
  const j = await res.json().catch(() => null);
  if (!j) return { items: [], total: 0 };
  return { items: j.items ?? [], total: j.total ?? j.count ?? 0 };
}

function pncpContratoUrl(ctrl) {
  const m = ctrl.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  if (!m) return null;
  return `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2], 10)}`;
}

// ── Buscar detail do contrato ──────────────────────────────────────────────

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

// ── Buscar itens da compra ─────────────────────────────────────────────────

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

// ── Extrair marca/modelo ───────────────────────────────────────────────────

function extractMarcaModelo(texto) {
  if (!texto) return { marca: null, modelo: null };
  const marcas = ["dell", "hp", "lenovo", "acer", "asus", "samsung", "lg", "positivo", "intelbras", "apple", "logitech", "epson", "brother", "canon", "xerox"];
  const lower = texto.toLowerCase();
  for (const m of marcas) {
    if (lower.includes(m)) return { marca: m.charAt(0).toUpperCase() + m.slice(1), modelo: null };
  }
  return { marca: null, modelo: null };
}

// ── Etapa 1: Buscar e cachear contratos + itens ────────────────────────────

async function buscarContratos(cnpj) {
  console.log(`\n--- Etapa 1: Buscar contratos no PNCP ---\n`);

  const first = await searchContratos(cnpj, 1);
  console.log(`PNCP Search: ${first.items.length} itens, total: ${first.total}`);

  if (first.items.length === 0) {
    console.log("Nenhum contrato encontrado para este CNPJ.");
    return 0;
  }

  const totalPages = Math.min(Math.ceil(first.total / 50), 10);
  console.log(`Páginas a buscar: ${totalPages}`);

  const extra = totalPages > 1
    ? await Promise.allSettled(Array.from({ length: totalPages - 1 }, (_, i) => searchContratos(cnpj, i + 2)))
    : [];
  const allItems = [...first.items, ...extra.flatMap(r => r.status === "fulfilled" ? r.value.items : [])];
  console.log(`Total itens coletados: ${allItems.length}\n`);

  let inseridos = 0, atualizados = 0, comItens = 0, semItens = 0;

  for (let i = 0; i < allItems.length; i++) {
    const item = allItems[i];
    const ctrl = item.numero_controle_pncp;
    if (!ctrl) { console.log(`  ${i+1}: sem numero_controle_pncp`); continue; }

    process.stdout.write(`  ${i+1}/${allItems.length}: ${ctrl} — ${item.orgao_nome?.substring(0, 30)}... `);

    // Verifica se já tem itens no cache
    const existing = await prisma.pncpContratoCache.findUnique({
      where: { numeroControlePNCP: ctrl },
      select: { totalItensCompra: true },
    });

    if (existing?.totalItensCompra && existing.totalItensCompra > 0) {
      console.log("JÁ TEM ITENS — pulando");
      comItens++;
      continue;
    }

    // Busca detail
    const detail = await fetchContratoDetail(ctrl);
    const numeroControlePncpCompra = detail?.numeroControlePncpCompra ?? null;
    const nomeFornecedor = detail?.nomeRazaoSocialFornecedor ?? null;
    const numeroContratoEmpenho = detail?.numeroContratoEmpenho ?? null;
    const processo = detail?.processo ?? null;
    const objetoCompleto = detail?.objetoContrato ?? item.description ?? item.title ?? null;

    // Busca itens da compra
    let itensCompra = null, totalItens = 0;
    if (numeroControlePncpCompra) {
      itensCompra = await fetchItensCompra(numeroControlePncpCompra);
      totalItens = itensCompra?.length ?? 0;
    }

    const modalidadeNome = item.modalidade_licitacao_nome ?? null;
    const isPregao = modalidadeNome?.toLowerCase().includes("preg");
    const categoriaObjeto = isPregao ? "ATA" : "CONTRATO";

    const data = {
      cnpjFornecedor: cnpj,
      nomeFornecedor,
      nomeOrgao: item.orgao_nome ?? null,
      cnpjOrgao: item.orgao_cnpj ?? null,
      ufOrgao: (item.uf ?? "").toUpperCase() || null,
      municipioOrgao: item.municipio_nome ?? null,
      tipoContratoId: item.tipo_contrato_id ? Number(item.tipo_contrato_id) : null,
      tipoContratoNome: item.tipo_contrato_nome ?? null,
      categoriaObjeto,
      objeto: objetoCompleto,
      valorGlobal: Number(item.valor_global ?? 0) || null,
      dataPublicacao: item.data_publicacao_pncp ? new Date(item.data_publicacao_pncp) : new Date(),
      dataVigenciaInicio: item.data_inicio_vigencia ? new Date(item.data_inicio_vigencia) : null,
      dataVigenciaFim: item.data_fim_vigencia ? new Date(item.data_fim_vigencia) : null,
      urlContrato: pncpContratoUrl(ctrl),
      numeroControlePncpCompra,
      numeroContratoEmpenho,
      processo,
      itensCompra: itensCompra ?? undefined,
      totalItensCompra: totalItens || undefined,
      itensFetchedAt: itensCompra ? new Date() : undefined,
    };
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));

    try {
      const result = await prisma.pncpContratoCache.upsert({
        where: { numeroControlePNCP: ctrl },
        update: clean,
        create: { numeroControlePNCP: ctrl, ...clean },
      });
      if (totalItens > 0) { comItens++; inseridos++; }
      else { semItens++; atualizados++; }
      console.log(`OK (itens: ${totalItens})`);
    } catch (e) {
      console.log(`ERRO: ${e.message.slice(0, 60)}`);
      semItens++;
    }
  }

  console.log(`\n  Resumo: ${inseridos} novos com itens, ${atualizados} sem itens, ${comItens} já tinham itens`);
  return allItems.length;
}

// ── Etapa 2: Sincronizar ATAs ──────────────────────────────────────────────

async function sincronizarAtas(orgId, cnpj) {
  console.log(`\n--- Etapa 2: Sincronizar ATAs ---\n`);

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

  console.log(`ATAs no cache: ${atasCache.length}`);
  if (atasCache.length === 0) return { criadas: 0, atualizadas: 0, itens: 0 };

  let criadas = 0, atualizadas = 0, itensCriados = 0;

  for (let idx = 0; idx < atasCache.length; idx++) {
    const ata = atasCache[idx];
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

      process.stdout.write(`  ${idx+1}/${atasCache.length}: ${pncpControle} — ${orgao.substring(0, 30)}... `);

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

        // Atualizar Ata + criar AtaItems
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
        console.log(`ATUALIZADO (itens: ${itensCriados})`);
        continue;
      }

      // Verificar duplicata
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
        console.log("DUPLICATA ATUALIZADA");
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
      console.log(`CRIADO (licitacao+bid+proposal+ata, itens: ${itens.length})`);
    } catch (e) {
      console.log(`ERRO: ${e.message.slice(0, 80)}`);
    }
  }

  return { criadas, atualizadas, itens: itensCriados };
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.log("Uso: node scripts/backfill-org.cjs <cnpj-ou-org-id>");
    console.log("Lista de organizações com CNPJ:");
    const orgs = await prisma.organization.findMany({
      where: { cnpj: { not: null } },
      select: { id: true, name: true, cnpj: true, status: true },
    });
    for (const o of orgs) {
      const cache = await prisma.pncpContratoCache.count({ where: { cnpjFornecedor: o.cnpj.replace(/\D/g, "") } });
      const bids = await prisma.bid.count({ where: { organizationId: o.id } });
      const atas = await prisma.ata.count({ where: { proposal: { bid: { organizationId: o.id } } } });
      const bidItems = await prisma.bidItem.count({ where: { bid: { organizationId: o.id } } });
      console.log(`  ${o.id} | ${o.name?.substring(0, 30)} | ${o.cnpj} | ${o.status} | cache:${cache} bids:${bids} atas:${atas} itens:${bidItems}`);
    }
    await prisma.$disconnect();
    return;
  }

  // Buscar org por ID ou CNPJ
  let org;
  if (arg.length === 14 || arg.replace(/\D/g, "").length === 14) {
    const cnpj = arg.replace(/\D/g, "");
    org = await prisma.organization.findFirst({ where: { cnpj: { contains: cnpj } } });
  } else {
    org = await prisma.organization.findUnique({ where: { id: arg } });
  }

  if (!org) {
    console.log("Organização não encontrada.");
    await prisma.$disconnect();
    return;
  }

  const cnpj = org.cnpj?.replace(/\D/g, "");
  if (!cnpj || cnpj.length < 14) {
    console.log("CNPJ inválido ou ausente.");
    await prisma.$disconnect();
    return;
  }

  console.log(`=== Backfill para: ${org.name} ===`);
  console.log(`CNPJ: ${cnpj}`);
  console.log(`Status: ${org.status}`);
  console.log(`Data: ${new Date().toISOString()}\n`);

  // Estado antes
  const antes = {
    cache: await prisma.pncpContratoCache.count({ where: { cnpjFornecedor: cnpj } }),
    cacheComItens: await prisma.pncpContratoCache.count({ where: { cnpjFornecedor: cnpj, totalItensCompra: { gt: 0 } } }),
    bids: await prisma.bid.count({ where: { organizationId: org.id } }),
    atas: await prisma.ata.count({ where: { proposal: { bid: { organizationId: org.id } } } }),
    bidItems: await prisma.bidItem.count({ where: { bid: { organizationId: org.id } } }),
    ataItems: await prisma.ataItem.count({ where: { ata: { proposal: { bid: { organizationId: org.id } } } } }),
  };

  console.log(`=== Estado ANTES ===`);
  console.log(`Cache: ${antes.cache} (${antes.cacheComItens} com itens)`);
  console.log(`Bids: ${antes.bids}, Atas: ${antes.atas}`);
  console.log(`BidItems: ${antes.bidItems}, AtaItems: ${antes.ataItems}`);

  // Etapa 1: Buscar contratos + itens
  await buscarContratos(cnpj);

  // Etapa 2: Sincronizar ATAs
  const result = await sincronizarAtas(org.id, cnpj);

  // Estado depois
  const depois = {
    cache: await prisma.pncpContratoCache.count({ where: { cnpjFornecedor: cnpj } }),
    cacheComItens: await prisma.pncpContratoCache.count({ where: { cnpjFornecedor: cnpj, totalItensCompra: { gt: 0 } } }),
    bids: await prisma.bid.count({ where: { organizationId: org.id } }),
    atas: await prisma.ata.count({ where: { proposal: { bid: { organizationId: org.id } } } }),
    bidItems: await prisma.bidItem.count({ where: { bid: { organizationId: org.id } } }),
    ataItems: await prisma.ataItem.count({ where: { ata: { proposal: { bid: { organizationId: org.id } } } } }),
  };

  console.log(`\n=== Resultado ===`);
  console.log(`ATAs criadas: ${result.criadas}, atualizadas: ${result.atualizadas}, itens: ${result.itens}`);

  console.log(`\n=== Estado DEPOIS ===`);
  console.log(`Cache: ${depois.cache} (${depois.cacheComItens} com itens)`);
  console.log(`Bids: ${depois.bids}, Atas: ${depois.atas}`);
  console.log(`BidItems: ${depois.bidItems}, AtaItems: ${depois.ataItems}`);

  console.log(`\n=== Diferença ===`);
  console.log(`Cache: ${antes.cache} → ${depois.cache} (${depois.cache - antes.cache > 0 ? "+" : ""}${depois.cache - antes.cache})`);
  console.log(`Cache com itens: ${antes.cacheComItens} → ${depois.cacheComItens} (+${depois.cacheComItens - antes.cacheComItens})`);
  console.log(`Bids: ${antes.bids} → ${depois.bids} (+${depois.bids - antes.bids})`);
  console.log(`Atas: ${antes.atas} → ${depois.atas} (+${depois.atas - antes.atas})`);
  console.log(`BidItems: ${antes.bidItems} → ${depois.bidItems} (+${depois.bidItems - antes.bidItems})`);
  console.log(`AtaItems: ${antes.ataItems} → ${depois.ataItems} (+${depois.ataItems - antes.ataItems})`);

  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });
