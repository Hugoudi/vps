"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export default function CatalogPage() {
	const [items, setItems] = useState<any[]>([]);
	const [form, setForm] = useState({ name: "", brand: "", model: "", description: "" });

	const load = async () => {
		const res = await fetch("/api/catalog");
		const data = await res.json();
		setItems(data.products || []);
	};

	useEffect(() => {
		// eslint-disable-next-line react-hooks/set-state-in-effect
		load();
	}, []);

	const handleCreate = async () => {
		const res = await fetch("/api/catalog", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(form),
		});
		if (res.ok) {
			setForm({ name: "", brand: "", model: "", description: "" });
			await load();
		}
	};

	return (
		<div className="grid gap-4 md:grid-cols-2">
			<Card>
				<CardHeader>
					<CardTitle>Novo produto</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3 text-sm">
					<Input placeholder="Nome" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
					<div className="grid grid-cols-2 gap-2">
						<Input placeholder="Marca" value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} />
						<Input placeholder="Modelo" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
					</div>
					<Textarea
						placeholder="Descrição"
						value={form.description}
						onChange={(e) => setForm({ ...form, description: e.target.value })}
					/>
					<Button onClick={handleCreate} disabled={!form.name}>
						Salvar
					</Button>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Catálogo</CardTitle>
				</CardHeader>
				<CardContent className="space-y-2 text-sm">
					{items.length === 0 && <p className="text-slate-600">Sem produtos.</p>}
					<div className="space-y-2">
						{items.map((p) => (
							<div key={p.id} className="rounded-lg border border-gray-100 p-3">
								<div className="flex items-center justify-between">
									<div>
										<div className="font-semibold">{p.name}</div>
										<div className="text-xs text-slate-600">{p.brand} {p.model}</div>
									</div>
									<Badge>{p.id.slice(0, 6)}</Badge>
								</div>
								<p className="mt-2 text-xs text-slate-700">{p.description}</p>
							</div>
						))}
					</div>
				</CardContent>
			</Card>
		</div>
	);
}
