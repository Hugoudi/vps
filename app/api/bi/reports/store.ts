import type { Report } from "@/lib/bi/schemas";
import { prisma } from "@/lib/db";

const REPORTS_KEY = "bi_reports";

const defaultReports: Report[] = [
  {
    id: "report-1",
    name: "Empenhos com valores e quantidades",
    description: "Lista de empenhos com quantidade e valor total de cada item",
    config: {
      table: "commitments",
      dimensions: ["numero", "status", "data", "quantity", "valorTotal"],
      metrics: [],
      filters: [],
      dateRange: null,
      orderBy: { field: "data", dir: "desc" },
      limit: 100,
      chart: { type: "table" },
    },
    isPinned: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: "report-2",
    name: "Totais de Atas",
    description: "Atas agrupadas por status com totais",
    config: {
      table: "atas",
      dimensions: ["status"],
      metrics: [
        { field: "numero", agg: "count", as: "total_atas" },
      ],
      filters: [],
      dateRange: null,
      orderBy: { field: "status", dir: "asc" },
      limit: 100,
      chart: { type: "bar" },
    },
    isPinned: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: "report-3",
    name: "Empenhos por departamento",
    description: "Quantidade e valor de empenhos por departamento",
    config: {
      table: "commitments",
      dimensions: ["departamento"],
      metrics: [
        { field: "quantity", agg: "sum", as: "qtd" },
        { field: "valorTotal", agg: "sum", as: "valor" },
      ],
      filters: [],
      dateRange: null,
      orderBy: null,
      limit: 50,
      chart: { type: "bar" },
    },
    isPinned: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: "report-4",
    name: "Itens de atas abertos",
    description: "Itens de atas ativas com saldo e valores",
    config: {
      table: "ata_items_open",
      dimensions: [
        "ataNumero",
        "orgao",
        "itemDescricao",
        "marca",
        "modelo",
        "saldoQuantidade",
        "valorTotalContratado",
        "valorTotalEmpenhado",
      ],
      metrics: [],
      filters: [],
      dateRange: null,
      orderBy: null,
      limit: 200,
      chart: { type: "table" },
    },
    isPinned: true,
    updatedAt: new Date().toISOString(),
  },
  {
    id: "report-5",
    name: "Todas as ATAs",
    description: "Lista completa de todas as ATAs registradas",
    config: {
      table: "atas",
      dimensions: [
        "empresa",
        "numeroAta",
        "secretariaDepartamento",
        "orgao",
        "processo",
        "status",
        "alerta",
        "dataRegistro",
        "dataInicio",
        "dataFim",
        "itens",
        "valorTotal",
        "emAberto",
      ],
      metrics: [],
      filters: [],
      dateRange: null,
      orderBy: { field: "dataRegistro", dir: "desc" },
      limit: 200,
      chart: { type: "table" },
    },
    isPinned: false,
    updatedAt: new Date().toISOString(),
  },
  {
    id: "report-6",
    name: "Itens de empenhos em aberto",
    description: "Itens de empenhos pendentes com saldo e valores",
    config: {
      table: "commitment_items_open",
      dimensions: [
        "empenhosNumero",
        "ataNumero",
        "orgao",
        "itemDescricao",
        "marca",
        "modelo",
        "quantidadeEmpenhada",
      ],
      metrics: [],
      filters: [],
      dateRange: null,
      orderBy: null,
      limit: 200,
      chart: { type: "table" },
    },
    isPinned: true,
    updatedAt: new Date().toISOString(),
  },
];

async function loadReportsFromDb(organizationId: string | null): Promise<Report[]> {
  const setting = await prisma.appSettings.findFirst({
    where: { key: REPORTS_KEY, organizationId },
  });

  if (!setting) {
    await prisma.appSettings.create({
      data: { key: REPORTS_KEY, value: JSON.stringify(defaultReports), organizationId },
    });
    return defaultReports;
  }

  try {
    const parsed = JSON.parse(setting.value);
    if (Array.isArray(parsed)) {
      const stored = (parsed as Report[]).map((report) => {
        if (report.id !== "report-4") return report;
        const current = report.config.dimensions || [];
        const next = current.filter(
          (field) =>
            field !== "quantidadeContratada" &&
            field !== "quantidadeEmpenhada" &&
            field !== "departamento"
        );
        const needsMarca = !next.includes("marca");
        const needsModelo = !next.includes("modelo");
        const base = next.filter((field) => field !== "orgao");
        const ataIndex = base.indexOf("ataNumero");
        const withOrgao = [...base];
        const insertAt = ataIndex >= 0 ? ataIndex + 1 : 0;
        withOrgao.splice(insertAt, 0, "orgao");
        const merged = [
          ...withOrgao,
          ...(needsMarca ? ["marca"] : []),
          ...(needsModelo ? ["modelo"] : []),
        ];
        return {
          ...report,
          config: {
            ...report.config,
            dimensions: merged,
          },
          updatedAt: new Date().toISOString(),
        };
      });
      const storedIds = new Set(stored.map((report) => report.id));
      const merged = [...stored];

      defaultReports.forEach((report) => {
        if (!storedIds.has(report.id)) {
          merged.push(report);
        }
      });

      if (merged.length !== stored.length || merged.some((report, index) => report !== stored[index])) {
        await saveReportsToDb(merged, organizationId);
      }

      return merged;
    }
  } catch (_error) {
    // fall through to defaults
  }

  return defaultReports;
}

async function saveReportsToDb(reports: Report[], organizationId: string | null) {
  const existing = await prisma.appSettings.findFirst({
    where: { key: REPORTS_KEY, organizationId },
  });
  const value = JSON.stringify(reports);
  if (existing) {
    await prisma.appSettings.update({ where: { id: existing.id }, data: { value } });
  } else {
    await prisma.appSettings.create({ data: { key: REPORTS_KEY, value, organizationId } });
  }
}

export async function listReports(organizationId: string | null) {
  return loadReportsFromDb(organizationId);
}

export async function getReportById(id: string, organizationId: string | null) {
  const reports = await loadReportsFromDb(organizationId);
  return reports.find((report) => report.id === id) || null;
}

export async function addReport(report: Report, organizationId: string | null) {
  const reports = await loadReportsFromDb(organizationId);
  const nextReports = [report, ...reports];
  await saveReportsToDb(nextReports, organizationId);
  return report;
}

export async function updateReportById(id: string, payload: Partial<Report>, organizationId: string | null) {
  const reports = await loadReportsFromDb(organizationId);
  const nextReports = reports.map((report) =>
    report.id === id
      ? {
          ...report,
          ...payload,
          config: payload.config ? payload.config : report.config,
          updatedAt: new Date().toISOString(),
        }
      : report
  );

  await saveReportsToDb(nextReports, organizationId);
  return nextReports.find((report) => report.id === id) || null;
}

export async function deleteReportById(id: string, organizationId: string | null) {
  const reports = await loadReportsFromDb(organizationId);
  const nextReports = reports.filter((report) => report.id !== id);
  await saveReportsToDb(nextReports, organizationId);
  return nextReports.length !== reports.length;
}
