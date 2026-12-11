"use client"

import { useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Bell, ExternalLink, RefreshCw, Calendar, MapPin, DollarSign, FileSpreadsheet } from "lucide-react"
import * as XLSX from "xlsx"

interface PncpNotificacao {
  id: string
  pncpId: string
  keyword: string
  orgaoNome: string
  objeto: string
  valorEstimado: number
  uf: string
  cidade?: string | null
  pncpUrl: string
  dataPublicacao: string
  dataEncerramentoProposta?: string | null
  modalidade?: string | null
  createdAt: string
}

export default function PncpPage() {
  const [notificacoes, setNotificacoes] = useState<PncpNotificacao[]>([])
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [message, setMessage] = useState("")
  const [ordenacao, setOrdenacao] = useState<"disputa_desc" | "disputa_asc" | "publicacao_desc" | "publicacao_asc">("publicacao_desc")
  const [tipoDataFiltro, setTipoDataFiltro] = useState<"disputa" | "publicacao">("disputa")
  const [dataInicial, setDataInicial] = useState("")
  const [dataFinal, setDataFinal] = useState("")
  const [ufFiltro, setUfFiltro] = useState("todas")
  const [cidadeFiltro, setCidadeFiltro] = useState("todas")
  const [objetivoBusca, setObjetivoBusca] = useState("")

  const fetchNotificacoes = async () => {
    try {
      const res = await fetch("/api/pncp-notifications")
      const data = await res.json()
      setNotificacoes(data.notifications || [])
    } catch (err) {
      console.error("Erro ao buscar notificações:", err)
    } finally {
      setLoading(false)
    }
  }

  const handleExportExcel = () => {
    if (notificacoesFiltradasOrdenadas.length === 0) return;

    const rows = notificacoesFiltradasOrdenadas.map((n) => ({
      "Órgão": n.orgaoNome,
      "Objeto": n.objeto,
      "UF": n.uf,
      "Cidade": n.cidade || "",
      "Valor Estimado": n.valorEstimado ? `R$ ${n.valorEstimado.toLocaleString("pt-BR")}` : "",
      "Data Publicação": n.dataPublicacao ? new Date(n.dataPublicacao).toLocaleDateString("pt-BR") : "",
      "Data Disputa": n.dataEncerramentoProposta ? new Date(n.dataEncerramentoProposta).toLocaleDateString("pt-BR") : "",
      "Modalidade": n.modalidade || "",
      "Keyword": n.keyword,
      "URL PNCP": n.pncpUrl,
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Licitações");
    const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `licitacoes-pncp-${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleScan = async () => {
    setScanning(true)
    setMessage("Buscando licitações no PNCP...")

    try {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 65000)

      // Monta filtros: usa UF se selecionada, senão busca todas as UFs (sem filtro de keyword)
      const body: Record<string, unknown> = {
        dias: 30,
        usarKeywords: false, // Busca todas as licitações abertas
        maxPages: 5,
      }

      // Se tiver UF selecionada no filtro, usa na busca
      if (ufFiltro && ufFiltro !== "todas") {
        body.uf = ufFiltro
      }

      // Se tiver termo de busca, inclui
      if (objetivoBusca.trim()) {
        body.termo = objetivoBusca.trim()
      }

      const res = await fetch("/api/pncp-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      clearTimeout(timeout)
      
      const data = await res.json()
      
      if (res.ok) {
        setMessage(`✅ ${data.inserted || 0} novas licitações encontradas!`)
        fetchNotificacoes()
        setTimeout(() => setMessage(""), 5000)
      } else {
        setMessage(`❌ ${data.error || "Erro ao buscar licitações"}`)
        setTimeout(() => setMessage(""), 5000)
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        setMessage("⏱️ A busca demorou demais. Tente novamente.")
      } else {
        setMessage("❌ Erro ao conectar com o PNCP")
      }
      setTimeout(() => setMessage(""), 5000)
    } finally {
      setScanning(false)
    }
  }

  useEffect(() => {
    fetchNotificacoes()
  }, [])

  useEffect(() => {
    setCidadeFiltro("todas")
  }, [ufFiltro])

  const formatarData = (value?: string | null) => {
    if (!value) return "—"
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return "—"
    return d.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
  }

  const notificacoesFiltradasOrdenadas = useMemo(() => {
    const termo = objetivoBusca.trim().toLowerCase()

    const filtradas = notificacoes.filter((n) => {
      if (ufFiltro !== "todas" && (n.uf ?? "") !== ufFiltro) return false

      if (cidadeFiltro !== "todas" && (n.cidade ?? "") !== cidadeFiltro) return false

      if (termo && !(n.objeto ?? "").toLowerCase().includes(termo)) return false

      if (dataInicial || dataFinal) {
        const dataBaseRaw = tipoDataFiltro === "disputa" ? n.dataEncerramentoProposta : n.dataPublicacao
        if (!dataBaseRaw) return false

        const dataBase = new Date(dataBaseRaw)
        if (Number.isNaN(dataBase.getTime())) return false

        if (dataInicial) {
          const ini = new Date(`${dataInicial}T00:00:00`)
          if (dataBase < ini) return false
        }
        if (dataFinal) {
          const fim = new Date(`${dataFinal}T23:59:59`)
          if (dataBase > fim) return false
        }
      }

      return true
    })

    const items = [...filtradas]
    items.sort((a, b) => {
      const disputaA = a.dataEncerramentoProposta ? new Date(a.dataEncerramentoProposta).getTime() : 0
      const disputaB = b.dataEncerramentoProposta ? new Date(b.dataEncerramentoProposta).getTime() : 0
      const pubA = new Date(a.dataPublicacao).getTime()
      const pubB = new Date(b.dataPublicacao).getTime()

      if (ordenacao === "disputa_asc") {
        return disputaA - disputaB
      }
      if (ordenacao === "disputa_desc") {
        return disputaB - disputaA
      }
      if (ordenacao === "publicacao_asc") {
        return pubA - pubB
      }
      return pubB - pubA
    })
    return items
  }, [notificacoes, ordenacao, tipoDataFiltro, dataInicial, dataFinal, ufFiltro, cidadeFiltro, objetivoBusca])

  const ufsDisponiveis = useMemo(() => {
    return Array.from(new Set(notificacoes.map((n) => n.uf).filter(Boolean) as string[])).sort()
  }, [notificacoes])

  const cidadesDisponiveis = useMemo(() => {
    const ufs = notificacoes.filter(n => ufFiltro === "todas" || (n.uf ?? "") === ufFiltro)
    return Array.from(new Set(ufs.map((n) => n.cidade).filter(Boolean) as string[])).sort()
  }, [notificacoes, ufFiltro])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">Carregando notificações...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-slate-200 bg-gradient-to-r from-blue-900 via-blue-800 to-blue-900 p-6 text-white shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-[0.2em] text-blue-200">Portal Nacional</p>
            <h1 className="text-3xl font-semibold">Licitações PNCP</h1>
            <p className="text-sm text-blue-200">
              {notificacoesFiltradasOrdenadas.length} de {notificacoes.length} licitação{notificacoes.length !== 1 ? "ões" : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={ordenacao}
              onChange={(e) => setOrdenacao(e.target.value as typeof ordenacao)}
              className="h-9 rounded-md border border-blue-200 bg-white px-3 text-sm text-slate-700"
            >
              <option value="disputa_desc">Data de disputa: mais recente</option>
              <option value="disputa_asc">Data de disputa: mais antiga</option>
              <option value="publicacao_desc">Data de publicação: mais recente</option>
              <option value="publicacao_asc">Data de publicação: mais antiga</option>
            </select>

            <Button
              onClick={handleScan}
              disabled={scanning}
              className="bg-white text-blue-900 hover:bg-blue-50"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${scanning ? "animate-spin" : ""}`} />
              {scanning ? "Buscando..." : "Buscar"}
            </Button>

            <Button
              onClick={handleExportExcel}
              disabled={notificacoesFiltradasOrdenadas.length === 0}
              variant="outline"
              className="bg-transparent border-white/30 text-white hover:bg-white/10"
            >
              <FileSpreadsheet className="w-4 h-4 mr-2" />
              Exportar Excel
            </Button>
          </div>
        </div>
      </div>

      {/* Mensagem de status */}
      {message && (
        <div className="rounded-lg border bg-slate-50 p-4 text-center">
          <p className="text-sm">{message}</p>
        </div>
      )}

      {/* Filtros */}
      <Card>
        <CardContent className="pt-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-slate-500">Tipo de data</label>
              <select
                value={tipoDataFiltro}
                onChange={(e) => setTipoDataFiltro(e.target.value as "disputa" | "publicacao")}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="disputa">Data de disputa</option>
                <option value="publicacao">Data de publicação</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-500">Data inicial</label>
              <input
                type="date"
                value={dataInicial}
                onChange={(e) => setDataInicial(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-500">Data final</label>
              <input
                type="date"
                value={dataFinal}
                onChange={(e) => setDataFinal(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-500">Estado (UF)</label>
              <select
                value={ufFiltro}
                onChange={(e) => setUfFiltro(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="todas">Todas</option>
                {ufsDisponiveis.map((uf) => (
                  <option key={uf} value={uf}>{uf}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-500">Cidade</label>
              <select
                value={cidadeFiltro}
                onChange={(e) => setCidadeFiltro(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="todas">Todas</option>
                {cidadesDisponiveis.map((cid) => (
                  <option key={cid} value={cid}>{cid}</option>
                ))}
              </select>
            </div>

            <div className="space-y-1 lg:col-span-2">
              <label className="text-xs text-slate-500">Busca por objetivo</label>
              <input
                type="text"
                placeholder="Ex.: computador, ambulância, medicamento..."
                value={objetivoBusca}
                onChange={(e) => setObjetivoBusca(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Lista de Notificações */}
      {notificacoesFiltradasOrdenadas.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Bell className="w-12 h-12 text-slate-300 mb-4" />
            <p className="text-slate-500 mb-4">Nenhuma licitação encontrada com os filtros atuais</p>
            <p className="text-sm text-slate-400 mb-6 text-center max-w-md">
              Ajuste os filtros ou clique em "Buscar" para atualizar do PNCP
            </p>
            <Button onClick={handleScan} disabled={scanning}>
              <RefreshCw className={`w-4 h-4 mr-2 ${scanning ? "animate-spin" : ""}`} />
              Buscar Agora
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {notificacoesFiltradasOrdenadas.map((notif) => {
            return (
              <Card key={notif.id} className="hover:shadow-lg transition-shadow border-l-4 border-l-blue-500">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <CardTitle className="text-lg">{notif.orgaoNome}</CardTitle>
                        <Badge variant="outline">
                          <Calendar className="w-3 h-3 mr-1" />
                          Disputa: {formatarData(notif.dataEncerramentoProposta)}
                        </Badge>
                        {notif.modalidade && (
                          <Badge variant="outline" className="bg-slate-50">
                            {notif.modalidade}
                          </Badge>
                        )}
                        {notif.keyword && (
                          <Badge variant="outline" className="bg-blue-50">
                            🔑 {notif.keyword}
                          </Badge>
                        )}
                      </div>
                      
                      <div className="flex items-center gap-4 text-sm text-slate-600">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-4 h-4" />
                          {notif.uf}{notif.cidade ? ` — ${notif.cidade}` : ""}
                        </span>
                        {notif.valorEstimado > 0 && (
                          <span className="flex items-center gap-1">
                            <DollarSign className="w-4 h-4" />
                            R$ {notif.valorEstimado.toLocaleString('pt-BR')}
                          </span>
                        )}
                      </div>
                    </div>
                    
                    <div className="text-right text-xs text-slate-500">
                      {new Date(notif.createdAt).toLocaleDateString("pt-BR")}
                    </div>
                  </div>
                </CardHeader>
                
                <CardContent className="space-y-3">
                  <div className="bg-slate-50 rounded-lg p-3">
                    <p className="text-sm text-slate-700 line-clamp-3">
                      {notif.objeto}
                    </p>
                  </div>
                  
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm text-slate-600 space-y-1">
                      <div><strong>Data de disputa:</strong> {formatarData(notif.dataEncerramentoProposta)}</div>
                      <div><strong>Data de publicação:</strong> {formatarData(notif.dataPublicacao)}</div>
                    </div>
                    
                    <a
                      href={notif.pncpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex"
                    >
                      <Button size="sm" variant="outline">
                        <ExternalLink className="w-4 h-4 mr-2" />
                        Ver no PNCP
                      </Button>
                    </a>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
