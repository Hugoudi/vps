"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Copy, Download } from "lucide-react";
import Link from "next/link";
import { trackActivity } from "@/lib/funnel-tracking";

interface Licitacao {
	id: string;
	createdAt: string;
	orgao?: string;
	numeroProcesso?: string;
	numeroEdital?: string;
	ano?: number;
	resumoCompleto?: string;
	parecerCompleto?: string;
	bloco1_identificacao?: string;
	bloco2_objeto?: string;
	bloco3_habilitacao_juridica?: string;
	bloco4_qualificacao_economica?: string;
	bloco5_qualificacao_tecnica?: string;
	bloco6_sancoes?: string;
	bloco7_pagamento?: string;
	bloco8_alertas?: string;
	cabecalho?: Record<string, any>;
	dadosEstruturados?: Record<string, any>;
	itensExtraidos?: any;
	importJob?: any;
}

export default function LicitacaoDetailPage() {
	const params = useParams();
	const router = useRouter();
	const id = params?.id as string;

	const [licitacao, setLicitacao] = useState<Licitacao | null>(null);
	const [loading, setLoading] = useState(true);
	const [copied, setCopied] = useState(false);

	const fetchLicitacao = async () => {
		setLoading(true);
		try {
			const res = await fetch(`/api/licitacoes/${id}`);
			const data = await res.json();
			if (data.licitacao) {
				setLicitacao(data.licitacao);
			}
		} catch (err) {
			console.error("Erro ao buscar licitação:", err);
		}
		setLoading(false);
	};

	useEffect(() => {
		if (!id) return;
		trackActivity("app:bid_view", { kind: "licitacao_detail", id });
		// eslint-disable-next-line react-hooks/set-state-in-effect
		fetchLicitacao();
	}, [id]);

	const copyToClipboard = (text: string) => {
		navigator.clipboard.writeText(text);
		setCopied(true);
		setTimeout(() => setCopied(false), 2000);
	};

	const downloadAsJSON = () => {
		const dataStr = JSON.stringify(licitacao, null, 2);
		const dataUri = `data:application/json;charset=utf-8,${encodeURIComponent(dataStr)}`;
		const exportFileDefaultName = `licitacao-${licitacao?.numeroEdital || id}.json`;
		const linkElement = document.createElement("a");
		linkElement.setAttribute("href", dataUri);
		linkElement.setAttribute("download", exportFileDefaultName);
		linkElement.click();
	};

	if (loading) {
		return (
			<div className="flex items-center justify-center min-h-screen">
				<div className="text-center">
					<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
					<p className="text-slate-600">Carregando detalhes...</p>
				</div>
			</div>
		);
	}

	if (!licitacao) {
		return (
			<div className="space-y-6">
				<Button variant="ghost" onClick={() => router.back()} className="gap-2">
					<ArrowLeft className="w-4 h-4" />
					Voltar
				</Button>
				<Card className="border-dashed">
					<CardContent className="flex flex-col items-center justify-center py-12">
						<p className="text-slate-500">Licitação não encontrada</p>
					</CardContent>
				</Card>
			</div>
		);
	}

	return (
		<div className="space-y-6">
			<Button variant="ghost" onClick={() => router.back()} className="gap-2">
				<ArrowLeft className="w-4 h-4" />
				Voltar
			</Button>

			<div className="rounded-3xl border border-slate-200 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 p-6 text-white shadow-xl">
				<div className="space-y-4">
					<h1 className="text-3xl font-semibold">
						{licitacao.numeroEdital || "Edital sem número"}
					</h1>
					<div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
						<div>
							<p className="text-xs text-slate-300 uppercase">Órgão</p>
							<p className="font-semibold">{licitacao.orgao || "N/A"}</p>
						</div>
						<div>
							<p className="text-xs text-slate-300 uppercase">Processo</p>
							<p className="font-semibold">{licitacao.numeroProcesso || "N/A"}</p>
						</div>
						<div>
							<p className="text-xs text-slate-300 uppercase">Ano</p>
							<p className="font-semibold">{licitacao.ano || "N/A"}</p>
						</div>
						<div>
							<p className="text-xs text-slate-300 uppercase">Importado em</p>
							<p className="font-semibold text-sm">
								{new Date(licitacao.createdAt).toLocaleDateString("pt-BR")}
							</p>
						</div>
					</div>
				</div>
			</div>

			<div className="flex gap-2">
				<Button
					onClick={downloadAsJSON}
					variant="outline"
					className="gap-2 text-slate-900 border-slate-300"
				>
					<Download className="w-4 h-4" />
					Baixar JSON
				</Button>
				<Button
					onClick={() => copyToClipboard(JSON.stringify(licitacao, null, 2))}
					variant="outline"
					className="gap-2 text-slate-900 border-slate-300"
				>
					<Copy className="w-4 h-4" />
					{copied ? "Copiado!" : "Copiar Dados"}
				</Button>
			</div>

			{/* Cabeçalho */}
			{licitacao.cabecalho && (
				<Card>
					<CardHeader>
						<CardTitle className="text-lg">Cabeçalho Identificação</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="grid gap-3 text-sm">
							{Object.entries(licitacao.cabecalho).map(([key, value]) => (
								<div key={key} className="flex justify-between border-b pb-2">
									<span className="font-medium text-slate-700">{key}:</span>
									<span className="text-slate-600">
										{typeof value === "object" ? JSON.stringify(value) : String(value)}
									</span>
								</div>
							))}
						</div>
					</CardContent>
				</Card>
			)}

			{/* Parecer Completo */}
			{(licitacao.parecerCompleto || licitacao.resumoCompleto) && (
				<Card>
					<CardHeader>
						<CardTitle className="text-lg">Parecer Jurídico</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="bg-slate-50 rounded-lg p-4 max-h-96 overflow-y-auto text-sm whitespace-pre-wrap">
							{licitacao.parecerCompleto || licitacao.resumoCompleto}
						</div>
					</CardContent>
				</Card>
			)}

			{/* Blocos Estruturados */}
			{[
				{ key: "bloco1_identificacao", titulo: "1. Identificação" },
				{ key: "bloco2_objeto", titulo: "2. Objeto" },
				{ key: "bloco3_habilitacao_juridica", titulo: "3. Habilitação Jurídica" },
				{ key: "bloco4_qualificacao_economica", titulo: "4. Qualificação Econômica" },
				{ key: "bloco5_qualificacao_tecnica", titulo: "5. Qualificação Técnica" },
				{ key: "bloco6_sancoes", titulo: "6. Sanções" },
				{ key: "bloco7_pagamento", titulo: "7. Pagamento" },
				{ key: "bloco8_alertas", titulo: "8. Alertas" },
			].map(
				(bloco) =>
					licitacao[bloco.key as keyof Licitacao] && (
						<Card key={bloco.key}>
							<CardHeader>
								<CardTitle className="text-base">{bloco.titulo}</CardTitle>
							</CardHeader>
							<CardContent>
								<div className="bg-slate-50 rounded-lg p-4 text-sm whitespace-pre-wrap max-h-64 overflow-y-auto">
									{String(licitacao[bloco.key as keyof Licitacao])}
								</div>
							</CardContent>
						</Card>
					)
			)}

			{/* Dados Estruturados */}
			{licitacao.dadosEstruturados && (
				<Card>
					<CardHeader>
						<CardTitle className="text-lg">Dados Estruturados</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="bg-slate-50 rounded-lg p-4 max-h-96 overflow-y-auto text-sm font-mono whitespace-pre-wrap">
							{JSON.stringify(licitacao.dadosEstruturados, null, 2)}
						</div>
					</CardContent>
				</Card>
			)}

			{/* Itens Extraídos */}
			{licitacao.itensExtraidos && (
				<Card>
					<CardHeader>
						<CardTitle className="text-lg">Itens Extraídos</CardTitle>
					</CardHeader>
					<CardContent>
						<div className="bg-slate-50 rounded-lg p-4 max-h-96 overflow-y-auto text-sm font-mono whitespace-pre-wrap">
							{JSON.stringify(licitacao.itensExtraidos, null, 2)}
						</div>
					</CardContent>
				</Card>
			)}
		</div>
	);
}
