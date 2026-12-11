"use client";

import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Search as SearchIcon, Loader2, ExternalLink } from "lucide-react";
import Link from "next/link";

interface SearchResult {
  id: string;
  type: "bid" | "licitacao" | "proposal" | "company";
  title: string;
  description?: string;
  empresa?: string;
  orgao?: string;
  numeroProcesso?: string;
  numeroEdital?: string;
  status?: string;
  createdAt?: string;
}

export default function SearchPage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const handleSearch = async () => {
    if (!query.trim()) {
      setResults([]);
      return;
    }

    setLoading(true);
    setSearched(true);

    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
      const data = await response.json();
      setResults(data.results || []);
    } catch (err) {
      console.error("Erro ao buscar:", err);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleSearch();
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case "bid":
        return "info";
      case "licitacao":
        return "secondary";
      case "proposal":
        return "success";
      case "company":
        return "warning";
      default:
        return "default";
    }
  };

  const getTypeLabel = (type: string) => {
    switch (type) {
      case "bid":
        return "Licitação";
      case "licitacao":
        return "Documento de Edital";
      case "proposal":
        return "Proposta";
      case "company":
        return "Empresa";
      default:
        return type;
    }
  };

  return (
    <div className="space-y-6">
      <div className="max-w-6xl">
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-2xl text-slate-900">Busca</CardTitle>
          </CardHeader>
          <CardContent className="p-6">
            {/* Barra de Busca */}
            <div className="flex gap-2 mb-6">
              <div className="flex-1 relative">
                <SearchIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 text-slate-400 w-5 h-5" />
                <Input
                  placeholder="Buscar por empresa, processo, edital, órgão, status..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyPress={handleKeyPress}
                  className="pl-10 h-12 text-base"
                />
              </div>
              <Button
                onClick={handleSearch}
                disabled={loading}
                className="h-12 px-6"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Buscando...
                  </>
                ) : (
                  <>
                    <SearchIcon className="w-4 h-4 mr-2" />
                    Buscar
                  </>
                )}
              </Button>
            </div>

            {/* Resultados */}
            {searched && (
              <div>
                <div className="mb-4 text-sm text-slate-600">
                  {loading ? (
                    "Buscando..."
                  ) : (
                    <>
                      Encontrados <strong>{results.length}</strong> resultado
                      {results.length !== 1 ? "s" : ""}
                    </>
                  )}
                </div>

                {!loading && results.length === 0 ? (
                  <div className="text-center py-12 text-slate-500">
                    <p className="text-lg mb-2">Nenhum resultado encontrado</p>
                    <p className="text-sm">Tente usar outras palavras-chave</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {results.map((result) => (
                      <Link
                        key={`${result.type}-${result.id}`}
                        href={
                          result.type === "bid"
                            ? `/bids/${result.id}`
                            : result.type === "proposal"
                            ? `/proposals/${result.id}`
                            : "#"
                        }
                      >
                        <div className="border rounded-lg p-4 hover:bg-slate-50 transition cursor-pointer">
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-2">
                                <Badge variant={getTypeColor(result.type) as any}>
                                  {getTypeLabel(result.type)}
                                </Badge>
                                {result.status && (
                                  <Badge variant="outline">{result.status}</Badge>
                                )}
                              </div>
                              <h3 className="font-semibold text-slate-900 mb-1">
                                {result.title}
                              </h3>
                              <div className="grid grid-cols-2 gap-2 text-sm text-slate-600">
                                {result.empresa && (
                                  <div>
                                    <span className="font-medium">Empresa:</span> {result.empresa}
                                  </div>
                                )}
                                {result.orgao && (
                                  <div>
                                    <span className="font-medium">Órgão:</span> {result.orgao}
                                  </div>
                                )}
                                {result.numeroProcesso && (
                                  <div>
                                    <span className="font-medium">Processo:</span>{" "}
                                    {result.numeroProcesso}
                                  </div>
                                )}
                                {result.numeroEdital && (
                                  <div>
                                    <span className="font-medium">Edital:</span>{" "}
                                    {result.numeroEdital}
                                  </div>
                                )}
                              </div>
                              {result.description && (
                                <p className="text-sm text-slate-500 mt-2">
                                  {result.description.substring(0, 150)}
                                  {result.description.length > 150 ? "..." : ""}
                                </p>
                              )}
                            </div>
                            <ExternalLink className="w-5 h-5 text-slate-400 ml-4 flex-shrink-0" />
                          </div>
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {!searched && (
              <div className="text-center py-12 text-slate-500">
                <SearchIcon className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p className="text-lg mb-2">Bem-vindo à busca completa</p>
                <p className="text-sm">
                  Pesquise por empresa, processo, edital, órgão ou qualquer outro dado
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
