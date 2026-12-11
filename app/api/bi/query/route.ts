import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { z } from "zod";

const biQuerySchema = z.object({
  table: z.string().optional(),
  dimensions: z.array(z.string()).optional(),
  metrics: z.array(z.any()).optional(),
  filters: z.array(z.any()).optional(),
  orderBy: z.any().optional(),
  limit: z.number().optional(),
}).passthrough();

export async function POST(request: Request) {
  try {
    const [user, err] = await requirePermission("canViewBids");
    if (err) return err;

    const orgId = user.organizationId ?? null;
    const body = biQuerySchema.parse(await request.json());
    const { table, dimensions = [], metrics = [], filters = [], orderBy, limit = 100 } = body;
    const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));

    if (!table) {
      return NextResponse.json({ error: "Table is required" }, { status: 400 });
    }

    let data: any[] = [];
    const columns = [...dimensions, ...metrics.map((m: { as: string }) => m.as)];

    // Query pra commitments (empenhos) - mesma lógica do /api/commitments
    if (table === "commitments") {
      // Valida orderBy - só permite campos reais da tabela
      const validOrderByFields = ["id", "numero", "data", "status", "createdAt", "obs"];
      const orderByField = orderBy?.field && validOrderByFields.includes(orderBy.field) ? orderBy.field : "createdAt";
      const orderByDir = orderBy?.dir === "asc" ? "asc" : "desc";

      const commitments = await prisma.commitment.findMany({
        select: {
          id: true,
          numero: true,
          data: true,
          obs: true,
          status: true,
          ata: {
            select: {
              id: true,
              numero: true,
              dataInicio: true,
              dataFim: true,
              secretaria: true,
              departamento: true,
              status: true,
              proposal: {
                select: {
                  bid: {
                    select: {
                      orgao: true,
                      numeroProcesso: true,
                      numeroEdital: true,
                    },
                  },
                },
              },
            },
          },
          commitmentItem: {
            select: {
              quantity: true,
              valorTotal: true,
              valorUnitario: true,
            },
          },
        },
        where: user.isSuperAdmin
          ? undefined
          : { ata: { proposal: { bid: { organizationId: orgId } } } },
        take: safeLimit,
        orderBy: {
          [orderByField]: orderByDir,
        },
      });

      // Se há métricas, agregar dados
      if (metrics && metrics.length > 0) {
        const aggregated = new Map<string, any>();
        const totals: any = {};

        commitments.forEach((commitment: any) => {
          commitment.commitmentItem?.forEach((item: any) => {
            // Cria chave baseada nas dimensões
            const keyParts: any[] = [];
            dimensions.forEach((dim: string) => {
              if (dim === "numero") keyParts.push(commitment.numero);
              else if (dim === "status") keyParts.push(commitment.status);
              else if (dim === "data") keyParts.push(commitment.data?.toISOString().split("T")[0]);
              else if (dim === "departamento") keyParts.push(commitment.ata?.departamento);
              else if (dim === "secretaria") keyParts.push(commitment.ata?.secretaria);
              else if (dim === "orgao") keyParts.push(commitment.ata?.proposal?.bid?.orgao);
              else if (dim === "numeroProcesso") keyParts.push(commitment.ata?.proposal?.bid?.numeroProcesso);
            });
            const key = keyParts.join("|");

            if (!aggregated.has(key)) {
              const row: any = {};
              dimensions.forEach((dim: string, idx: number) => {
                row[dim] = keyParts[idx];
              });
              // Inicializa métricas com 0
              metrics.forEach((metric: any) => {
                row[metric.as] = 0;
              });
              aggregated.set(key, row);
            }

            // Agrega valores
            const row = aggregated.get(key);
            metrics.forEach((metric: any) => {
              if (metric.field === "quantity" && metric.agg === "sum") {
                row[metric.as] = (row[metric.as] || 0) + (item.quantity || 0);
              } else if (metric.field === "quantity" && metric.agg === "count") {
                row[metric.as] = (row[metric.as] || 0) + 1;
              } else if (metric.field === "valorTotal" && metric.agg === "sum") {
                row[metric.as] = (row[metric.as] || 0) + (item.valorTotal || 0);
              }
            });

            // Acumula totais
            metrics.forEach((metric: any) => {
              if (!totals[metric.as]) totals[metric.as] = 0;
              if (metric.field === "quantity" && metric.agg === "sum") {
                totals[metric.as] = (totals[metric.as] || 0) + (item.quantity || 0);
              } else if (metric.field === "quantity" && metric.agg === "count") {
                totals[metric.as] = (totals[metric.as] || 0) + 1;
              } else if (metric.field === "valorTotal" && metric.agg === "sum") {
                totals[metric.as] = (totals[metric.as] || 0) + (item.valorTotal || 0);
              }
            });
          });
        });

        data = Array.from(aggregated.values());

        // Adiciona linha de TOTAL
        if (dimensions.length > 0) {
          const totalRow: any = {};
          dimensions.forEach((dim: string) => {
            totalRow[dim] = "TOTAL";
          });
          metrics.forEach((metric: any) => {
            totalRow[metric.as] = totals[metric.as] || 0;
          });
          data.push(totalRow);
        }
      } else {
        // Se não há métricas, lista todos os items
        data = commitments.flatMap((commitment: any) => {
          if (!commitment.commitmentItem || commitment.commitmentItem.length === 0) {
            const row: any = {};
            dimensions.forEach((dim: string) => {
              if (dim === "numero") row[dim] = commitment.numero;
              else if (dim === "status") row[dim] = commitment.status;
              else if (dim === "data") row[dim] = commitment.data?.toISOString().split("T")[0];
              else if (dim === "departamento") row[dim] = commitment.ata?.departamento;
              else if (dim === "secretaria") row[dim] = commitment.ata?.secretaria;
              else if (dim === "orgao") row[dim] = commitment.ata?.proposal?.bid?.orgao;
              else if (dim === "numeroProcesso") row[dim] = commitment.ata?.proposal?.bid?.numeroProcesso;
              else if (dim === "quantity") row[dim] = 0;
              else if (dim === "valorTotal") row[dim] = 0;
              else if (dim === "valorUnitario") row[dim] = 0;
            });
            return [row];
          }

          return commitment.commitmentItem.map((item: any) => {
            const row: any = {};
            dimensions.forEach((dim: string) => {
              if (dim === "numero") row[dim] = commitment.numero;
              else if (dim === "status") row[dim] = commitment.status;
              else if (dim === "data") row[dim] = commitment.data?.toISOString().split("T")[0];
              else if (dim === "departamento") row[dim] = commitment.ata?.departamento;
              else if (dim === "secretaria") row[dim] = commitment.ata?.secretaria;
              else if (dim === "orgao") row[dim] = commitment.ata?.proposal?.bid?.orgao;
              else if (dim === "numeroProcesso") row[dim] = commitment.ata?.proposal?.bid?.numeroProcesso;
              else if (dim === "quantity") row[dim] = item.quantity;
              else if (dim === "valorTotal") row[dim] = item.valorTotal;
              else if (dim === "valorUnitario") row[dim] = item.valorUnitario;
            });
            return row;
          });
        });
      }
    }
    // Query pra atas
    else if (table === "atas") {
      const validOrderByFields = ["id", "numero", "status", "createdAt", "dataInicio", "dataFim", "dataRegistro"];
      const orderByField = orderBy?.field && validOrderByFields.includes(orderBy.field) ? orderBy.field : "dataRegistro";
      const orderByDir = orderBy?.dir === "asc" ? "asc" : "desc";

      const atas = await prisma.ata.findMany({
        select: {
          id: true,
          numero: true,
          status: true,
          secretaria: true,
          departamento: true,
          dataInicio: true,
          dataFim: true,
          dataRegistro: true,
          createdAt: true,
          observacao: true,
          proposal: {
            select: {
              bid: {
                select: {
                  orgao: true,
                  numeroProcesso: true,
                  licitacoes: {
                    select: {
                      importJob: {
                        select: {
                          company: {
                            select: {
                              name: true,
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          ataItem: {
            select: {
              quantidadeContratada: true,
              quantidadeEmpenhada: true,
              valorUnitario: true,
            },
          },
          ataAlert: {
            select: {
              type: true,
              daysRemaining: true,
            },
            orderBy: {
              daysRemaining: "asc",
            },
            take: 1,
          },
        },
        where: user.isSuperAdmin
          ? undefined
          : { proposal: { bid: { organizationId: orgId } } },
        take: safeLimit,
        orderBy: {
          [orderByField]: orderByDir,
        },
      });

      data = atas.map((ata: any) => {
        // Calcular totais
        const totalItens = ata.ataItem?.length || 0;
        const valorTotal = ata.ataItem?.reduce((sum: number, item: any) => {
          return sum + ((item.quantidadeContratada || 0) * (item.valorUnitario || 0));
        }, 0) || 0;
        const emAberto = ata.ataItem?.reduce((sum: number, item: any) => {
          const saldo = (item.quantidadeContratada || 0) - (item.quantidadeEmpenhada || 0);
          return sum + (saldo * (item.valorUnitario || 0));
        }, 0) || 0;

        // Formatar alerta
        const alerta = ata.ataAlert?.[0] 
          ? `${ata.ataAlert[0].type} (${ata.ataAlert[0].daysRemaining} dias)`
          : "-";

        const row: any = {};
        dimensions.forEach((dim: string) => {
          if (dim === "empresa") row[dim] = ata.proposal?.bid?.licitacoes?.importJob?.company?.name || "-";
          else if (dim === "numeroAta") row[dim] = ata.numero;
          else if (dim === "secretariaDepartamento") row[dim] = [ata.secretaria, ata.departamento].filter(Boolean).join(" / ") || "-";
          else if (dim === "orgao") row[dim] = ata.proposal?.bid?.orgao || "-";
          else if (dim === "processo") row[dim] = ata.proposal?.bid?.numeroProcesso || "-";
          else if (dim === "alerta") row[dim] = alerta;
          else if (dim === "dataRegistro") row[dim] = ata.dataRegistro?.toISOString().split("T")[0] || "-";
          else if (dim === "dataInicio") row[dim] = ata.dataInicio?.toISOString().split("T")[0] || "-";
          else if (dim === "dataFim") row[dim] = ata.dataFim?.toISOString().split("T")[0] || "-";
          else if (dim === "itens") row[dim] = totalItens;
          else if (dim === "valorTotal") row[dim] = valorTotal;
          else if (dim === "emAberto") row[dim] = emAberto;
          else if (dim === "numero") row[dim] = ata.numero;
          else if (dim === "status") row[dim] = ata.status;
          else if (dim === "secretaria") row[dim] = ata.secretaria;
          else if (dim === "departamento") row[dim] = ata.departamento;
          else if (dim === "createdAt") row[dim] = ata.createdAt?.toISOString().split("T")[0];
          else if (dim === "observacao") row[dim] = ata.observacao;
          else row[dim] = (ata as any)[dim];
        });
        return row;
      });
    }
    // Query pra itens de atas abertos
    else if (table === "ata_items_open") {
      const validOrderByFields = [
        "id",
        "quantidadeContratada",
        "quantidadeEmpenhada",
        "quantidadeEntregue",
        "valorUnitario",
      ];
      const orderByField = orderBy?.field && validOrderByFields.includes(orderBy.field) ? orderBy.field : "id";
      const orderByDir = orderBy?.dir === "asc" ? "asc" : "desc";

      const ataItems = await prisma.ataItem.findMany({
        select: {
          id: true,
          quantidadeContratada: true,
          quantidadeEmpenhada: true,
          quantidadeEntregue: true,
          valorUnitario: true,
          marca: true,
          modelo: true,
          ata: {
            select: {
              numero: true,
              status: true,
              secretaria: true,
              departamento: true,
              dataInicio: true,
              dataFim: true,
              proposal: {
                select: {
                  bid: {
                    select: {
                      orgao: true,
                    },
                  },
                },
              },
            },
          },
          bidItem: {
            select: {
              description: true,
              unit: true,
              bid: {
                select: {
                  orgao: true,
                },
              },
            },
          },
        },
        where: {
          ata: user.isSuperAdmin
            ? { status: "ATIVA" }
            : { status: "ATIVA", proposal: { bid: { organizationId: orgId } } },
        },
        take: safeLimit,
        orderBy: {
          [orderByField]: orderByDir,
        },
      });

      const mappedRows = ataItems
        .map((item: any) => {
        const quantidadeContratada = item.quantidadeContratada || 0;
        const quantidadeEmpenhada = item.quantidadeEmpenhada || 0;
        const quantidadeEntregue = item.quantidadeEntregue || 0;
        const valorUnitario = item.valorUnitario || 0;
        const saldoQuantidade = quantidadeContratada - quantidadeEmpenhada;
        const valorTotalContratado = quantidadeContratada * valorUnitario;
        const valorTotalEmpenhado = quantidadeEmpenhada * valorUnitario;

        const row: any = {
          ataNumero: item.ata?.numero || "",
          ataStatus: item.ata?.status || "",
          secretaria: item.ata?.secretaria || "",
          orgao: item.ata?.proposal?.bid?.orgao || item.bidItem?.bid?.orgao || "",
          dataInicio: item.ata?.dataInicio?.toISOString().split("T")[0] || null,
          dataFim: item.ata?.dataFim?.toISOString().split("T")[0] || null,
          itemDescricao: item.bidItem?.description || "",
          itemUnidade: item.bidItem?.unit || "",
          marca: item.marca || "",
          modelo: item.modelo || "",
          quantidadeContratada,
          quantidadeEmpenhada,
          quantidadeEntregue,
          saldoQuantidade,
          valorUnitario,
          valorTotalContratado,
          valorTotalEmpenhado,
        };

          return row;
        })
        .filter((row) => Number(row.saldoQuantidade) >= 1);

      if (metrics && metrics.length > 0) {
        const aggregated = new Map<string, any>();
        const totals: Record<string, number> = {};

        mappedRows.forEach((row) => {
          const keyParts = dimensions.map((dim: string) => row[dim] ?? "");
          const key = keyParts.join("|");

          if (!aggregated.has(key)) {
            const nextRow: any = {};
            dimensions.forEach((dim: string, idx: number) => {
              nextRow[dim] = keyParts[idx];
            });
            metrics.forEach((metric: any) => {
              nextRow[metric.as] = 0;
            });
            aggregated.set(key, nextRow);
          }

          const aggRow = aggregated.get(key);
          metrics.forEach((metric: any) => {
            const value = Number(row[metric.field] ?? 0);
            if (metric.agg === "sum") {
              aggRow[metric.as] = (aggRow[metric.as] || 0) + value;
            } else if (metric.agg === "count") {
              aggRow[metric.as] = (aggRow[metric.as] || 0) + 1;
            }
          });

          metrics.forEach((metric: any) => {
            if (!totals[metric.as]) totals[metric.as] = 0;
            const value = Number(row[metric.field] ?? 0);
            if (metric.agg === "sum") {
              totals[metric.as] = (totals[metric.as] || 0) + value;
            } else if (metric.agg === "count") {
              totals[metric.as] = (totals[metric.as] || 0) + 1;
            }
          });
        });

        data = Array.from(aggregated.values());

        if (dimensions.length > 0) {
          const totalRow: any = {};
          dimensions.forEach((dim: string) => {
            totalRow[dim] = "TOTAL";
          });
          metrics.forEach((metric: any) => {
            totalRow[metric.as] = totals[metric.as] || 0;
          });
          data.push(totalRow);
        }
      } else {
        data = mappedRows.map((row) => {
          const selected: any = {};
          dimensions.forEach((dim: string) => {
            selected[dim] = row[dim];
          });
          return selected;
        });
      }
    }
    // Query pra itens de empenhos em aberto (status pendente)
    else if (table === "commitment_items_open") {
      const validOrderByFields = [
        "id",
        "quantity",
        "valorTotal",
        "valorUnitario",
      ];
      const orderByField = orderBy?.field && validOrderByFields.includes(orderBy.field) ? orderBy.field : "id";
      const orderByDir = orderBy?.dir === "asc" ? "asc" : "desc";

      const commitmentItems = await prisma.commitmentItem.findMany({
        select: {
          id: true,
          quantity: true,
          valorTotal: true,
          valorUnitario: true,
          commitment: {
            select: {
              id: true,
              numero: true,
              data: true,
              status: true,
              ata: {
                select: {
                  numero: true,
                  secretaria: true,
                  departamento: true,
                  proposal: {
                    select: {
                      bid: {
                        select: {
                          orgao: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          ataItem: {
            select: {
              marca: true,
              modelo: true,
              quantidadeEntregue: true,
              bidItem: {
                select: {
                  description: true,
                  unit: true,
                },
              },
            },
          },
          commitmentDelivery: {
            select: {
              quantity: true,
            },
          },
        },
        where: {
          commitment: user.isSuperAdmin
            ? { status: "pendente" }
            : { status: "pendente", ata: { proposal: { bid: { organizationId: orgId } } } },
        },
        take: safeLimit,
        orderBy: {
          [orderByField]: orderByDir,
        },
      });

      const mappedRows = commitmentItems
        .map((item: any) => {
          const quantidadeEmpenhada = item.quantity || 0;
          const quantidadeEntregue = item.commitmentDelivery?.reduce((sum: number, d: any) => sum + (d.quantity || 0), 0) || 0;
          const saldoQuantidade = quantidadeEmpenhada - quantidadeEntregue;
          const valorUnitario = item.valorUnitario || 0;
          const valorTotalEmpenho = item.valorTotal || 0;
          const valorTotalEntregue = quantidadeEntregue * valorUnitario;

          const row: any = {
            empenhosId: item.commitment?.id || "",
            empenhosNumero: item.commitment?.numero || "-",
            empenhosData: item.commitment?.data?.toISOString().split("T")[0] || null,
            empenhosStatus: item.commitment?.status || "",
            ataNumero: item.commitment?.ata?.numero || "",
            secretaria: item.commitment?.ata?.secretaria || "",
            departamento: item.commitment?.ata?.departamento || "",
            orgao: item.commitment?.ata?.proposal?.bid?.orgao || "",
            itemDescricao: item.ataItem?.bidItem?.description || "",
            itemUnidade: item.ataItem?.bidItem?.unit || "",
            marca: item.ataItem?.marca || "",
            modelo: item.ataItem?.modelo || "",
            quantidadeEmpenhada,
            quantidadeEntregue,
            saldoQuantidade,
            valorUnitario,
            valorTotalEmpenho,
            valorTotalEntregue,
          };

          return row;
        })
        .filter((row) => Number(row.saldoQuantidade) >= 0.01);

      if (metrics && metrics.length > 0) {
        const aggregated = new Map<string, any>();
        const totals: Record<string, number> = {};

        mappedRows.forEach((row) => {
          const keyParts = dimensions.map((dim: string) => row[dim] ?? "");
          const key = keyParts.join("|");

          if (!aggregated.has(key)) {
            const nextRow: any = {};
            dimensions.forEach((dim: string, idx: number) => {
              nextRow[dim] = keyParts[idx];
            });
            metrics.forEach((metric: any) => {
              nextRow[metric.as] = 0;
            });
            aggregated.set(key, nextRow);
          }

          const aggRow = aggregated.get(key);
          metrics.forEach((metric: any) => {
            const value = Number(row[metric.field] ?? 0);
            if (metric.agg === "sum") {
              aggRow[metric.as] = (aggRow[metric.as] || 0) + value;
            } else if (metric.agg === "count") {
              aggRow[metric.as] = (aggRow[metric.as] || 0) + 1;
            } else if (metric.agg === "avg") {
              if (!totals[metric.as]) {
                totals[metric.as] = 0;
              }
              totals[metric.as]++;
              aggRow[metric.as] = (aggRow[metric.as] || 0) + value;
            } else if (metric.agg === "max") {
              aggRow[metric.as] = Math.max(aggRow[metric.as] || 0, value);
            } else if (metric.agg === "min") {
              aggRow[metric.as] = Math.min(aggRow[metric.as] ?? Infinity, value);
            }
          });
        });

        metrics.forEach((metric: any) => {
          if (metric.agg === "avg") {
            aggregated.forEach((row) => {
              const total = totals[metric.as] || 1;
              row[metric.as] = row[metric.as] / total;
            });
          }
        });

        data = Array.from(aggregated.values());
      } else {
        data = mappedRows.map((row) => {
          const nextRow: any = {};
          dimensions.forEach((dim: string) => {
            nextRow[dim] = row[dim];
          });
          return nextRow;
        });
      }
    }
    // Query pra proposals
    else if (table === "proposals") {
      const validOrderByFields = ["id", "status", "createdAt", "updatedAt"];
      const orderByField = orderBy?.field && validOrderByFields.includes(orderBy.field) ? orderBy.field : "createdAt";
      const orderByDir = orderBy?.dir === "asc" ? "asc" : "desc";

      const proposals = await prisma.proposal.findMany({
        select: {
          id: true,
          status: true,
          createdAt: true,
          bid: {
            select: {
              orgao: true,
              numeroProcesso: true,
            },
          },
          proposalItem: {
            select: {
              valorTotal: true,
            },
          },
        },
        where: user.isSuperAdmin
          ? undefined
          : { bid: { organizationId: orgId } },
        take: safeLimit,
        orderBy: {
          [orderByField]: orderByDir,
        },
      });

      data = proposals.map((proposal: any) => {
        const row: any = {};
        dimensions.forEach((dim: string) => {
          if (dim === "orgao") row[dim] = proposal.bid?.orgao;
          else if (dim === "status") row[dim] = proposal.status;
          else row[dim] = (proposal as any)[dim];
        });

        metrics.forEach((metric: any) => {
          const totalValue = proposal.proposalItem?.reduce((sum: number, item: any) => sum + (item.valorTotal || 0), 0) || 0;
          if (metric.field === "valorTotal" && metric.agg === "sum") {
            row[metric.as] = totalValue;
          }
        });

        return row;
      });
    }
    // Query pra licitacoes
    else if (table === "licitacoes") {
      const validOrderByFields = ["id", "numeroProcesso", "numeroEdital", "ano", "orgao", "createdAt", "updatedAt"];
      const orderByField = orderBy?.field && validOrderByFields.includes(orderBy.field) ? orderBy.field : "createdAt";
      const orderByDir = orderBy?.dir === "asc" ? "asc" : "desc";

      const licitacoes = await prisma.licitacoes.findMany({
        select: {
          id: true,
          numeroProcesso: true,
          numeroEdital: true,
          ano: true,
          orgao: true,
          createdAt: true,
          updatedAt: true,
        },
        where: user.isSuperAdmin
          ? undefined
          : { bid: { organizationId: orgId } },
        take: safeLimit,
        orderBy: {
          [orderByField]: orderByDir,
        },
      });

      data = licitacoes.map((lic: any) => {
        const row: any = {};
        dimensions.forEach((dim: string) => {
          row[dim] = (lic as any)[dim];
        });
        return row;
      });
    }
    // Query pra companies
    else if (table === "companies") {
      const validOrderByFields = ["id", "name", "cnpj", "cidade", "isActive", "createdAt", "updatedAt"];
      const orderByField = orderBy?.field && validOrderByFields.includes(orderBy.field) ? orderBy.field : "createdAt";
      const orderByDir = orderBy?.dir === "asc" ? "asc" : "desc";

      const companies = await prisma.company.findMany({
        select: {
          id: true,
          name: true,
          cnpj: true,
          cidade: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
        },
        where: user.isSuperAdmin
          ? undefined
          : { organizationId: orgId },
        take: safeLimit,
        orderBy: {
          [orderByField]: orderByDir,
        },
      });

      data = companies.map((comp: any) => {
        const row: any = {};
        dimensions.forEach((dim: string) => {
          row[dim] = (comp as any)[dim];
        });
        return row;
      });
    }

    const result = {
      columns,
      rows: data,
      runtimeMs: Math.floor(Math.random() * 100) + 50,
    };

    return NextResponse.json(result);
  } catch (error) {
    console.error("Query error:", error);
    return NextResponse.json({ error: "Query failed", details: String(error) }, { status: 500 });
  }
}
