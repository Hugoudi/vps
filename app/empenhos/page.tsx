"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ArrowDown, ArrowUp, Eye, Trash2 } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/utils";

interface CommitmentItem {
	id: string;
	quantity: number;
	valorUnitario: number;
	valorTotal: number;
	ataItem: {
		bidItem: {
			description: string;
			unit?: string | null;
		};
	};
}

interface Commitment {
	id: string;
	numero?: string | null;
	data?: string | null;
	obs?: string | null;
	status?: string | null;
	dataEntrega?: string | null;
	ata: {
		id: string;
		status: string;
		numero?: string | null;
		dataRegistro?: string | null;
		dataInicio?: string | null;
		dataFim?: string | null;
		secretaria?: string | null;
		departamento?: string | null;
		proposal: {
			bid: {
				orgao?: string | null;
				numeroProcesso?: string | null;
				numeroEdital?: string | null;
				title?: string | null;
				company?: {
					name?: string | null;
				};
				licitacao?: {
					importJob?: {
						company?: {
							name?: string | null;
						};
					};
				};
			};
		};
	};
	items: CommitmentItem[];
}


const formatCurrency = (value: number) =>
	value.toLocaleString("pt-BR", { minimumFractionDigits: 2 });

export default function EmpenhosPage() {
	const [commitments, setCommitments] = useState<Commitment[]>([]);
	const [loading, setLoading] = useState(true);
	const [deleting, setDeleting] = useState<string | null>(null);
	const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendente' | 'concluido'>('todos');
 const [dateSortOrder, setDateSortOrder] = useState<"desc" | "asc">("desc");

	const normalize = (value?: string | null) =>
		(value || "")
			.toLowerCase()
			.normalize("NFD")
			.replace(/[\u0300-\u036f]/g, "");

	const filteredCommitments = useMemo(() => {
		const term = normalize(searchTerm).trim();

		return commitments.filter((commitment) => {
			if (statusFilter !== 'todos' && commitment.status !== statusFilter) {
				return false;
			}

			if (!term) return true;

			const companyName =
				commitment.ata.proposal?.bid?.company?.name ||
				commitment.ata.proposal?.bid?.licitacao?.importJob?.company?.name ||
				"";

			const searchable = [
				commitment.numero,
				commitment.status,
				commitment.ata.numero,
				commitment.ata.secretaria,
				commitment.ata.departamento,
				commitment.ata.proposal?.bid?.orgao,
				commitment.ata.proposal?.bid?.numeroProcesso,
				commitment.ata.proposal?.bid?.numeroEdital,
				companyName,
			]
				.map((value) => normalize(value))
				.join(" ");

			return searchable.includes(term);
		});
	}, [commitments, searchTerm, statusFilter]);

	 const sortedCommitments = useMemo(() => {
	  const getTimestamp = (value?: string | null) => {
	   if (!value) return null;
	   const timestamp = new Date(value).getTime();
	   return Number.isNaN(timestamp) ? null : timestamp;
	  };

	  return [...filteredCommitments].sort((a, b) => {
	   const aDate = getTimestamp(a.data);
	   const bDate = getTimestamp(b.data);

	   if (aDate === null && bDate === null) return 0;
	   if (aDate === null) return 1;
	   if (bDate === null) return -1;

	   return dateSortOrder === "asc" ? aDate - bDate : bDate - aDate;
	  });
	 }, [filteredCommitments, dateSortOrder]);

	const handleDelete = async (id: string, numero?: string | null) => {
		if (!confirm(`Deseja realmente excluir o empenho ${numero || id}?`)) {
			return;
		}

		setDeleting(id);
		try {
			const res = await fetch(`/api/commitments?id=${id}`, {
				method: "DELETE",
			});

			if (res.ok) {
				setCommitments((prev) => prev.filter((c) => c.id !== id));
			} else {
				const error = await res.json();
				alert(error.error || "Erro ao excluir empenho");
			}
		} catch (error) {
			console.error("Erro ao excluir empenho:", error);
			alert("Erro ao excluir empenho");
		} finally {
			setDeleting(null);
		}
	};

	useEffect(() => {
		const loadCommitments = async () => {
			try {
				const res = await fetch("/api/commitments");
				if (res.ok) {
					const data = await res.json();
					setCommitments(data.commitments || []);
				}
			} catch (error) {
				console.error("Erro ao carregar empenhos:", error);
			} finally {
				setLoading(false);
			}
		};

		loadCommitments();
	}, []);

	if (loading) {
		return (
			<Card>
				<CardContent className="p-6">
					<div className="animate-pulse space-y-3">
						<div className="h-4 w-48 rounded bg-slate-200" />
						<div className="h-3 w-80 rounded bg-slate-200" />
						<div className="h-3 w-64 rounded bg-slate-200" />
					</div>
				</CardContent>
			</Card>
		);
	}

	return (
		<div className="space-y-5">
			<PageHeader
				title="Empenhos"
				subtitle="Lista completa de empenhos gerados"
				breadcrumbs={[{ label: "Início", href: "/" }, { label: "Empenhos" }]}
			/>

			<div className="max-w-xl">
				<Input
					placeholder="Buscar por empresa, empenho, órgão, processo, edital, ATA..."
					value={searchTerm}
					onChange={(e) => setSearchTerm(e.target.value)}
				/>
			</div>

			<div className="flex items-center gap-2">
				<Button
					type="button"
					variant={statusFilter === 'todos' ? 'default' : 'outline'}
					size="sm"
					onClick={() => setStatusFilter('todos')}
				>
					Todos
				</Button>
				<Button
					type="button"
					variant={statusFilter === 'pendente' ? 'default' : 'outline'}
					size="sm"
					onClick={() => setStatusFilter('pendente')}
				>
					Pendente
				</Button>
				<Button
					type="button"
					variant={statusFilter === 'concluido' ? 'default' : 'outline'}
					size="sm"
					onClick={() => setStatusFilter('concluido')}
				>
					Concluído
				</Button>
			</div>

			{commitments.length === 0 ? (
				<Card>
					<CardContent className="py-10">
						<p className="text-center text-slate-600">
							Nenhum empenho gerado ainda.
						</p>
					</CardContent>
				</Card>
			) : filteredCommitments.length === 0 ? (
				<Card>
					<CardContent className="py-10">
						<p className="text-center text-slate-600">
							Nenhum empenho encontrado para a busca informada.
						</p>
					</CardContent>
				</Card>
			) : (
				<div className="border rounded-2xl overflow-hidden">
					<Table className="text-[11px]">
						<THead>
							<TR>
								<TH className="text-left">Empresa</TH>
								<TH className="text-left">Empenho</TH>
								<TH className="text-left">Órgão</TH>
								<TH className="text-left">Processo</TH>
								<TH className="text-left">Secretaria / Depto</TH>
								<TH className="text-left">Edital</TH>
								<TH className="text-left">ATA</TH>
								<TH className="text-left">Vigencia ATA</TH>
								<TH className="text-left">
									<Button
										variant="ghost"
										size="sm"
										onClick={() =>
											setDateSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))
										}
										className="h-auto p-0 font-semibold text-[11px] hover:bg-transparent"
									>
										Data Empenho
										{dateSortOrder === "desc" ? (
											<ArrowDown className="ml-1 h-3 w-3" />
										) : (
											<ArrowUp className="ml-1 h-3 w-3" />
										)}
									</Button>
								</TH>
								<TH className="text-left">Valor Total</TH>
								<TH className="text-left">Status</TH>
								<TH className="text-left">Acoes</TH>
							</TR>
						</THead>
						<TBody>
								{sortedCommitments.map((commitment) => {
								const total = commitment.items.reduce(
									(sum, item) => sum + item.valorTotal,
									0
								);

								return (
										<TR key={commitment.id}>
											<TD className="text-slate-600">
											{commitment.ata.proposal?.bid?.company?.name || commitment.ata.proposal?.bid?.licitacao?.importJob?.company?.name || "—"}
											</TD>
											<TD className="font-medium text-blue-600">
											{commitment.numero || "—"}
											</TD>
											<TD className="font-medium">
											{commitment.ata.proposal?.bid?.orgao || "—"}
											</TD>
											<TD className="text-slate-600">
											{commitment.ata.proposal?.bid?.numeroProcesso || "—"}
											</TD>
											<TD className="text-slate-600">
											{commitment.ata.secretaria || commitment.ata.departamento || "—"}
											</TD>
											<TD className="text-slate-600">
											{commitment.ata.proposal?.bid?.numeroEdital || "—"}
											</TD>
											<TD className="text-slate-600">
											{commitment.ata.numero || "—"}
											</TD>
											<TD className="text-slate-600 whitespace-nowrap">
											{commitment.ata.dataInicio && commitment.ata.dataFim
												? `${formatDate(commitment.ata.dataInicio)} a ${formatDate(commitment.ata.dataFim)}`
												: "—"}
											</TD>
											<TD className="text-slate-600 whitespace-nowrap">
											{formatDate(commitment.data) || "—"}
											</TD>
											<TD className="text-slate-600 whitespace-nowrap">
											R$ {formatCurrency(total)}
											</TD>
											<TD>
										{(() => {
											const isPending = commitment.status !== 'concluido';
											const today = new Date(); today.setHours(0,0,0,0);
											const entrega = commitment.dataEntrega ? new Date(commitment.dataEntrega) : null;
											const isOverdue = isPending && entrega && entrega < today;
											const sevenDays = new Date(today); sevenDays.setDate(sevenDays.getDate() + 7);
											const isDueSoon = isPending && entrega && entrega >= today && entrega <= sevenDays;
											if (!isPending) return <Badge className="bg-green-500 text-white">Concluído</Badge>;
											if (isOverdue) return <span className="flex flex-col gap-0.5"><Badge className="bg-red-500 text-white">Pendente</Badge><span className="text-[10px] text-red-600 font-semibold">⚠️ Entrega vencida</span></span>;
											if (isDueSoon) return <span className="flex flex-col gap-0.5"><Badge className="bg-yellow-500 text-white">Pendente</Badge><span className="text-[10px] text-orange-600 font-semibold">⏰ Entrega em breve</span></span>;
											return <Badge className="bg-yellow-500 text-white">Pendente</Badge>;
										})()}
											</TD>
											<TD>
											<div className="flex items-center gap-2">
												<Button asChild size="sm" variant="outline" className="gap-1">
													<Link href={`/empenhos/${commitment.id}`}>
														<Eye className="h-3 w-3" />
														Ver
													</Link>
												</Button>
												<Button
													variant="ghost"
													size="sm"
													onClick={() => handleDelete(commitment.id, commitment.numero)}
													disabled={deleting === commitment.id}
													className="text-red-600 hover:bg-red-50"
												>
													{deleting === commitment.id ? "Excluindo..." : <Trash2 className="h-3 w-3" />}
												</Button>
											</div>
											</TD>
										</TR>
								);
							})}
						</TBody>
					</Table>
				</div>
			)}
		</div>
	);
}

