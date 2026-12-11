"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { Radar, TrendingUp, Users, MapPin, Search, AlertTriangle, Microscope, BarChart2 } from "lucide-react";
import { TabRadar } from "@/app/components/inteligencia/TabRadar";
import { TabPca } from "@/app/components/inteligencia/TabPca";
import { TabCnpj } from "@/app/components/inteligencia/TabCnpj";
import { TabRegion } from "@/app/components/inteligencia/TabRegion";
import { TabNichos } from "@/app/components/inteligencia/TabNichos";
import { TabCompetidores } from "@/app/components/inteligencia/TabCompetidores";
import { TabBenchmark } from "@/app/components/inteligencia/TabBenchmark";
import { TabDescoberto } from "@/app/components/inteligencia/TabDescoberto";
import { TabRaioX } from "@/app/components/inteligencia/TabRaioX";

type Tab = "radar" | "pca" | "cnpj" | "region" | "nichos" | "competitors" | "benchmark" | "descoberto" | "raiox";

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: "radar",       label: "Radar de Orgaos",      icon: Radar },
  { id: "pca",         label: "Oportunidades no PCA",  icon: TrendingUp },
  { id: "cnpj",        label: "Pesquisa por CNPJ",     icon: Search },
  { id: "region",      label: "Precos por Regiao",     icon: MapPin },
  { id: "nichos",      label: "Top Nichos",            icon: TrendingUp },
  { id: "competitors", label: "Concorrentes",          icon: Users },
  { id: "benchmark",   label: "Benchmark",             icon: BarChart2 },
  { id: "descoberto",  label: "Oportunidades",         icon: AlertTriangle },
  { id: "raiox",       label: "Raio-X",                icon: Microscope },
];

function TabsContent() {
  const searchParams = useSearchParams();
  const urlTab = (searchParams?.get("tab") as Tab | null) ?? null;
  const urlCnpj = searchParams?.get("cnpj") ?? "";

  const [tab, setTab] = useState<Tab>(urlTab && TABS.some((t) => t.id === urlTab) ? urlTab! : "radar");

  useEffect(() => {
    if (urlTab && TABS.some((t) => t.id === urlTab)) {
      setTab(urlTab as Tab);
    }
  }, [urlTab]);

  return (
    <>
      <div className="flex gap-2 border-b border-slate-200 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition whitespace-nowrap ${
              tab === t.id
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            <t.icon className="w-4 h-4" />
            {t.label}
          </button>
        ))}
      </div>
      {tab === "radar"       && <TabRadar />}
      {tab === "pca"         && <TabPca />}
      {tab === "cnpj"        && <TabCnpj />}
      {tab === "region"      && <TabRegion />}
      {tab === "nichos"      && <TabNichos />}
      {tab === "competitors" && <TabCompetidores />}
      {tab === "benchmark"   && <TabBenchmark />}
      {tab === "descoberto"  && <TabDescoberto />}
      {tab === "raiox"       && <TabRaioX initialCnpj={urlCnpj} />}
    </>
  );
}

export default function InteligenciaMercadoPage() {
  return (
    <div className="p-4 md:p-6 space-y-6">
      <PageHeader
        title="Inteligencia de Mercado"
        subtitle="Panorama unificado: presente, futuro, passado e oportunidades descobertas"
      />
      <Suspense fallback={<div className="text-sm text-slate-500">Carregando...</div>}>
        <TabsContent />
      </Suspense>
    </div>
  );
}
