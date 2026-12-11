"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Eye, Trash2, ExternalLink } from "lucide-react";
import Link from "next/link";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";

interface Licitacao {
	id: string;
	createdAt: string;
	orgao?: string;
	numeroProcesso?: string;
	numeroEdital?: string;
	ano?: number;
	resumoCompleto?: string;
	dadosEstruturados?: any;
	importJobId: string;
}

export default function LicitacoesPage() {
	const [licitacoes, setLicitacoes] = useState<Licitacao[]>([]);
	const [loading, setLoading] = useState(true);
	const [selectedId, setSelectedId] = useState<string | null>(null);

	const fetchLicitacoes = async () => {
		setLoading(true);
		try {
			const res = await fetch("/api/licitacoes");
			const data = await res.json();
			setLicitacoes(data.licitacoes || []);
		} catch (err) {
			console.error("Erro ao buscar licitações:", err);
		}
		setLoading(false);
	};

	useEffect(() => {
		// eslint-disable-next-line react-hooks/set-state-in-effect
		fetchLicitacoes();
	}, []);

	const handleDelete = async (id: string) => {
		try {
			const res = await fetch(`/api/licitacoes/${id}`, {
				method: "DELETE",
			});
			if (res.ok) {
				setLicitacoes(licitacoes.filter((l) => l.id !== id));
				setSelectedId(null);
			}
		} catch (err) {
			console.error("Erro ao deletar licitação:", err);
		}
	};

	if (loading) {
		return (
			<div className="flex items-center justify-center min-h-screen">
				<div className="text-center">
					<div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
					<p className="text-slate-600">Carregando licitações...</p>
				</div>
			</div>
		);
	}

	return (
		<div className="space-y-6">
			<div className="rounded-3xl border border-slate-200 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 p-6 text-white shadow-xl">
				<div className="flex flex-wrap items-start justify-between gap-4">
					<div className="space-y-2">
						<p className="text-xs uppercase tracking-[0.2em] text-slate-300">Gestão de Editais</p>
						<h1 className="text-3xl font-semibold">Licitações</h1>
						<p className="text-sm text-slate-300">
							{licitacoes.length} edital{licitacoes.length !== 1 ? "s" : ""} importado{licitacoes.length !== 1 ? "s" : ""}
						</p>
					</div>
				</div>
			</div>

			{licitacoes.length === 0 ? (
				<Card className="border-dashed">
					<CardContent className="flex flex-col items-center justify-center py-12">
						<p className="text-slate-500 mb-4">Nenhuma licitação importada ainda</p>
						<Link href="/imports">
							<Button className="bg-slate-900 text-white hover:bg-slate-800">
								Importar Edital
							</Button>
						</Link>
					</CardContent>
				</Card>
			) : (
				<div className="grid gap-4">
					{licitacoes.map((lic) => (
						<Card key={lic.id} className="hover:shadow-lg transition-shadow">
							<CardHeader className="pb-3">
								<div className="flex items-start justify-between gap-4">
									<div className="space-y-2 flex-1">
										<div className="flex items-center gap-2">
											<CardTitle className="text-lg">
												{lic.numeroEdital || "Edital sem número"}
											</CardTitle>
											<Badge variant="outline" className="text-xs">
												{lic.ano || "Sem ano"}
											</Badge>
										</div>
										<p className="text-sm text-slate-600">
											<strong>Órgão:</strong> {lic.orgao || "N/A"}
										</p>
										<p className="text-sm text-slate-600">
											<strong>Processo:</strong> {lic.numeroProcesso || "N/A"}
										</p>
									</div>
									<div className="text-right text-xs text-slate-500">
										{new Date(lic.createdAt).toLocaleDateString("pt-BR")}
									</div>
								</div>
							</CardHeader>
							<CardContent className="space-y-3">
								{lic.resumoCompleto && (
									<div className="bg-slate-50 rounded-lg p-3 max-h-24 overflow-hidden">
										<p className="text-sm text-slate-700 line-clamp-3">
											{lic.resumoCompleto}
										</p>
									</div>
								)}
								<div className="flex gap-2">
									<Link href={`/licitacoes/${lic.id}`} className="flex-1">
										<Button
											variant="outline"
											className="w-full text-slate-900 border-slate-300 hover:bg-slate-50"
										>
											<Eye className="w-4 h-4 mr-2" />
											Detalhes
										</Button>
									</Link>
									<Button
										variant="ghost"
										size="sm"
										onClick={() => setSelectedId(lic.id)}
										className="text-red-600 hover:bg-red-50"
									>
										<Trash2 className="w-4 h-4" />
									</Button>
								</div>
							</CardContent>
						</Card>
					))}
				</div>
			)}

		<Dialog open={!!selectedId} onOpenChange={(open) => !open && setSelectedId(null)}>
			<DialogContent>
				<DialogTitle>Deletar Licitação</DialogTitle>
				<DialogDescription>
					Tem certeza que deseja deletar esta licitação? Esta ação não pode ser desfeita.
				</DialogDescription>
				<div className="flex gap-2 justify-end">
					<Button variant="outline" onClick={() => setSelectedId(null)}>
						Cancelar
					</Button>
					<Button
						onClick={() => selectedId && handleDelete(selectedId)}
						className="bg-red-600 hover:bg-red-700"
					>
						Deletar
					</Button>
				</div>
			</DialogContent>
		</Dialog>
		</div>
	);
}
