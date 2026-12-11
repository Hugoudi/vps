"use client";

import { useEffect, useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Bell, ExternalLink, Search, Tag, Trash2,
  Building2, FileText, MapPin, DollarSign, CalendarDays, AlertTriangle,
  RefreshCw, Loader2, CheckCircle2, Plus, BookMarked, X, ChevronDown, ChevronUp, Package,
  Globe, TrendingUp, FolderOpen, FileSpreadsheet, Sparkles,
} from "lucide-react";
import * as XLSX from "xlsx";
import { getPortalInfo, getPortalFallbackLabel } from "@/lib/platforms";
import { trackActivity } from "@/lib/funnel-tracking";

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface PncpKeyword {
  id: string;
  keyword: string;
  uf: string | null;
  cidade: string | null;
  valorMaximo: number | null;
  isActive: boolean;
  createdAt: string;
}

interface PncpNotification {
  id:                         string;
  createdAt:                  string;
  updatedAt:                  string;
  keyword:                    string;
  pncpId:                     string;
  orgaoNome:                  string;
  orgaoCnpj:                  string;
  objeto:                     string;
  valorEstimado:              number | null;
  uf:                         string | null;
  cidade:                     string | null;
  modalidade:                 string | null;
  dataPublicacao:             string;
  dataEncerramentoProposta:   string | null;
  urlEdital:                  string | null;
  pncpUrl:                    string;
  linkSistemaOrigem:          string | null;
  isRead:                     boolean;
  isImported:                 boolean;
  score:                      number | null;
  tags:                       string[];
  itens?:                     PncpItem[];
}

interface PortalNotification {
  id: string;
  createdAt: string;
  keyword: string;
  orgaoNome: string;
  objeto: string;
  modalidade: string | null;
  valorEstimado: number | null;
  dataPublicacao: string | null;
  dataEncerramentoProposta: string | null;
  urlEdital: string | null;
  urlPortal: string;
  isRead: boolean;
  isImported: boolean;
  score: number | null;
  tags: string[];
  itens?: { descricao: string; quantidade?: number; valorUnitario?: number }[];
  portalScraperConfig?: {
    nome: string;
    plataforma: string;
  } | null;
  // Alias de compatibilidade
  portal?: {
    nome: string;
    plataforma: string;
  } | null;
}

const BR_UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS",
  "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC",
  "SP", "SE", "TO",
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtCurrency(v: number | null) {
  if (!v) return null;
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDate(s: string) {
  return new Date(s.includes("T") ? s : s + "T12:00:00").toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

function downloadXlsx(data: Record<string, unknown>[], filename: string) {
  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Dados");
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Retorna texto de urgência para o prazo de encerramento de propostas */
function prazoRestante(s: string | null): { texto: string; urgente: boolean } | null {
  if (!s) return { texto: "Data de disputa não informada", urgente: false };
  const diff = new Date(s).getTime() - Date.now();
  if (diff < 0) return { texto: `Encerrada em ${fmtDate(s)}`, urgente: false };
  const dias  = Math.floor(diff / 86_400_000);
  const horas = Math.floor((diff % 86_400_000) / 3_600_000);
  if (dias === 0) return { texto: `Encerra hoje às ${new Date(s).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`, urgente: true };
  if (dias === 1) return { texto: `Encerra amanhã (${fmtDate(s)})`, urgente: true };
  if (dias <= 5)  return { texto: `${dias}d ${horas}h restantes (${fmtDate(s)})`, urgente: true };
  return { texto: `Prazo: ${fmtDate(s)}`, urgente: false };
}

function timeAgo(s: string) {
  const diff = Date.now() - new Date(s).getTime();
  const h    = Math.floor(diff / 3_600_000);
  if (h < 1) return "agora mesmo";
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  return `há ${d}d`;
}

function parsePncpCompraRef(n: Pick<PncpNotification, "pncpId" | "pncpUrl" | "orgaoCnpj">) {
  let cnpj = (n.orgaoCnpj ?? "").replace(/\D/g, "");
  let ano = "";
  let seq = "";

  const urlMatch = (n.pncpUrl ?? "").match(/\/editais\/(\d{14})\/(\d{4})\/(\d+)/i);
  if (urlMatch) {
    if (!cnpj) cnpj = urlMatch[1];
    ano = urlMatch[2];
    seq = String(parseInt(urlMatch[3], 10));
  }

  if (!ano || !seq) {
    const idMatch = (n.pncpId ?? "").match(/^(.*)-(\d{4})-(\d+)$/);
    if (idMatch) {
      if (!cnpj) cnpj = idMatch[1].replace(/\D/g, "");
      ano = idMatch[2];
      seq = String(parseInt(idMatch[3], 10));
    }
  }

  if (!cnpj || cnpj.length !== 14 || !ano || !seq) return null;
  return { cnpj, ano, seq };
}

// ─── Componentes menores ──────────────────────────────────────────────────────

interface PncpItem {
  numeroItem:             number
  descricao:              string
  quantidade:             number | null
  unidadeMedida:          string | null
  valorUnitarioEstimado:  number | null
  valorTotal:             number | null
  materialOuServico:      string | null
  criterioJulgamentoNome: string | null
}

function NotificationCard({
  n,
  onRead,
  onImport,
  onDelete,
}: {
  n: PncpNotification;
  onRead:   (id: string) => void;
  onImport: (id: string, url: string | null) => void;
  onDelete: (id: string) => void;
}) {
  const valor = fmtCurrency(n.valorEstimado);
  const [showItens, setShowItens] = useState(false);
  const [itens,     setItens]     = useState<PncpItem[] | null>(n.itens ?? null);
  const [loadingItens, setLoadingItens] = useState(false);
  const [itensError,   setItensError]   = useState<string | null>(null);

  async function handleToggleItens() {
    if (showItens) {
      setShowItens(false);
      return;
    }
    setShowItens(true);

    if (itens || itensError) return;

    const ref = parsePncpCompraRef(n);
    if (!ref) {
      setItens([]);
      setItensError("Não foi possível identificar os dados da contratação para carregar os itens.");
      return;
    }

    setLoadingItens(true);
    setItensError(null);

    const sp = new URLSearchParams({
      cnpj: ref.cnpj,
      ano: ref.ano,
      seq: ref.seq,
      pncpId: n.pncpId,
      pncpUrl: n.pncpUrl,
      orgaoCnpj: n.orgaoCnpj,
    });

    try {
      const r = await fetch(`/api/pncp-itens?${sp.toString()}`);
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(data?.error || "Falha ao carregar itens do PNCP");
      }
      setItens(data.itens ?? []);
    } catch (e) {
      setItensError(e instanceof Error ? e.message : "Erro");
    } finally {
      setLoadingItens(false);
    }
  }

  function exportarAlertaXlsx() {
    const rows: Record<string, string>[] = [];
    rows.push({
      "Órgão": n.orgaoNome,
      "CNPJ": n.orgaoCnpj,
      "UF": n.uf ?? "",
      "Cidade": n.cidade ?? "",
      "Modalidade": n.modalidade ?? "",
      "Objeto": n.objeto,
      "Valor Estimado": n.valorEstimado ? `R$ ${n.valorEstimado.toLocaleString("pt-BR")}` : "",
      "Data Publicação": n.dataPublicacao ? fmtDate(n.dataPublicacao) : "",
      "Data Disputa": n.dataEncerramentoProposta ? fmtDate(n.dataEncerramentoProposta) : "",
      "URL": n.pncpUrl,
      "Keyword": n.keyword,
    });
    if (itens && itens.length > 0) {
      itens.forEach((item, i) => {
        rows.push({
          "Órgão": `Item ${i + 1}`,
          "CNPJ": item.descricao ?? "",
          "UF": item.materialOuServico === "M" ? "Material" : item.materialOuServico === "S" ? "Serviço" : "",
          "Objeto": item.quantidade != null ? item.quantidade.toLocaleString("pt-BR") : "",
          "Valor Estimado": item.valorUnitarioEstimado != null ? `R$ ${item.valorUnitarioEstimado.toLocaleString("pt-BR")}` : "",
          "Data Publicação": item.valorTotal != null ? `R$ ${item.valorTotal.toLocaleString("pt-BR")}` : "",
          "Data Disputa": "",
          "URL": "",
          "Keyword": "",
        });
      });
    }
    downloadXlsx(rows, `alerta-${n.pncpId}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function gerarFolderProposta() {
    const fmtBRL = (v: number | null) =>
      v != null ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "—";
    const hoje = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    const prazo = n.dataEncerramentoProposta
      ? new Date(n.dataEncerramentoProposta).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
      : "Não informado";
    const publicado = n.dataPublicacao
      ? new Date(n.dataPublicacao).toLocaleDateString("pt-BR")
      : "—";
    const encerrada = n.dataEncerramentoProposta && new Date(n.dataEncerramentoProposta).getTime() < Date.now();
    const statusLabel = encerrada ? "Encerrada" : n.dataEncerramentoProposta ? "Aberta — Recebendo Propostas" : "Em andamento";
    const statusColor = encerrada ? "#dc2626" : "#16a34a";

    const itensRows = (itens && itens.length > 0)
      ? itens.map((item, i) => `
        <tr>
          <td>${i + 1}</td>
          <td>${item.descricao ?? "—"}</td>
          <td style="text-align:center">${item.materialOuServico === "M" ? "Material" : item.materialOuServico === "S" ? "Serviço" : "—"}</td>
          <td style="text-align:right">${item.quantidade != null ? item.quantidade.toLocaleString("pt-BR") : "—"} ${item.unidadeMedida ?? ""}</td>
          <td style="text-align:right">${fmtBRL(item.valorUnitarioEstimado)}</td>
          <td style="text-align:right;font-weight:bold">${fmtBRL(item.valorTotal)}</td>
        </tr>`).join("")
      : `<tr><td colspan="6" style="text-align:center;color:#999;padding:12px">Itens não disponíveis — acesse o edital no PNCP para a lista completa</td></tr>`;

    const totalItens = itens?.reduce((s, it) => s + (it.valorTotal ?? 0), 0) ?? 0;

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Folder — ${n.orgaoNome}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #111; padding: 14mm 18mm; }

  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #1c3572; padding-bottom: 10px; margin-bottom: 12px; }
  .header h1 { font-size: 14pt; color: #1c3572; font-weight: bold; margin-bottom: 3px; }
  .header .sub { font-size: 9pt; color: #555; }
  .header .logo { font-size: 11pt; font-weight: bold; color: #1c3572; text-align: right; }
  .header .logo span { display: block; font-size: 8pt; font-weight: normal; color: #888; margin-top: 2px; }

  .status-badge { display: inline-block; padding: 3px 10px; border-radius: 12px; font-size: 9pt; font-weight: bold; color: #fff; background: ${statusColor}; margin-bottom: 10px; }

  .section { margin-bottom: 12px; }
  .section h2 { font-size: 10pt; font-weight: bold; text-transform: uppercase; color: #1c3572; border-bottom: 1px solid #1c3572; padding-bottom: 3px; margin-bottom: 6px; }

  .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 20px; font-size: 9.5pt; }
  .info-grid .lbl { color: #777; font-size: 8.5pt; }
  .info-grid .val { font-weight: bold; color: #111; }

  .objeto-box { background: #f4f7ff; border-left: 4px solid #1c3572; padding: 8px 12px; font-size: 10pt; font-style: italic; margin-bottom: 12px; border-radius: 0 4px 4px 0; line-height: 1.5; }

  table { width: 100%; border-collapse: collapse; font-size: 8.5pt; margin-top: 4px; }
  thead tr { background: #1c3572; color: #fff; }
  thead th { padding: 5px 8px; text-align: left; font-weight: bold; }
  tbody tr:nth-child(even) { background: #f4f6fb; }
  tbody td { padding: 4px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
  .total-row td { font-weight: bold; background: #e8edf7; border-top: 2px solid #1c3572; }

  .cta { margin-top: 14px; background: #1c3572; color: #fff; padding: 10px 16px; border-radius: 6px; display: flex; justify-content: space-between; align-items: center; }
  .cta .link { font-size: 9pt; color: #fbb566; font-weight: bold; }
  .cta .disclaimer { font-size: 8pt; color: #aac3ff; }

  .footer { margin-top: 10px; text-align: center; font-size: 7.5pt; color: #aaa; border-top: 1px solid #eee; padding-top: 8px; }
  @media print { body { padding: 8mm 12mm; } @page { margin: 8mm; size: A4 portrait; } }
</style>
</head>
<body>

  <div class="header">
    <div>
      <h1>${n.orgaoNome}</h1>
      <div class="sub">CNPJ: ${n.orgaoCnpj || "—"} ${n.uf ? "· " + n.uf : ""}</div>
    </div>
    <div class="logo">LiciteAgora<span>Gerado em ${hoje}</span></div>
  </div>

  <div class="status-badge">${statusLabel}</div>

  <div class="objeto-box">${n.objeto || "—"}</div>

  <div class="section">
    <h2>Dados da Licitação</h2>
    <div class="info-grid">
      <div>
        <div class="lbl">Identificação PNCP</div>
        <div class="val">${n.pncpId}</div>
      </div>
      <div>
        <div class="lbl">Data de Publicação</div>
        <div class="val">${publicado}</div>
      </div>
      <div>
        <div class="lbl">Prazo para Proposta</div>
        <div class="val" style="color:${statusColor}">${prazo}</div>
      </div>
      <div>
        <div class="lbl">Valor Total Estimado</div>
        <div class="val" style="color:#1c3572">${fmtBRL(n.valorEstimado)}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>Itens da Licitação</h2>
    <table>
      <thead><tr>
        <th style="width:3%">#</th>
        <th>Descrição</th>
        <th style="width:8%;text-align:center">Tipo</th>
        <th style="width:14%;text-align:right">Qtd / Unid.</th>
        <th style="width:14%;text-align:right">Vl. Unit.</th>
        <th style="width:14%;text-align:right">Vl. Total</th>
      </tr></thead>
      <tbody>${itensRows}</tbody>
      ${totalItens > 0 ? `<tfoot><tr class="total-row"><td colspan="5" style="text-align:right">TOTAL</td><td style="text-align:right">${fmtBRL(totalItens)}</td></tr></tfoot>` : ""}
    </table>
  </div>

  <div class="cta">
    <div>
      <div style="font-size:10pt;font-weight:bold;margin-bottom:2px">Acesse o edital completo</div>
      <div class="link">${n.pncpUrl}</div>
    </div>
    <div class="disclaimer">Fonte: PNCP — pncp.gov.br</div>
  </div>

  <div class="footer">
    LiciteAgora — Gestão Inteligente de Licitações Públicas — liciteagora.com.br · Informações sujeitas a alteração conforme edital original
  </div>
</body>
</html>`;

    const win = window.open("", "_blank");
    if (!win) { alert("Habilite pop-ups para gerar o folder."); return; }
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 500);
  }

  return (
    <div
      className={`rounded-lg border p-3 sm:p-4 transition-all ${
        n.isRead
          ? "border-gray-200 bg-white"
          : "border-blue-200 bg-blue-50"
      }`}
    >
      {/* Cabeçalho */}
      <div className="flex items-start gap-2 sm:gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap mb-1">
            {!n.isRead && (
              <span className="inline-block w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />
            )}
            <Badge className="bg-purple-100 text-purple-700 border-purple-200 gap-1 text-xs whitespace-normal">
              <Tag className="w-3 h-3 flex-shrink-0" />
              {n.keyword || "Todas"}
            </Badge>
            {n.modalidade && (
              <Badge className="bg-slate-100 text-slate-700 border-slate-200 gap-1 text-xs whitespace-normal">
                {n.modalidade}
              </Badge>
            )}
            {n.uf && (
              <Badge className="bg-gray-100 text-gray-600 border-gray-200 gap-1 text-xs whitespace-normal">
                <MapPin className="w-3 h-3 flex-shrink-0" />
                {n.uf}{n.cidade ? ` — ${n.cidade}` : ""}
              </Badge>
            )}
            {n.score != null && (
              <Badge
                className={`gap-1 text-xs font-bold border ${
                  n.score >= 70
                    ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                    : n.score >= 40
                    ? "bg-amber-100 text-amber-700 border-amber-300"
                    : "bg-gray-100 text-gray-500 border-gray-200"
                }`}
                title="Score de ROI estimado (0-100)"
              >
                ★ {n.score}
              </Badge>
            )}
            {n.tags?.map((tag) => (
              <Badge key={tag} className="bg-blue-50 text-blue-600 border-blue-200 text-[10px]">
                {tag}
              </Badge>
            ))}
            {n.isImported && (
              <Badge className="bg-green-100 text-green-700 border-green-200 text-xs">
                ✓ Importado
              </Badge>
            )}
            <span className="text-xs text-gray-400 ml-auto">{timeAgo(n.createdAt)}</span>
          </div>

          <p className="text-sm font-medium text-gray-800 leading-snug line-clamp-2">
            {n.objeto}
          </p>
          {/\[Publicenter\]/i.test(n.objeto) && (
            <span className="inline-flex items-center gap-1 mt-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/portais/publicenter.png"
                alt="Publicenter"
                title="Sistema: Publicenter"
                className="h-4 w-auto object-contain"
              />
            </span>
          )}
        </div>
      </div>

      {/* Detalhes */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-500">
        <div className="flex items-center gap-1 truncate">
          <Building2 className="w-3 h-3 flex-shrink-0" />
          <span className="truncate">{n.orgaoNome}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1">
            <CalendarDays className="w-3 h-3 flex-shrink-0" />
            <span>Publicado em {fmtDate(n.dataPublicacao)}</span>
          </div>
          {n.linkSistemaOrigem && (() => {
            const portal = getPortalInfo(n.linkSistemaOrigem);
            const label = portal?.label ?? getPortalFallbackLabel(n.linkSistemaOrigem);
            return (
              <a href={n.linkSistemaOrigem} target="_blank" rel="noopener noreferrer" className="inline-flex">
                {portal?.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={portal.logo}
                    alt={label}
                    title={label}
                    className="h-6 sm:h-8 w-auto max-w-[120px] sm:max-w-[180px] object-contain rounded-sm bg-white border border-slate-200 px-1 flex-shrink-0"
                  />
                ) : (
                  <Badge className="bg-sky-100 text-sky-700 border-sky-200 gap-1 text-xs hover:bg-sky-200 transition-colors">
                    <ExternalLink className="w-3 h-3" />
                    {label}
                  </Badge>
                )}
              </a>
            );
          })()}
        </div>
        {valor && (
          <div className="flex items-center gap-1">
            <DollarSign className="w-3 h-3 flex-shrink-0" />
            <span className="font-medium text-gray-700">{valor}</span>
          </div>
        )}
        {(() => {
          const pz = prazoRestante(n.dataEncerramentoProposta);
          if (!pz) return null;
          return (
            <div className={`col-span-2 flex items-center gap-1 font-medium ${
              pz.urgente ? "text-orange-600" : "text-gray-600"
            }`}>
              <CalendarDays className="w-3 h-3 flex-shrink-0" />
              <span>{pz.texto}</span>
            </div>
          );
        })()}
      </div>

      {/* Ações */}
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <a
          href={n.pncpUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline whitespace-nowrap"
          onClick={() => trackActivity("app:bid_view", { kind: "pncp_external", id: n.id, keyword: n.keyword })}
        >
          <ExternalLink className="w-3 h-3 flex-shrink-0" />
          Ver no PNCP
        </a>

        <Button
          variant="outline"
          size="sm"
          className="text-xs h-7 px-2"
          onClick={handleToggleItens}
        >
          <Package className="w-3 h-3 mr-1" />
          {showItens ? "Ocultar itens" : "Ver itens"}
          {showItens ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />}
        </Button>

        {/* Ação primária do card. Chamava-se "Preparar disputa" com estilo
            outline, indistinguível dos outros 7 botões — e a análise de IA
            (OCR + extração de itens + parecer) teve ZERO usos em toda a
            história da plataforma. Dois fornecedores entrevistados disseram a
            mesma frase: o botão não diz que é IA. O nome agora promete o
            RESULTADO, e o peso visual separa a única função que os
            concorrentes de R$45 não têm. */}
        {!n.isImported && (
          <Button
            size="sm"
            className="text-xs h-7 px-3 bg-violet-600 hover:bg-violet-700 text-white font-semibold"
            onClick={() => onImport(n.id, n.pncpUrl)}
            title="A IA lê o edital e destaca itens, documentos exigidos e riscos de desclassificação"
          >
            <Sparkles className="w-3 h-3 mr-1" />
            Analisar com IA
          </Button>
        )}

        <Button
          variant="outline"
          size="sm"
          className="text-xs h-7 px-2 gap-1"
          onClick={gerarFolderProposta}
          title="Gerar folder PDF desta licitação para enviar ao cliente"
        >
          <FolderOpen className="w-3 h-3" />
          Folder
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="text-xs h-7 px-2 gap-1"
          onClick={exportarAlertaXlsx}
          title="Exportar dados desta licitação e itens para Excel"
        >
          <FileSpreadsheet className="w-3 h-3" />
          Exportar
        </Button>

        {!n.isRead && (
          <Button
            variant="ghost"
            size="sm"
            className="text-xs h-7 px-2 text-gray-500"
            onClick={() => onRead(n.id)}
          >
            Marcar como lida
          </Button>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="text-xs h-7 px-2 text-red-400 hover:text-red-600 ml-auto"
          onClick={() => onDelete(n.id)}
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>

      {/* Painel de itens */}
      {showItens && (
        <div className="mt-3 border-t pt-3">
          {loadingItens && (
            <div className="flex items-center gap-2 text-xs text-gray-500 py-2">
              <Loader2 className="w-3 h-3 animate-spin" />
              Carregando itens...
            </div>
          )}
          {itensError && (
            <p className="text-xs text-red-500 py-1">{itensError}</p>
          )}
          {itens && itens.length === 0 && (
            <p className="text-xs text-gray-400 py-1 italic">Nenhum item encontrado para esta licitação.</p>
          )}
          {itens && itens.length > 0 && (
            <div className="overflow-x-auto rounded-md border border-gray-100">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-gray-50">
                  <tr className="text-gray-500 text-left">
                    <th className="px-2 py-1.5 font-semibold w-8 text-center">#</th>
                    <th className="px-2 py-1.5 font-semibold">Descrição</th>
                    <th className="px-2 py-1.5 font-semibold text-center w-16">Tipo</th>
                    <th className="px-2 py-1.5 font-semibold text-right w-20">Qtd</th>
                    <th className="px-2 py-1.5 font-semibold w-14">Unid.</th>
                    <th className="px-2 py-1.5 font-semibold text-right w-28">Vl. Unit.</th>
                    <th className="px-2 py-1.5 font-semibold text-right w-28">Vl. Total</th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map((item, idx) => (
                    <tr key={item.numeroItem} className={`border-t border-gray-100 ${idx % 2 === 0 ? "bg-white" : "bg-gray-50/50"} hover:bg-blue-50 transition-colors`}>
                      <td className="px-2 py-1.5 text-gray-400 text-center">{item.numeroItem}</td>
                      <td className="px-2 py-1.5 text-gray-800 font-medium">{item.descricao}</td>
                      <td className="px-2 py-1.5 text-center">
                        {item.materialOuServico && (
                          <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            item.materialOuServico === "M"
                              ? "bg-blue-100 text-blue-700"
                              : "bg-purple-100 text-purple-700"
                          }`}>
                            {item.materialOuServico === "M" ? "Material" : "Serviço"}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right text-gray-600">
                        {item.quantidade != null ? item.quantidade.toLocaleString("pt-BR") : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-gray-500">{item.unidadeMedida ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right text-gray-700 font-medium tabular-nums">
                        {item.valorUnitarioEstimado != null
                          ? item.valorUnitarioEstimado.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
                          : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold text-gray-900 tabular-nums">
                        {item.valorTotal != null
                          ? item.valorTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
                          : item.valorUnitarioEstimado != null && item.quantidade != null
                          ? (item.valorUnitarioEstimado * item.quantidade).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {itens.length > 1 && (() => {
                  const totalGeral = itens.reduce((acc, item) => {
                    const vt = item.valorTotal ?? (item.valorUnitarioEstimado != null && item.quantidade != null ? item.valorUnitarioEstimado * item.quantidade : null);
                    return acc + (vt ?? 0);
                  }, 0);
                  return totalGeral > 0 ? (
                    <tfoot className="border-t-2 border-gray-200 bg-gray-50">
                      <tr>
                        <td colSpan={6} className="px-2 py-1.5 text-right text-xs font-semibold text-gray-600">Total estimado:</td>
                        <td className="px-2 py-1.5 text-right text-sm font-bold text-gray-900 tabular-nums">
                          {totalGeral.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                        </td>
                      </tr>
                    </tfoot>
                  ) : null;
                })()}
              </table>
              <p className="text-[11px] text-gray-400 px-2 py-1">{itens.length} item(ns)</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PortalNotificationCard({
  n,
  onRead,
  onImport,
  onDelete,
  onReprocessarItens,
  isReprocessing,
  reprocessError,
}: {
  n: PortalNotification;
  onRead: (id: string) => void;
  onImport: (n: PortalNotification) => void;
  onDelete: (id: string) => void;
  onReprocessarItens?: (id: string) => void;
  isReprocessing?: boolean;
  reprocessError?: string | null;
}) {
  const valor = fmtCurrency(n.valorEstimado);
  const [showItens, setShowItens] = useState(false);

  // Normaliza itens: registros antigos podem ter sido salvos como string JSON
  const itensPortal = useMemo(() => {
    if (!n.itens) return null;
    if (Array.isArray(n.itens)) return n.itens as { descricao: string; quantidade?: number; valorUnitario?: number }[];
    if (typeof n.itens === "string") {
      try { return JSON.parse(n.itens) as { descricao: string; quantidade?: number; valorUnitario?: number }[]; }
      catch { return null; }
    }
    return null;
  }, [n.itens]);

  function handleToggleItens() {
    setShowItens((v) => !v);
  }

  function exportarPortalXlsx() {
    const portal = n.portal ?? n.portalScraperConfig;
    const rows: Record<string, string>[] = [];
    rows.push({
      "Portal": portal?.plataforma ?? "",
      "Órgão": n.orgaoNome,
      "Objeto": n.objeto,
      "Modalidade": n.modalidade ?? "",
      "Valor Estimado": n.valorEstimado ? `R$ ${n.valorEstimado.toLocaleString("pt-BR")}` : "",
      "Data Publicação": n.dataPublicacao ? fmtDate(n.dataPublicacao) : "",
      "Data Disputa": n.dataEncerramentoProposta ? fmtDate(n.dataEncerramentoProposta) : "",
      "URL Portal": n.urlPortal,
      "URL Edital": n.urlEdital ?? "",
      "Keyword": n.keyword,
    });
    if (itensPortal && itensPortal.length > 0) {
      itensPortal.forEach((item, i) => {
        rows.push({
          "Portal": `Item ${i + 1}`,
          "Órgão": item.descricao ?? "",
          "Objeto": item.quantidade != null ? item.quantidade.toLocaleString("pt-BR") : "",
          "Modalidade": "",
          "Valor Estimado": item.valorUnitario != null ? `R$ ${item.valorUnitario.toLocaleString("pt-BR")}` : "",
          "Data Publicação": "",
          "Data Disputa": "",
          "URL Portal": "",
          "URL Edital": "",
          "Keyword": "",
        });
      });
    }
    downloadXlsx(rows, `alerta-portal-${n.id.slice(-6)}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  return (
    <div
      className={`rounded-lg border p-3 sm:p-4 transition-all ${
        n.isRead
          ? "border-gray-200 bg-white"
          : "border-blue-200 bg-blue-50"
      }`}
    >
      {/* Cabeçalho */}
      <div className="flex items-start gap-2 sm:gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap mb-1">
            {!n.isRead && (
              <span className="inline-block w-2 h-2 rounded-full bg-blue-500 flex-shrink-0" />
            )}
            {(() => {
              const plat = (n.portal ?? n.portalScraperConfig)?.plataforma ?? "";
              const portalInfo = getPortalInfo(plat);
              return (
                <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 gap-1.5 text-xs py-0.5 whitespace-normal break-words">
                  {portalInfo?.logo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={portalInfo.logo}
                      alt={portalInfo.label}
                      title={portalInfo.label}
                      className="h-4 w-auto max-w-[60px] object-contain rounded-sm bg-white flex-shrink-0"
                    />
                  ) : (
                    <Globe className="w-3 h-3 flex-shrink-0" />
                  )}
                  {portalInfo?.label ?? (plat || "—")}
                </Badge>
              );
            })()}
            <Badge className="bg-slate-100 text-slate-700 border-slate-200 gap-1 text-xs">
              <Tag className="w-3 h-3" />
              {n.keyword || "Todas"}
            </Badge>
            {n.score != null && (
              <Badge
                className={`gap-1 text-xs font-bold border ${
                  n.score >= 70
                    ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                    : n.score >= 40
                      ? "bg-amber-100 text-amber-700 border-amber-300"
                      : "bg-gray-100 text-gray-500 border-gray-200"
                }`}
                title="Score de ROI estimado (0-100)"
              >
                ★ {n.score}
              </Badge>
            )}
            {n.tags?.map((tag) => (
              <Badge key={tag} className="bg-blue-50 text-blue-600 border-blue-200 text-[10px]">
                {tag}
              </Badge>
            ))}
            {n.isImported && (
              <Badge className="bg-green-100 text-green-700 border-green-200 text-xs">
                ✓ Importado
              </Badge>
            )}
            <span className="text-xs text-gray-400 ml-auto">{timeAgo(n.createdAt)}</span>
          </div>

          <p className="text-sm font-medium text-gray-800 leading-snug line-clamp-2">
            {n.objeto}
          </p>
        </div>
      </div>

      {/* Detalhes */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-500">
        <div className="flex items-center gap-1 truncate">
          <Building2 className="w-3 h-3 flex-shrink-0" />
          <span className="truncate">{n.orgaoNome}</span>
        </div>
        <div className="flex items-center gap-1 truncate">
          <Globe className="w-3 h-3 flex-shrink-0" />
          <span className="truncate">{(n.portal ?? n.portalScraperConfig)?.nome ?? "—"}</span>
        </div>
        {n.dataPublicacao && (
          <div className="flex items-center gap-1">
            <CalendarDays className="w-3 h-3 flex-shrink-0" />
            <span>Publicado em {fmtDate(n.dataPublicacao)}</span>
          </div>
        )}
        {n.modalidade && (
          <div className="flex items-center gap-1">
            <FileText className="w-3 h-3 flex-shrink-0" />
            <span>{n.modalidade}</span>
          </div>
        )}
        {valor && (
          <div className="flex items-center gap-1">
            <DollarSign className="w-3 h-3 flex-shrink-0" />
            <span className="font-medium text-gray-700">{valor}</span>
          </div>
        )}
        {(() => {
          const pz = prazoRestante(n.dataEncerramentoProposta);
          if (!pz) return null;
          return (
            <div className={`col-span-2 flex items-center gap-1 font-medium ${
              pz.urgente ? "text-orange-600" : "text-gray-600"
            }`}>
              <CalendarDays className="w-3 h-3 flex-shrink-0" />
              <span>{pz.texto}</span>
            </div>
          );
        })()}
      </div>

      {/* Ações */}
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <a
          href={n.urlPortal}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline whitespace-nowrap"
          onClick={() => trackActivity("app:bid_view", { kind: "portal_external", id: n.id })}
        >
          <ExternalLink className="w-3 h-3 flex-shrink-0" />
          Abrir no portal
        </a>

        {n.urlEdital && (
          <a
            href={n.urlEdital}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline whitespace-nowrap"
            onClick={() => trackActivity("app:bid_view", { kind: "portal_edital", id: n.id })}
          >
            <FileText className="w-3 h-3 flex-shrink-0" />
            Ver edital
          </a>
        )}

        <Button
          variant="outline"
          size="sm"
          className="text-xs h-7 px-2"
          onClick={handleToggleItens}
        >
          <Package className="w-3 h-3 mr-1" />
          {showItens ? "Ocultar itens" : "Ver itens"}
          {showItens ? <ChevronUp className="w-3 h-3 ml-1" /> : <ChevronDown className="w-3 h-3 ml-1" />}
        </Button>

        {onReprocessarItens && (!itensPortal || itensPortal.length === 0) && (
          <Button
            variant="outline"
            size="sm"
            className="text-xs h-7 px-2 text-amber-600 border-amber-200 hover:bg-amber-50"
            onClick={() => onReprocessarItens(n.id)}
            disabled={isReprocessing}
          >
            {isReprocessing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <RefreshCw className="w-3 h-3 mr-1" />}
            {isReprocessing ? "Extraindo..." : "Reprocessar itens"}
          </Button>
        )}

        {!n.isImported && (
          <Button
            size="sm"
            className="text-xs h-7 px-3 bg-violet-600 hover:bg-violet-700 text-white font-semibold"
            onClick={() => onImport(n)}
            title="A IA lê o edital e destaca itens, documentos exigidos e riscos de desclassificação"
          >
            <Sparkles className="w-3 h-3 mr-1" />
            Analisar com IA
          </Button>
        )}

        <Button
          variant="outline"
          size="sm"
          className="text-xs h-7 px-2 gap-1"
          onClick={() => alert("Folder disponível apenas para alertas PNCP.")}
          title="Gerar folder PDF desta licitação"
        >
          <FolderOpen className="w-3 h-3" />
          Folder
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="text-xs h-7 px-2 gap-1"
          onClick={exportarPortalXlsx}
          title="Exportar dados desta licitação e itens para Excel"
        >
          <FileSpreadsheet className="w-3 h-3" />
          Exportar
        </Button>

        {!n.isRead && (
          <Button
            variant="ghost"
            size="sm"
            className="text-xs h-7 px-2 text-gray-500"
            onClick={() => onRead(n.id)}
          >
            Marcar como lida
          </Button>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="text-xs h-7 px-2 text-red-400 hover:text-red-600 ml-auto"
          onClick={() => onDelete(n.id)}
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>

      {reprocessError && (
        <p className="text-[10px] text-red-500 mt-1">
          Erro: {reprocessError}
        </p>
      )}

      {/* Painel de itens/lotes */}
      {showItens && (
        <div className="mt-3 border-t pt-3">
          {itensPortal && itensPortal.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-700">
                Lotes ({itensPortal.length})
              </p>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {itensPortal.map((item, idx) => (
                  <div
                    key={idx}
                    className="text-xs text-gray-600 bg-gray-50 rounded px-2 py-1.5 flex items-start gap-2"
                  >
                    <span className="font-mono text-gray-400 shrink-0">{idx + 1}.</span>
                    <div className="flex-1 min-w-0">
                      <p className="truncate" title={item.descricao}>{item.descricao}</p>
                      {(item.quantidade || item.valorUnitario) && (
                        <p className="text-gray-400 text-[10px]">
                          {item.quantidade ? `${item.quantidade.toLocaleString("pt-BR")} un` : ""}
                          {item.quantidade && item.valorUnitario ? " · " : ""}
                          {item.valorUnitario ? `R$ ${item.valorUnitario.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ""}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-gray-400 py-1 italic">
              Itens não disponíveis para esta licitação. Acesse o edital no portal de origem para a lista completa.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Hype Nichos ──────────────────────────────────────────────────────────────

const NICHOS: Array<{ nome: string; emoji: string; cor: string; keywords: string[] }> = [
  { nome: "TI & Informática",       emoji: "💻", cor: "blue",    keywords: ["computador", "notebook", "informática", "software", "hardware", "servidor", "impressora", "toner", "tecnologia", "microcomputador", "workstation", "monitor", "desktop", "switch", "roteador", "scanner", "data center", "licença de software"] },
  { nome: "Veículos & Combustível", emoji: "🚗", cor: "amber",   keywords: ["veículo", "veiculo", "carro", "combustível", "combustivel", "van", "ônibus", "onibus", "caminhão", "caminhao", "moto", "ambulância", "ambulancia", "diesel", "gasolina", "etanol", "frota"] },
  { nome: "Obras & Construção",     emoji: "🏗️", cor: "orange",  keywords: ["obra", "construção", "construcao", "reforma", "pavimentação", "pavimentacao", "edificação", "edificacao", "asfalto", "concreto", "drenagem", "ponte", "calçada", "calcada", "esgoto", "elétrica", "eletrica", "hidráulica", "hidraulica"] },
  { nome: "Saúde & Medicamentos",   emoji: "🏥", cor: "red",     keywords: ["medicamento", "hospital", "saúde", "saude", "remédio", "remedio", "material hospitalar", "farmácia", "farmacia", "exame", "laboratório", "laboratorio", "dental", "odontológico", "vacina", "ampola", "seringa"] },
  { nome: "Limpeza & Higiene",      emoji: "🧹", cor: "cyan",    keywords: ["limpeza", "higiene", "material de limpeza", "sanitário", "sanitario", "desinfetante", "detergente", "papel higiênico", "papel higienico", "dedetization", "dedetização", "dedetizacao"] },
  { nome: "Alimentação",            emoji: "🍽️", cor: "green",   keywords: ["alimentação", "alimentacao", "merenda", "gênero alimentício", "genero alimenticio", "alimento", "refeição", "refeicao", "marmita", "café", "cafe", "leite", "arroz", "feijão", "feijao", "carne"] },
  { nome: "Móveis & Equipamentos",  emoji: "🪑", cor: "violet",  keywords: ["móvel", "movel", "cadeira", "mesa", "armário", "armario", "estante", "rack", "balcão", "balcao", "mobiliário", "mobiliario", "aparelho", "equipamento"] },
  { nome: "Uniformes & EPIs",       emoji: "🦺", cor: "yellow",  keywords: ["uniforme", "epi", "vestimenta", "fardamento", "capacete", "bota", "colete", "calçado", "calcado", "luva", "proteção individual"] },
  { nome: "Educação",               emoji: "📚", cor: "indigo",  keywords: ["livro", "educação", "educacao", "escola", "material escolar", "didático", "didatico", "capacitação", "capacitacao", "treinamento", "curso", "apostila"] },
  { nome: "Energia & Telecom",      emoji: "⚡", cor: "emerald", keywords: ["energia", "elétrico", "eletrico", "gerador", "fotovoltaico", "solar", "telefone", "internet", "fibra óptica", "fibra optica", "telecomunicação", "telecomunicacao", "link de comunicação"] },
  { nome: "Segurança",              emoji: "🔒", cor: "slate",   keywords: ["vigilância", "vigilancia", "segurança", "seguranca", "câmera", "camera", "cftv", "portaria", "controle de acesso", "alarme"] },
  { nome: "Serviços Gerais",        emoji: "🔧", cor: "gray",    keywords: ["manutenção", "manutencao", "conservação", "conservacao", "recepção", "recepcao", "zeladoria", "jardinagem", "pintura", "lavagem"] },
];

const NICHO_COLORS: Record<string, string> = {
  blue:    "bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100",
  amber:   "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100",
  orange:  "bg-orange-50 border-orange-200 text-orange-800 hover:bg-orange-100",
  red:     "bg-red-50 border-red-200 text-red-800 hover:bg-red-100",
  cyan:    "bg-cyan-50 border-cyan-200 text-cyan-800 hover:bg-cyan-100",
  green:   "bg-green-50 border-green-200 text-green-800 hover:bg-green-100",
  violet:  "bg-violet-50 border-violet-200 text-violet-800 hover:bg-violet-100",
  yellow:  "bg-yellow-50 border-yellow-200 text-yellow-800 hover:bg-yellow-100",
  indigo:  "bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100",
  emerald: "bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100",
  slate:   "bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100",
  gray:    "bg-gray-50 border-gray-200 text-gray-700 hover:bg-gray-100",
};

function normalizeStr(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function matchesWordBoundary(texto: string, termo: string): boolean {
  const t = normalizeStr(texto);
  const m = normalizeStr(termo);
  if (!m) return false;
  const escaped = m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(t);
}

function classifyNicho(objeto: string): string | null {
  for (const nicho of NICHOS) {
    if (nicho.keywords.some((kw) => matchesWordBoundary(objeto, kw))) return nicho.nome;
  }
  return null;
}

interface NichoStat {
  nicho: (typeof NICHOS)[number];
  count: number;
  valor: number;
}

interface NichoHypeNotification {
  objeto?: string | null;
  valorEstimado?: number | null;
  uf?: string | null;
  dataPublicacao?: Date | string | null;
}

function NichoHypePanel({
  notifications,
  savedKeywords,
  onSelect,
  onMonitorar,
}: {
  notifications: NichoHypeNotification[];
  savedKeywords: PncpKeyword[];
  onSelect: (searchTerm: string) => void;
  onMonitorar: (nicho: (typeof NICHOS)[number]) => Promise<void>;
}) {
  const [saving, setSaving] = useState<string | null>(null);

  const stats = useMemo<NichoStat[]>(() => {
    const map = new Map<string, NichoStat>();
    for (const n of notifications) {
      const nome = classifyNicho(n.objeto ?? "");
      if (!nome) continue;
      const nicho = NICHOS.find((x) => x.nome === nome)!;
      const cur = map.get(nome) ?? { nicho, count: 0, valor: 0 };
      cur.count += 1;
      cur.valor += n.valorEstimado ?? 0;
      map.set(nome, cur);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [notifications]);

  const savedSet = useMemo(
    () => new Set(savedKeywords.map((k) => k.keyword.toLowerCase())),
    [savedKeywords],
  );

  function isMonitored(nicho: (typeof NICHOS)[number]) {
    return nicho.keywords.some((kw) => savedSet.has(kw.toLowerCase()));
  }

  async function handleMonitorar(e: React.MouseEvent, nicho: (typeof NICHOS)[number]) {
    e.stopPropagation();
    if (saving) return;
    setSaving(nicho.nome);
    try {
      await onMonitorar(nicho);
    } finally {
      setSaving(null);
    }
  }

  if (stats.length === 0) return null;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <TrendingUp className="w-4 h-4 text-rose-500" />
        <span className="text-sm font-semibold text-gray-800">Top Nichos</span>
        <span className="text-xs text-gray-400">— filtre ou monitore para receber todos os editais</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {stats.map((stat) => {
          const { nicho, count, valor } = stat;
          const monitored = isMonitored(nicho);
          return (
            <div
              key={nicho.nome}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                monitored
                  ? "bg-green-50 border-green-300 text-green-800"
                  : NICHO_COLORS[nicho.cor]
              }`}
            >
              {/* Clica no texto para filtrar */}
              <button
                onClick={() => onSelect(`nicho:${nicho.nome}`)}
                className="inline-flex items-center gap-1.5 cursor-pointer"
                title={`Filtrar por nicho: ${nicho.nome}`}
              >
                <span>{nicho.emoji}</span>
                <span>{nicho.nome}</span>
                <span className="font-bold ml-0.5">{count}</span>
                {count > 0 && (
                  <span className="opacity-60" title={`${stat.count - (stat as any).comValor || 0} sem valor estimado`}>
                    · {valor >= 1_000_000
                      ? `R$ ${(valor / 1_000_000).toFixed(1)}M`
                      : valor >= 1_000
                        ? `R$ ${(valor / 1_000).toFixed(0)}k`
                        : valor > 0
                          ? `R$ ${valor.toFixed(0)}`
                          : `R$ —`}
                  </span>
                )}
              </button>
              {/* Sino: monitorar */}
              <button
                onClick={(e) => handleMonitorar(e, nicho)}
                className={`ml-1 transition-colors ${
                  monitored
                    ? "text-green-600"
                    : "text-gray-400 hover:text-blue-600"
                }`}
                title={
                  monitored
                    ? "Nicho já monitorado"
                    : `Monitorar nicho (salva ${nicho.keywords.length} palavras-chave)`
                }
                disabled={monitored || saving === nicho.nome}
              >
                {saving === nicho.nome ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : monitored ? (
                  <Bell className="w-3 h-3 fill-green-500" />
                ) : (
                  <Bell className="w-3 h-3" />
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────

type Tab = "alertas" | "monitor";


export default function AlertsPage() {
  const qc = useQueryClient();
  const PAGE_SIZE = 10;

  // ── Estado local ─────────────────────────────────────────────────────────────
  const [activeTab,   setActiveTab]   = useState<Tab>(
    typeof window !== "undefined"
      ? (new URLSearchParams(window.location.search).get("tab") as Tab) ?? "alertas"
      : "alertas"
  );
  const [filterUnread, setFilterUnread] = useState(false);
  const [search,      setSearch]      = useState("");
  const [searchApi,   setSearchApi]   = useState("");

  // Debounce da busca: filtra no servidor (base inteira), não só nos itens carregados
  useEffect(() => {
    const t = setTimeout(() => setSearchApi(search.trim()), 450);
    return () => clearTimeout(t);
  }, [search]);

  // Reseta filtro de não lidas ao trocar de aba (evita ocultar tudo na nova aba)
  useEffect(() => {
    setFilterUnread(false);
  }, [activeTab]);
  const [ufFilter,    setUfFilter]    = useState("ALL");
  const [cidadeFilter, setCidadeFilter] = useState("ALL");
  const [modalidadeFilter, setModalidadeFilter] = useState("ALL");
  const [dateType,    setDateType]    = useState<"publicacao" | "disputa">("disputa");
  const [statusFilter, setStatusFilter] = useState<"todos" | "recebendo" | "encerradas">("todos");
  const [dateFrom,    setDateFrom]    = useState("");
  const [dateTo,      setDateTo]      = useState("");
  const [scanning,    setScanning]    = useState(false);
  const [scanResult,  setScanResult]  = useState<{
    found: number;
    inserted: number;
    contratacoes: number;
    sampled?: number;
    strided?: boolean;
    keywords?: number;
    usingKeywords?: boolean;
    mode?: "filtered" | "all";
  } | null>(null);
  const [scanError,   setScanError]   = useState<string | null>(null);
  const [scanPage,    setScanPage]    = useState(1);
  const [scanProgress, setScanProgress] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [portalPage, setPortalPage] = useState(1);
  const [highlightPncp, setHighlightPncp] = useState<string | null>(null);
  const [scanningPortais, setScanningPortais] = useState(false);
  const [scanPortaisResult, setScanPortaisResult] = useState<{ inserted: number; portais: number; licitacoes: number; skipped: number; errors: string[] } | null>(null);
  const [scanPortaisError, setScanPortaisError] = useState<string | null>(null);
  const [newKeyword,   setNewKeyword]  = useState("");
  const [newKwUf,      setNewKwUf]     = useState("");
  const [newKwCidade,  setNewKwCidade] = useState("");
  const [editingKwId,  setEditingKwId] = useState<string | null>(null);
  const [editKwUf,     setEditKwUf]    = useState("");
  const [editKwCidade, setEditKwCidade] = useState("");

  // ── Filtros da aba Portais ──────────────────────────────────────────────────
  const [portalSearch,     setPortalSearch]     = useState("");
  const [portalPlatform,   setPortalPlatform]   = useState("ALL");
  const [portalDateType,   setPortalDateType]   = useState<"publicacao" | "disputa">("disputa");
  const [portalStatus,     setPortalStatus]     = useState<"todos" | "recebendo" | "encerradas">("todos");
  const [portalDateFrom,   setPortalDateFrom]   = useState("");
  const [portalDateTo,     setPortalDateTo]     = useState("");

  // ── Perfil de Fit ────────────────────────────────────────────────────────────
  const [fitKeyInput, setFitKeyInput] = useState("");
  const [fitPorte,    setFitPorte]    = useState<"" | "ME" | "EPP" | "GRANDE">("");
  const [fitUfs,      setFitUfs]      = useState("");
  const [fitValMin,   setFitValMin]   = useState("");
  const [fitValMax,   setFitValMax]   = useState("");
  const [fitSaved,    setFitSaved]    = useState(false);

  const { data: fitData, isLoading: loadingFit } = useQuery<{ profile: { keywords: string[]; ufs: string[]; valorMin: number | null; valorMax: number | null; porte: string | null; modalidades: string[] } }>({
    queryKey: ["fit-profile"],
    queryFn:  () => fetch("/api/fit-profile").then((r) => r.json()),
  });

  useEffect(() => {
    if (fitData?.profile) {
      const p = fitData.profile;
      setFitKeyInput((p.keywords ?? []).join(", "));
      setFitUfs((p.ufs ?? []).join(", "));
      setFitValMin(p.valorMin != null ? String(p.valorMin) : "");
      setFitValMax(p.valorMax != null ? String(p.valorMax) : "");
      setFitPorte((p.porte as "" | "ME" | "EPP" | "GRANDE") ?? "");
    }
  }, [fitData]);

  const saveFitProfile = useMutation({
    mutationFn: () => fetch("/api/fit-profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        keywords:   fitKeyInput.split(/[,;]+/).map(s => s.trim()).filter(Boolean),
        ufs:        fitUfs.split(/[,;\s]+/).map(s => s.trim().toUpperCase()).filter(Boolean),
        valorMin:   fitValMin ? parseFloat(fitValMin) : null,
        valorMax:   fitValMax ? parseFloat(fitValMax) : null,
        porte:      fitPorte || null,
        modalidades: [],
      }),
    }).then(r => r.json()),
    onSuccess: () => { setFitSaved(true); setTimeout(() => setFitSaved(false), 3000); qc.invalidateQueries({ queryKey: ["fit-profile"] }); },
  });

  // ── Filtros da aba Dados Extras ──────────────────────────────────────────────

  // ── Dados ────────────────────────────────────────────────────────────────────

  const { data: savedKeywords = [], isLoading: loadingKw } = useQuery<PncpKeyword[]>({
    queryKey: ["pncp-keywords"],
    queryFn:  () => fetch("/api/pncp-keywords").then((r) => r.json()),
  });

  // Cidades do IBGE para autocompletar o campo "cidade" das keywords.
  // UF ativa: a do editor inline (quando aberto) ou a do formulário de nova keyword.
  // Keywords novas nascem nacionais — UF só se o usuário escolher.
  const ufParaCidades = (editingKwId ? editKwUf : newKwUf) || "";
  const { data: kwCidadesData } = useQuery<{ cidades: string[] }>({
    queryKey: ["ibge-cidades", ufParaCidades],
    queryFn: async () => {
      const r = await fetch(`/api/pncp-notifications/cidades?uf=${encodeURIComponent(ufParaCidades)}`);
      if (!r.ok) return { cidades: [] };
      return r.json();
    },
    enabled: !!ufParaCidades,
    staleTime: 10 * 60_000,
  });
  const kwCidades = kwCidadesData?.cidades ?? [];

  const addKw = useMutation({
    mutationFn: (vars: { keyword: string; uf?: string | null; cidade?: string | null }) =>
      fetch("/api/pncp-keywords", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(vars),
      }).then((r) => r.json()),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pncp-keywords"] });
      setNewKeyword("");
      setNewKwUf("");
      setNewKwCidade("");
    },
  });

  const removeKw = useMutation({
    mutationFn: (id: string) =>
      fetch(`/api/pncp-keywords?id=${id}`, { method: "DELETE" }).then((r) => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pncp-keywords"] }),
  });

  const updateKw = useMutation({
    mutationFn: (vars: { id: string; uf?: string | null; cidade?: string | null }) =>
      fetch(`/api/pncp-keywords?id=${vars.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ uf: vars.uf ?? null, cidade: vars.cidade ?? null }),
      }).then((r) => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pncp-keywords"] }),
  });

  const { data: notifData, isLoading: loadingNotif } = useQuery<{
    notifications: PncpNotification[];
    total: number;
    page: number;
  }>({
    queryKey: ["pncp-notifications", filterUnread, ufFilter, cidadeFilter, modalidadeFilter, dateType, dateFrom, dateTo, searchApi],
    queryFn:  async () => {
      // Busca até 2000 para cobrir orgs com histórico grande
      // Filtros server-side: uf, cidade, modalidade, data, texto (q)
      const ufParam = ufFilter !== "ALL" ? `&uf=${ufFilter}` : "";
      const cidParam = cidadeFilter !== "ALL" ? `&cidade=${encodeURIComponent(cidadeFilter)}` : "";
      const modParam = modalidadeFilter !== "ALL" ? `&modalidade=${encodeURIComponent(modalidadeFilter)}` : "";
      const dtParam = (dateFrom || dateTo) ? `&dateType=${dateType}${dateFrom ? `&dateFrom=${dateFrom}` : ""}${dateTo ? `&dateTo=${dateTo}` : ""}` : "";
      const nichoSel = searchApi.startsWith("nicho:") ? NICHOS.find((x) => x.nome === searchApi.slice(6)) : null;
      const qParam = nichoSel
        ? `&q=${encodeURIComponent(nichoSel.keywords.join("|"))}`
        : (searchApi ? `&q=${encodeURIComponent(searchApi)}` : "");
      const r = await fetch(`/api/pncp-notifications?limit=200${filterUnread ? "&unread=1" : ""}${ufParam}${cidParam}${modParam}${dtParam}${qParam}`);
      const text = await r.text();
      if (!r.ok || (!text.trim().startsWith("{") && !text.trim().startsWith("["))) {
        throw new Error(text.slice(0, 200) || `Erro ${r.status}`);
      }
      return JSON.parse(text);
    },
    refetchInterval: 60_000,
  });

  // Busca todas as cidades distintas do banco (server-side), filtradas por UF
  const { data: cidadesData } = useQuery<{ cidades: string[] }>({
    queryKey: ["pncp-cidades", ufFilter],
    queryFn: async () => {
      const ufParam = ufFilter !== "ALL" ? `?uf=${ufFilter}` : "";
      const r = await fetch(`/api/pncp-notifications/cidades${ufParam}`);
      if (!r.ok) return { cidades: [] };
      return r.json();
    },
    staleTime: 5 * 60_000,
  });

  const { data: portalNotifData, isLoading: loadingPortalNotif } = useQuery<{
    alertas: PortalNotification[];
    total: number;
  }>({
    queryKey: ["portal-alertas", filterUnread],
    queryFn: async () => {
      const r = await fetch(`/api/portal-alertas?limit=1000${filterUnread ? "&unread=1" : ""}`);
      const text = await r.text();
      if (!r.ok || (!text.trim().startsWith("{") && !text.trim().startsWith("["))) {
        throw new Error(text.slice(0, 200) || `Erro ${r.status}`);
      }
      return JSON.parse(text);
    },
    refetchInterval: 60_000,
  });

  const notificationsBase = (notifData?.notifications ?? []).filter((n) => {
    if (!search) return true;
    const objeto = n.objeto ?? "";
    const orgao = n.orgaoNome ?? "";
    // Filtro por nicho (prefixo "nicho:") — já aplicado server-side via
    // q=keywords do nicho (cobre objeto + itens e ignora plural/acento)
    if (search.startsWith("nicho:")) return true;
    // Filtro por texto: word boundary para cada termo separado por "|"
    const terms = search.split(/\|/).map((t) => t.trim()).filter(Boolean);
    if (terms.length === 0) return true;
    return terms.some((t) => matchesWordBoundary(objeto, t) || matchesWordBoundary(orgao, t));
  }).filter((n) => {
    const ufNotificacao = (n.uf ?? "").trim().toUpperCase();
    // UF agora é filtrada server-side via query param
    // Mantemos o filtro client-side como fallback para compatibilidade
    if (ufFilter !== "ALL" && ufNotificacao !== ufFilter) return false;

    if (cidadeFilter !== "ALL" && (n.cidade ?? "") !== cidadeFilter) return false;

    if (modalidadeFilter !== "ALL" && (n.modalidade ?? "").toLowerCase() !== modalidadeFilter.toLowerCase()) return false;

    if (statusFilter !== "todos") {
      const now = Date.now();
      const ts = n.dataEncerramentoProposta ? new Date(n.dataEncerramentoProposta).getTime() : NaN;
      if (Number.isNaN(ts)) return false;
      if (statusFilter === "recebendo" && ts < now) return false;
      if (statusFilter === "encerradas" && ts >= now) return false;
    }

    if (dateFrom || dateTo) {
      const base = dateType === "disputa" ? n.dataEncerramentoProposta : n.dataPublicacao;
      if (!base) return false;

      const d = new Date(base);
      if (Number.isNaN(d.getTime())) return false;

      if (dateFrom) {
        const ini = new Date(`${dateFrom}T00:00:00`);
        if (d < ini) return false;
      }
      if (dateTo) {
        const fim = new Date(`${dateTo}T23:59:59`);
        if (d > fim) return false;
      }
    }

    return true;
  });

  // Ordenação: dispensas/inexigibilidades primeiro (score alto), depois editais de hoje, depois por data
  const notifications = [...notificationsBase].sort((a, b) => {
    // Score descrescente — dispensas naturalmente sobem (+25 de bonus)
    const scoreA = a.score ?? 0
    const scoreB = b.score ?? 0
    if (scoreB !== scoreA) return scoreB - scoreA

    // Empate no score: editais de hoje primeiro
    const hoje = new Date().toISOString().split("T")[0] // YYYY-MM-DD
    const aIsHoje = a.dataPublicacao?.startsWith(hoje)
    const bIsHoje = b.dataPublicacao?.startsWith(hoje)
    if (aIsHoje && !bIsHoje) return -1
    if (!aIsHoje && bIsHoje) return 1

    // Mesmo dia: por data decrescente
    const dateA = a.dataPublicacao ? new Date(a.dataPublicacao).getTime() : 0
    const dateB = b.dataPublicacao ? new Date(b.dataPublicacao).getTime() : 0
    return dateB - dateA
  })

  const portalNotifications = (portalNotifData?.alertas ?? []).filter((n) => {
    const portal = n.portal ?? n.portalScraperConfig;
    if (filterUnread && n.isRead) return false;

    if (portalSearch) {
      const s = portalSearch.toLowerCase();
      const match =
        n.objeto.toLowerCase().includes(s) ||
        n.orgaoNome.toLowerCase().includes(s) ||
        (portal?.nome ?? "").toLowerCase().includes(s) ||
        (portal?.plataforma ?? "").toLowerCase().includes(s);
      if (!match) return false;
    }

    if (portalPlatform !== "ALL" && (portal?.plataforma ?? "") !== portalPlatform) return false;

    if (portalStatus !== "todos") {
      const now = Date.now();
      const ts = n.dataEncerramentoProposta ? new Date(n.dataEncerramentoProposta).getTime() : NaN;
      if (Number.isNaN(ts)) return false;
      if (portalStatus === "recebendo" && ts < now) return false;
      if (portalStatus === "encerradas" && ts >= now) return false;
    }

    if (portalDateFrom || portalDateTo) {
      const base = portalDateType === "disputa" ? n.dataEncerramentoProposta : n.dataPublicacao;
      if (!base) return false;
      const d = new Date(base);
      if (Number.isNaN(d.getTime())) return false;
      if (portalDateFrom) {
        const ini = new Date(`${portalDateFrom}T00:00:00`);
        if (d < ini) return false;
      }
      if (portalDateTo) {
        const fim = new Date(`${portalDateTo}T23:59:59`);
        if (d > fim) return false;
      }
    }

    return true;
  });

  const ufOptions = BR_UFS;
  const cidadesDisponiveis = useMemo(() => {
    // Usa cidades vindas da API (todas as distintas do banco)
    const apiCidades = cidadesData?.cidades ?? [];
    // Fallback: cidades das notificações já carregadas
    const base = notifData?.notifications ?? [];
    const localCidades = base.map((n) => n.cidade).filter(Boolean) as string[];
    return Array.from(new Set([...apiCidades, ...localCidades])).sort();
  }, [cidadesData, notifData]);

  useEffect(() => {
    setCidadeFilter("ALL");
  }, [ufFilter]);

  const hasActiveFilters = !!(filterUnread || search || ufFilter !== "ALL" || cidadeFilter !== "ALL" || modalidadeFilter !== "ALL" || statusFilter !== "todos" || dateFrom || dateTo);
  const hiddenByFilters = !loadingNotif && (notifData?.total ?? 0) > 0 && notifications.length === 0 && hasActiveFilters;

  const totalPages = Math.max(1, Math.ceil(notifications.length / PAGE_SIZE));
  const currentSafePage = Math.min(currentPage, totalPages);
  const paginatedNotifications = notifications.slice(
    (currentSafePage - 1) * PAGE_SIZE,
    currentSafePage * PAGE_SIZE,
  );
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("pncp");
    if (p) setHighlightPncp(p);
  }, []);

  useEffect(() => {
    if (!highlightPncp || loadingNotif) return;
    const idx = notifications.findIndex((n) => n.pncpId === highlightPncp);
    if (idx < 0) return;
    const page = Math.floor(idx / PAGE_SIZE) + 1;
    if (page !== currentSafePage) {
      setCurrentPage(page);
      return;
    }
    document
      .getElementById(`pncp-${highlightPncp}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightPncp, loadingNotif, notifications, currentSafePage]);

  const portalTotalPages = Math.max(1, Math.ceil(portalNotifications.length / PAGE_SIZE));
  const currentPortalPage = Math.min(portalPage, portalTotalPages);
  const paginatedPortalNotifications = portalNotifications.slice(
    (currentPortalPage - 1) * PAGE_SIZE,
    currentPortalPage * PAGE_SIZE,
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [search, ufFilter, cidadeFilter, modalidadeFilter, dateType, statusFilter, dateFrom, dateTo, filterUnread]);

  function resetPortalFilters() {
    setPortalSearch("");
    setPortalPlatform("ALL");
    setPortalDateType("disputa");
    setPortalStatus("todos");
    setPortalDateFrom("");
    setPortalDateTo("");
    setFilterUnread(false);
  }

  useEffect(() => {
    setPortalPage(1);
  }, [portalSearch, portalPlatform, portalDateType, portalStatus, portalDateFrom, portalDateTo, filterUnread]);

  const unreadCount = (notifData?.notifications ?? []).filter((n) => !n.isRead).length;
  const portalUnreadCount = (portalNotifData?.alertas ?? []).filter((n) => !n.isRead).length;

  function resetNotificationFilters() {
    setFilterUnread(false);
    setSearch("");
    setUfFilter("ALL");
    setCidadeFilter("ALL");
    setModalidadeFilter("ALL");
    setDateType("disputa");
    setStatusFilter("todos");
    setDateFrom("");
    setDateTo("");
  }

  // ── Mutations ────────────────────────────────────────────────────────────────

  const markRead = useMutation({
    mutationFn: (id: string) =>
      fetch("/api/pncp-notifications", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ id, action: "read" }),
      }).then((r) => r.json()),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["pncp-notifications"] });
      trackActivity("app:bid_view", { kind: "notification_read", id });
    },
  });

  const markImport = useMutation({
    mutationFn: ({ id }: { id: string; url: string | null }) =>
      fetch("/api/pncp-notifications", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ id, action: "import" }),
      }).then((r) => r.json()),
    onSuccess: (_, { url, id }) => {
      qc.invalidateQueries({ queryKey: ["pncp-notifications"] });
      trackActivity("app:feature_used", { feature: "import_edital", notificationId: id });
      // Abre a página de importação passando a URL do edital
      const base = "/imports";
      const href = url ? `${base}?pncpUrl=${encodeURIComponent(url)}` : base;
      window.open(href, "_blank");
    },
  });

  const deleteNotif = useMutation({
    mutationFn: (id: string) =>
      fetch(`/api/pncp-notifications?id=${id}`, { method: "DELETE" }).then((r) => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pncp-notifications"] }),
  });

  const markPortalRead = useMutation({
    mutationFn: (id: string) =>
      fetch("/api/portal-alertas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action: "read" }),
      }).then((r) => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["portal-alertas"] }),
  });

  const markPortalImport = useMutation({
    mutationFn: async (n: PortalNotification) => {
      const res = await fetch("/api/portal-alertas/importar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: n.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      return data as { ok: boolean; bidId: string; licitacaoId: string; itensImportados: number };
    },
    onSuccess: (data, n) => {
      qc.invalidateQueries({ queryKey: ["portal-alertas"] });
      trackActivity("app:feature_used", { feature: "import_edital_portal", notificationId: n.id });
      window.open(`/bids/${data.licitacaoId}`, "_blank");
    },
  });

  const deletePortalNotif = useMutation({
    mutationFn: (id: string) =>
      fetch(`/api/portal-alertas?id=${id}`, { method: "DELETE" }).then((r) => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["portal-alertas"] }),
  });

  const reprocessarItens = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch("/api/portal-reprocessar-itens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? data.details ?? `Erro ${res.status}`);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["portal-alertas"] }),
  });

  async function handleScanPortais() {
    if (scanningPortais) return;
    setScanningPortais(true);
    setScanPortaisResult(null);
    setScanPortaisError(null);
    try {
      const res = await fetch("/api/portais-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      const text = await res.text();
      const data = text.trim().startsWith("{") || text.trim().startsWith("[")
        ? JSON.parse(text)
        : { error: text.slice(0, 200) };
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      setScanPortaisResult(data);
      qc.invalidateQueries({ queryKey: ["portal-alertas"] });
    } catch (e) {
      setScanPortaisError(e instanceof Error ? e.message : "Erro");
    } finally {
      setScanningPortais(false);
    }
  }

  async function handleScanPortaisWithTerm(term: string) {
    if (scanningPortais) return;
    setScanningPortais(true);
    setScanPortaisResult(null);
    setScanPortaisError(null);
    try {
      const res = await fetch("/api/portais-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true, term }),
      });
      const text = await res.text();
      const data = text.trim().startsWith("{") || text.trim().startsWith("[")
        ? JSON.parse(text)
        : { error: text.slice(0, 200) };
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status}`);
      setScanPortaisResult(data);
      qc.invalidateQueries({ queryKey: ["portal-alertas"] });
    } catch (e) {
      setScanPortaisError(e instanceof Error ? e.message : "Erro");
    } finally {
      setScanningPortais(false);
    }
  }

  // ── Handlers ─────────────────────────────────────────────────────────────────

  async function handleScanNow() {
    if (scanning) return;

    const temKwSalvas = savedKeywords.some((k) => k.isActive);
    const temUFSel    = ufFilter !== "ALL";
    const temTermo    = search.trim().length >= 2;
    const temDatas    = !!(dateFrom && dateTo);

    // Sem nenhum filtro → usa os últimos 15 dias como fallback
    const fallbackDatas = !temKwSalvas && !temUFSel && !temTermo && !temDatas;
    const efetivoDe = fallbackDatas
      ? new Date(Date.now() - 15 * 86_400_000).toISOString().slice(0, 10)
      : (temDatas ? dateFrom : undefined);
    const efetivoAte = fallbackDatas
      ? new Date().toISOString().slice(0, 10)
      : (temDatas ? dateTo : undefined);

    setScanResult(null);
    setScanError(null);
    setScanProgress(null);
    setScanPage(1);
    setScanning(true);
    trackActivity("app:search", {
      source: "pncp_scan_manual",
      termo: temTermo ? search.trim() : undefined,
      uf:    temUFSel ? ufFilter : undefined,
    });

    let paginaAtual = 1;
    let totalFound = 0;
    let totalInserted = 0;
    let totalContratacoes = 0;
    let totalSampled = 0;
    const maxPagesPerCall = 5;

    try {
      while (true) {
        setScanProgress(`Buscando…`);
        setScanPage(paginaAtual);

        const res = await fetch("/api/pncp-scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            maxPages: maxPagesPerCall,
            pagina: paginaAtual,
            uf:          temUFSel  ? ufFilter          : undefined,
            termo:       temTermo  ? search.trim()     : undefined,
            dataInicial: efetivoDe,
            dataFinal:   efetivoAte,
            status: "todos",
            usarKeywords: true,
          }),
        });

        const text = await res.text();
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(text);
        } catch {
          throw new Error(
            res.status === 504 || res.status === 524
              ? `Tempo limite na página ${paginaAtual}. Resultados parciais abaixo.`
              : "Serviço indisponível. Tente novamente em instantes."
          );
        }
        if (!res.ok) throw new Error((data.error as string) ?? "Erro desconhecido");

        const d = data as {
          found?: number; inserted?: number; contratacoes?: number;
          sampled?: number; strided?: boolean; keywords?: number;
          usingKeywords?: boolean; mode?: "filtered" | "all";
          temMais?: boolean; proximaPagina?: number;
        };

        totalFound       += d.found ?? 0;
        totalInserted    += d.inserted ?? 0;
        totalContratacoes += d.contratacoes ?? 0;
        totalSampled     += d.sampled ?? 0;

        setScanResult({
          found: totalFound,
          inserted: totalInserted,
          contratacoes: totalContratacoes,
          sampled: totalSampled,
          strided: d.strided,
          keywords: d.keywords,
          usingKeywords: d.usingKeywords,
          mode: d.mode,
        });

        await qc.invalidateQueries({ queryKey: ["pncp-notifications"] });
        await qc.refetchQueries({ queryKey: ["pncp-notifications"] });

        if (!d.temMais || !d.proximaPagina) break;
        paginaAtual = d.proximaPagina;
      }

      setScanProgress(null);
      if (totalFound === 0 && totalInserted === 0) resetNotificationFilters();

    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erro ao executar scanner";
      setScanError(msg);
      setScanProgress(null);
      console.error(msg);
    } finally {
      setScanning(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  const TAB_STYLES = (t: Tab) =>
    `flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium rounded-t-lg border-b-2 transition-colors whitespace-nowrap ${
      activeTab === t
        ? "border-blue-600 text-blue-700 bg-white"
        : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
    }`;

  return (
    <div className="space-y-0">
      <PageHeader
        title="Busca Licitações"
        subtitle="Monitore alertas de licitações no Portal Nacional de Contratações Públicas"
        actions={
          unreadCount > 0 ? (
            <Badge className="bg-blue-600 text-white gap-1">
              <Bell className="w-3 h-3" />
              {unreadCount} nova{unreadCount !== 1 ? "s" : ""}
            </Badge>
          ) : undefined
        }
      />

      {/* ── Abas ─────────────────────────────────────────────────────────────── */}
      <div className="flex gap-1 border-b border-gray-200 bg-gray-50 px-2 sm:px-4 mt-4 overflow-x-auto">
        <button className={TAB_STYLES("alertas")} onClick={() => setActiveTab("alertas")}>
          <Bell className="w-4 h-4" />
          Alertas PNCP
          {unreadCount > 0 && (
            <span className="ml-1 bg-blue-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
              {unreadCount}
            </span>
          )}
        </button>
        <button className={TAB_STYLES("monitor")} onClick={() => setActiveTab("monitor")}>
          <BookMarked className="w-4 h-4" />
          Configurar Monitor
          {Array.isArray(savedKeywords) && savedKeywords.filter(k => k.isActive).length > 0 && (
            <span className="ml-1 bg-purple-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
              {savedKeywords.filter(k => k.isActive).length}
            </span>
          )}
        </button>
      </div>

      {/* ── Aba: Alertas PNCP ────────────────────────────────────────────────── */}
      {activeTab === "alertas" && (
        <Card className="rounded-tl-none">
          <CardContent className="p-3 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2 pb-1 border-b">
              <Bell className="w-4 h-4 text-blue-600" />
              <h2 className="font-semibold text-gray-800">Alertas recebidos</h2>
              {notifData && (
                <span className="text-xs text-gray-400 ml-auto">{notifData.total} total</span>
              )}
              <Button
                variant={filterUnread ? "default" : "outline"}
                size="sm"
                onClick={() => setFilterUnread(!filterUnread)}
                className="gap-1 text-xs"
              >
                <Bell className="w-3 h-3" />
                Não lidas {unreadCount > 0 && `(${unreadCount})`}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleScanNow}
                disabled={scanning}
                className="gap-2 text-xs"
              >
                {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                {scanning ? (scanProgress ?? "Buscando...") : "Buscar no PNCP"}
              </Button>
            </div>

            {scanResult && scanResult.found >= 0 && (
              <div className={`flex items-start gap-1.5 text-sm rounded-md px-3 py-2 ${
                scanResult.contratacoes === 0
                  ? "text-amber-700 bg-amber-50 border border-amber-200"
                  : "text-green-700 bg-green-50 border border-green-200"
              }`}>
                <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <div className="space-y-0.5">
                  <p>
                    {scanResult.contratacoes === 0
                      ? "Nenhuma publicação retornada pelo PNCP nesta busca. Selecione um estado (UF) para reduzir o universo e melhorar os resultados."
                      : scanResult.found === 0
                        ? `${scanResult.contratacoes.toLocaleString("pt-BR")} publicação(ões) vieram do PNCP, mas nenhuma foi compatível com os filtros/termos desta busca.`
                      : scanResult.inserted > 0
                        ? `${scanResult.inserted} nova${scanResult.inserted !== 1 ? "s" : ""} licitaç${scanResult.inserted !== 1 ? "ões" : "ão"} salva${scanResult.inserted !== 1 ? "s" : ""}.`
                        : `${scanResult.found} licitaç${scanResult.found !== 1 ? "ões" : "ão"} encontrada${scanResult.found !== 1 ? "s" : ""}; todas já estavam salvas.`}
                  </p>
                  {scanResult.contratacoes > 0 && (
                    <p className="text-xs text-gray-500">
                      {scanResult.contratacoes.toLocaleString("pt-BR")} publicações no PNCP
                      {scanResult.strided && scanResult.sampled ? ` · amostra de ${scanResult.sampled.toLocaleString("pt-BR")}` : ""}
                      {scanResult.found > 0 ? ` · ${scanResult.found} com filtro` : ""}
                      {scanResult.usingKeywords ? ` · usando ${scanResult.keywords ?? 0} palavra(s)-chave` : ""}
                    </p>
                  )}
                </div>
              </div>
            )}

            {scanning && (
              <div className="w-full space-y-1.5">
                {/* Barra infinita animada */}
                <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-500 rounded-full"
                    style={{
                      width: "40%",
                      animation: "pncp-slide 1.2s ease-in-out infinite",
                    }}
                  />
                </div>
                <style>{`
                  @keyframes pncp-slide {
                    0%   { transform: translateX(-100%); }
                    100% { transform: translateX(350%); }
                  }
                `}</style>
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>{scanProgress ?? "Iniciando busca…"}</span>
                  {scanResult && (
                    <span className="tabular-nums">
                      {scanResult.contratacoes.toLocaleString("pt-BR")} verificadas
                      {scanResult.inserted > 0 && ` · ${scanResult.inserted} salvas`}
                    </span>
                  )}
                </div>
              </div>
            )}

            {scanError && (
              <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                <strong>Erro ao buscar no PNCP:</strong> {scanError}
              </div>
            )}

            {/* Filtros */}
            <div className="space-y-3">
              {/* Linha 1: Busca por termo + Limpar */}
              <div className="flex flex-col sm:flex-row gap-2 items-start sm:items-end">
                <div className="flex-1 w-full space-y-1">
                  {search.startsWith("nicho:") ? (
                    <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-blue-300 bg-blue-50">
                      <Tag className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span className="text-sm text-blue-700 font-medium flex-1">{search.slice(6)}</span>
                      <button onClick={() => setSearch("")} className="text-blue-400 hover:text-blue-700"><X className="w-3.5 h-3.5" /></button>
                    </div>
                  ) : (
                    <div className="relative">
                      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                      <Input
                        placeholder="computador, tablet, mouse, monitor..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && !scanning && handleScanNow()}
                        className="pl-9 text-sm"
                      />
                    </div>
                  )}
                  <p className="text-[11px] text-gray-400 pl-1">
                    Separe por vírgula ou espaço para buscar vários termos (OR). Pressione Enter para buscar.
                  </p>

                </div>
                <Button variant="outline" size="sm" onClick={resetNotificationFilters} className="gap-1 text-xs h-9 whitespace-nowrap">Limpar filtros</Button>
              </div>
              {/* Linha 2: Filtros geográficos + modalidade + status */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>
                  <label className="text-[10px] font-medium text-gray-500 mb-1 block">Estado</label>
                  <select value={ufFilter} onChange={(e) => setUfFilter(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="ALL">Todos os estados</option>
                    {ufOptions.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-gray-500 mb-1 block">Cidade</label>
                  <select value={cidadeFilter} onChange={(e) => setCidadeFilter(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="ALL">Todas as cidades</option>
                    {cidadesDisponiveis.map((cid) => <option key={cid} value={cid}>{cid}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-gray-500 mb-1 block">Modalidade</label>
                  <select value={modalidadeFilter} onChange={(e) => setModalidadeFilter(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="ALL">Todas as modalidades</option>
                    <option value="Pregão Eletrônico">Pregão Eletrônico</option>
                    <option value="Pregão Presencial">Pregão Presencial</option>
                    <option value="Dispensa Eletrônica">Dispensa Eletrônica</option>
                    <option value="Dispensa de Licitação">Dispensa de Licitação</option>
                    <option value="Inexigibilidade">Inexigibilidade</option>
                    <option value="Concorrência">Concorrência</option>
                    <option value="Concorrência Eletrônica">Concorrência Eletrônica</option>
                    <option value="Tomada de Preços">Tomada de Preços</option>
                    <option value="Convite">Convite</option>
                    <option value="Seleção Compra">Seleção Compra</option>
                    <option value="Registro de Preço">Registro de Preço</option>
                    <option value="Leilão">Leilão</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-gray-500 mb-1 block">Status</label>
                  <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "todos" | "recebendo" | "encerradas")} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="todos">Todos</option>
                    <option value="recebendo">Prazo aberto</option>
                    <option value="encerradas">Encerradas</option>
                  </select>
                </div>
              </div>
              {/* Linha 3: Datas */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] font-medium text-gray-500 mb-1 block">Tipo de data</label>
                  <select value={dateType} onChange={(e) => setDateType(e.target.value as "publicacao" | "disputa")} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="disputa">Data disputa</option>
                    <option value="publicacao">Data publicação</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-medium text-gray-500 mb-1 block">De</label>
                  <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-9 text-sm" />
                </div>
                <div>
                  <label className="text-[10px] font-medium text-gray-500 mb-1 block">Até</label>
                  <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-9 text-sm" />
                </div>
              </div>
            </div>

            {/* Top Nichos */}
            {!loadingNotif && notifications.length > 0 && (
              <NichoHypePanel
                notifications={notifications}
                savedKeywords={Array.isArray(savedKeywords) ? savedKeywords : []}
                onSelect={(term) => setSearch(term)}
                onMonitorar={async (nicho) => {
                  const saved = Array.isArray(savedKeywords)
                    ? new Set(savedKeywords.map((k) => k.keyword.toLowerCase()))
                    : new Set<string>();
                  const toAdd = nicho.keywords.filter((kw) => !saved.has(kw.toLowerCase()));
                  for (const kw of toAdd) await addKw.mutateAsync({ keyword: kw, uf: null });
                }}
              />
            )}

            {notifications.length > 0 && (search || ufFilter !== "ALL" || cidadeFilter !== "ALL" || statusFilter !== "todos" || dateFrom || dateTo) && (
              <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                Filtros ativos: exibindo {notifications.length} resultado(s). Clique em "Limpar filtros" para ver tudo.
              </div>
            )}

            {loadingNotif ? (
              <p className="text-sm text-gray-400">Carregando...</p>
            ) : hiddenByFilters ? (
              <div className="flex flex-col items-center gap-3 py-8 text-amber-700 bg-amber-50 border border-amber-200 rounded-md">
                <AlertTriangle className="w-8 h-8" />
                <p className="text-sm text-center px-4">
                  Existem {(notifData?.total ?? 0).toLocaleString("pt-BR")} alerta(s) salvos, mas os filtros atuais estão ocultando os resultados.
                </p>
                <Button variant="outline" size="sm" onClick={resetNotificationFilters}>Limpar filtros e exibir alertas</Button>
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-8 text-gray-400">
                <AlertTriangle className="w-8 h-8" />
                <p className="text-sm text-center">
                  {filterUnread
                    ? "Nenhuma notificação não lida."
                    : "Nenhuma notificação ainda. Clique em \"Buscar no PNCP\" para buscar publicações com prazo de proposta aberto, ou ajuste os filtros."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {paginatedNotifications.map((n) => (
                  <div
                    key={n.id}
                    id={`pncp-${n.pncpId}`}
                    className={highlightPncp === n.pncpId ? "rounded-lg ring-2 ring-orange-500 ring-offset-2" : undefined}
                  >
                    <NotificationCard
                      n={n}
                      onRead={(id) => markRead.mutate(id)}
                      onImport={(id, url) => markImport.mutate({ id, url })}
                      onDelete={(id) => deleteNotif.mutate(id)}
                    />
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2">
                  <p className="text-xs text-gray-500">
                    Mostrando {(currentSafePage - 1) * PAGE_SIZE + 1}–{Math.min(currentSafePage * PAGE_SIZE, notifications.length)} de {notifications.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={currentSafePage <= 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>Anterior</Button>
                    <span className="text-xs text-gray-600 min-w-[90px] text-center">Página {currentSafePage} de {totalPages}</span>
                    <Button variant="outline" size="sm" disabled={currentSafePage >= totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>Próxima</Button>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Aba: Configurar Monitor ───────────────────────────────────────────── */}
      {activeTab === "monitor" && (
        <div className="space-y-4 pt-4">

          {/* Keywords */}
          <Card>
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center gap-2 pb-1 border-b">
                <BookMarked className="w-4 h-4 text-purple-600" />
                <h2 className="font-semibold text-gray-800">Palavras-chave monitoradas</h2>
                <span className="text-xs text-gray-400 ml-auto">
                  {Array.isArray(savedKeywords) ? savedKeywords.filter((k) => k.isActive).length : 0} ativa{(Array.isArray(savedKeywords) ? savedKeywords.filter((k) => k.isActive).length : 0) !== 1 ? "s" : ""}
                </span>
              </div>
              <p className="text-xs text-gray-500">
                O scanner automático roda todo dia às 08h e notifica você por e-mail quando encontrar novas licitações com esses termos.
              </p>
              {loadingKw ? (
                <p className="text-xs text-gray-400">Carregando...</p>
              ) : !Array.isArray(savedKeywords) || savedKeywords.filter((k) => k.isActive).length === 0 ? (
                <p className="text-xs text-gray-400 italic">Nenhuma palavra-chave salva ainda.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {savedKeywords.filter((k) => k.isActive).map((kw) => (
                    <span key={kw.id} className="inline-flex items-center gap-1 bg-purple-50 border border-purple-200 text-purple-800 text-xs font-medium px-2.5 py-1 rounded-full">
                      <Tag className="w-3 h-3" />
                      {kw.keyword || "Todas"}
                      {kw.uf && <span className="text-purple-500 ml-0.5">· {kw.uf}</span>}
                      {kw.cidade && <span className="text-purple-400 ml-0.5 text-[10px]">{kw.cidade}</span>}
                      <button
                        onClick={() => {
                          if (editingKwId === kw.id) {
                            setEditingKwId(null);
                          } else {
                            setEditingKwId(kw.id);
                            setEditKwUf(kw.uf ?? "");
                            setEditKwCidade(kw.cidade ?? "");
                          }
                        }}
                        className="ml-1 text-purple-400 hover:text-purple-700 transition-colors"
                        title="Editar UF/cidade"
                      >
                        <MapPin className="w-3 h-3" />
                      </button>
                      <button onClick={() => removeKw.mutate(kw.id)} className="text-purple-400 hover:text-red-500 transition-colors" title="Remover">
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Editor inline de UF/cidade de uma keyword existente */}
              {editingKwId && (
                <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <span className="text-xs text-gray-500 font-medium">Filtro de localização:</span>
                  <select
                    value={editKwUf}
                    onChange={(e) => setEditKwUf(e.target.value)}
                    className="text-xs border rounded px-2 py-1 bg-white text-gray-700"
                  >
                    <option value="">Todos os estados</option>
                    {BR_UFS.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                  <Input
                    placeholder="Cidade (opcional)"
                    value={editKwCidade}
                    onChange={(e) => setEditKwCidade(e.target.value)}
                    list="ibge-cidades-kw"
                    className="text-xs h-7 w-40"
                  />
                  <Button
                    size="sm"
                    disabled={updateKw.isPending}
                    onClick={() => {
                      updateKw.mutate({
                        id: editingKwId,
                        uf: editKwUf || null,
                        cidade: editKwCidade.trim() || null,
                      });
                      setEditingKwId(null);
                    }}
                    className="gap-1 text-xs h-7"
                  >
                    {updateKw.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle2 className="w-3 h-3" />}
                    Salvar filtro
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditingKwId(null)} className="text-xs h-7">
                    Cancelar
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Input
                  placeholder="Ex: computador, tablet, cadeira..."
                  value={newKeyword}
                  onChange={(e) => setNewKeyword(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && (newKeyword.trim() || newKwCidade.trim())) addKw.mutate({ keyword: newKeyword.trim(), uf: newKwUf || null, cidade: newKwCidade.trim() || null }); }}
                  className="text-sm h-9 flex-1 min-w-[180px]"
                />
                <select
                  value={newKwUf}
                  onChange={(e) => setNewKwUf(e.target.value)}
                  className="text-xs border rounded px-2 py-1.5 bg-white text-gray-700"
                  title="UF para filtrar alertas"
                >
                  <option value="">Todos os estados</option>
                  {BR_UFS.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
                <Input
                  placeholder="Cidade (opcional)"
                  value={newKwCidade}
                  onChange={(e) => setNewKwCidade(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && (newKeyword.trim() || newKwCidade.trim())) addKw.mutate({ keyword: newKeyword.trim(), uf: newKwUf || null, cidade: newKwCidade.trim() || null }); }}
                  list="ibge-cidades-kw"
                  className="text-sm h-9 w-36"
                />
                <datalist id="ibge-cidades-kw">
                  {kwCidades.map((cid) => <option key={cid} value={cid} />)}
                </datalist>
                <Button size="sm" disabled={(!newKeyword.trim() && !newKwCidade.trim()) || addKw.isPending} onClick={() => addKw.mutate({ keyword: newKeyword.trim(), uf: newKwUf || null, cidade: newKwCidade.trim() || null })} className="gap-1 shrink-0">
                  {addKw.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  Salvar
                </Button>
              </div>
              {!newKwUf && !newKwCidade.trim() && (
                <p className="text-[10px] text-gray-400">Sem UF: a palavra-chave vale para o <strong>Brasil inteiro</strong>. Escolha um estado ou cidade se quiser restringir.</p>
              )}
              {!newKeyword.trim() && newKwCidade.trim() && (
                <p className="text-[10px] text-amber-600">Sem palavra-chave: você receberá <strong>todas</strong> as licitações dessa cidade.</p>
              )}
              {addKw.data?.error && <p className="text-xs text-red-500">{addKw.data.error}</p>}
            </CardContent>
          </Card>

          {/* ── Perfil de Fit ──────────────────────────────────────────────── */}
          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center gap-2 pb-1 border-b">
                <span className="text-lg">🎯</span>
                <div>
                  <h2 className="font-semibold text-gray-800">Perfil de Fit — Score de relevância</h2>
                  <p className="text-xs text-gray-500">O sistema calcula automaticamente um score (0–100) para cada alerta com base no seu perfil.</p>
                </div>
              </div>

              {loadingFit ? <p className="text-xs text-gray-400">Carregando...</p> : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600">Produtos / serviços da empresa</label>
                    <Input
                      placeholder="notebook, computador, serviços de TI..."
                      value={fitKeyInput}
                      onChange={e => setFitKeyInput(e.target.value)}
                      className="text-sm h-9"
                    />
                    <p className="text-[11px] text-gray-400">Separe por vírgula. Quanto mais específico, melhor o score.</p>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600">UFs de interesse</label>
                    <Input
                      placeholder="SP, RJ, MG (vazio = qualquer UF)"
                      value={fitUfs}
                      onChange={e => setFitUfs(e.target.value)}
                      className="text-sm h-9"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600">Valor mínimo (R$)</label>
                    <Input
                      type="number" placeholder="10000"
                      value={fitValMin}
                      onChange={e => setFitValMin(e.target.value)}
                      className="text-sm h-9"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600">Valor máximo (R$)</label>
                    <Input
                      type="number" placeholder="500000"
                      value={fitValMax}
                      onChange={e => setFitValMax(e.target.value)}
                      className="text-sm h-9"
                    />
                  </div>

                  <div className="space-y-1 md:col-span-2">
                    <label className="text-xs font-semibold text-slate-600">Porte da empresa</label>
                    <div className="flex flex-wrap gap-2">
                      {([["", "Qualquer"], ["ME", "ME (Microempresa)"], ["EPP", "EPP (Pequeno Porte)"], ["GRANDE", "Grande Empresa"]] as [string, string][]).map(([v, label]) => (
                        <button
                          key={v}
                          onClick={() => setFitPorte(v as "" | "ME" | "EPP" | "GRANDE")}
                          className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                            fitPorte === v
                              ? "bg-purple-600 text-white border-purple-600"
                              : "bg-white text-slate-600 border-slate-300 hover:border-purple-400"
                          }`}
                        >{label}</button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 pt-1">
                <Button
                  size="sm"
                  onClick={() => saveFitProfile.mutate()}
                  disabled={saveFitProfile.isPending}
                  className="gap-1"
                >
                  {saveFitProfile.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Salvar perfil
                </Button>
                {fitSaved && <span className="text-xs text-emerald-600 font-medium">✓ Perfil salvo! Próximo scan aplicará o score.</span>}
              </div>

              <div className="bg-slate-50 border rounded-lg p-3 text-xs">
                <p className="font-semibold text-slate-700 mb-1">Como o score é calculado:</p>
                <div className="space-y-0.5 text-slate-500">
                  <div>🔑 Keywords do objeto: até <strong>40 pts</strong></div>
                  <div>📍 UF preferida: até <strong>20 pts</strong></div>
                  <div>💰 Valor no range: até <strong>20 pts</strong></div>
                  <div>🏢 Porte da empresa: até <strong>15 pts</strong></div>
                  <div>📋 Modalidade: até <strong>5 pts</strong></div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <span className="bg-emerald-100 text-emerald-700 font-bold px-2 py-0.5 rounded">★ 80+ = Alta prioridade</span>
                  <span className="bg-amber-100 text-amber-700 font-bold px-2 py-0.5 rounded">★ 50–79 = Média</span>
                  <span className="bg-gray-100 text-gray-500 font-bold px-2 py-0.5 rounded">★ 0–49 = Baixa</span>
                </div>
              </div>
            </CardContent>
          </Card>

        </div>
      )}
    </div>
  );
}
