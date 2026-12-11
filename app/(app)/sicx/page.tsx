"use client"

import { useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Zap, ExternalLink, RefreshCw, Calendar, MapPin, DollarSign, FileSpreadsheet, Tag } from "lucide-react"
import * as XLSX from "xlsx"

interface SicxOportunidade {
  id: string
  externalId: string
  titulo: string
  atividade?: string | null
  categoria?: string | null
  orgaoNome: string
  cidade?: string | null
  uf?: string | null
  objeto?: string | null
  valorUnitMax?: number | null
  valorTotalMax?: number | null
  dataLimite?: string | null
  url?: string | null
  status: string
  tags: string[]
  createdAt: string
}

export default function SicxPage() {
  const [oportunidades, setOportunidades] = useState<SicxOportunidade[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [statusFiltro, setStatusFiltro] = useState("ABERTA")
  const [ufFiltro, setUfFiltro] = useState("todas")
  const [cidadeFiltro, setCidadeFiltro] = useState("todas")
  const [atividadeFiltro, setAtividadeFiltro] = useState("")
  const [busca, setBusca] = useState("")

  const fetchOportunidades = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: "200", status: statusFiltro })
      const res = await fetch(`/api/sicx-opportunities?${params.toString()}`)
      const data = await res.json()
      setOportunidades(data.opportunities || [])
      setTotal(data.total || 0)
    } catch (err) {
      console.error("Erro ao buscar oportunidades Sicx:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchOportunidades()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFiltro])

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

  const formatarMoeda = (v?: number | null) =>
    v == null ? "" : `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    const ativ = atividadeFiltro.trim().toLowerCase()
    return oportunidades.filter((o) => {
      if (ufFiltro !== "todas" && (o.uf ?? "") !== ufFiltro) return false
      if (cidadeFiltro !== "todas" && (o.cidade ?? "") !== cidadeFiltro) return false
      if (ativ && !(o.atividade ?? "").toLowerCase().includes(ativ)) return false
      if (termo) {
        const alvo = `${o.titulo} ${o.objeto ?? ""} ${o.orgaoNome}`.toLowerCase()
        if (!alvo.includes(termo)) return false
      }
      return true
    })
  }, [oportunidades, ufFiltro, cidadeFiltro, atividadeFiltro, busca])

  const ufsDisponiveis = useMemo(() => {
    return Array.from(new Set(oportunidades.map((o) => o.uf).filter(Boolean) as string[])).sort()
  }, [oportunidades])

  const cidadesDisponiveis = useMemo(() => {
    const ufs = oportunidades.filter(o => ufFiltro === "todas" || (o.uf ?? "") === ufFiltro)
    return Array.from(new Set(ufs.map((o) => o.cidade).filter(Boolean) as string[])).sort()
  }, [oportunidades, ufFiltro])

  const handleExportExcel = () => {
    if (filtradas.length === 0) return
    const rows = filtradas.map((o) => ({
      "Título": o.titulo,
      "Atividade": o.atividade || "",
      "Categoria": o.categoria || "",
      "Órgão": o.orgaoNome,
      "Cidade": o.cidade || "",
      "UF": o.uf || "",
      "Valor Unit. Máx": o.valorUnitMax ?? "",
      "Valor Total Máx": o.valorTotalMax ?? "",
      "Fecha em": o.dataLimite ? new Date(o.dataLimite).toLocaleDateString("pt-BR") : "",
      "Status": o.status,
      "Link": o.url || "",
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Sicx")
    const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" })
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `sicx-oportunidades-${new Date().toISOString().slice(0, 10)}.xlsx`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">Carregando oportunidades Sicx...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-slate-200 bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 p-6 text-white shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-[0.2em] text-amber-100">Compras Expressas · Contrata+Brasil</p>
            <h1 className="text-3xl font-semibold">Oportunidades Sicx</h1>
            <p className="text-sm text-amber-100">
              {filtradas.length} de {total} oportunidade{total !== 1 ? "s" : ""} — marketplace federal de credenciamento
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={statusFiltro}
              onChange={(e) => setStatusFiltro(e.target.value)}
              className="h-9 rounded-md border border-amber-200 bg-white px-3 text-sm text-slate-700"
            >
              <option value="ABERTA">Abertas</option>
              <option value="ENCERRADA">Encerradas</option>
              <option value="TODAS">Todas</option>
            </select>

            <Button
              onClick={fetchOportunidades}
              className="bg-white text-amber-700 hover:bg-amber-50"
            >
              <RefreshCw className="w-4 h-4 mr-2" />
              Atualizar
            </Button>

            <Button
              onClick={handleExportExcel}
              disabled={filtradas.length === 0}
              variant="outline"
              className="bg-transparent border-white/30 text-white hover:bg-white/10"
            >
              <FileSpreadsheet className="w-4 h-4 mr-2" />
              Exportar Excel
            </Button>
          </div>
        </div>
      </div>

      {/* Nudge de credenciamento — o link da oportunidade exige login gov.br;
          sem isso o usuario clica e trava. Transforma em acao. */}
      <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
        <Zap className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
        <div className="text-sm text-amber-900">
          <strong>Como participar:</strong> o Sicx é um marketplace do governo — não há edital nem disputa.
          Para enviar propostas basta ter <strong>conta gov.br</strong> e credenciamento gratuito na plataforma
          (~10 min). Depois disso, você oferta direto nas oportunidades abertas.
          {" "}
          <a
            href="https://contratamaisbrasil.sistema.gov.br/"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline underline-offset-2 hover:text-amber-700"
          >
            Credenciar-se no Contrata+Brasil →
          </a>
          <span className="block mt-1 text-amber-800 text-xs">
            Dica: cadastre palavras-chave na sua conta para receber alertas quando surgir demanda na sua atividade.
          </span>
        </div>
      </div>

      {/* Filtros */}
      <Card>
        <CardContent className="pt-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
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

            <div className="space-y-1">
              <label className="text-xs text-slate-500">Atividade (linha de fornecimento)</label>
              <input
                type="text"
                placeholder="Ex.: serigrafista, pedreiro, lanche..."
                value={atividadeFiltro}
                onChange={(e) => setAtividadeFiltro(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              />
            </div>

            <div className="space-y-1 lg:col-span-2">
              <label className="text-xs text-slate-500">Busca</label>
              <input
                type="text"
                placeholder="Título, descrição ou órgão..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Lista */}
      {filtradas.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Zap className="w-12 h-12 text-slate-300 mb-4" />
            <p className="text-slate-500 mb-4">Nenhuma oportunidade encontrada com os filtros atuais</p>
            <p className="text-sm text-slate-400 text-center max-w-md mb-4">
              O marketplace Sicx ainda está em expansão — novas demandas de órgãos federais,
              estaduais e municipais entram toda semana.
            </p>
            <a
              href="https://contratamaisbrasil.sistema.gov.br/"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Button variant="outline">
                <ExternalLink className="w-4 h-4 mr-2" />
                Credenciar-se no Contrata+Brasil (grátis, ~10 min)
              </Button>
            </a>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filtradas.map((op) => (
            <Card key={op.id} className="hover:shadow-lg transition-shadow border-l-4 border-l-amber-500">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <CardTitle className="text-lg">{op.titulo}</CardTitle>
                      <Badge variant="outline" className={op.status === "ABERTA" ? "bg-green-50 text-green-700" : "bg-slate-50"}>
                        {op.status === "ABERTA" ? "Aberta" : "Encerrada"}
                      </Badge>
                      {op.categoria && (
                        <Badge variant="outline" className="bg-slate-50">{op.categoria}</Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-4 text-sm text-slate-600 flex-wrap">
                      <span className="font-medium">{op.orgaoNome}</span>
                      {(op.cidade || op.uf) && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-4 h-4" />
                          {op.cidade ?? ""}{op.cidade && op.uf ? " / " : ""}{op.uf ?? ""}
                        </span>
                      )}
                      {op.valorTotalMax != null && (
                        <span className="flex items-center gap-1">
                          <DollarSign className="w-4 h-4" />
                          até {formatarMoeda(op.valorTotalMax)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-right text-xs text-slate-500">
                    {new Date(op.createdAt).toLocaleDateString("pt-BR")}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-3">
                {op.atividade && (
                  <div className="flex items-center gap-2 text-sm">
                    <Tag className="w-4 h-4 text-amber-600" />
                    <span className="text-slate-700"><strong>Atividade:</strong> {op.atividade}</span>
                  </div>
                )}

                {op.objeto && (
                  <div className="bg-slate-50 rounded-lg p-3">
                    <p className="text-sm text-slate-700 line-clamp-3">{op.objeto}</p>
                  </div>
                )}

                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-slate-600">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-4 h-4" />
                      <strong>Fecha em:</strong>&nbsp;{formatarData(op.dataLimite)}
                    </span>
                    {op.valorUnitMax != null && (
                      <span className="text-xs text-slate-500">
                        Valor unitário máx: {formatarMoeda(op.valorUnitMax)}
                      </span>
                    )}
                  </div>

                  {op.url && (
                    <a href={op.url} target="_blank" rel="noopener noreferrer" className="inline-flex">
                      <Button size="sm" variant="outline">
                        <ExternalLink className="w-4 h-4 mr-2" />
                        Ver oportunidade
                      </Button>
                    </a>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
