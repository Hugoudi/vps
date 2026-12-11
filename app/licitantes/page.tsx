"use client";

import { useState, useCallback, useEffect, useRef, Fragment } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Search, Plus, Download, Users, Building2, MapPin,
  Phone, Mail, ExternalLink, ChevronDown, ChevronUp,
  Loader2, CheckCircle2, XCircle, RefreshCw, Tag, FileText,
  Trophy, Calendar, Filter, ArrowRight, Link2, Copy, Send,
  TrendingUp, AlertTriangle, Award, Clock,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { getYesterdayBrasil } from "@/lib/utils";
import { calculateScore, TIER_CONFIG, type Tier } from "@/lib/lead-scoring/score";

// ── Tipos ─────────────────────────────────────────────────────────────────────

type OutreachStatus = "NOVO" | "CONTATADO" | "INTERESSADO" | "NEGOCIANDO" | "CONVERTIDO" | "DESCARTADO";

type Prospecto = {
  id: string;
  cnpj: string;
  nome: string | null;
  nomeFantasia: string | null;
  uf: string | null;
  municipio: string | null;
  email: string | null;
  telefone: string | null;
  cnae: string | null;
  cnaeDescricao: string | null;
  porte: string | null;
  totalContratos: number | null;
  valorTotal: number | null;
  ultimoContrato: string | null;
  ufsAtuacao: string[];
  status: OutreachStatus;
  tags: string[];
  notes: string | null;
  responsavel: string | null;
  source: string | null;
  createdAt: string;
};

type SearchResult = {
  cnpj: string;
  nome: string;
  uf: string | null;
  totalContratos: number;
  valorTotal: number;
  ultimoContrato: string | null;
};

// ── Constantes ────────────────────────────────────────────────────────────────

const UFS = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];

const STATUS_CONFIG: Record<OutreachStatus, { label: string; color: string; bg: string }> = {
  NOVO:        { label: "Novo",        color: "text-slate-700",  bg: "bg-slate-100" },
  CONTATADO:   { label: "Contatado",   color: "text-blue-700",   bg: "bg-blue-100" },
  INTERESSADO: { label: "Interessado", color: "text-amber-700",  bg: "bg-amber-100" },
  NEGOCIANDO:  { label: "Negociando",  color: "text-purple-700", bg: "bg-purple-100" },
  CONVERTIDO:  { label: "Convertido",  color: "text-green-700",  bg: "bg-green-100" },
  DESCARTADO:  { label: "Descartado",  color: "text-red-700",    bg: "bg-red-100" },
};

function fmtCnpj(v: string) {
  return v.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}
function fmtCurrency(v: number | null | undefined) {
  if (v == null) return "—";
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
function fmtDate(s: string | null | undefined) {
  if (!s) return "—";
  return new Date(s.includes("T") ? s : s + "T12:00:00").toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

// ── Componente principal ──────────────────────────────────────────────────────

export default function LicitantesPage() {
  const qc = useQueryClient();

  // Filtros da lista
  const [listQ, setListQ]         = useState("");
  const [listUf, setListUf]       = useState("");
  const [listStatus, setListStatus] = useState("");
  const [page, setPage]           = useState(1);

  // Busca para adicionar
  const [searchQ, setSearchQ]     = useState("");
  const [searchUf, setSearchUf]   = useState("");
  const [searchTrigger, setSearchTrigger] = useState(0);

  // Expansão de linha
  const [expanded, setExpanded]   = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState<Record<string, string>>({});
  const [savingId, setSavingId]   = useState<string | null>(null);

  // Tab ativa
  const [tab, setTab] = useState<"lista" | "buscar" | "importar" | "homologacoes" | "emails" | "inteligencia">("lista");

  // Inteligência Competitiva
  const [intelDias, setIntelDias]       = useState("365");
  const [intelMinVotos, setIntelMinVotos] = useState("2");
  const [intelUf, setIntelUf]           = useState("");

  // Homologações do dia (padrão: ontem no fuso Brasil)
  const [homoData, setHomoData]     = useState(getYesterdayBrasil());
  const [homoUf, setHomoUf]         = useState("");
  const [homoTipos, setHomoTipos]   = useState<string[]>(["atas", "empenhos", "contratos", "outros"]);
  const [homoEmailStatus, setHomoEmailStatus] = useState<"todos" | "pendentes" | "enviados">("todos");
  const [homoPagina, setHomoPagina] = useState(1);
  // Checkbox de tipos: todos marcados (ou nenhum) = sem filtro no backend
  const homoTiposParam = homoTipos.length === 0 || homoTipos.length === 4 ? "" : homoTipos.join(",");
  const toggleHomoTipo = (id: string) => {
    setHomoTipos((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    setHomoPagina(1);
  };
  const [homoSearch, setHomoSearch] = useState(0);
  const [homoSort, setHomoSort]     = useState<{ col: string; dir: "asc" | "desc" }>({ col: "", dir: "asc" });
  const [homoAgrupar, setHomoAgrupar] = useState(false);
  const [homoTier, setHomoTier]       = useState<Tier | "todos">("B");
  const [homoExpanded, setHomoExpanded] = useState<Set<string>>(new Set());
  const [homoDetalhe, setHomoDetalhe] = useState<any | null>(null);
  const [homoDetalheKey, setHomoDetalheKey] = useState<string | null>(null);
  const [loadingDetalhe, setLoadingDetalhe] = useState(false);
  const [showStats, setShowStats] = useState(false);

  // Emails enviados
  const [emailsData, setEmailsData] = useState("");
  const [emailsPagina, setEmailsPagina] = useState(1);
  const [emailsSearch, setEmailsSearch] = useState(0);

  // Sincronização com PNCP (popular banco com todos os registros da data)
  const [syncLoading, setSyncLoading]   = useState(false);
  const syncStopRef                     = useRef(false);
  const [syncProgress, setSyncProgress] = useState<{ pagina: number; totalPaginas: number; salvos: number } | null>(null);
  const [syncError, setSyncError]       = useState("");

  // Sincronização de ATAs (endpoint separado, extrai fornecedores via itens/resultados)
  const [syncAtasLoading, setSyncAtasLoading]   = useState(false);
  const syncAtasStopRef                         = useRef(false);
  const [syncAtasProgress, setSyncAtasProgress] = useState<{ pagina: number; totalPaginas: number; salvos: number; fornecedores: number } | null>(null);
  const [syncAtasError, setSyncAtasError]       = useState("");

  const handleSyncAtas = async () => {
    if (syncAtasLoading) { syncAtasStopRef.current = true; return; }
    setSyncAtasLoading(true);
    syncAtasStopRef.current = false;
    setSyncAtasError("");
    setSyncAtasProgress(null);
    let pagina = 1;
    let totalSalvos = 0;
    let totalFornecedores = 0;
    // Sem limite de páginas — busca todas as atas da data (igual ao sync de contratos).
    // O limite de 100 CNPJs por tier é aplicado na visualização/envio, não na coleta.
    // O usuário pode clicar novamente no botão para parar se demorar muito.
    try {
      while (true) {
        if (syncAtasStopRef.current) break;
        const r = await fetch("/api/licitantes/prospeccao-pncp/sync-atas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: homoData || undefined, pagina }),
        });
        const d = await r.json();
        if (!r.ok) { setSyncAtasError(d.error ?? "Erro ao sincronizar atas"); break; }
        totalSalvos += d.saved ?? 0;
        totalFornecedores += d.fornecedoresExtraidos ?? 0;
        setSyncAtasProgress({ pagina, totalPaginas: d.totalPaginas, salvos: totalSalvos, fornecedores: totalFornecedores });
        if (d.paginasRestantes <= 0) { setHomoSearch((v) => v + 1); break; }
        pagina++;
        if (pagina % 3 === 0) setHomoSearch((v) => v + 1);
      }
    } catch {
      setSyncAtasError("Erro de rede ao buscar atas");
    } finally {
      setSyncAtasLoading(false);
      syncAtasStopRef.current = false;
      setSyncAtasProgress(null);
      setHomoSearch((v) => v + 1);
    }
  };

  const handleSync = async () => {
    if (syncLoading) { syncStopRef.current = true; return; }
    setSyncLoading(true);
    syncStopRef.current = false;
    setSyncError("");
    setSyncProgress(null);
    let pagina = 1;
    let totalSalvos = 0;
    let concluido = false;
    try {
      while (true) {
        if (syncStopRef.current) break;
        const r = await fetch("/api/licitantes/prospeccao-pncp/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: homoData || undefined, pagina, uf: homoUf || undefined }),
        });
        const d = await r.json();
        if (!r.ok) { setSyncError(d.error ?? "Erro ao sincronizar"); break; }
        totalSalvos += d.saved ?? 0;
        setSyncProgress({ pagina, totalPaginas: d.totalPaginas, salvos: totalSalvos });
        if (d.paginasRestantes <= 0) { concluido = true; setHomoSearch((v) => v + 1); break; }
        pagina++;
        if (pagina % 5 === 0) setHomoSearch((v) => v + 1);
      }
    } catch {
      setSyncError("Erro de rede");
    } finally {
      setSyncLoading(false);
      syncStopRef.current = false;
      setSyncProgress(null);
      setHomoSearch((v) => v + 1);
    }
    // Após sync completo, busca emails automaticamente
    if (concluido) handleEnrich();
  };

  // Enriquecimento em lote (ReceitaWS)
  const [enrichLoading, setEnrichLoading] = useState(false);
  const enrichStopRef                     = useRef(false);
  const [enrichResult, setEnrichResult]   = useState<{ enriched: number; comEmail: number; semEmail: number; pdfExtracted: number; itemsFetched: number; remaining: number } | null>(null);
  const [enrichProgress, setEnrichProgress] = useState<{ processados: number; comEmail: number; remaining: number } | null>(null);
  const [enrichError, setEnrichError]     = useState("");

  // Envio de emails em lote
  const [sendEmailLoading, setSendEmailLoading] = useState(false);
  const [sendLimite, setSendLimite] = useState("100");
  const [sendEmailResult, setSendEmailResult]   = useState<{
    enviados: number;
    falhas: number;
    modo: string;
    detalhes?: { previewHtml?: string };
  } | null>(null);
  const [sendEmailError, setSendEmailError]     = useState("");

  // Seleção individual de homologações para envio
  const [selectedContratos, setSelectedContratos] = useState<Set<string>>(new Set());
  const [selectedCnpjs, setSelectedCnpjs]         = useState<Set<string>>(new Set());
  const [tierFilter, setTierFilter]               = useState<Tier | "">("");

  const toggleSelection = (key: string, isCnpj: boolean) => {
    const setter = isCnpj ? setSelectedCnpjs : setSelectedContratos;
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedContratos(new Set());
    setSelectedCnpjs(new Set());
  };

  const selectByTier = (tier: Tier, grupos: any[], dados: any[], agrupar: boolean) => {
    if (agrupar) {
      const cnpjs = grupos
        .filter((g) => calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao ?? [] }).tier === tier)
        .map((g) => g.fornecedor?.cnpj)
        .filter(Boolean) as string[];
      setSelectedCnpjs(new Set(cnpjs));
    } else {
      const ids = dados
        .filter((h) => {
          const contratos = dados.filter((d) => d.fornecedor?.cnpj === h.fornecedor?.cnpj).length;
          const valor = dados.filter((d) => d.fornecedor?.cnpj === h.fornecedor?.cnpj).reduce((s, d) => s + (d.valorGlobal ?? 0), 0);
          const ufsLicit = new Set<string>();
          dados.filter((d) => d.fornecedor?.cnpj === h.fornecedor?.cnpj).forEach((d) => { if (d.orgao?.uf) ufsLicit.add(d.orgao.uf); });
          const datasLicit = dados.filter((d) => d.fornecedor?.cnpj === h.fornecedor?.cnpj).map((d) => d.dataPublicacao).filter(Boolean).sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
          return calculateScore({ totalContratos: contratos, valorTotal: valor, ultimoContrato: datasLicit[0] ?? null, ufsAtuacao: Array.from(ufsLicit) }).tier === tier;
        })
        .map((h) => h.numeroControlePNCP)
        .filter(Boolean) as string[];
      setSelectedContratos(new Set(ids));
    }
  };

  // Retorna os CNPJs (com email) do tier informado, ordenados por score desc, limitados a `limite`.
  // Usado pelo botão "Enviar 100 Emails" quando uma sub-aba de tier está ativa.
  // Se tierResult estiver disponível (endpoint by-tier), usa os CNPJs dele (score sobre histórico completo).
  const getCnpjsByTier = (tier: Tier, dados: any[], limite = 100): string[] => {
    // Se temos resultado do endpoint by-tier, usa ele (score sobre histórico completo)
    if (tierResult?.tiers?.[tier]) {
      return (tierResult.tiers[tier] as any[])
        .filter((c: any) => c.temEmail)
        .slice(0, limite)
        .map((c: any) => c.cnpj);
    }
    if (tierResult?.cnpjs) {
      return (tierResult.cnpjs as any[])
        .filter((c: any) => c.temEmail)
        .slice(0, limite)
        .map((c: any) => c.cnpj);
    }
    // Fallback: calcula sobre os dados da página atual (comportamento antigo)
    const map = new Map<string, { cnpj: string; contratos: any[]; valorTotal: number; ufs: Set<string>; datas: string[]; temEmail: boolean }>();
    for (const h of dados) {
      const cnpj = h.fornecedor?.cnpj;
      if (!cnpj) continue;
      if (!map.has(cnpj)) {
        map.set(cnpj, { cnpj, contratos: [], valorTotal: 0, ufs: new Set<string>(), datas: [], temEmail: false });
      }
      const g = map.get(cnpj)!;
      g.contratos.push(h);
      g.valorTotal += h.valorGlobal ?? 0;
      if (h.orgao?.uf) g.ufs.add(h.orgao.uf);
      if (h.dataPublicacao) g.datas.push(h.dataPublicacao);
      if (h.fornecedor?.email) g.temEmail = true;
    }
    return Array.from(map.values())
      .map((g) => ({
        cnpj: g.cnpj,
        totalContratos: g.contratos.length,
        valorTotal: g.valorTotal,
        ultimoContrato: g.datas.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null,
        ufsAtuacao: Array.from(g.ufs),
        temEmail: g.temEmail,
        score: calculateScore({ totalContratos: g.contratos.length, valorTotal: g.valorTotal, ultimoContrato: g.datas.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null, ufsAtuacao: Array.from(g.ufs) }),
      }))
      .filter((g) => g.score.tier === tier && g.temEmail)
      .sort((a, b) => b.score.score - a.score.score)
      .slice(0, limite)
      .map((g) => g.cnpj);
  };

  const handleEnrich = async () => {
    if (enrichLoading) { enrichStopRef.current = true; return; } // botão vira "Parar"
    setEnrichLoading(true);
    enrichStopRef.current = false;
    setEnrichResult(null);
    setEnrichError("");
    setEnrichProgress(null);

    let totalProcessados = 0;
    let totalComEmail    = 0;
    let totalSemEmail    = 0;
    let totalPdf         = 0;
    let totalItens       = 0;
    let remaining        = 1; // inicia > 0 para entrar no loop

    try {
      while (remaining > 0) {
        if (enrichStopRef.current) break; // usuário clicou Parar
        const r = await fetch("/api/licitantes/prospeccao-pncp/enrich", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data: homoData || undefined }),
        });
        const d = await r.json();
        if (!r.ok) { setEnrichError(d.error ?? "Erro ao enriquecer"); break; }

        totalProcessados += d.enriched    ?? 0;
        totalComEmail    += d.comEmail    ?? 0;
        totalSemEmail    += d.semEmail    ?? 0;
        totalPdf         += d.pdfExtracted ?? 0;
        totalItens       += d.itemsFetched ?? 0;
        remaining         = d.remaining   ?? 0;

        setEnrichProgress({ processados: totalProcessados, comEmail: totalComEmail, remaining });
        if (remaining > 0) setHomoSearch((v) => v + 1); // atualiza tabela a cada lote
        if (d.enriched === 0) break; // sem progresso, evita loop infinito
      }
      setEnrichResult({ enriched: totalProcessados, comEmail: totalComEmail, semEmail: totalSemEmail, pdfExtracted: totalPdf, itemsFetched: totalItens, remaining });
      setHomoSearch((v) => v + 1);
    } catch {
      setEnrichError("Erro de rede");
    } finally {
      setEnrichLoading(false);
      enrichStopRef.current = false;
      setEnrichProgress(null);
    }
  };

  const handleSendEmails = async (teste = false, contratos?: string[], cnpjs?: string[]) => {
    setSendEmailLoading(true);
    setSendEmailResult(null);
    setSendEmailError("");
    try {
      const payload: Record<string, unknown> = { data: homoData || undefined, limite: teste ? 1 : parseInt(sendLimite, 10), teste };
      if (homoTiposParam) payload.tipos = homoTiposParam;
      // Filtro de tier server-side — o motor escolhe os melhores N do tier,
      // sem depender dos CNPJs carregados na página
      if (homoTier !== "todos" && !contratos && !cnpjs) payload.tiers = homoTier;
      if (contratos && contratos.length > 0) payload.contratos = contratos;
      if (cnpjs && cnpjs.length > 0) payload.cnpjs = cnpjs;
      const r = await fetch("/api/licitantes/prospeccao-pncp/enviar-emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) setSendEmailError(d.error ?? "Erro ao enviar emails");
      else setSendEmailResult(d);
    } catch {
      setSendEmailError("Erro de rede ao enviar emails");
    } finally {
      setSendEmailLoading(false);
    }
  };

  // Importação em massa
  const [impUf, setImpUf]               = useState("");
  const [impMinContratos, setImpMinContratos] = useState("1");
  const [impMinValor, setImpMinValor]   = useState("0");
  const [impLimite, setImpLimite]       = useState("500");
  const [impPreview, setImpPreview]     = useState<{ total: number; amostra: any[] } | null>(null);
  const [impLoading, setImpLoading]     = useState(false);
  const [impResult, setImpResult]       = useState<{ importados: number; duplicatas: number } | null>(null);
  const [impError, setImpError]         = useState("");

  const handlePreview = async () => {
    if (!impUf) return;
    setImpLoading(true); setImpPreview(null); setImpError("");
    try {
      const r = await fetch("/api/licitantes/importar-uf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uf: impUf, minContratos: Number(impMinContratos), minValor: Number(impMinValor), limite: Number(impLimite), preview: true }),
      });
      const d = await r.json();
      if (!r.ok) setImpError(d.error ?? "Erro");
      else setImpPreview(d);
    } catch { setImpError("Erro de rede"); }
    finally { setImpLoading(false); }
  };

  const handleImportar = async () => {
    if (!impUf || !confirm(`Importar até ${impLimite} fornecedores de ${impUf}?`)) return;
    setImpLoading(true); setImpResult(null); setImpError("");
    try {
      const r = await fetch("/api/licitantes/importar-uf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uf: impUf, minContratos: Number(impMinContratos), minValor: Number(impMinValor), limite: Number(impLimite) }),
      });
      const d = await r.json();
      if (!r.ok) setImpError(d.error ?? "Erro");
      else { setImpResult(d); qc.invalidateQueries({ queryKey: ["licitantes"] }); }
    } catch { setImpError("Erro de rede"); }
    finally { setImpLoading(false); }
  };

  // ── Queries ────────────────────────────────────────────────────────────────

  const listKey = ["licitantes", listQ, listUf, listStatus, page];
  const { data: listData, isLoading: loadingList } = useQuery({
    queryKey: listKey,
    queryFn: () => {
      const p = new URLSearchParams({
        q: listQ, uf: listUf, status: listStatus,
        page: String(page), pageSize: "25",
      });
      return fetch(`/api/licitantes?${p}`).then((r) => r.json());
    },
    staleTime: 30_000,
  });

  const { data: searchData, isLoading: loadingSearch } = useQuery({
    queryKey: ["licitantes-search", searchQ, searchUf, searchTrigger],
    queryFn: () => {
      const p = new URLSearchParams({ q: searchQ, uf: searchUf });
      return fetch(`/api/licitantes/search?${p}`).then((r) => r.json());
    },
    enabled: searchTrigger > 0 && searchQ.length >= 2,
    staleTime: 60_000,
  });

  // ── Mutations ──────────────────────────────────────────────────────────────

  const addMutation = useMutation({
    mutationFn: (payload: any) =>
      fetch("/api/licitantes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
        .then((r) => r.json()),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["licitantes"] }); setTab("lista"); },
  });

  const patchMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      fetch(`/api/licitantes/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
        .then((r) => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["licitantes"] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      fetch(`/api/licitantes/${id}`, { method: "DELETE" }).then((r) => r.json()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["licitantes"] }),
  });

  const [emailSending, setEmailSending] = useState<string | null>(null);
  const [emailResult, setEmailResult]   = useState<Record<string, "ok" | "err" | string>>({});

  const handleSendEmail = useCallback(async (p: Prospecto) => {
    if (!p.email) { alert("Este prospecto não tem email cadastrado."); return; }
    if (!confirm(`Enviar email de prospecção para ${p.email}?`)) return;
    setEmailSending(p.id);
    try {
      const r = await fetch(`/api/licitantes/${p.id}/email`, { method: "POST" });
      const data = await r.json();
      if (r.ok) {
        setEmailResult((prev) => ({ ...prev, [p.id]: "ok" }));
        qc.invalidateQueries({ queryKey: ["licitantes"] });
      } else {
        setEmailResult((prev) => ({ ...prev, [p.id]: data.error ?? "err" }));
      }
    } catch {
      setEmailResult((prev) => ({ ...prev, [p.id]: "err" }));
    } finally {
      setEmailSending(null);
    }
  }, [qc]);

  // ── Helpers ────────────────────────────────────────────────────────────────

  const handleStatusChange = useCallback((id: string, status: OutreachStatus) => {
    patchMutation.mutate({ id, data: { status } });
  }, [patchMutation]);

  const handleSaveNotes = useCallback(async (id: string) => {
    setSavingId(id);
    await patchMutation.mutateAsync({ id, data: { notes: editNotes[id] } });
    setSavingId(null);
  }, [editNotes, patchMutation]);

  const handleAddFromSearch = useCallback((result: SearchResult, receita: any) => {
    const payload: any = {
      cnpj: result.cnpj,
      nome: result.nome,
      uf: result.uf,
      totalContratos: result.totalContratos,
      valorTotal: result.valorTotal,
      ultimoContrato: result.ultimoContrato,
      source: "pncp",
    };
    if (receita) {
      Object.assign(payload, {
        nomeFantasia:   receita.nomeFantasia,
        email:          receita.email,
        telefone:       receita.telefone,
        municipio:      receita.municipio,
        cep:            receita.cep,
        cnae:           receita.cnae,
        cnaeDescricao:  receita.cnaeDescricao,
        porte:          receita.porte,
        capitalSocial:  receita.capitalSocial,
        dataAbertura:   receita.dataAbertura,
        simplesNacional: receita.simplesNacional,
        socios:         receita.socios,
        enrichedAt:     new Date().toISOString(),
      });
    }
    addMutation.mutate(payload);
  }, [addMutation]);

  const abrirDetalhe = useCallback(async (compraKey: string) => {
    if (!compraKey) return;
    setLoadingDetalhe(true);
    setHomoDetalheKey(compraKey);
    setHomoDetalhe(null);
    try {
      const r = await fetch(`/api/licitantes/prospeccao-pncp/detalhe?compraKey=${encodeURIComponent(compraKey)}`);
      const d = await r.json();
      setHomoDetalhe(d);
    } catch {
      setHomoDetalhe({ error: "Erro ao buscar detalhes" });
    } finally {
      setLoadingDetalhe(false);
    }
  }, []);

  // Query de homologações
  // Quando um tier específico está selecionado, busca tudo numa página só
  // (os 100 CNPJs do tier A ficam espalhados em várias páginas de contratos)
  const { data: homoResult, isLoading: loadingHomo } = useQuery({
    queryKey: ["homologacoes", homoData, homoUf, homoTipos, homoEmailStatus, homoPagina, homoSearch, homoTier],
    queryFn: () => {
      const p = new URLSearchParams({
        pagina: homoTier !== "todos" ? "1" : String(homoPagina),
        limit: homoTier !== "todos" ? "10000" : "1000",
        ...(homoData  ? { data:     homoData }  : {}),
        ...(homoUf    ? { uf:       homoUf }    : {}),
        ...(homoTiposParam ? { tipos: homoTiposParam } : {}),
        ...(homoEmailStatus !== "todos" ? { emailStatus: homoEmailStatus } : {}),
      });
      return fetch(`/api/licitantes/prospeccao-pncp?${p}`).then((r) => r.json());
    },
    enabled: tab === "homologacoes",
    staleTime: 60_000,
  });

  // Query separada para tiers: usa endpoint by-tier que calcula score sobre
  // o HISTÓRICO COMPLETO de cada CNPJ no cache (não só a página atual).
  // Sempre busca quando a aba Homologações está ativa, para que as contagens
  // de tier (A/B/C/D) nos botões sejam corretas mesmo em "Todos".
  const { data: tierResult, isLoading: loadingTier } = useQuery({
    queryKey: ["homologacoes-by-tier", homoData, homoUf, homoTipos, homoEmailStatus, "todos", homoSearch],
    queryFn: () => {
      const p = new URLSearchParams({
        ...(homoData  ? { data:     homoData }  : {}),
        ...(homoUf    ? { uf:       homoUf }    : {}),
        ...(homoTiposParam ? { tipos: homoTiposParam } : {}),
        ...(homoEmailStatus !== "todos" ? { emailStatus: homoEmailStatus } : {}),
        limit: "500",
      });
      return fetch(`/api/licitantes/prospeccao-pncp/by-tier?${p}`).then((r) => r.json());
    },
    enabled: tab === "homologacoes",
    staleTime: 60_000,
  });

  // Backfill manual de histórico
  const [backfillLoading, setBackfillLoading]   = useState(false);
  const backfillStopRef                         = useRef(false);
  const [backfillProgress, setBackfillProgress] = useState<{ dia: string; diaNum: number; totalDias: number; pagina: number; salvos: number } | null>(null);

  const handleBackfill = async () => {
    if (backfillLoading) { backfillStopRef.current = true; return; }
    setBackfillLoading(true);
    backfillStopRef.current = false;
    setBackfillProgress(null);

    // Busca status para descobrir datas ausentes
    const status = await fetch("/api/licitantes/prospeccao-pncp/backfill-status").then(r => r.json()).catch(() => null);
    if (!status) { setBackfillLoading(false); return; }

    // Monta lista de datas ausentes (últimos 180 dias, do mais antigo)
    const janela = status.janela ?? 365;
    const hoje = new Date();
    const todasDatas: string[] = [];
    for (let i = janela; i >= 1; i--) {
      const d = new Date(hoje);
      d.setDate(d.getDate() - i);
      todasDatas.push(d.toISOString().slice(0, 10));
    }
    const diasComDados = new Set<string>(); // será preenchido abaixo via API
    const statusRows = await fetch("/api/licitantes/prospeccao-pncp/backfill-status?datas=1").then(r => r.json()).catch(() => null);
    (statusRows?.datasComDados ?? []).forEach((d: string) => diasComDados.add(d));
    const ausentes = todasDatas.filter(d => !diasComDados.has(d));

    let diaNum = 0;
    for (const data of ausentes) {
      if (backfillStopRef.current) break;
      diaNum++;
      // Para cada data, busca todas as páginas (igual ao handleSync)
      let pagina = 1;
      let totalSalvos = 0;
      while (true) {
        if (backfillStopRef.current) break;
        const r = await fetch("/api/licitantes/prospeccao-pncp/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ data, pagina }),
        }).catch(() => null);
        if (!r || !r.ok) break;
        const d = await r.json().catch(() => null);
        if (!d) break;
        totalSalvos += d.saved ?? 0;
        setBackfillProgress({ dia: data, diaNum, totalDias: ausentes.length, pagina, salvos: totalSalvos });
        if ((d.paginasRestantes ?? 0) <= 0) break;
        pagina++;
      }
    }

    setBackfillLoading(false);
    backfillStopRef.current = false;
    setBackfillProgress(null);
  };

  // Progresso do backfill histórico
  const { data: backfillData } = useQuery({
    queryKey: ["backfill-status"],
    queryFn: () => fetch("/api/licitantes/prospeccao-pncp/backfill-status").then(r => r.json()),
    enabled: tab === "inteligencia",
    refetchInterval: tab === "inteligencia" ? 30_000 : false,
    staleTime: 15_000,
  });

  // Vencedores recorrentes
  const { data: vencData, isLoading: loadingVenc } = useQuery({
    queryKey: ["vencedores-recorrentes", intelDias, intelMinVotos, intelUf],
    queryFn: () => {
      const p = new URLSearchParams({ dias: intelDias, minVotos: intelMinVotos, ...(intelUf ? { uf: intelUf } : {}) });
      return fetch(`/api/licitantes/prospeccao-pncp/vencedores-recorrentes?${p}`).then(r => r.json());
    },
    enabled: tab === "inteligencia",
    staleTime: 300_000,
  });

  // Contratos vencendo em breve
  const { data: vencendoData, isLoading: loadingVencendo } = useQuery({
    queryKey: ["contratos-vencendo", intelUf],
    queryFn: () => {
      const p = new URLSearchParams({ dias: "90", ...(intelUf ? { uf: intelUf } : {}) });
      return fetch(`/api/licitantes/prospeccao-pncp/contratos-vencendo?${p}`).then(r => r.json());
    },
    enabled: tab === "inteligencia",
    staleTime: 300_000,
  });

  const { data: statsData, isLoading: loadingStats } = useQuery({
    queryKey: ["homologacoes-stats", homoData, homoSearch],
    queryFn: () => {
      const p = new URLSearchParams({ ...(homoData ? { data: homoData } : {}) });
      return fetch(`/api/licitantes/prospeccao-pncp/stats?${p}`).then((r) => r.json());
    },
    enabled: tab === "homologacoes" && showStats,
    staleTime: 300_000,
  });

  // Query de emails enviados
  const { data: emailsResult, isLoading: loadingEmails } = useQuery({
    queryKey: ["emails-enviados", emailsData, emailsPagina, emailsSearch],
    queryFn: () => {
      const p = new URLSearchParams({
        page: String(emailsPagina),
        limit: "50",
        ...(emailsData ? { data: emailsData } : {}),
      });
      return fetch(`/api/licitantes/prospeccao-pncp/emails-enviados?${p}`).then((r) => r.json());
    },
    enabled: tab === "emails",
    staleTime: 60_000,
  });

  const prospectos: Prospecto[] = listData?.prospectos ?? [];
  const porStatus: { status: OutreachStatus; count: number }[] = listData?.porStatus ?? [];
  const totalProspectos: number = listData?.total ?? 0;
  const totalPages: number = listData?.pages ?? 1;

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <>
    <div className="p-4 md:p-6 space-y-6">
      <PageHeader
        title="Licitantes — Prospecção PNCP"
        subtitle="Empresas do PNCP para campanhas de marketing e outreach comercial"
      />

      {/* Resumo de pipeline */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
        {(["NOVO","CONTATADO","INTERESSADO","NEGOCIANDO","CONVERTIDO","DESCARTADO"] as OutreachStatus[]).map((s) => {
          const cfg = STATUS_CONFIG[s];
          const count = porStatus.find((x) => x.status === s)?.count ?? 0;
          return (
            <button
              key={s}
              onClick={() => { setTab("lista"); setListStatus(listStatus === s ? "" : s); setPage(1); }}
              className={`p-3 rounded-lg border text-center transition-all cursor-pointer hover:shadow-sm ${
                listStatus === s ? "ring-2 ring-blue-500 " + cfg.bg : "bg-white border-slate-200"
              }`}
            >
              <p className={`text-xl font-bold ${cfg.color}`}>{count}</p>
              <p className={`text-[10px] font-medium ${cfg.color}`}>{cfg.label}</p>
            </button>
          );
        })}
      </div>

      {/* Abas */}
      <div className="flex gap-2 border-b border-slate-200 overflow-x-auto">
        {[
          { id: "lista",        label: `Meus Prospectos (${totalProspectos})`, icon: Users },
          { id: "homologacoes", label: "Homologações do Dia",                  icon: Trophy },
          { id: "emails",       label: "Emails Enviados",                    icon: Mail },
          { id: "buscar",       label: "Buscar no PNCP",                       icon: Search },
          { id: "importar",     label: "Importação em Massa",                  icon: Download },
          { id: "inteligencia",  label: "Inteligência Competitiva",             icon: TrendingUp },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as any)}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap ${
              tab === t.id ? "border-blue-600 text-blue-600" : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
          </button>
        ))}
      </div>

      {/* ── ABA: LISTA ─────────────────────────────────────────────────────── */}
      {tab === "lista" && (
        <div className="space-y-4">
          {/* Filtros */}
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                placeholder="Buscar por nome, CNPJ ou cidade..."
                value={listQ}
                onChange={(e) => { setListQ(e.target.value); setPage(1); }}
                className="pl-8 h-9 text-sm"
              />
            </div>
            <select
              value={listUf}
              onChange={(e) => { setListUf(e.target.value); setPage(1); }}
              className="text-sm border rounded-md px-2 h-9 bg-white"
            >
              <option value="">Todos os estados</option>
              {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            <select
              value={listStatus}
              onChange={(e) => { setListStatus(e.target.value); setPage(1); }}
              className="text-sm border rounded-md px-2 h-9 bg-white"
            >
              <option value="">Todos os status</option>
              {Object.entries(STATUS_CONFIG).map(([k, v]) => (
                <option key={k} value={k}>{v.label}</option>
              ))}
            </select>
            <a
              href={`/api/licitantes/export?q=${encodeURIComponent(listQ)}&uf=${listUf}&status=${listStatus}`}
              className="inline-flex items-center gap-1.5 text-sm px-3 h-9 border rounded-md bg-white hover:bg-slate-50 transition-colors"
            >
              <Download className="w-3.5 h-3.5" /> Exportar CSV
            </a>
          </div>

          {/* Tabela */}
          {loadingList ? (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-8 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" /> Carregando...
            </div>
          ) : prospectos.length === 0 ? (
            <div className="text-center py-12 text-slate-500">
              <Users className="w-10 h-10 mx-auto mb-3 text-slate-300" />
              <p className="font-medium">Nenhum prospecto ainda</p>
              <p className="text-sm mt-1">Use a aba <strong>Buscar no PNCP</strong> para adicionar empresas</p>
            </div>
          ) : (
            <div className="border rounded-lg overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b">
                  <tr>
                    <th className="text-left px-3 py-2 text-xs font-semibold text-slate-600">Empresa</th>
                    <th className="text-left px-3 py-2 text-xs font-semibold text-slate-600 hidden md:table-cell">Contato</th>
                    <th className="text-center px-3 py-2 text-xs font-semibold text-slate-600 hidden lg:table-cell">Contratos PNCP</th>
                    <th className="text-right px-3 py-2 text-xs font-semibold text-slate-600 hidden lg:table-cell">Valor Total</th>
                    <th className="text-center px-3 py-2 text-xs font-semibold text-slate-600">Score</th>
                    <th className="text-center px-3 py-2 text-xs font-semibold text-slate-600">Status</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {prospectos.map((p) => (
                    <>
                      <tr
                        key={p.id}
                        className="hover:bg-slate-50 cursor-pointer"
                        onClick={() => setExpanded(expanded === p.id ? null : p.id)}
                      >
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-slate-800 truncate max-w-[200px]">
                            {p.nomeFantasia || p.nome || fmtCnpj(p.cnpj)}
                          </p>
                          <p className="text-[10px] text-slate-400">{fmtCnpj(p.cnpj)}{p.uf ? ` · ${p.uf}` : ""}{p.municipio ? ` · ${p.municipio}` : ""}</p>
                        </td>
                        <td className="px-3 py-2.5 hidden md:table-cell">
                          {p.email && (
                            <a href={`mailto:${p.email}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-xs text-blue-600 hover:underline truncate max-w-[160px]">
                              <Mail className="w-3 h-3 shrink-0" />{p.email}
                            </a>
                          )}
                          {p.telefone && (
                            <a href={`tel:${p.telefone}`} onClick={(e) => e.stopPropagation()} className="flex items-center gap-1 text-xs text-slate-500 mt-0.5">
                              <Phone className="w-3 h-3 shrink-0" />{p.telefone}
                            </a>
                          )}
                          {!p.email && !p.telefone && <span className="text-xs text-slate-400">Sem contato</span>}
                        </td>
                        <td className="px-3 py-2.5 text-center hidden lg:table-cell">
                          <span className="font-medium text-slate-700">{p.totalContratos ?? "—"}</span>
                        </td>
                        <td className="px-3 py-2.5 text-right hidden lg:table-cell">
                          <span className="text-sm font-semibold text-green-700">{fmtCurrency(p.valorTotal)}</span>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          {(() => {
                            const si = calculateScore({
                              totalContratos: p.totalContratos,
                              valorTotal:     p.valorTotal,
                              ultimoContrato: p.ultimoContrato,
                              ufsAtuacao:     p.ufsAtuacao,
                            });
                            const cfg = TIER_CONFIG[si.tier];
                            return (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded-full ${cfg.bg} ${cfg.color} text-xs font-bold`}
                                title={`${cfg.description} — Vol:${si.breakdown.volume} Val:${si.breakdown.valor} Rec:${si.breakdown.recencia} Freq:${si.breakdown.frequencia} Div:${si.breakdown.diversidade} Bonus:${si.breakdown.bonusVolume}`}
                              >
                                <span>{cfg.emoji}</span>
                                <span>{si.score}</span>
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <select
                            value={p.status}
                            onChange={(e) => handleStatusChange(p.id, e.target.value as OutreachStatus)}
                            className={`text-[11px] font-medium px-2 py-1 rounded-full border-0 cursor-pointer ${STATUS_CONFIG[p.status].bg} ${STATUS_CONFIG[p.status].color}`}
                          >
                            {Object.entries(STATUS_CONFIG).map(([k, v]) => (
                              <option key={k} value={k}>{v.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2.5 text-center text-slate-400 w-8">
                          {expanded === p.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </td>
                      </tr>

                      {/* Linha expandida */}
                      {expanded === p.id && (
                        <tr key={`${p.id}-exp`} className="bg-blue-50/40">
                          <td colSpan={7} className="px-4 py-3">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                              {/* Dados da empresa */}
                              <div className="space-y-1.5">
                                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">Empresa</p>
                                {p.cnaeDescricao && <p className="text-xs text-slate-600">🏭 {p.cnaeDescricao}</p>}
                                {p.porte && <p className="text-xs text-slate-600">📊 Porte: {p.porte}</p>}
                                {p.ufsAtuacao.length > 0 && (
                                  <p className="text-xs text-slate-600">🗺️ Atua em: {p.ufsAtuacao.join(", ")}</p>
                                )}
                                {p.ultimoContrato && (
                                  <p className="text-xs text-slate-600">📅 Último contrato: {fmtDate(p.ultimoContrato)}</p>
                                )}
                              </div>

                              {/* Notas */}
                              <div className="space-y-2">
                                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">Notas</p>
                                <textarea
                                  rows={3}
                                  className="w-full text-xs border rounded p-2 resize-none"
                                  placeholder="Adicione anotações sobre este prospecto..."
                                  value={editNotes[p.id] ?? (p.notes ?? "")}
                                  onChange={(e) => setEditNotes((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                />
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="text-xs h-7"
                                  disabled={savingId === p.id}
                                  onClick={() => handleSaveNotes(p.id)}
                                >
                                  {savingId === p.id ? <Loader2 className="w-3 h-3 animate-spin" /> : "Salvar nota"}
                                </Button>
                              </div>

                              {/* Ações */}
                              <div className="space-y-2">
                                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">Ações</p>
                                {p.email && (
                                  <button
                                    onClick={() => handleSendEmail(p)}
                                    disabled={emailSending === p.id}
                                    className="flex items-center gap-1.5 text-xs text-blue-600 hover:underline disabled:opacity-50"
                                  >
                                    {emailSending === p.id
                                      ? <Loader2 className="w-3 h-3 animate-spin" />
                                      : <Mail className="w-3 h-3" />}
                                    {emailSending === p.id ? "Enviando..." : "Enviar email com dados PNCP"}
                                  </button>
                                )}
                                {emailResult[p.id] && (
                                  <p className={`text-[11px] font-medium ${emailResult[p.id] === "ok" ? "text-green-600" : "text-red-500"}`}>
                                    {emailResult[p.id] === "ok" ? "✓ Email enviado!" : `✗ ${emailResult[p.id]}`}
                                  </p>
                                )}
                                <a
                                  href={`/inteligencia-mercado?raiox=${p.cnpj}`}
                                  target="_blank"
                                  className="flex items-center gap-1.5 text-xs text-purple-600 hover:underline"
                                >
                                  <ExternalLink className="w-3 h-3" /> Raio-X no PNCP
                                </a>
                                <button
                                  className="flex items-center gap-1.5 text-xs text-red-500 hover:underline"
                                  onClick={() => { if (confirm("Remover este prospecto?")) deleteMutation.mutate(p.id); }}
                                >
                                  <XCircle className="w-3 h-3" /> Remover
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Paginação */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
              <span className="text-sm text-slate-600">{page} / {totalPages}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Próximo</Button>
            </div>
          )}
        </div>
      )}

      {/* ── ABA: HOMOLOGAÇÕES DO DIA ──────────────────────────────────────── */}
      {tab === "homologacoes" && (
        <div className="space-y-4">
          {/* Filtros */}
          <div className="flex flex-wrap gap-2 items-end">
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Data</label>
              <input
                type="date"
                value={homoData}
                onChange={(e) => { setHomoData(e.target.value); setHomoPagina(1); }}
                className="text-sm border rounded-md px-2 h-9 bg-white"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">UF</label>
              <select
                value={homoUf}
                onChange={(e) => { setHomoUf(e.target.value); setHomoPagina(1); }}
                className="text-sm border rounded-md px-2 h-9 bg-white"
              >
                <option value="">Todos os estados</option>
                {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 block mb-1">Tipo</label>
              <div className="flex items-center gap-3 h-9 px-1">
                {([
                  { id: "atas",      label: "Atas" },
                  { id: "empenhos",  label: "Empenhos" },
                  { id: "contratos", label: "Contratos" },
                  { id: "outros",    label: "Outros" },
                ] as const).map((g) => (
                  <label
                    key={g.id}
                    className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none whitespace-nowrap"
                    title={
                      g.id === "atas"      ? "Atas de Registro de Preços + Termos de Adesão (carona)"
                      : g.id === "empenhos" ? "Notas de Empenho"
                      : g.id === "contratos" ? "Contratos + Carta Contrato"
                      : "Demais tipos (compras diretas, autorizações, etc.)"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={homoTipos.includes(g.id)}
                      onChange={() => toggleHomoTipo(g.id)}
                      className="accent-blue-600 w-3.5 h-3.5"
                    />
                    {g.label}
                  </label>
                ))}
              </div>
            </div>
            <button
              onClick={() => { setHomoAgrupar((v) => !v); setHomoPagina(1); }}
              className={`text-xs font-medium px-3 py-1.5 rounded-md border transition-colors flex items-center gap-1.5 ${
                homoAgrupar
                  ? "bg-blue-50 border-blue-300 text-blue-700"
                  : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
              }`}
              title={homoAgrupar ? "Mostrar todos os contratos individualmente" : "Agrupar contratos do mesmo fornecedor em uma linha"}
            >
              <Users className="w-3.5 h-3.5" />
              {homoAgrupar ? "Agrupado por CNPJ" : "Agrupar por CNPJ"}
            </button>

            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-md p-1 h-9">
              {([
                { id: "todos", label: "Todos" },
                { id: "pendentes", label: "Pendentes" },
                { id: "enviados", label: "Enviados" },
              ] as const).map((s) => (
                <button
                  key={s.id}
                  onClick={() => { setHomoEmailStatus(s.id); setHomoPagina(1); }}
                  className={`text-xs font-medium px-2.5 py-1 rounded transition-colors ${
                    homoEmailStatus === s.id
                      ? "bg-white text-blue-700 shadow-sm border border-slate-200"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <Button
              size="sm"
              variant={syncLoading ? "destructive" : "outline"}
              onClick={() => { setHomoPagina(1); handleSync(); }}
              className="gap-1.5 h-9"
              title={syncLoading ? "Clique para parar" : "Buscar todos os registros do PNCP para esta data e salvar no banco"}
            >
              {syncLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              {syncLoading
                ? syncProgress
                  ? `Pág ${syncProgress.pagina}/${syncProgress.totalPaginas} · ${syncProgress.salvos} salvos`
                  : "Buscando..."
                : "Buscar no PNCP"}
            </Button>
            <Button
              size="sm"
              variant={syncAtasLoading ? "destructive" : "outline"}
              onClick={() => { setHomoPagina(1); handleSyncAtas(); }}
              className="gap-1.5 h-9 border-purple-300 text-purple-700 hover:bg-purple-50"
              title={syncAtasLoading ? "Clique para parar" : "Buscar ATAs de Registro de Preços do PNCP para esta data e extrair fornecedores vencedores (busca todas as páginas — clique novamente para parar)"}
            >
              {syncAtasLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
              {syncAtasLoading
                ? syncAtasProgress
                  ? `Atas ${syncAtasProgress.pagina}/${syncAtasProgress.totalPaginas} · ${syncAtasProgress.fornecedores} forn. · ${syncAtasProgress.salvos} salvos`
                  : "Buscando atas..."
                : "Buscar Atas"}
            </Button>
            {syncAtasError && <span className="text-xs text-red-600">{syncAtasError}</span>}
            <Button
              size="sm"
              variant={showStats ? "default" : "outline"}
              onClick={() => setShowStats((v) => !v)}
              className="gap-1.5 h-9"
              title="Ver diagnóstico de qualidade dos dados"
            >
              📊 Diagnóstico
            </Button>
            <Button
              size="sm"
              variant={enrichLoading ? "destructive" : "outline"}
              onClick={handleEnrich}
              className={`gap-1.5 h-9 ${enrichLoading ? "" : "border-green-300 text-green-700 hover:bg-green-50"}`}
              title={enrichLoading ? "Clique para parar" : "Buscar email de todos os licitantes desta data (loop automático)"}
            >
              {enrichLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
              {enrichLoading
                ? enrichProgress
                  ? `${enrichProgress.processados} proc. · ${enrichProgress.comEmail} emails · ${enrichProgress.remaining} rest. — Parar`
                  : "Iniciando... — Parar"
                : "Buscar Emails"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleSendEmails(true)}
              disabled={sendEmailLoading}
              className="gap-1.5 h-9 border-blue-300 text-blue-700 hover:bg-blue-50"
              title="Enviar 1 email de teste para ver como fica"
            >
              {sendEmailLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Teste (1 email)
            </Button>
            <select
              value={sendLimite}
              onChange={(e) => setSendLimite(e.target.value)}
              disabled={sendEmailLoading}
              className="h-9 rounded-md border border-blue-300 bg-white px-2 text-sm text-blue-700"
              title="Quantidade de emails a enviar neste lote"
            >
              {[50, 100, 150, 200].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <Button
              size="sm"
              variant="default"
              onClick={() => {
                if (!confirm(`Enviar até ${sendLimite} emails${homoTier !== "todos" ? ` para tier ${homoTier}` : ""}?`)) return;
                handleSendEmails(false);
              }}
              disabled={sendEmailLoading}
              className="gap-1.5 h-9 bg-blue-600 hover:bg-blue-700 text-white"
              title={homoTier === "todos"
                ? `Enviar email de parabéns para as ${sendLimite} maiores homologações com email (Resend)`
                : `Enviar email para até ${sendLimite} CNPJs com email do tier ${homoTier} (${TIER_CONFIG[homoTier].description})`}
            >
              {sendEmailLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {sendEmailLoading ? "Enviando..." : `Enviar ${sendLimite} Emails${homoTier !== "todos" ? ` (Tier ${homoTier})` : ""}`}
            </Button>
            <Button
              size="sm"
              variant="default"
              onClick={() => {
                const cnpjsArr = Array.from(selectedCnpjs);
                const contratosArr = Array.from(selectedContratos);
                if (cnpjsArr.length === 0 && contratosArr.length === 0) {
                  alert("Selecione pelo menos um licitante para enviar emails.");
                  return;
                }
                if (!confirm(`Enviar email para ${homoAgrupar ? cnpjsArr.length : contratosArr.length} selecionado(s)?`)) return;
                handleSendEmails(false, contratosArr, cnpjsArr);
              }}
              disabled={sendEmailLoading || (selectedCnpjs.size === 0 && selectedContratos.size === 0)}
              className="gap-1.5 h-9 bg-emerald-600 hover:bg-emerald-700 text-white"
              title="Enviar email apenas para os licitantes selecionados na tabela abaixo"
            >
              {sendEmailLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {sendEmailLoading ? "Enviando..." : `Enviar Selecionados (${homoAgrupar ? selectedCnpjs.size : selectedContratos.size})`}
            </Button>
            {(selectedCnpjs.size > 0 || selectedContratos.size > 0) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={clearSelection}
                disabled={sendEmailLoading}
                className="gap-1.5 h-9 text-slate-500"
                title="Limpar seleção"
              >
                Limpar
              </Button>
            )}
            {homoResult && (
              <span className="text-xs text-slate-500 ml-auto self-center text-right leading-5">
                <span className="font-medium text-slate-700">{homoResult.totalRegistros?.toLocaleString("pt-BR") ?? 0}</span> homologações
                {" · "}
                <span className="font-medium text-slate-700">{homoResult.totalCnpjs?.toLocaleString("pt-BR") ?? 0}</span> CNPJs
                {homoResult.totalCnpjsComEmail != null && (
                  <> · <span className="font-medium text-green-700">{homoResult.totalCnpjsComEmail.toLocaleString("pt-BR")}</span> com email
                  {" "}
                  <span className="text-slate-400">
                    ({homoResult.totalCnpjs > 0 ? Math.round((homoResult.totalCnpjsComEmail / homoResult.totalCnpjs) * 100) : 0}%)
                  </span>
                  </>
                )}
                {homoResult.totalEnviados != null && (
                  <> · <span className="font-medium text-blue-700">{homoResult.totalEnviados.toLocaleString("pt-BR")}</span> enviados</>
                )}
                {homoResult.totalPendentes != null && (
                  <> · <span className="font-medium text-amber-700">{homoResult.totalPendentes.toLocaleString("pt-BR")}</span> pendentes</>
                )}
                <br /><span className="text-slate-400">{homoResult.dataConsulta}</span>
              </span>
            )}
          </div>

          {/* Painel de Enriquecimento */}
          {(enrichResult || enrichError) && (
            <div className={`p-3 rounded-lg border text-sm flex items-center gap-3 ${
              enrichError ? "bg-red-50 border-red-200 text-red-700" : "bg-green-50 border-green-200 text-green-800"
            }`}>
              {enrichError ? (
                <span>⚠️ {enrichError}</span>
              ) : enrichResult ? (
                <>
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-green-600" />
                  <span>
                    <strong>{enrichResult.enriched}</strong> CNPJs consultados —{" "}
                    <strong className="text-green-700">{enrichResult.comEmail}</strong> com email
                    {", "}
                    <span className="text-slate-500">{enrichResult.semEmail}</span> sem email.
                    {enrichResult.pdfExtracted > 0 && (
                      <> · <span className="text-indigo-700 font-medium">{enrichResult.pdfExtracted} PDFs parseados</span></>
                    )}
                    {enrichResult.itemsFetched > 0 && (
                      <> · <span className="text-orange-600 font-medium">{enrichResult.itemsFetched} com itens</span></>
                    )}
                    {enrichResult.remaining > 0 && (
                      <> <span className="text-amber-700 font-medium">{enrichResult.remaining} restantes</span> — clique novamente para continuar.</>
                    )}
                    {enrichResult.remaining === 0 && <> Todos os CNPJs desta data foram consultados.</>}
                  </span>
                </>
              ) : null}
            </div>
          )}

          {/* Painel de Envio de Emails */}
          {(sendEmailResult || sendEmailError) && (
            <div className="space-y-2">
              <div className={`p-3 rounded-lg border text-sm flex items-center gap-3 ${
                sendEmailError ? "bg-red-50 border-red-200 text-red-700" : "bg-blue-50 border-blue-200 text-blue-800"
              }`}>
                {sendEmailError ? (
                  <span>⚠️ {sendEmailError}</span>
                ) : sendEmailResult ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-blue-600" />
                    <span>
                      <strong className="text-blue-700">{sendEmailResult.enviados}</strong> emails enviados
                      {sendEmailResult.falhas > 0 && (
                        <>, <span className="text-red-600 font-medium">{sendEmailResult.falhas} falhas</span></>
                      )}
                      {sendEmailResult.falhas === 0 && sendEmailResult.enviados > 0 && (
                        <span className="text-green-600 font-medium"> · 100% de sucesso!</span>
                      )}
                      <span className="text-slate-500"> · Modo: {sendEmailResult.modo}</span>
                    </span>
                  </>
                ) : null}
              </div>
              {/* Preview do email em modo teste */}
              {sendEmailResult?.modo === "teste" && sendEmailResult?.detalhes?.previewHtml && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 border-b border-slate-200">
                    Preview do email
                  </div>
                  <div
                    className="p-4 bg-white overflow-auto max-h-[400px]"
                    dangerouslySetInnerHTML={{ __html: sendEmailResult.detalhes.previewHtml }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Painel de Diagnóstico */}
          {showStats && (
            <div className="border border-blue-200 bg-blue-50 rounded-xl p-4 space-y-4">
              {loadingStats ? (
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" /> Calculando...
                </div>
              ) : statsData ? (
                <div className="space-y-4">
                  <p className="text-sm font-semibold text-blue-800">
                    Diagnostico da qualidade dos dados - {statsData.data || "ontem"}
                  </p>

                  {/* Cards */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <div className="bg-white rounded-lg p-3 border border-slate-200">
                      <p className="text-xs text-slate-500 font-medium">Total</p>
                      <p className="text-lg font-bold text-slate-700">{statsData.total?.toLocaleString("pt-BR")}</p>
                      <p className="text-[10px] text-slate-400">homologacoes</p>
                    </div>
                    <div className="bg-white rounded-lg p-3 border border-purple-200">
                      <p className="text-xs text-purple-500 font-medium">Enriquecidos</p>
                      <p className="text-lg font-bold text-purple-700">{statsData.enriquecidos?.toLocaleString("pt-BR")} ({statsData.pctEnriquecidos}%)</p>
                      <p className="text-[10px] text-slate-400">consultados ReceitaWS</p>
                    </div>
                    <div className="bg-white rounded-lg p-3 border border-green-200">
                      <p className="text-xs text-green-500 font-medium">Com email</p>
                      <p className="text-lg font-bold text-green-700">{statsData.comEmail?.toLocaleString("pt-BR")} ({statsData.pctComEmail}%)</p>
                      <p className="text-[10px] text-slate-400">prontos para outreach</p>
                    </div>
                    <div className="bg-white rounded-lg p-3 border border-blue-200">
                      <p className="text-xs text-blue-500 font-medium">Sinal real</p>
                      <p className="text-lg font-bold text-blue-700">{statsData.sinalReal?.toLocaleString("pt-BR")} ({statsData.pctSinalReal}%)</p>
                      <p className="text-[10px] text-slate-400">contratos + empenhos</p>
                    </div>
                  </div>

                  {/* Destaque */}
                  <div className="bg-green-100 border border-green-300 rounded-lg px-4 py-3">
                    <p className="text-sm font-bold text-green-800">
                      {statsData.sinalRealComEmail?.toLocaleString("pt-BR")} empresas prontas para outreach
                    </p>
                    <p className="text-xs text-green-700">
                      Contratos + empenhos com email - {statsData.pctSinalRealComEmail}% do sinal real | Valor total: {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(statsData.valorTotal || 0)}
                    </p>
                  </div>

                  {/* Breakdown por tipo */}
                  <div>
                    <p className="text-xs font-semibold text-slate-600 mb-2">Breakdown por tipo</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                      {(statsData.porTipo || []).map((t: any) => (
                        <div key={t.id} className={`flex items-center justify-between text-xs px-3 py-1.5 rounded border ${t.eSinalReal ? "bg-green-50 border-green-200" : "bg-white border-slate-200"}`}>
                          <span className={`font-medium ${t.eSinalReal ? "text-green-800" : "text-slate-600"}`}>
                            {t.eSinalReal ? "[SINAL] " : ""}{t.nome} (ID {t.id})
                          </span>
                          <span className={`font-mono ${t.eSinalReal ? "text-green-700" : "text-slate-500"}`}>{t.total?.toLocaleString("pt-BR")}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* Tabela */}
          {loadingHomo ? (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-12 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" /> Buscando homologações no PNCP...
            </div>
          ) : homoResult?.error ? (
            <div className="p-4 bg-red-50 border border-red-200 rounded text-sm text-red-700">
              ⚠️ {homoResult.error}
            </div>
          ) : (homoResult?.data ?? []).length === 0 ? (
            <div className="text-center py-12 text-slate-500">
              <Trophy className="w-10 h-10 mx-auto mb-3 text-slate-300" />
              <p className="font-medium">Nenhum contrato publicado nesta data</p>
              <p className="text-sm mt-1">
                {homoUf ? "Tente remover o filtro de UF ou " : "Tente "}
                selecionar uma data anterior — o PNCP pode demorar para publicar contratos do dia atual.
              </p>
            </div>
          ) : (
            <>
            {/* Todos os licitantes — com destaque nos que tem email */}
            {(() => {
              let dados = (homoResult?.data ?? []);

              // ── Agrupamento por fornecedor ──
              let grupos: any[] = [];
              if (homoAgrupar) {
                const map = new Map<string, any>();
                for (const h of dados) {
                  const cnpj = h.fornecedor?.cnpj ?? "sem-cnpj";
                  if (!map.has(cnpj)) {
                    map.set(cnpj, { fornecedor: h.fornecedor, contratos: [], orgaos: new Set<string>() });
                  }
                  const g = map.get(cnpj);
                  g.contratos.push(h);
                  if (h.orgao?.nome) g.orgaos.add(h.orgao.nome);
                }
                grupos = Array.from(map.values()).map((g) => {
                  const datas = g.contratos.map((c: any) => c.dataPublicacao).filter(Boolean).sort((a: string, b: string) => new Date(b).getTime() - new Date(a).getTime());
                  const ufs = new Set<string>();
                  g.contratos.forEach((c: any) => { if (c.orgao?.uf) ufs.add(c.orgao.uf); });
                  return {
                    ...g,
                    totalContratos: g.contratos.length,
                    valorTotal: g.contratos.reduce((s: number, c: any) => s + (c.valorGlobal ?? 0), 0),
                    ultimoContrato: datas[0] ?? null,
                    ufsAtuacao: Array.from(ufs),
                    orgaos: Array.from(g.orgaos),
                  };
                });
              }

              // ── Sub-abas por tier: contagem + filtro + limite 100 CNPJs ──
              // Sempre calcula grupos (por CNPJ) para contagem/filtro, mesmo quando homoAgrupar=false
              const gruposAll: any[] = (() => {
                const map = new Map<string, any>();
                for (const h of dados) {
                  const cnpj = h.fornecedor?.cnpj ?? "sem-cnpj";
                  if (!map.has(cnpj)) map.set(cnpj, { fornecedor: h.fornecedor, contratos: [], orgaos: new Set<string>() });
                  const g = map.get(cnpj);
                  g.contratos.push(h);
                  if (h.orgao?.nome) g.orgaos.add(h.orgao.nome);
                }
                return Array.from(map.values()).map((g) => {
                  const datas = g.contratos.map((c: any) => c.dataPublicacao).filter(Boolean).sort((a: string, b: string) => new Date(b).getTime() - new Date(a).getTime());
                  const ufs = new Set<string>();
                  g.contratos.forEach((c: any) => { if (c.orgao?.uf) ufs.add(c.orgao.uf); });
                  return {
                    ...g,
                    totalContratos: g.contratos.length,
                    valorTotal: g.contratos.reduce((s: number, c: any) => s + (c.valorGlobal ?? 0), 0),
                    ultimoContrato: datas[0] ?? null,
                    ufsAtuacao: Array.from(ufs),
                    orgaos: Array.from(g.orgaos),
                  };
                });
              })();

              const tierCounts: Record<Tier, number> = { A: 0, B: 0, C: 0, D: 0 };
              // Se temos resultado do endpoint by-tier (score sobre histórico completo),
              // usa as contagens dele. Senão, calcula sobre a página atual (fallback).
              if (tierResult?.counts) {
                tierCounts.A = tierResult.counts.A ?? 0;
                tierCounts.B = tierResult.counts.B ?? 0;
                tierCounts.C = tierResult.counts.C ?? 0;
                tierCounts.D = tierResult.counts.D ?? 0;
              } else {
                for (const g of gruposAll) {
                  const t = calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao ?? [] }).tier;
                  tierCounts[t]++;
                }
              }

              // Mapa de scores do histórico completo (do endpoint by-tier)
              // para exibir o score correto na tabela, não só o da página atual
              const scoreHistoryMap = new Map<string, { score: number; tier: Tier; totalContratos: number; valorTotal: number; breakdown?: any }>();
              if (tierResult?.tiers) {
                for (const t of ["A", "B", "C", "D"] as Tier[]) {
                  for (const c of (tierResult.tiers[t] as any[] ?? [])) {
                    scoreHistoryMap.set(c.cnpj, { score: c.score, tier: t, totalContratos: c.totalContratos, valorTotal: c.valorTotal, breakdown: c.breakdown });
                  }
                }
              }

              // Filtra dados/grupos pelo tier selecionado, limitando a 100 CNPJs (top score)
              let tierVazio = false;
              if (homoTier !== "todos") {
                // Se temos resultado do endpoint by-tier, usa os CNPJs do tier selecionado
                // (score calculado sobre histórico completo)
                if (tierResult?.tiers?.[homoTier]) {
                  const cnpjSet = new Set((tierResult.tiers[homoTier] as any[]).map((c: any) => c.cnpj).filter(Boolean));
                  dados = dados.filter((h: any) => h.fornecedor?.cnpj && cnpjSet.has(h.fornecedor.cnpj));
                  if (homoAgrupar) grupos = grupos.filter((g: any) => g.fornecedor?.cnpj && cnpjSet.has(g.fornecedor.cnpj));
                  tierVazio = cnpjSet.size === 0;
                } else if (tierResult?.cnpjs) {
                  // Compatibilidade com resposta de tier único
                  const cnpjSet = new Set((tierResult.cnpjs as any[]).map((c: any) => c.cnpj).filter(Boolean));
                  dados = dados.filter((h: any) => h.fornecedor?.cnpj && cnpjSet.has(h.fornecedor.cnpj));
                  if (homoAgrupar) grupos = grupos.filter((g: any) => g.fornecedor?.cnpj && cnpjSet.has(g.fornecedor.cnpj));
                  tierVazio = cnpjSet.size === 0;
                } else {
                  // Fallback: calcula sobre a página atual (comportamento antigo)
                  const cnpjsDoTier = gruposAll
                    .filter((g) => calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao ?? [] }).tier === homoTier)
                    .sort((a, b) =>
                      calculateScore({ totalContratos: b.totalContratos, valorTotal: b.valorTotal, ultimoContrato: b.ultimoContrato, ufsAtuacao: b.ufsAtuacao ?? [] }).score -
                      calculateScore({ totalContratos: a.totalContratos, valorTotal: a.valorTotal, ultimoContrato: a.ultimoContrato, ufsAtuacao: a.ufsAtuacao ?? [] }).score
                    )
                    .slice(0, 200)
                    .map((g) => g.fornecedor?.cnpj)
                    .filter(Boolean);
                  const cnpjSet = new Set(cnpjsDoTier);
                  dados = dados.filter((h: any) => h.fornecedor?.cnpj && cnpjSet.has(h.fornecedor.cnpj));
                  if (homoAgrupar) grupos = grupos.filter((g: any) => g.fornecedor?.cnpj && cnpjSet.has(g.fornecedor.cnpj));
                  tierVazio = cnpjSet.size === 0;
                }
              }

              const toggleExpanded = (cnpj: string) => {
                setHomoExpanded((prev) => {
                  const next = new Set(prev);
                  if (next.has(cnpj)) next.delete(cnpj);
                  else next.add(cnpj);
                  return next;
                });
              };

              const renderTabela = (titulo: string, linhas: any[]) => (
                <div className="mb-8">
                  <div className="flex items-center justify-between mb-3 px-1 flex-wrap gap-2">
                    <h3 className="text-lg font-semibold text-slate-700">
                      {titulo} ({homoAgrupar ? grupos.length : dados.length})
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs text-slate-500 mr-1">Selecionar tier:</span>
                      {(["A", "B", "C", "D"] as Tier[]).map((t) => {
                        const cfg = TIER_CONFIG[t];
                        return (
                          <button
                            key={t}
                            onClick={() => selectByTier(t, grupos, dados, homoAgrupar)}
                            className={`px-2 py-1 rounded-full text-xs font-bold ${cfg.bg} ${cfg.color} hover:opacity-80 transition`}
                            title={`Selecionar todos os tier ${t} (${cfg.description})`}
                          >
                            {cfg.emoji} {t}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="border rounded-lg overflow-auto">
                    <table className="w-full text-sm min-w-[900px]">
                      <thead className="bg-slate-50 border-b sticky top-0 z-10">
                        <tr>
                          {homoAgrupar ? (
                            <>
                              <th className="px-2 py-2 w-10 text-center">
                                <input
                                  type="checkbox"
                                  checked={grupos.length > 0 && grupos.every((g) => g.fornecedor?.cnpj && selectedCnpjs.has(g.fornecedor.cnpj))}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      const all = grupos.map((g) => g.fornecedor?.cnpj).filter(Boolean) as string[];
                                      setSelectedCnpjs(new Set(all));
                                    } else {
                                      setSelectedCnpjs(new Set());
                                    }
                                  }}
                                  className="w-4 h-4 cursor-pointer accent-emerald-600"
                                  title="Selecionar todos"
                                />
                              </th>
                              <th className="px-3 py-2 text-xs font-semibold text-slate-600 text-left">Licitante</th>
                              <th className="px-3 py-2 text-xs font-semibold text-slate-600 text-left hidden md:table-cell">Contato</th>
                              <th className="px-3 py-2 text-xs font-semibold text-slate-600 text-center cursor-pointer select-none" onClick={() => setHomoSort({ col: "fornecedor", dir: homoSort.col === "fornecedor" && homoSort.dir === "asc" ? "desc" : "asc" })}>Contratos {homoSort.col === "fornecedor" ? (homoSort.dir === "asc" ? "↑" : "↓") : "↕"}</th>
                              <th className="px-3 py-2 text-xs font-semibold text-slate-600 text-right cursor-pointer select-none" onClick={() => setHomoSort({ col: "valor", dir: homoSort.col === "valor" && homoSort.dir === "asc" ? "desc" : "asc" })}>Valor Total {homoSort.col === "valor" ? (homoSort.dir === "asc" ? "↑" : "↓") : "↕"}</th>
                              <th className="px-3 py-2 text-xs font-semibold text-slate-600 text-center cursor-pointer select-none" onClick={() => setHomoSort({ col: "score", dir: homoSort.col === "score" && homoSort.dir === "asc" ? "desc" : "asc" })}>Score {homoSort.col === "score" ? (homoSort.dir === "asc" ? "↑" : "↓") : "↕"}</th>
                              <th className="px-3 py-2 text-xs font-semibold text-slate-600 text-left hidden lg:table-cell">Órgãos</th>
                              <th className="px-3 py-2 text-xs font-semibold text-slate-600 text-left hidden lg:table-cell">Objeto principal</th>
                              <th className="px-3 py-2 w-20" />
                            </>
                          ) : (
                            <>
                              <th className="px-2 py-2 w-10 text-center">
                                <input
                                  type="checkbox"
                                  checked={dados.length > 0 && dados.every((h: any) => h.numeroControlePNCP && selectedContratos.has(h.numeroControlePNCP))}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      const all = dados.map((h: any) => h.numeroControlePNCP).filter(Boolean) as string[];
                                      setSelectedContratos(new Set(all));
                                    } else {
                                      setSelectedContratos(new Set());
                                    }
                                  }}
                                  className="w-4 h-4 cursor-pointer accent-emerald-600"
                                  title="Selecionar todos"
                                />
                              </th>
                              {([
                                { key: "fornecedor", label: "Licitante",    cls: "" },
                                { key: "email", label: "Contato", cls: "hidden md:table-cell" },
                                { key: "orgao",      label: "Órgão / Local",cls: "hidden md:table-cell" },
                                { key: "objeto",     label: "Objeto",       cls: "hidden lg:table-cell" },
                                { key: "valor",      label: "Valor",        cls: "text-right" },
                                { key: "data",       label: "Publicação",   cls: "hidden lg:table-cell" },
                                { key: "score",      label: "Score",        cls: "text-center" },
                              ] as const).map(({ key, label, cls }) => (
                                <th
                                  key={key}
                                  onClick={() => setHomoSort((s) => ({ col: key, dir: s.col === key && s.dir === "asc" ? "desc" : "asc" }))}
                                  className={`px-3 py-2 text-xs font-semibold text-slate-600 cursor-pointer select-none whitespace-nowrap hover:bg-slate-100 ${cls} ${key === "valor" ? "text-right" : "text-left"}`}
                                >
                                  {label}
                                  {homoSort.col === key ? (homoSort.dir === "asc" ? " ↑" : " ↓") : " ↕"}
                                </th>
                              ))}
                              <th className="px-3 py-2 w-20" />
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {homoAgrupar
                          ? grupos.sort((a: any, b: any) => {
                              const em = Number(!!b.fornecedor?.email) - Number(!!a.fornecedor?.email);
                              if (em !== 0) return em;
                              const dir = homoSort.dir === "asc" ? 1 : -1;
                              if (homoSort.col === "valor") return dir * ((a.valorTotal ?? 0) - (b.valorTotal ?? 0));
                              if (homoSort.col === "score") {
                                const sa = calculateScore({ totalContratos: a.totalContratos, valorTotal: a.valorTotal, ultimoContrato: a.ultimoContrato, ufsAtuacao: a.ufsAtuacao ?? [] }).score;
                                const sb = calculateScore({ totalContratos: b.totalContratos, valorTotal: b.valorTotal, ultimoContrato: b.ultimoContrato, ufsAtuacao: b.ufsAtuacao ?? [] }).score;
                                return dir * (sa - sb);
                              }
                              return dir * ((a.fornecedor?.nome || "").localeCompare(b.fornecedor?.nome || "", "pt-BR"));
                            }).map((g: any) => {
                              const cnpj = g.fornecedor?.cnpj ?? "sem-cnpj";
                              const expandido = homoExpanded.has(cnpj);
                              const isSelected = cnpj !== "sem-cnpj" && selectedCnpjs.has(cnpj);
                              const histScore = scoreHistoryMap.get(cnpj);
                              const scoreInfo = histScore
                                ? { score: histScore.score, tier: histScore.tier, breakdown: histScore.breakdown ?? { volume: 0, valor: 0, recencia: 0, frequencia: 0, diversidade: 0, bonusVolume: 0 } }
                                : calculateScore({ totalContratos: g.totalContratos, valorTotal: g.valorTotal, ultimoContrato: g.ultimoContrato, ufsAtuacao: g.ufsAtuacao ?? [] });
                              const tierCfg = TIER_CONFIG[scoreInfo.tier];
                              return (
                                <Fragment key={cnpj}>
                                  <tr className={`hover:bg-slate-50 ${g.fornecedor?.email ? "bg-green-50/60" : ""} ${isSelected ? "bg-emerald-50" : ""}`}>
                                    <td className="px-2 py-2.5 text-center">
                                      <input
                                        type="checkbox"
                                        checked={isSelected}
                                        onChange={() => toggleSelection(cnpj, true)}
                                        disabled={!g.fornecedor?.email}
                                        className="w-4 h-4 cursor-pointer accent-emerald-600 disabled:opacity-30"
                                        title={g.fornecedor?.email ? "Selecionar para envio" : "Sem email — não pode enviar"}
                                      />
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <p className="font-medium text-slate-800 truncate max-w-[190px]">{g.fornecedor?.nomeFantasia || g.fornecedor?.nome || "—"}</p>
                                      <p className="text-[10px] text-slate-400 font-mono">{g.fornecedor?.cnpj ? fmtCnpj(g.fornecedor.cnpj) : "—"}{g.fornecedor?.porte ? ` · ${g.fornecedor.porte}` : ""}</p>
                                    </td>
                                    <td className="px-3 py-2.5 hidden md:table-cell">
                                      {g.fornecedor?.email ? (
                                        <a href={`mailto:${g.fornecedor.email}`} className="flex items-center gap-1 text-xs text-blue-600 hover:underline truncate max-w-[170px]"><Mail className="w-3 h-3 shrink-0" />{g.fornecedor.email}</a>
                                      ) : <span className="text-xs text-slate-400 italic">sem email</span>}
                                    </td>
                                    <td className="px-3 py-2.5 text-center"><span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">{g.totalContratos}</span></td>
                                    <td className="px-3 py-2.5 text-right"><span className="text-sm font-semibold text-green-700">{fmtCurrency(g.valorTotal)}</span></td>
                                    <td className="px-3 py-2.5 text-center">
                                      <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full ${tierCfg.bg} ${tierCfg.color} text-xs font-bold`} title={`${tierCfg.description} — Vol:${scoreInfo.breakdown.volume} Val:${scoreInfo.breakdown.valor} Rec:${scoreInfo.breakdown.recencia} Freq:${scoreInfo.breakdown.frequencia} Div:${scoreInfo.breakdown.diversidade} Bonus:${(scoreInfo.breakdown as any).bonusVolume ?? 0}`}>
                                        <span>{tierCfg.emoji}</span>
                                        <span>{scoreInfo.score}</span>
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 hidden lg:table-cell">
                                      <p className="text-xs text-slate-600 truncate max-w-[180px]">{g.orgaos.slice(0, 2).join(", ")}</p>
                                      {g.orgaos.length > 2 && <p className="text-[10px] text-slate-400">+{g.orgaos.length - 2} órgãos</p>}
                                    </td>
                                    <td className="px-3 py-2.5 hidden lg:table-cell">
                                      <p className="text-xs text-slate-500 truncate max-w-[180px]">{g.contratos[0]?.objeto ? g.contratos[0].objeto.slice(0, 50) + "..." : "—"}</p>
                                      <p className="text-[10px] text-slate-400">{g.contratos[0]?.tipoContrato ?? ""}</p>
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <button onClick={() => toggleExpanded(cnpj)} className="text-xs text-blue-600 hover:underline flex items-center gap-1">
                                        {expandido ? "Ocultar" : "Ver"} <ChevronDown className={`w-3 h-3 transition-transform ${expandido ? "rotate-180" : ""}`} />
                                      </button>
                                    </td>
                                  </tr>
                                  {expandido && (
                                    <tr className="bg-slate-50">
                                      <td colSpan={9} className="px-4 py-3">
                                        <p className="text-xs font-semibold text-slate-500 mb-2">{g.totalContratos} contrato(s):</p>
                                        <div className="space-y-2">
                                          {g.contratos.map((c: any, ci: number) => (
                                            <div key={ci} className="flex items-center justify-between text-xs bg-white border rounded p-2">
                                              <div className="flex-1 min-w-0">
                                                <p className="text-slate-700 truncate">{c.orgao?.nome ?? "—"} · {c.objeto ?? "—"}</p>
                                                <p className="text-[10px] text-slate-400">{c.tipoContrato} · {fmtDate(c.dataPublicacao)}</p>
                                              </div>
                                              <div className="text-right shrink-0 ml-3">
                                                <p className="font-mono font-medium text-green-700">{fmtCurrency(c.valorGlobal)}</p>
                                                <div className="flex gap-1 mt-0.5 justify-end">
                                                  {c.numeroControlePncpCompra && <button onClick={() => abrirDetalhe(c.numeroControlePncpCompra)} className="text-purple-500 hover:text-purple-700"><FileText className="w-3 h-3" /></button>}
                                                  {c.numeroControlePNCP && (() => { const m = (c.numeroControlePNCP ?? "").match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/); return m ? <a href={`/homologacao/${m[1]}/${m[3]}/${parseInt(m[2],10)}`} target="_blank" rel="noopener noreferrer" className="text-indigo-500 hover:text-indigo-700"><Link2 className="w-3 h-3" /></a> : null; })()}
                                                  {c.numeroControlePNCP && <a href={`https://pncp.gov.br/app/contratos/${(() => { const m = (c.numeroControlePNCP ?? "").match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/); return m ? `${m[1]}/${m[3]}/${parseInt(m[2],10)}` : ""; })()}`} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-600"><ExternalLink className="w-3 h-3" /></a>}
                                                </div>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })
                          : dados.sort((a: any, b: any) => {
                              const em = Number(!!b.fornecedor?.email) - Number(!!a.fornecedor?.email);
                              if (em !== 0) return em;
                              const dir = homoSort.dir === "asc" ? 1 : -1;
                              if (homoSort.col === "fornecedor") return dir * ((a.fornecedor?.nomeFantasia || a.fornecedor?.nome || "").localeCompare(b.fornecedor?.nomeFantasia || b.fornecedor?.nome || "", "pt-BR"));
                              if (homoSort.col === "email") return dir * ((a.fornecedor?.email || "").localeCompare(b.fornecedor?.email || "", "pt-BR"));
                              if (homoSort.col === "orgao")      return dir * ((a.orgao?.nome || "").localeCompare(b.orgao?.nome || "", "pt-BR"));
                              if (homoSort.col === "objeto")     return dir * ((a.objeto || "").localeCompare(b.objeto || "", "pt-BR"));
                              if (homoSort.col === "valor")      return dir * ((a.valorGlobal ?? 0) - (b.valorGlobal ?? 0));
                              if (homoSort.col === "data")       return dir * ((a.dataPublicacao ?? "").localeCompare(b.dataPublicacao ?? ""));
                              if (homoSort.col === "score") {
                                const contratosA = dados.filter((d: any) => d.fornecedor?.cnpj === a.fornecedor?.cnpj).length;
                                const valorA = dados.filter((d: any) => d.fornecedor?.cnpj === a.fornecedor?.cnpj).reduce((s: number, d: any) => s + (d.valorGlobal ?? 0), 0);
                                const contratosB = dados.filter((d: any) => d.fornecedor?.cnpj === b.fornecedor?.cnpj).length;
                                const valorB = dados.filter((d: any) => d.fornecedor?.cnpj === b.fornecedor?.cnpj).reduce((s: number, d: any) => s + (d.valorGlobal ?? 0), 0);
                                const sa = calculateScore({ totalContratos: contratosA, valorTotal: valorA, ufsAtuacao: [] as string[] }).score;
                                const sb = calculateScore({ totalContratos: contratosB, valorTotal: valorB, ufsAtuacao: [] as string[] }).score;
                                return dir * (sa - sb);
                              }
                              return 0;
                            }).map((h: any, i: number) => {
                              const cnpj = h.fornecedor?.cnpj;
                              const histScore = cnpj ? scoreHistoryMap.get(cnpj) : null;
                              const scoreInfo = histScore
                                ? { score: histScore.score, tier: histScore.tier, breakdown: histScore.breakdown ?? { volume: 0, valor: 0, recencia: 0, frequencia: 0, diversidade: 0, bonusVolume: 0 } }
                                : calculateScore({ totalContratos: dados.filter((d: any) => d.fornecedor?.cnpj === cnpj).length, valorTotal: dados.filter((d: any) => d.fornecedor?.cnpj === cnpj).reduce((s: number, d: any) => s + (d.valorGlobal ?? 0), 0), ufsAtuacao: [] as string[] });
                              const tierCfg = TIER_CONFIG[scoreInfo.tier];
                              const contratoKey = h.numeroControlePNCP ?? `idx-${i}`;
                              const isSelected = selectedContratos.has(contratoKey);
                              return (
                              <tr key={contratoKey} className={`hover:bg-slate-50 ${h.fornecedor?.email ? "bg-green-50/60" : ""} ${isSelected ? "bg-emerald-50" : ""}`}>
                                <td className="px-2 py-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => toggleSelection(contratoKey, false)}
                                    disabled={!h.fornecedor?.email}
                                    className="w-4 h-4 cursor-pointer accent-emerald-600 disabled:opacity-30"
                                    title={h.fornecedor?.email ? "Selecionar para envio" : "Sem email — não pode enviar"}
                                  />
                                </td>
                                <td className="px-3 py-2.5">
                                  <p className="font-medium text-slate-800 truncate max-w-[190px]">{h.fornecedor?.nomeFantasia || h.fornecedor?.nome || "—"}</p>
                                  {h.fornecedor?.nomeFantasia && h.fornecedor?.nome && <p className="text-[10px] text-slate-500 truncate max-w-[190px]">{h.fornecedor.nome}</p>}
                                  <p className="text-[10px] text-slate-400 font-mono">{h.fornecedor?.cnpj ? fmtCnpj(h.fornecedor.cnpj) : "—"}{h.fornecedor?.porte ? ` · ${h.fornecedor.porte}` : ""}</p>
                                </td>
                                <td className="px-3 py-2.5 hidden md:table-cell">
                                  {h.fornecedor?.email ? (
                                    <a href={`mailto:${h.fornecedor.email}`} className="flex items-center gap-1 text-xs text-blue-600 hover:underline truncate max-w-[170px]"><Mail className="w-3 h-3 shrink-0" />{h.fornecedor.email}</a>
                                  ) : <span className="text-xs text-slate-400 italic">sem email</span>}
                                  {h.fornecedor?.telefone && <a href={`tel:${h.fornecedor.telefone}`} className="flex items-center gap-1 text-xs text-slate-500 mt-0.5"><Phone className="w-3 h-3 shrink-0" />{h.fornecedor.telefone}</a>}
                                </td>
                                <td className="px-3 py-2.5 hidden md:table-cell">
                                  <p className="text-xs text-slate-700 truncate max-w-[160px]">{h.orgao?.nome ?? "—"}</p>
                                  <p className="text-[10px] text-slate-400">{[h.orgao?.municipio, h.orgao?.uf].filter(Boolean).join(" / ")}</p>
                                </td>
                                <td className="px-3 py-2.5 hidden lg:table-cell">
                                  <p className="text-xs text-slate-600 truncate max-w-[220px]" title={h.objeto ?? ""}>{h.objeto ?? "—"}</p>
                                  <div className="flex flex-wrap gap-1 mt-0.5">
                                    {h.tipoContrato && <span className="text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded">{h.tipoContrato}</span>}
                                    {h.pdfTipoDocumento && <span className="text-[10px] bg-indigo-50 text-indigo-600 px-1.5 py-0.5 rounded" title="Tipo detectado no PDF">{h.pdfTipoDocumento}</span>}
                                    {h.totalItensCompra && h.totalItensCompra > 0 && <span className="text-[10px] bg-orange-50 text-orange-600 px-1.5 py-0.5 rounded" title={`${h.totalItensCompra} itens na compra`}>{h.totalItensCompra} itens</span>}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-right">
                                  <span className="text-sm font-semibold text-green-700">{fmtCurrency(h.valorGlobal)}</span>
                                  {h.dataVigenciaFim && <p className="text-[10px] text-slate-400">até {fmtDate(h.dataVigenciaFim)}</p>}
                                </td>
                                <td className="px-3 py-2.5 hidden lg:table-cell text-xs text-slate-500 whitespace-nowrap">{fmtDate(h.dataPublicacao)}</td>
                                <td className="px-3 py-2.5 text-center">
                                  <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full ${tierCfg.bg} ${tierCfg.color} text-xs font-bold`} title={tierCfg.description}>
                                    <span>{tierCfg.emoji}</span>
                                    <span>{scoreInfo.score}</span>
                                  </span>
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex items-center gap-1 justify-end">
                                    {h.numeroControlePncpCompra && <button title="Ver itens" onClick={() => abrirDetalhe(h.numeroControlePncpCompra)} className="text-purple-500 hover:text-purple-700"><FileText className="w-3.5 h-3.5" /></button>}
                                    {h.numeroControlePNCP && (() => { const m = (h.numeroControlePNCP ?? "").match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/); const internalUrl = m ? `/homologacao/${m[1]}/${m[3]}/${parseInt(m[2],10)}` : null; if (!internalUrl) return null; return (<><a href={internalUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-500 hover:text-indigo-700" title="Ver página de isca"><Link2 className="w-3.5 h-3.5" /></a><button title="Copiar link" onClick={() => { const full = `${window.location.origin}${internalUrl}`; navigator.clipboard.writeText(full).catch(() => {}); }} className="text-slate-400 hover:text-slate-600"><Copy className="w-3 h-3" /></button></>); })()}
                                    {(h.urlContrato || h.numeroControlePNCP) && <a href={h.urlContrato ?? (() => { const m = (h.numeroControlePNCP ?? "").match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/); return m ? `https://pncp.gov.br/app/contratos/${m[1]}/${m[3]}/${parseInt(m[2],10)}` : "#"; })()} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:text-blue-600" title="Ver no portal PNCP"><ExternalLink className="w-3 h-3" /></a>}
                                    {h.fornecedor?.cnpj && <button title="Adicionar como prospecto" onClick={() => addMutation.mutate({ cnpj: h.fornecedor.cnpj, nome: h.fornecedor.nome, nomeFantasia: h.fornecedor.nomeFantasia, email: h.fornecedor.email, telefone: h.fornecedor.telefone, porte: h.fornecedor.porte, cnae: h.fornecedor.cnae, cnaeDescricao: h.fornecedor.cnaeDescricao, ufsAtuacao: h.orgao?.uf ? [h.orgao.uf] : undefined, source: "pncp" })} disabled={addMutation.isPending} className="text-green-500 hover:text-green-700 disabled:opacity-40"><Plus className="w-3.5 h-3.5" /></button>}
                                  </div>
                                </td>
                              </tr>
                              );
                            })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );

              // ── Sub-abas por tier (Todos | A | B | C | D) ──
              // TEMPORÁRIO: apenas tier B habilitado (ICP = PME ativa).
              // Tier A desabilitado: grandes distribuidoras já têm ferramenta
              // enterprise e equipe própria — baixa conversão self-service.
              // Para reativar, restaure o array completo abaixo.
              const TIERS_DESABILITADOS_TEMP = true;
              const subAbas: { id: Tier | "todos"; label: string; count: number; cfg?: typeof TIER_CONFIG[Tier]; disabled?: boolean }[] = TIERS_DESABILITADOS_TEMP
                ? [
                    { id: "A", label: "A", count: tierCounts.A, cfg: TIER_CONFIG.A, disabled: true },
                    { id: "B", label: "B", count: tierCounts.B, cfg: TIER_CONFIG.B },
                    { id: "C", label: "C", count: tierCounts.C, cfg: TIER_CONFIG.C, disabled: true },
                    { id: "D", label: "D", count: tierCounts.D, cfg: TIER_CONFIG.D, disabled: true },
                  ]
                : [
                    { id: "todos", label: "Todos", count: gruposAll.length },
                    { id: "A", label: "A", count: tierCounts.A, cfg: TIER_CONFIG.A },
                    { id: "B", label: "B", count: tierCounts.B, cfg: TIER_CONFIG.B },
                    { id: "C", label: "C", count: tierCounts.C, cfg: TIER_CONFIG.C },
                    { id: "D", label: "D", count: tierCounts.D, cfg: TIER_CONFIG.D },
                  ];

              const tituloTabela = homoTier === "todos"
                ? "🏢 Todos os Licitantes"
                : `${TIER_CONFIG[homoTier].emoji} Tier ${homoTier} — ${TIER_CONFIG[homoTier].description}`;

              return (
                <>
                  <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg p-1 flex-wrap">
                    {subAbas.map((s) => (
                      <button
                        key={s.id}
                        onClick={() => { if (s.disabled) return; setHomoTier(s.id); clearSelection(); }}
                        disabled={s.disabled}
                        className={`text-xs font-semibold px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5 ${
                          s.disabled
                            ? "opacity-40 cursor-not-allowed text-slate-400"
                            : homoTier === s.id
                              ? "bg-white text-blue-700 shadow-sm border border-slate-200"
                              : "text-slate-600 hover:text-slate-900"
                        }`}
                        title={s.disabled ? "Temporariamente desabilitado" : (s.cfg ? `${s.cfg.description} (score ${s.id === "A" ? "75-100" : s.id === "B" ? "50-74" : s.id === "C" ? "25-49" : "0-24"})` : "Todos os licitantes")}
                      >
                        {s.cfg && <span>{s.cfg.emoji}</span>}
                        <span>{s.label}</span>
                        <span className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] ${s.cfg ? `${s.cfg.bg} ${s.cfg.color}` : "bg-slate-200 text-slate-600"}`}>{s.count}</span>
                      </button>
                    ))}
                    {homoTier !== "todos" && (
                      <span className="text-[11px] text-slate-400 ml-auto pr-1">
                        Máx. 500 CNPJs por tier (com email primeiro) · {tierCounts[homoTier]} total · mostrando {homoAgrupar ? grupos.length : new Set(dados.map((d: any) => d.fornecedor?.cnpj).filter(Boolean)).size}
                      </span>
                    )}
                  </div>

                  {tierVazio && homoTier !== "todos" ? (
                    <div className="text-center py-10 text-slate-500 border border-dashed border-slate-200 rounded-lg">
                      <p className="font-medium">Nenhum CNPJ no tier {homoTier} para esta data/filtros</p>
                      <p className="text-sm mt-1">
                        Tier {homoTier} = {TIER_CONFIG[homoTier].description} (score {homoTier === "A" ? "75-100" : homoTier === "B" ? "50-74" : homoTier === "C" ? "25-49" : "0-24"}).
                        Tente outra data ou remover filtros.
                      </p>
                    </div>
                  ) : (
                    renderTabela(tituloTabela, dados)
                  )}
                </>
              );
            })()}

            {/* Paginação — escondida quando um tier específico está selecionado (tudo numa página) */}
            {homoTier === "todos" && (homoResult?.totalPaginas ?? 1) > 1 && (
              <div className="flex items-center justify-center gap-2">
                <Button variant="outline" size="sm" disabled={homoPagina <= 1} onClick={() => setHomoPagina((p) => p - 1)}>Anterior</Button>
                <span className="text-sm text-slate-600">{homoPagina} / {homoResult?.totalPaginas}</span>
                <Button variant="outline" size="sm" disabled={homoPagina >= (homoResult?.totalPaginas ?? 1)} onClick={() => setHomoPagina((p) => p + 1)}>Próxima</Button>
              </div>
            )}

            {/* Dica */}
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
              <p className="font-semibold mb-1">💡 Como usar</p>
              <p className="text-xs">Empresas listadas aqui venceram contratos públicos hoje. Clique em <strong>+</strong> para adicioná-las como prospecto e iniciar o outreach comercial.</p>
            </div>
            </>
          )}
        </div>
      )}

      {/* ── ABA: EMAILS ENVIADOS ───────────────────────────────────────────── */}
      {tab === "emails" && (
        <div className="space-y-4">
          {/* Filtros */}
          <div className="flex flex-wrap gap-2 items-end">
            <div className="flex flex-col gap-1">
              <label className="text-xs text-slate-500 font-medium">Data de publicação</label>
              <input
                type="date"
                value={emailsData}
                onChange={(e) => { setEmailsData(e.target.value); setEmailsPagina(1); setEmailsSearch((v) => v + 1); }}
                className="px-3 py-2 border border-slate-200 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => { setEmailsData(""); setEmailsPagina(1); setEmailsSearch((v) => v + 1); }}
              className="gap-1.5 h-9"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Limpar filtro
            </Button>
            {emailsResult && (
              <span className="text-xs text-slate-500 ml-auto self-center">
                <span className="font-medium text-slate-700">{emailsResult.total?.toLocaleString("pt-BR") ?? 0}</span> emails enviados
              </span>
            )}
          </div>

          {/* Tabela */}
          <Card>
            <CardContent className="p-0">
              {loadingEmails ? (
                <div className="p-8 flex items-center justify-center gap-2 text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Carregando emails enviados...
                </div>
              ) : !emailsResult?.data?.length ? (
                <div className="p-8 text-center text-slate-500 text-sm">
                  Nenhum email enviado encontrado.
                  {emailsData && <span className="block mt-1">Tente remover o filtro de data.</span>}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-4 py-3 font-medium text-slate-600">Enviado em</th>
                        <th className="text-left px-4 py-3 font-medium text-slate-600">Destinatário</th>
                        <th className="text-left px-4 py-3 font-medium text-slate-600">Fornecedor</th>
                        <th className="text-left px-4 py-3 font-medium text-slate-600">Órgão</th>
                        <th className="text-left px-4 py-3 font-medium text-slate-600">Objeto</th>
                        <th className="text-right px-4 py-3 font-medium text-slate-600">Valor</th>
                        <th className="text-center px-4 py-3 font-medium text-slate-600">Data pub.</th>
                        <th className="text-center px-4 py-3 font-medium text-slate-600">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {emailsResult.data.map((e: any) => (
                        <tr key={e.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                            {e.emailProspeccaoEnviadoEm ? new Date(e.emailProspeccaoEnviadoEm).toLocaleString("pt-BR") : "—"}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <div className="flex items-center gap-1.5">
                              <Mail className="w-3.5 h-3.5 text-slate-400" />
                              <span className="truncate max-w-[180px]" title={e.email}>{e.email ?? "—"}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <div className="font-medium">{e.nomeFornecedor ?? "—"}</div>
                            <div className="text-xs text-slate-500">{e.cnpjFornecedor}</div>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <div className="truncate max-w-[180px]" title={e.orgao}>{e.orgao ?? "—"}</div>
                            <div className="text-xs text-slate-500">{e.municipio}{e.uf ? `/${e.uf}` : ""}</div>
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            <div className="truncate max-w-[220px]" title={e.objeto}>{e.objeto ?? "—"}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-slate-700 whitespace-nowrap">
                            {e.valorGlobalFmt}
                          </td>
                          <td className="px-4 py-3 text-center text-slate-500 whitespace-nowrap">{e.dataPublicacao ? new Date(e.dataPublicacao).toLocaleDateString("pt-BR") : "—"}</td>
                          <td className="px-4 py-3 text-center">
                            {e.urlContrato && (
                              <a
                                href={e.urlContrato}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 text-xs"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                PNCP
                              </a>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Paginação */}
          {emailsResult && emailsResult.totalPaginas > 1 && (
            <div className="flex items-center justify-between">
              <Button
                size="sm"
                variant="outline"
                disabled={emailsPagina <= 1}
                onClick={() => { setEmailsPagina((p) => p - 1); setEmailsSearch((v) => v + 1); }}
              >
                Anterior
              </Button>
              <span className="text-sm text-slate-600">
                Página {emailsPagina} de {emailsResult.totalPaginas}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={emailsPagina >= emailsResult.totalPaginas}
                onClick={() => { setEmailsPagina((p) => p + 1); setEmailsSearch((v) => v + 1); }}
              >
                Próxima
              </Button>
            </div>
          )}
        </div>
      )}

      {/* ── ABA: BUSCAR ────────────────────────────────────────────────────── */}
      {tab === "buscar" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Search className="w-4 h-4" />
                Buscar Empresas Licitantes no PNCP
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-slate-500">
                Busque pelo nome da empresa ou CNPJ. O sistema busca nos contratos do PNCP e enriquece com dados da Receita Federal.
              </p>
              <div className="flex gap-2">
                <Input
                  placeholder="Nome da empresa ou CNPJ (ex: 12.345.678/0001-90)"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && setSearchTrigger((v) => v + 1)}
                  className="flex-1"
                />
                <select
                  value={searchUf}
                  onChange={(e) => setSearchUf(e.target.value)}
                  className="text-sm border rounded-md px-2 bg-white"
                >
                  <option value="">Todos UFs</option>
                  {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
                <Button
                  onClick={() => setSearchTrigger((v) => v + 1)}
                  disabled={loadingSearch || searchQ.length < 2}
                  className="gap-1.5"
                >
                  {loadingSearch ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  Buscar
                </Button>
              </div>

              {/* Enriquecimento Receita Federal */}
              {searchData?.receita && (
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1">
                      <p className="font-bold text-slate-800">{searchData.receita.nome}</p>
                      {searchData.receita.nomeFantasia && (
                        <p className="text-sm text-slate-500">{searchData.receita.nomeFantasia}</p>
                      )}
                      <div className="flex flex-wrap gap-2 mt-2">
                        {searchData.receita.uf && (
                          <span className="text-xs bg-white border px-2 py-0.5 rounded">
                            <MapPin className="inline w-3 h-3 mr-0.5" />{searchData.receita.municipio}/{searchData.receita.uf}
                          </span>
                        )}
                        {searchData.receita.porte && (
                          <span className="text-xs bg-white border px-2 py-0.5 rounded">{searchData.receita.porte}</span>
                        )}
                        {searchData.receita.cnaeDescricao && (
                          <span className="text-xs bg-white border px-2 py-0.5 rounded truncate max-w-[200px]">
                            {searchData.receita.cnaeDescricao}
                          </span>
                        )}
                        {searchData.receita.email && (
                          <span className="text-xs bg-white border px-2 py-0.5 rounded text-blue-600">
                            <Mail className="inline w-3 h-3 mr-0.5" />{searchData.receita.email}
                          </span>
                        )}
                        {searchData.receita.telefone && (
                          <span className="text-xs bg-white border px-2 py-0.5 rounded">
                            <Phone className="inline w-3 h-3 mr-0.5" />{searchData.receita.telefone}
                          </span>
                        )}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      disabled={addMutation.isPending}
                      onClick={() => {
                        const result = searchData.resultados?.[0] ?? {
                          cnpj: searchQ.replace(/\D/g, ""),
                          nome: searchData.receita.nome,
                          uf: searchData.receita.uf,
                          totalContratos: 0,
                          valorTotal: 0,
                          ultimoContrato: null,
                        };
                        handleAddFromSearch(result, searchData.receita);
                      }}
                      className="shrink-0 gap-1.5 bg-blue-600 hover:bg-blue-700 text-white"
                    >
                      {addMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                      Adicionar prospecto
                    </Button>
                  </div>
                </div>
              )}

              {/* Resultados da busca */}
              {searchData?.resultados && searchData.resultados.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs text-slate-500 font-medium">
                    {searchData.total} empresa(s) encontrada(s) no PNCP
                  </p>
                  {searchData.resultados.map((r: SearchResult) => (
                    <div
                      key={r.cnpj}
                      className="flex items-center justify-between gap-3 p-3 border rounded-lg hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-sm text-slate-800 truncate">{r.nome}</p>
                        <div className="flex flex-wrap gap-2 mt-1">
                          <span className="text-[10px] text-slate-500">{fmtCnpj(r.cnpj)}</span>
                          {r.uf && <span className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded">{r.uf}</span>}
                          <span className="text-[10px] text-slate-500">{r.totalContratos} contrato(s)</span>
                          <span className="text-[10px] font-medium text-green-700">{fmtCurrency(r.valorTotal)}</span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={addMutation.isPending}
                        onClick={() => handleAddFromSearch(r, searchData.receita)}
                        className="shrink-0 gap-1 text-xs h-7"
                      >
                        <Plus className="w-3 h-3" /> Adicionar
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {searchTrigger > 0 && !loadingSearch && searchData?.resultados?.length === 0 && !searchData?.receita && (
                <p className="text-sm text-slate-500 text-center py-4">
                  Nenhuma empresa encontrada para &ldquo;{searchQ}&rdquo;.
                </p>
              )}
            </CardContent>
          </Card>

          {/* Dica */}
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-700">
            <p className="font-semibold mb-1">💡 Dica de marketing</p>
            <p>
              Empresas com muitos contratos no PNCP já participam ativamente de licitações — são seu cliente ideal.
              Filtre por UF e produto para focar no seu segmento de mercado.
            </p>
          </div>
        </div>
      )}

      {/* ── ABA: IMPORTAÇÃO EM MASSA ──────────────────────────────── */}
      {tab === "importar" && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Download className="w-4 h-4" />
                Importar Fornecedores por UF
              </CardTitle>
              <p className="text-xs text-slate-500">
                Busca todos os fornecedores que já venceram contratos no PNCP na UF selecionada e importa para sua base de prospecção.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">

              {/* Filtros */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">UF *</label>
                  <select
                    value={impUf}
                    onChange={(e) => { setImpUf(e.target.value); setImpPreview(null); setImpResult(null); }}
                    className="w-full px-3 py-2 text-sm border rounded-md bg-white"
                  >
                    <option value="">Selecione...</option>
                    {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Mín. contratos</label>
                  <Input
                    type="number" min="1" value={impMinContratos}
                    onChange={(e) => setImpMinContratos(e.target.value)}
                    className="text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Mín. valor total (R$)</label>
                  <Input
                    type="number" min="0" step="1000" value={impMinValor}
                    onChange={(e) => setImpMinValor(e.target.value)}
                    className="text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 block mb-1">Limite (máx. 2000)</label>
                  <Input
                    type="number" min="10" max="2000" value={impLimite}
                    onChange={(e) => setImpLimite(e.target.value)}
                    className="text-sm"
                  />
                </div>
              </div>

              {/* Botões */}
              <div className="flex gap-2 flex-wrap">
                <Button
                  variant="outline" size="sm"
                  disabled={!impUf || impLoading}
                  onClick={handlePreview}
                  className="gap-1"
                >
                  {impLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                  Pré-visualizar
                </Button>
                <Button
                  size="sm"
                  disabled={!impUf || impLoading || !impPreview}
                  onClick={handleImportar}
                  className="gap-1"
                >
                  {impLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                  Importar {impPreview ? `(${impPreview.total})` : ""}
                </Button>
              </div>

              {/* Erro */}
              {impError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">⚠️ {impError}</div>
              )}

              {/* Resultado da importação */}
              {impResult && (
                <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
                  <p className="font-semibold text-green-800">Importação concluída!</p>
                  <div className="flex gap-6 mt-2 text-sm">
                    <span className="text-green-700"><strong>{impResult.importados}</strong> novos prospectos adicionados</span>
                    {impResult.duplicatas > 0 && <span className="text-slate-500">{impResult.duplicatas} já existiam (ignorados)</span>}
                  </div>
                  <Button size="sm" variant="outline" className="mt-3" onClick={() => setTab("lista")}>
                    Ver lista →
                  </Button>
                </div>
              )}

              {/* Preview */}
              {impPreview && !impResult && (
                <div className="space-y-2">
                  <p className="text-sm font-medium text-slate-700">
                    {impPreview.total} fornecedor(es) encontrado(s) em <strong>{impUf}</strong>
                  </p>
                  <div className="rounded-lg border overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2 text-left">Empresa</th>
                          <th className="px-3 py-2 text-right">Contratos</th>
                          <th className="px-3 py-2 text-right">Volume total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {impPreview.amostra.map((a, i) => (
                          <tr key={i} className="hover:bg-slate-50">
                            <td className="px-3 py-2">
                              <p className="font-medium text-slate-800 truncate max-w-xs">{a.nome}</p>
                              <p className="font-mono text-slate-400">{fmtCnpj(a.cnpj ?? "")}</p>
                            </td>
                            <td className="px-3 py-2 text-right text-slate-600">{a.contratos}</td>
                            <td className="px-3 py-2 text-right font-medium text-green-700">{fmtCurrency(a.valorTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {impPreview.total > 10 && (
                      <div className="px-3 py-2 bg-slate-50 text-xs text-slate-500 border-t">
                        + {impPreview.total - 10} outros (mostrando amostra de 10)
                      </div>
                    )}
                  </div>
                </div>
              )}

            </CardContent>
          </Card>

          <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
            <p className="font-semibold mb-1">💡 Como usar</p>
            <ol className="list-decimal list-inside space-y-1 text-xs">
              <li>Selecione a UF alvo e ajuste os filtros (mín. contratos filtra empresas ativas)</li>
              <li>Clique em <strong>Pré-visualizar</strong> para ver quantos serão importados</li>
              <li>Clique em <strong>Importar</strong> para adicionar todos como prospectos <em>NOVO</em></li>
              <li>Vá para <strong>Meus Prospectos</strong> e filtre por UF para começar o outreach</li>
            </ol>
          </div>
        </div>
      )}
    </div>

    {/* ── MODAL: DETALHE DA HOMOLOGAÇÃO ─────────────────────────────────── */}
    <Dialog open={!!homoDetalheKey} onOpenChange={(o) => { if (!o) { setHomoDetalheKey(null); setHomoDetalhe(null); } }}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Trophy className="w-4 h-4 text-amber-500" />
            Detalhes da Homologação
            {homoDetalhe?.numeroCompra && (
              <span className="text-slate-500 font-normal text-sm ml-1">— {homoDetalhe.modalidade} · {homoDetalhe.numeroCompra}</span>
            )}
          </DialogTitle>
        </DialogHeader>

        {loadingDetalhe ? (
          <div className="flex items-center gap-2 py-12 justify-center text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin" /> Buscando itens e vencedores no PNCP...
          </div>
        ) : homoDetalhe?.error ? (
          <div className="p-4 bg-red-50 border border-red-200 rounded text-sm text-red-700">⚠️ {homoDetalhe.error}</div>
        ) : homoDetalhe && (
          <div className="space-y-5 pt-2">

            {/* Rastreabilidade: contrato/empenho origem */}
            {homoDetalhe.origem && (
              <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs">
                <span className="text-amber-500 mt-0.5">🔗</span>
                <div className="flex-1">
                  <p className="font-semibold text-amber-800 mb-0.5">Originado de</p>
                  <p className="text-amber-700">
                    <span className="font-mono">{homoDetalhe.origem.numeroCompra ?? homoDetalhe.origem.numeroControlePNCP}</span>
                    {homoDetalhe.origem.modalidade && <span className="ml-2 text-amber-600">· {homoDetalhe.origem.modalidade}</span>}
                    {homoDetalhe.origem.processo && <span className="ml-2 text-amber-600">· Proc. {homoDetalhe.origem.processo}</span>}
                  </p>
                </div>
                {homoDetalhe.origem.linkPortal && (
                  <a href={homoDetalhe.origem.linkPortal} target="_blank" rel="noopener noreferrer"
                    className="text-amber-600 hover:text-amber-800 shrink-0" title="Ver contrato/empenho no PNCP">
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}

            {/* Cabeçalho da licitação */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
              <div className="col-span-2 md:col-span-3 p-3 bg-slate-50 rounded-lg">
                <p className="text-xs text-slate-500 mb-1">Objeto</p>
                <p className="text-sm font-medium text-slate-800">{homoDetalhe.objeto}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Órgão</p>
                <p className="text-sm font-medium">{homoDetalhe.orgao?.nome}</p>
                <p className="text-xs text-slate-400">{[homoDetalhe.orgao?.municipio, homoDetalhe.orgao?.uf].filter(Boolean).join(" / ")}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Processo / Modalidade</p>
                <p className="text-sm font-medium font-mono">{homoDetalhe.processo}</p>
                <p className="text-xs text-slate-400">{homoDetalhe.modalidade}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Valor Homologado</p>
                <p className="text-sm font-bold text-green-700">{fmtCurrency(homoDetalhe.valorHomologado)}</p>
                {homoDetalhe.valorEstimado && (
                  <p className="text-xs text-slate-400">Est. {fmtCurrency(homoDetalhe.valorEstimado)}</p>
                )}
              </div>
              <div>
                <p className="text-xs text-slate-500">Data Abertura</p>
                <p className="text-sm">{homoDetalhe.dataAbertura ? fmtDate(homoDetalhe.dataAbertura) : "—"}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Situação</p>
                <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-medium">{homoDetalhe.situacao}</span>
              </div>
              {homoDetalhe.srp && (
                <div>
                  <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-medium">Sistema de Registro de Preços</span>
                </div>
              )}
            </div>

            {/* Itens */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                  Itens ({homoDetalhe.totalItens})
                  {homoDetalhe.fonteItens !== "pdf" && " — Vencedores Homologados"}
                </p>
                {homoDetalhe.fonteItens === "pdf" && (
                  <span className="text-[10px] bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full font-medium">📄 Extraído do PDF</span>
                )}
                {homoDetalhe.fonteItens === "nenhum" && (
                  <span className="text-[10px] bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">Sem itens disponíveis</span>
                )}
              </div>
              <div className="border rounded-lg overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold text-slate-600">#</th>
                      <th className="text-left px-3 py-2 font-semibold text-slate-600">Descrição</th>
                      <th className="text-center px-3 py-2 font-semibold text-slate-600">Qtd / Un</th>
                      <th className="text-left px-3 py-2 font-semibold text-slate-600">Vencedor</th>
                      <th className="text-right px-3 py-2 font-semibold text-slate-600">Vl. Unit.</th>
                      <th className="text-right px-3 py-2 font-semibold text-slate-600">Total</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(homoDetalhe.itens ?? []).map((it: any) => (
                      <tr key={it.numeroItem} className="hover:bg-slate-50">
                        <td className="px-3 py-2 text-slate-400 font-mono">{it.numeroItem}</td>
                        <td className="px-3 py-2">
                          <p className="text-slate-800 max-w-[220px]">{it.descricao}</p>
                          {it.ncm && <p className="text-slate-400 font-mono">NCM {it.ncm}</p>}
                          {it.catalogoCodigo && <p className="text-slate-400 font-mono">Cat. {it.catalogoCodigo}</p>}
                          <span className="text-[10px] bg-slate-100 text-slate-500 px-1 py-0.5 rounded">{it.tipo}</span>
                        </td>
                        <td className="px-3 py-2 text-center text-slate-600">
                          <p className="font-medium">{it.quantidade?.toLocaleString("pt-BR")}</p>
                          <p className="text-slate-400">{it.unidade}</p>
                        </td>
                        <td className="px-3 py-2">
                          {it.vencedor ? (
                            <>
                              <p className="font-medium text-slate-800 max-w-[160px] truncate">{it.vencedor.nome}</p>
                              <p className="text-slate-400 font-mono">{it.vencedor.cnpj ? fmtCnpj(it.vencedor.cnpj) : "—"}</p>
                              {it.vencedor.porte && <p className="text-slate-400">{it.vencedor.porte}</p>}
                              {it.vencedor.percentualDesconto > 0 && (
                                <span className="text-green-600 font-medium">-{it.vencedor.percentualDesconto?.toFixed(2)}%</span>
                              )}
                            </>
                          ) : (
                            <span className="text-slate-400 italic">Sem resultado</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-medium text-slate-700">
                          {it.vencedor ? fmtCurrency(it.vencedor.valorUnitario) : fmtCurrency(it.valorEstimado)}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-green-700">
                          {fmtCurrency(it.vencedor?.valorTotal ?? it.valorTotalEstimado)}
                        </td>
                        <td className="px-2 py-2">
                          {it.vencedor?.cnpj && (
                            <button
                              title="Adicionar vencedor como prospecto"
                              onClick={() => addMutation.mutate({
                                cnpj:     it.vencedor.cnpj,
                                nome:     it.vencedor.nome,
                                ufsAtuacao: homoDetalhe.orgao?.uf ? [homoDetalhe.orgao.uf] : undefined,
                                source:   "pncp",
                              })}
                              disabled={addMutation.isPending}
                              className="text-green-500 hover:text-green-700 disabled:opacity-40"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Arquivos do contrato */}
            {homoDetalhe.arquivos?.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Arquivos</p>
                <div className="flex flex-wrap gap-2">
                  {homoDetalhe.arquivos.map((arq: any, i: number) => (
                    <a
                      key={i}
                      href={arq.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-xs bg-slate-50 border border-slate-200 hover:border-blue-400 hover:text-blue-600 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {arq.titulo}
                      {arq.tipo && <span className="text-slate-400">· {arq.tipo}</span>}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Rodapé */}
            <div className="flex justify-between items-center pt-2 border-t">
              {homoDetalhe.linkPortal && (
                <a
                  href={homoDetalhe.linkPortal}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-xs text-blue-600 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Ver edital completo no PNCP
                </a>
              )}
              <p className="text-xs text-slate-400 font-mono">{homoDetalhe.numeroControlePNCP}</p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>

    {/* ── ABA: INTELIGÊNCIA COMPETITIVA ───────────────────────────────────── */}
    {tab === "inteligencia" && (
      <div className="space-y-6 pb-8">

        {/* Painel de coleta histórica */}
        <div className="border border-slate-200 rounded-xl p-4 bg-slate-50 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <p className="font-semibold text-slate-800 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-500" />
                Coleta Histórica — últimos {backfillData?.janela ?? 365} dias
              </p>
              {backfillData && (
                <p className="text-xs text-slate-500 mt-0.5">
                  {backfillData.diasComDados} de {backfillData.janela} dias preenchidos ·{" "}
                  {backfillData.totalRegistros?.toLocaleString("pt-BR")} contratos no banco
                  {backfillData.pctCompleto < 100 && ` · ${backfillData.diasAusentes} dias ausentes`}
                </p>
              )}
            </div>
            <Button
              onClick={handleBackfill}
              variant={backfillLoading ? "destructive" : "default"}
              size="sm"
              disabled={backfillData?.pctCompleto === 100 && !backfillLoading}
            >
              {backfillLoading ? (
                <><Loader2 className="w-4 h-4 animate-spin mr-1" /> Parar</>
              ) : backfillData?.pctCompleto === 100 ? (
                <><CheckCircle2 className="w-4 h-4 mr-1" /> Histórico completo</>
              ) : (
                <><RefreshCw className="w-4 h-4 mr-1" /> Iniciar coleta histórica</>
              )}
            </Button>
          </div>

          {/* Barra de progresso */}
          {backfillData && (
            <div className="space-y-1">
              <div className="w-full h-2 bg-slate-200 rounded-full">
                <div
                  className="h-2 bg-blue-500 rounded-full transition-all"
                  style={{ width: `${backfillData.pctCompleto}%` }}
                />
              </div>
              <p className="text-[10px] text-slate-400 text-right">{backfillData.pctCompleto}%</p>
            </div>
          )}

          {/* Progresso em tempo real */}
          {backfillProgress && (
            <div className="text-xs text-blue-700 bg-blue-50 border border-blue-100 rounded px-3 py-2">
              Dia {backfillProgress.diaNum}/{backfillProgress.totalDias}: <strong>{backfillProgress.dia}</strong>{" "}
              · página {backfillProgress.pagina} · {backfillProgress.salvos} salvos
            </div>
          )}
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap gap-2 items-end">
          <div>
            <label className="text-xs text-slate-500 block mb-1">Período</label>
            <select value={intelDias} onChange={e => setIntelDias(e.target.value)}
              className="h-9 text-sm border rounded px-2 bg-white">
              <option value="30">Últimos 30 dias</option>
              <option value="90">Últimos 90 dias</option>
              <option value="180">Últimos 180 dias</option>
              <option value="365">Último ano (recomendado)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-slate-500 block mb-1">Mín. contratos</label>
            <select value={intelMinVotos} onChange={e => setIntelMinVotos(e.target.value)}
              className="h-9 text-sm border rounded px-2 bg-white">
              <option value="2">2+</option>
              <option value="3">3+</option>
              <option value="5">5+</option>
              <option value="10">10+</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-slate-500 block mb-1">UF</label>
            <select value={intelUf} onChange={e => setIntelUf(e.target.value)}
              className="h-9 text-sm border rounded px-2 bg-white">
              <option value="">Todos</option>
              {UFS.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>

        {/* Vencedores Recorrentes */}
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800 mb-3">
            <Award className="w-5 h-5 text-amber-500" />
            Empresas que ganham repetidamente do mesmo órgão
          </h2>
          {loadingVenc ? (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-8 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" /> Calculando...
            </div>
          ) : (vencData?.data ?? []).length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-sm">
              Nenhum vencedor recorrente encontrado no período
            </div>
          ) : (
            <div className="border rounded-lg overflow-auto">
              <table className="w-full text-sm min-w-[800px]">
                <thead className="bg-slate-50 border-b">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">#</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Empresa Vencedora</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Órgão Contratante</th>
                    <th className="px-3 py-2 text-center text-xs font-semibold text-slate-600">Contratos</th>
                    <th className="px-3 py-2 text-right text-xs font-semibold text-slate-600">Valor Total</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Contato</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Último</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(vencData.data as any[]).map((v: any, i: number) => (
                    <tr key={i} className={`hover:bg-slate-50 ${v.fornecedor?.email ? "bg-green-50/40" : ""}`}>
                      <td className="px-3 py-2.5 text-xs text-slate-400 font-mono">{i + 1}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-slate-800 truncate max-w-[180px]">
                          {v.fornecedor?.nomeFantasia || v.fornecedor?.nome || "—"}
                        </p>
                        <p className="text-[10px] text-slate-400 font-mono">{v.fornecedor?.cnpj ? fmtCnpj(v.fornecedor.cnpj) : "—"}</p>
                        {v.fornecedor?.cnaeDescricao && (
                          <p className="text-[10px] text-indigo-500 truncate max-w-[180px]">{v.fornecedor.cnaeDescricao}</p>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="text-xs text-slate-700 truncate max-w-[160px]">{v.orgao?.nome ?? "—"}</p>
                        <p className="text-[10px] text-slate-400">{[v.orgao?.municipio, v.orgao?.uf].filter(Boolean).join(" / ")}</p>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">
                          {v.totalContratos}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-green-700 text-sm">
                        {fmtCurrency(v.valorTotal)}
                      </td>
                      <td className="px-3 py-2.5">
                        {v.fornecedor?.email ? (
                          <a href={`mailto:${v.fornecedor.email}`}
                            className="flex items-center gap-1 text-xs text-blue-600 hover:underline truncate max-w-[160px]">
                            <Mail className="w-3 h-3 shrink-0" />{v.fornecedor.email}
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400 italic">sem email</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                        {fmtDate(v.ultimoContrato)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Contratos Vencendo em Breve */}
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-800 mb-3">
            <Clock className="w-5 h-5 text-red-500" />
            Contratos vencendo nos próximos 90 dias
            <span className="text-xs font-normal text-slate-500">(oportunidade: órgão precisará licitar novamente)</span>
          </h2>
          {loadingVencendo ? (
            <div className="flex items-center gap-2 text-sm text-slate-500 py-8 justify-center">
              <Loader2 className="w-4 h-4 animate-spin" /> Buscando...
            </div>
          ) : (vencendoData?.data ?? []).length === 0 ? (
            <div className="text-center py-8 text-slate-400 text-sm">
              Nenhum contrato vencendo no período
            </div>
          ) : (
            <div className="border rounded-lg overflow-auto">
              <table className="w-full text-sm min-w-[800px]">
                <thead className="bg-slate-50 border-b">
                  <tr>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Empresa Atual</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Órgão</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Objeto</th>
                    <th className="px-3 py-2 text-right text-xs font-semibold text-slate-600">Valor</th>
                    <th className="px-3 py-2 text-center text-xs font-semibold text-slate-600">Vence em</th>
                    <th className="px-3 py-2 text-left text-xs font-semibold text-slate-600">Contato</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(vencendoData.data as any[]).map((c: any, i: number) => {
                    const diasRestantes = c.diasRestantes ?? 0;
                    const urgente = diasRestantes <= 30;
                    return (
                      <tr key={i} className={`hover:bg-slate-50 ${urgente ? "bg-red-50/40" : ""}`}>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-slate-800 truncate max-w-[160px]">
                            {c.fornecedor?.nomeFantasia || c.fornecedor?.nome || "—"}
                          </p>
                          <p className="text-[10px] text-slate-400 font-mono">{c.fornecedor?.cnpj ? fmtCnpj(c.fornecedor.cnpj) : "—"}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="text-xs text-slate-700 truncate max-w-[150px]">{c.orgao?.nome ?? "—"}</p>
                          <p className="text-[10px] text-slate-400">{[c.orgao?.municipio, c.orgao?.uf].filter(Boolean).join(" / ")}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="text-xs text-slate-600 truncate max-w-[200px]" title={c.objeto ?? ""}>{c.objeto ?? "—"}</p>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-green-700 text-sm">
                          {fmtCurrency(c.valorGlobal)}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
                            urgente ? "bg-red-100 text-red-700" : "bg-orange-100 text-orange-700"
                          }`}>
                            {urgente && <AlertTriangle className="w-3 h-3" />}
                            {diasRestantes}d
                          </span>
                          <p className="text-[10px] text-slate-400 mt-0.5">{fmtDate(c.dataVigenciaFim)}</p>
                        </td>
                        <td className="px-3 py-2.5">
                          {c.fornecedor?.email ? (
                            <a href={`mailto:${c.fornecedor.email}`}
                              className="flex items-center gap-1 text-xs text-blue-600 hover:underline truncate max-w-[150px]">
                              <Mail className="w-3 h-3 shrink-0" />{c.fornecedor.email}
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400 italic">sem email</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    )}
    </>
  );
}

