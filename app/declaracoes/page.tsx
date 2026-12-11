"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { FileText, Building2, Printer, AlertCircle } from "lucide-react";

// ─── Tipos ────────────────────────────────────────────────────────────────────

interface Company {
  id: string;
  name: string;
  cnpj: string | null;
}

interface Bid {
  id: string;
  orgao: string;
  numeroEdital: string | null;
  ano: number | null;
  title: string | null;
}

// ─── Declarações disponíveis ──────────────────────────────────────────────────

const DECLARACOES = [
  {
    id: "habilitacao",
    label: "Habilitação e Veracidade de Informações",
    descricao: "Declara que cumpre requisitos de habilitação e que documentos são verdadeiros.",
    frequencia: "100% dos editais",
    variante: "obrigatoria",
  },
  {
    id: "menor",
    label: "Proteção ao Trabalho do Menor",
    descricao: "Declara que não emprega menores de 18 anos em trabalho proibido.",
    frequencia: "quase 100%",
    variante: "obrigatoria",
  },
  {
    id: "idoneidade",
    label: "Idoneidade e Ausência de Fatos Impeditivos",
    descricao: "Declara que não está suspensa, inidônea ou impedida de contratar.",
    frequencia: "~90% dos editais",
    variante: "obrigatoria",
  },
  {
    id: "proposta_independente",
    label: "Elaboração Independente de Proposta",
    descricao: "Declara que a proposta foi elaborada sem combinação com concorrentes.",
    frequencia: "~80% dos editais",
    variante: "obrigatoria",
  },
  {
    id: "servidor",
    label: "Ausência de Vínculo com Servidor Público",
    descricao: "Declara que não há servidores públicos no quadro funcional ou societário.",
    frequencia: "~70% dos editais",
    variante: "comum",
  },
  {
    id: "meeppe",
    label: "Enquadramento como ME/EPP (Simples Nacional)",
    descricao: "Declara enquadramento como Micro ou Pequena Empresa (LC 123/2006).",
    frequencia: "quando aplicável",
    variante: "condicional",
  },
  {
    id: "lei_anticorrupcao",
    label: "Conformidade com a Lei Anticorrupção",
    descricao: "Declara ciência e cumprimento da Lei 12.846/2013.",
    frequencia: "crescente",
    variante: "comum",
  },
  {
    id: "vistoria_nao",
    label: "Dispensa de Vistoria",
    descricao: "Declara que optou por dispensar a vistoria e aceita as condições do local.",
    frequencia: "obras e serviços",
    variante: "condicional",
  },
] as const;

const BADGE_VARIANTE: Record<string, string> = {
  obrigatoria: "bg-red-100 text-red-700",
  comum: "bg-blue-100 text-blue-700",
  condicional: "bg-amber-100 text-amber-700",
};

// ─── Página ───────────────────────────────────────────────────────────────────

export default function DeclaracoesPage() {
  const [companyId, setCompanyId] = useState<string>("");
  const [bidId, setBidId] = useState<string>("");
  const [selecionadas, setSelecionadas] = useState<Set<string>>(
    new Set(["habilitacao", "menor", "idoneidade", "proposta_independente"])
  );

  // Buscar empresas
  const { data: companiesData } = useQuery<{ companies: Company[] }>({
    queryKey: ["companies-declaracoes"],
    queryFn: () => fetch("/api/companies").then((r) => r.json()),
    staleTime: 5 * 60_000,
  });
  const companies = companiesData?.companies ?? [];

  // Buscar licitações recentes (últimas 50)
  const { data: bidsData } = useQuery<{ bids: Bid[] }>({
    queryKey: ["bids-declaracoes"],
    queryFn: () =>
      fetch("/api/bids?limit=50").then((r) => r.json()),
    staleTime: 5 * 60_000,
  });
  const bids = bidsData?.bids ?? [];

  function toggle(id: string) {
    setSelecionadas((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function gerarDeclaracoes() {
    if (!companyId) return;
    const tipos = Array.from(selecionadas).join(",");
    const params = new URLSearchParams({ companyId, tipos });
    if (bidId) params.set("bidId", bidId);
    window.open(`/api/declaracoes/html?${params.toString()}`, "_blank");
  }

  const selecionadasObrigatorias = DECLARACOES.filter(
    (d) => d.variante === "obrigatoria"
  ).map((d) => d.id);

  function selecionarObrigatorias() {
    setSelecionadas(new Set(selecionadasObrigatorias));
  }

  function selecionarTodas() {
    setSelecionadas(new Set(DECLARACOES.map((d) => d.id)));
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <PageHeader
        title="Gerador de Declarações"
        subtitle="Gere declarações licitatórias pré-preenchidas com os dados da sua empresa."
      />

      {/* Configuração */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-500" />
            Dados para preenchimento
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Empresa */}
          <div className="space-y-1.5">
            <Label>Empresa *</Label>
            {companies.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-amber-600 bg-amber-50 rounded-md p-3">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                Nenhuma empresa cadastrada.{" "}
                <a href="/companies" className="underline font-medium">
                  Cadastrar empresa
                </a>
              </div>
            ) : (
              <Select
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
              >
                <option value="">Selecione a empresa...</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.cnpj ? ` · ${c.cnpj}` : ""}
                  </option>
                ))}
              </Select>
            )}
          </div>

          {/* Licitação (opcional) */}
          <div className="space-y-1.5">
            <Label>
              Licitação{" "}
              <span className="text-xs text-muted-foreground font-normal">
                (opcional — preenche nº do edital e órgão)
              </span>
            </Label>
            <Select
              value={bidId}
              onChange={(e) => setBidId(e.target.value)}
            >
              <option value="">Sem licitação específica</option>
              {bids.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.orgao}
                  {b.numeroEdital
                    ? ` – Edital ${b.numeroEdital}${b.ano ? `/${b.ano}` : ""}`
                    : ""}
                </option>
              ))}
            </Select>
          </div>
        </CardContent>
      </Card>

      {/* Seleção de declarações */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-500" />
              Declarações a gerar
              {selecionadas.size > 0 && (
                <Badge variant="secondary">{selecionadas.size} selecionada{selecionadas.size !== 1 ? "s" : ""}</Badge>
              )}
            </CardTitle>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={selecionarObrigatorias}>
                Só obrigatórias
              </Button>
              <Button variant="ghost" size="sm" onClick={selecionarTodas}>
                Todas
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {DECLARACOES.map((d) => (
              <div
                key={d.id}
                className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                  selecionadas.has(d.id)
                    ? "border-blue-300 bg-blue-50"
                    : "border-border hover:border-slate-300"
                }`}
                onClick={() => toggle(d.id)}
              >
                <Checkbox
                  id={d.id}
                  checked={selecionadas.has(d.id)}
                  onCheckedChange={() => toggle(d.id)}
                  className="mt-0.5"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <label
                      htmlFor={d.id}
                      className="text-sm font-medium cursor-pointer"
                    >
                      {d.label}
                    </label>
                    <span
                      className={`text-xs px-1.5 py-0.5 rounded font-medium ${BADGE_VARIANTE[d.variante]}`}
                    >
                      {d.frequencia}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {d.descricao}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Botão gerar */}
      <div className="flex justify-end">
        <Button
          size="lg"
          onClick={gerarDeclaracoes}
          disabled={!companyId || selecionadas.size === 0}
          className="gap-2"
        >
          <Printer className="w-4 h-4" />
          Gerar e Imprimir ({selecionadas.size} declaraç{selecionadas.size !== 1 ? "ões" : "ão"})
        </Button>
      </div>

      {/* Dica */}
      <p className="text-xs text-muted-foreground text-center pb-2">
        As declarações abrem em nova aba já formatadas para impressão. Use <strong>Ctrl+P</strong> para imprimir ou salvar como PDF.
        Os dados da empresa são puxados do cadastro em{" "}
        <a href="/companies" className="underline">
          Minha Empresa
        </a>
        .
      </p>
    </div>
  );
}
