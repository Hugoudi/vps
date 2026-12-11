/**
 * lib/welcome-sync-atas.ts
 *
 * Sincroniza ATAs do usuário a partir dos contratos cacheados no PncpContratoCache.
 *
 * Após o welcome importar os contratos do PNCP, esta função:
 * 1. Busca ATAs (categoriaObjeto = "ATA") no cache do CNPJ
 * 2. Para cada ATA, cria a cadeia: Licitacoes → Bid → BidItem → Proposal → Ata → AtaItem
 * 3. Associa tudo ao organizationId do usuário
 * 4. Se já existe (pncpControle), atualiza em vez de duplicar
 *
 * Isso garante que os dados do usuário fiquem permanentes em /atas
 * mesmo se o PncpContratoCache for limpo.
 */

import { prisma } from "@/lib/db";
import { extractMarcaModelo } from "@/lib/pncp";

interface PncpItemAta {
  numeroItem?: number;
  descricao?: string;
  valorUnitarioEstimado?: number;
  valorUnitario?: number;
  valorTotal?: number;
  quantidade?: number;
  unidadeMedida?: string;
  situacaoCompraItemNome?: string;
  materialOuServicoNome?: string;
}

interface SyncResult {
  totalAtasNoCache: number;
  atasCriadas: number;
  atasAtualizadas: number;
  itensCriados: number;
  erros: string[];
}

export async function syncAtasFromPncpCache(
  orgId: string,
  cnpj: string
): Promise<SyncResult> {
  const result: SyncResult = {
    totalAtasNoCache: 0,
    atasCriadas: 0,
    atasAtualizadas: 0,
    itensCriados: 0,
    erros: [],
  };

  const cnpjLimpo = cnpj.replace(/\D/g, "");
  if (cnpjLimpo.length < 14) {
    result.erros.push("CNPJ inválido");
    return result;
  }

  // 1. Buscar ATAs no cache do PNCP
  const atasCache = await prisma.pncpContratoCache.findMany({
    where: {
      cnpjFornecedor: cnpjLimpo,
      categoriaObjeto: "ATA",
    },
    select: {
      id: true,
      numeroControlePNCP: true,
      numeroControlePncpCompra: true,
      nomeOrgao: true,
      cnpjOrgao: true,
      ufOrgao: true,
      municipioOrgao: true,
      objeto: true,
      valorGlobal: true,
      dataPublicacao: true,
      dataVigenciaInicio: true,
      dataVigenciaFim: true,
      numeroContratoEmpenho: true,
      processo: true,
      tipoContratoNome: true,
      modalidade: true,
      urlContrato: true,
      itensCompra: true,
      totalItensCompra: true,
    },
    orderBy: { dataPublicacao: "desc" },
    take: 200,
  });

  result.totalAtasNoCache = atasCache.length;

  if (atasCache.length === 0) {
    return result;
  }

  // 2. Para cada ATA no cache, criar/atualizar a cadeia
  for (const ata of atasCache) {
    try {
      const pncpControle = ata.numeroControlePNCP;
      if (!pncpControle) {
        result.erros.push("ATA sem numeroControlePNCP");
        continue;
      }

      // Verificar se já existe um Bid com este pncpControle para esta org
      const existingBid = await prisma.bid.findFirst({
        where: {
          organizationId: orgId,
          pncpControle: pncpControle,
        },
        include: {
          proposal: { take: 1, include: { ata: true } },
        },
      });

      // Parse dos itens
      let itens: PncpItemAta[] = [];
      try {
        itens = typeof ata.itensCompra === "string"
          ? JSON.parse(ata.itensCompra)
          : (ata.itensCompra as PncpItemAta[] | null) ?? [];
      } catch {
        itens = [];
      }

      const ano = ata.dataPublicacao ? new Date(ata.dataPublicacao).getFullYear() : new Date().getFullYear();
      const numeroEdital = ata.numeroContratoEmpenho ?? ata.processo ?? pncpControle.split("-").pop() ?? "";
      const orgao = ata.nomeOrgao ?? "Órgão";
      const dataInicio = ata.dataVigenciaInicio ?? ata.dataPublicacao ?? new Date();
      const dataFim = ata.dataVigenciaFim ?? new Date(Date.now() + 365 * 86400000);
      const valorHomologado = ata.valorGlobal ?? 0;

      // Determinar status da ATA
      const now = new Date();
      const ataStatus = dataFim < now ? "VENCIDA" : "ATIVA";

      if (existingBid) {
        // ATUALIZAR — Bid já existe
        await prisma.bid.update({
          where: { id: existingBid.id },
          data: {
            valorHomologado: valorHomologado || existingBid.valorHomologado,
            dataHomologacao: ata.dataPublicacao ?? existingBid.dataHomologacao,
            pncpSyncedAt: new Date(),
            srp: true,
          },
        });

        // Criar BidItems se ainda não existirem (backfill de itens)
        const existingBidItemCount = await prisma.bidItem.count({ where: { bidId: existingBid.id } });
        if (existingBidItemCount === 0 && itens.length > 0) {
          for (const item of itens) {
            try {
              const { marca, modelo } = extractMarcaModelo(item.descricao ?? "");
              await prisma.bidItem.create({
                data: {
                  bidId: existingBid.id,
                  description: item.descricao ?? `Item ${item.numeroItem ?? "?"}`,
                  quantity: item.quantidade ?? 1,
                  unit: item.unidadeMedida ?? null,
                  referencePrice: item.valorUnitarioEstimado ?? item.valorUnitario ?? null,
                },
              });
              result.itensCriados++;
            } catch (e) {
              // Ignora erro de item individual
            }
          }
        }

        // Atualizar Ata se existir
        const existingProposal = existingBid.proposal[0];
        if (existingProposal?.ata.length) {
          for (const existingAta of existingProposal.ata) {
            await prisma.ata.update({
              where: { id: existingAta.id },
              data: {
                dataInicio: dataInicio,
                dataFim: dataFim,
                numero: ata.numeroContratoEmpenho ?? existingAta.numero,
                secretaria: orgao,
                departamento: ata.municipioOrgao ?? existingAta.departamento,
                pncpControle: pncpControle,
                pncpSyncedAt: new Date(),
                status: ataStatus as any,
              },
            });

            // Criar AtaItems se ainda não existirem (backfill de itens)
            const existingAtaItemCount = await prisma.ataItem.count({ where: { ataId: existingAta.id } });
            if (existingAtaItemCount === 0 && itens.length > 0) {
              const bidItems = await prisma.bidItem.findMany({ where: { bidId: existingBid.id } });
              for (let i = 0; i < bidItems.length && i < itens.length; i++) {
                try {
                  const item = itens[i];
                  const { marca, modelo } = extractMarcaModelo(item.descricao ?? "");
                  await prisma.ataItem.create({
                    data: {
                      ataId: existingAta.id,
                      bidItemId: bidItems[i].id,
                      quantidadeContratada: item.quantidade ?? 1,
                      valorUnitario: item.valorUnitarioEstimado ?? item.valorUnitario ?? 0,
                      marca: marca,
                      modelo: modelo,
                    },
                  });
                } catch (e) {
                  // Ignora erro de AtaItem individual
                }
              }
            }
          }
        }

        result.atasAtualizadas++;
      } else {
        // CRIAR — cadeia completa

        // Verificar se já existe Bid com mesmo orgao+numeroEdital+ano (constraint única)
        const duplicateBid = await prisma.bid.findFirst({
          where: {
            organizationId: orgId,
            orgao: orgao,
            numeroEdital: numeroEdital,
            ano: ano,
          },
          include: { proposal: { take: 1, include: { ata: true } } },
        });

        if (duplicateBid) {
          // Já existe um Bid com mesmo orgao+numeroEdital+ano — atualizar em vez de criar
          await prisma.bid.update({
            where: { id: duplicateBid.id },
            data: {
              valorHomologado: valorHomologado || duplicateBid.valorHomologado,
              pncpControle: pncpControle,
              pncpSyncedAt: new Date(),
              srp: true,
            },
          });

          // Criar BidItems se ainda não existirem (backfill de itens)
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
                result.itensCriados++;
              } catch (e) {
                // Ignora
              }
            }
          }

          const dupProposal = duplicateBid.proposal[0];
          if (dupProposal?.ata.length) {
            for (const dupAta of dupProposal.ata) {
              await prisma.ata.update({
                where: { id: dupAta.id },
                data: {
                  dataInicio: dataInicio,
                  dataFim: dataFim,
                  numero: ata.numeroContratoEmpenho ?? dupAta.numero,
                  secretaria: orgao,
                  pncpControle: pncpControle,
                  pncpSyncedAt: new Date(),
                  status: ataStatus as any,
                },
              });

              // Criar AtaItems se ainda não existirem
              const dupAtaItemCount = await prisma.ataItem.count({ where: { ataId: dupAta.id } });
              if (dupAtaItemCount === 0 && itens.length > 0) {
                const bidItems = await prisma.bidItem.findMany({ where: { bidId: duplicateBid.id } });
                for (let i = 0; i < bidItems.length && i < itens.length; i++) {
                  try {
                    const item = itens[i];
                    const { marca, modelo } = extractMarcaModelo(item.descricao ?? "");
                    await prisma.ataItem.create({
                      data: {
                        ataId: dupAta.id,
                        bidItemId: bidItems[i].id,
                        quantidadeContratada: item.quantidade ?? 1,
                        valorUnitario: item.valorUnitarioEstimado ?? item.valorUnitario ?? 0,
                        marca: marca,
                        modelo: modelo,
                      },
                    });
                  } catch (e) {
                    // Ignora
                  }
                }
              }
            }
          }
          result.atasAtualizadas++;
          continue;
        }

        // 2a. Criar Licitacoes (necessário porque Bid.licitacaoId é required)
        const licitacao = await prisma.licitacoes.create({
          data: {
            ano: ano,
            numeroEdital: numeroEdital,
            numeroProcesso: ata.processo ?? null,
            orgao: orgao,
          },
        });

        // 2b. Criar Bid
        const bid = await prisma.bid.create({
          data: {
            orgao: orgao,
            numeroEdital: numeroEdital,
            numeroProcesso: ata.processo ?? null,
            ano: ano,
            title: ata.objeto?.slice(0, 255) ?? null,
            description: ata.objeto ?? null,
            openDate: ata.dataPublicacao ?? null,
            closeDate: ata.dataVigenciaFim ?? null,
            licitacaoId: licitacao.id,
            organizationId: orgId,
            bidStatus: "ATA_PUBLICADA",
            pncpCompraKey: ata.numeroControlePncpCompra ?? null,
            pncpControle: pncpControle,
            cnpjVencedor: cnpjLimpo,
            nomeVencedor: null,
            valorHomologado: valorHomologado,
            dataHomologacao: ata.dataPublicacao ?? null,
            srp: true,
            pncpSyncedAt: new Date(),
          },
        });

        // 2c. Criar BidItems
        const bidItemIds: string[] = [];
        for (const item of itens) {
          try {
            const { marca, modelo } = extractMarcaModelo(item.descricao ?? "");
            const bidItem = await prisma.bidItem.create({
              data: {
                bidId: bid.id,
                description: item.descricao ?? `Item ${item.numeroItem ?? "?"}`,
                quantity: item.quantidade ?? 1,
                unit: item.unidadeMedida ?? null,
                referencePrice: item.valorUnitarioEstimado ?? item.valorUnitario ?? null,
              },
            });
            bidItemIds.push(bidItem.id);

            // Guardar marca/modelo para usar no AtaItem depois
            (bidItem as any)._marca = marca;
            (bidItem as any)._modelo = modelo;
            (bidItem as any)._valorUnitario = item.valorUnitarioEstimado ?? item.valorUnitario ?? 0;
            (bidItem as any)._quantidadeContratada = item.quantidade ?? 1;
          } catch (e) {
            // Ignora erro de item individual
          }
        }

        // 2d. Criar Proposal (HOMOLOGADA)
        const proposal = await prisma.proposal.create({
          data: {
            bidId: bid.id,
            status: "HOMOLOGADA",
          },
        });

        // 2e. Criar Ata
        const ataRecord = await prisma.ata.create({
          data: {
            proposalId: proposal.id,
            dataInicio: dataInicio,
            dataFim: dataFim,
            numero: ata.numeroContratoEmpenho ?? null,
            secretaria: orgao,
            departamento: ata.municipioOrgao ?? null,
            observacao: ata.objeto ?? null,
            pncpCompraKey: ata.numeroControlePncpCompra ?? null,
            pncpControle: pncpControle,
            pncpSyncedAt: new Date(),
            status: ataStatus as any,
          },
        });

        // 2f. Criar AtaItems (vincula BidItems à Ata)
        for (const bidItem of (await prisma.bidItem.findMany({
          where: { bidId: bid.id },
        }))) {
          try {
            // Recuperar dados extras do item original
            const itemOriginal = itens.find(
              (it, idx) => idx === bidItemIds.indexOf(bidItem.id)
            );
            const { marca, modelo } = extractMarcaModelo(itemOriginal?.descricao ?? "");
            const valorUnit = itemOriginal?.valorUnitarioEstimado ?? itemOriginal?.valorUnitario ?? 0;
            const qtd = itemOriginal?.quantidade ?? 1;

            await prisma.ataItem.create({
              data: {
                ataId: ataRecord.id,
                bidItemId: bidItem.id,
                quantidadeContratada: qtd,
                valorUnitario: valorUnit,
                marca: marca,
                modelo: modelo,
              },
            });
            result.itensCriados++;
          } catch (e) {
            // Ignora erro de AtaItem individual
          }
        }

        result.atasCriadas++;
      }
    } catch (e: any) {
      result.erros.push(`ATA ${ata.numeroControlePNCP}: ${e?.message ?? "erro"}`);
    }
  }

  return result;
}
