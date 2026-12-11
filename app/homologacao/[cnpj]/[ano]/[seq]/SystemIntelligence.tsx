"use client";

import { useEffect, useState } from "react";
import { Cpu, CheckCircle2, HelpCircle } from "lucide-react";

interface Props {
  recorrentesOrgao: Array<{
    cnpjFornecedor?: string;
    nomeFornecedor?: string;
    totalVitorias?: number;
  }>;
}

interface SystemInfo {
  name: string;
  confidence: "high" | "medium" | "low";
  count: number;
  fornecedores: string[];
}

/**
 * Componente que mostra inteligência sobre sistemas usados pelos concorrentes
 */
export function SystemIntelligence({ recorrentesOrgao }: Props) {
  const [systems, setSystems] = useState<SystemInfo[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!recorrentesOrgao?.length) return;

    const cnpjs = recorrentesOrgao
      .filter(f => f.cnpjFornecedor)
      .map(f => f.cnpjFornecedor!)
      .slice(0, 5); // Analisa top 5

    if (cnpjs.length === 0) return;

    setLoading(true);
    fetch("/api/licitantes/detect-systems", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cnpjs }),
    })
      .then(r => r.json())
      .then(data => {
        if (data.sistemasPopulares) {
          // Agrupa por sistema
          const systemMap = new Map<string, SystemInfo>();
          
          for (const f of data.fornecedores || []) {
            const sysName = f.sistemaDetectado?.name || "Não identificado";
            const confidence = f.sistemaDetectado?.confidence || "low";
            
            if (!systemMap.has(sysName)) {
              systemMap.set(sysName, {
                name: sysName,
                confidence,
                count: 0,
                fornecedores: [],
              });
            }
            
            const entry = systemMap.get(sysName)!;
            entry.count++;
            if (f.nome && !entry.fornecedores.includes(f.nome)) {
              entry.fornecedores.push(f.nome);
            }
          }
          
          setSystems(Array.from(systemMap.values()).sort((a, b) => b.count - a.count));
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [recorrentesOrgao]);

  if (!recorrentesOrgao?.length) return null;

  return (
    <div className="bg-white/5 border border-white/10 rounded-xl p-4 mt-4">
      <div className="flex items-center gap-2 mb-3">
        <Cpu className="w-4 h-4 text-[#8a93a8]" />
        <p className="text-sm font-medium text-[#cdd4e3]">Inteligência de Sistemas</p>
      </div>

      {loading ? (
        <p className="text-xs text-[#6b7394]">Analisando ferramentas usadas pelos concorrentes...</p>
      ) : systems.length > 0 ? (
        <div className="space-y-2">
          {systems.slice(0, 3).map((sys) => (
            <div key={sys.name} className="flex items-start gap-2">
              <div className="mt-0.5">
                {sys.confidence === "high" ? (
                  <CheckCircle2 className="w-3 h-3 text-[#38d9a9]" />
                ) : (
                  <HelpCircle className="w-3 h-3 text-[#fbbf24]" />
                )}
              </div>
              <div className="flex-1">
                <p className="text-xs text-[#8a93a8]">
                  <strong className="text-[#e8ecf4]">{sys.name}</strong>
                  <span className="text-[#6b7394] ml-1">({sys.count} fornecedor{sys.count > 1 ? "es" : ""})</span>
                </p>
                {sys.fornecedores.slice(0, 2).map((f, i) => (
                  <span key={i} className="text-[10px] text-[#6b7394] block truncate">
                    {f}
                  </span>
                ))}
              </div>
            </div>
          ))}
          
          {systems.some(s => s.name.includes("Manual") || s.name.includes("Não identificado")) && (
            <p className="text-[10px] text-[#6b7394] mt-2 pt-2 border-t border-white/10">
              ℹ️ Fornecedores sem sistema detectado = oportunidade de vantagem competitiva
            </p>
          )}
        </div>
      ) : (
        <p className="text-xs text-[#6b7394]">
          Análise de sistemas em andamento. 
          <span className="block mt-1">
            Empresas com 20+ contratos/ano provavelmente usam gestão automatizada.
          </span>
        </p>
      )}
    </div>
  );
}
