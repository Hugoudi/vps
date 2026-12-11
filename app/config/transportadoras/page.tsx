"use client";

import { useState, useEffect } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export default function ConfigTransportadorasPage() {
	const [transportadoras, setTransportadoras] = useState<any[]>([]);
	const [form, setForm] = useState({
		name: "",
		cnpj: "",
		endereco: "",
		numero: "",
		bairro: "",
		cidade: "",
		cep: "",
	});
	const [editingId, setEditingId] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);

	const loadTransportadoras = async () => {
		setLoading(true);
		try {
			const res = await fetch("/api/companies");
			const data = await res.json();
			setTransportadoras(data.companies || []);
		} finally {
			setLoading(false);
		}
	};

	const formatCnpj = (value: string) => {
		const digits = value.replace(/\D/g, "").slice(0, 14);
		const parts = [
			digits.slice(0, 2),
			digits.slice(2, 5),
			digits.slice(5, 8),
			digits.slice(8, 12),
			digits.slice(12, 14),
		].filter(Boolean);
		if (parts.length <= 1) return parts[0] || "";
		if (parts.length === 2) return `${parts[0]}.${parts[1]}`;
		if (parts.length === 3) return `${parts[0]}.${parts[1]}.${parts[2]}`;
		if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}/${parts[3]}`;
		return `${parts[0]}.${parts[1]}.${parts[2]}/${parts[3]}-${parts[4]}`;
	};

	const formatCep = (value: string) => {
		const digits = value.replace(/\D/g, "").slice(0, 8);
		if (digits.length <= 5) return digits;
		return `${digits.slice(0, 5)}-${digits.slice(5)}`;
	};

	useEffect(() => {
		loadTransportadoras();
	}, []);

	const handleSave = async () => {
		if (!form.name.trim()) return;
		setSaving(true);
		try {
			const payload = {
				name: form.name.trim(),
				cnpj: form.cnpj.trim() || null,
				endereco: form.endereco.trim() || null,
				numero: form.numero.trim() || null,
				bairro: form.bairro.trim() || null,
				cidade: form.cidade.trim() || null,
				cep: form.cep.trim() || null,
			};

			if (editingId) {
				await fetch("/api/companies", {
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ id: editingId, ...payload }),
				});
			} else {
				await fetch("/api/companies", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify(payload),
				});
			}

			setForm({
				name: "",
				cnpj: "",
				endereco: "",
				numero: "",
				bairro: "",
				cidade: "",
				cep: "",
			});
			setEditingId(null);
			await loadTransportadoras();
		} finally {
			setSaving(false);
		}
	};

	const handleEdit = (transportadora: any) => {
		setEditingId(transportadora.id);
		setForm({
			name: transportadora.name || "",
			cnpj: transportadora.cnpj || "",
			endereco: transportadora.endereco || "",
			numero: transportadora.numero || "",
			bairro: transportadora.bairro || "",
			cidade: transportadora.cidade || "",
			cep: transportadora.cep || "",
		});
	};

	const handleCancelEdit = () => {
		setEditingId(null);
		setForm({
			name: "",
			cnpj: "",
			endereco: "",
			numero: "",
			bairro: "",
			cidade: "",
			cep: "",
		});
	};

	return (
		<div className="space-y-6">
			<div>
				<h1 className="text-2xl font-bold">Cadastro de Transportadora</h1>
				<p className="text-sm text-slate-600">Gerencie transportadoras cadastradas no sistema.</p>
			</div>

			<Card>
				<CardHeader>
					<CardTitle>{editingId ? "Editar Transportadora" : "Nova Transportadora"}</CardTitle>
				</CardHeader>
				<CardContent className="space-y-2">
					<Input
						placeholder="Nome da transportadora"
						value={form.name}
						onChange={(e) => setForm({ ...form, name: e.target.value })}
					/>
					<Input
						placeholder="CNPJ"
						value={form.cnpj}
						onChange={(e) => setForm({ ...form, cnpj: formatCnpj(e.target.value) })}
					/>
					<Input
						placeholder="Endereço"
						value={form.endereco}
						onChange={(e) => setForm({ ...form, endereco: e.target.value })}
					/>
					<div className="grid gap-2 sm:grid-cols-2">
						<Input
							placeholder="Número"
							value={form.numero}
							onChange={(e) => setForm({ ...form, numero: e.target.value })}
						/>
						<Input
							placeholder="Bairro"
							value={form.bairro}
							onChange={(e) => setForm({ ...form, bairro: e.target.value })}
						/>
					</div>
					<div className="grid gap-2 sm:grid-cols-2">
						<Input
							placeholder="Cidade"
							value={form.cidade}
							onChange={(e) => setForm({ ...form, cidade: e.target.value })}
						/>
						<Input
							placeholder="CEP"
							value={form.cep}
							onChange={(e) => setForm({ ...form, cep: formatCep(e.target.value) })}
						/>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button onClick={handleSave} disabled={saving || !form.name.trim()}>
							{saving ? "Salvando..." : editingId ? "Atualizar" : "Salvar"}
						</Button>
						{editingId ? (
							<Button type="button" variant="outline" onClick={handleCancelEdit}>
								Cancelar
							</Button>
						) : null}
					</div>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Transportadoras Cadastradas</CardTitle>
				</CardHeader>
				<CardContent>
					{loading ? (
						<p className="text-sm text-slate-600">Carregando...</p>
					) : transportadoras.length === 0 ? (
						<p className="text-sm text-slate-600">Nenhuma transportadora cadastrada.</p>
					) : (
						<ul className="space-y-3">
							{transportadoras.map((t) => (
								<li key={t.id} className="text-sm">
									<div className="flex flex-wrap items-start justify-between gap-2">
										<div>
											<div className="font-semibold">
												{t.name}
												{t.cnpj ? `: ${t.cnpj}` : ""}
											</div>
											<div className="text-slate-600">
												{[t.endereco, t.numero, t.bairro].filter(Boolean).join(", ")}
												{t.cidade || t.cep ? " - " : ""}
												{[t.cidade, t.cep].filter(Boolean).join(" / ")}
											</div>
										</div>
										<Button type="button" variant="outline" size="sm" onClick={() => handleEdit(t)}>
											Editar
										</Button>
									</div>
								</li>
							))}
						</ul>
					)}
				</CardContent>
			</Card>
		</div>
	);
}
