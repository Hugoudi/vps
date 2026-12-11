"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import Link from "next/link";
import { useUser } from "@/lib/user-context";
import { Copy, RefreshCw, Check } from "lucide-react";

export default function ConfigPage() {
	const { user } = useUser();
	const isSuperAdmin = user?.isSuperAdmin ?? false;
	const bfPromo = user?.organization?.bfPromo === true;

	const [extensionToken, setExtensionToken] = useState<string | null>(null);
	const [tokenLoading, setTokenLoading] = useState(false);
	const [tokenCopied, setTokenCopied] = useState(false);

	useEffect(() => {
		fetch("/api/users/me/extension-token")
			.then((r) => r.ok ? r.json() : null)
			.then((data) => { if (data?.token) setExtensionToken(data.token); })
			.catch(() => {});

	}, []);

	async function handleGenerateToken() {
		setTokenLoading(true);
		try {
			const res = await fetch("/api/users/me/extension-token", { method: "POST" });
			const data = await res.json();
			if (data?.token) setExtensionToken(data.token);
		} finally {
			setTokenLoading(false);
		}
	}

	async function handleCopyToken() {
		if (!extensionToken) return;
		await navigator.clipboard.writeText(extensionToken);
		setTokenCopied(true);
		setTimeout(() => setTokenCopied(false), 2000);
	}

	return (
		<div className="space-y-6">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h1 className="text-2xl font-bold mb-4">Configurações</h1>
				{isSuperAdmin && (
				<Link href="/config/b">
					<Button>Backup</Button>
				</Link>
				)}
			</div>
			<div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
				<Card className={bfPromo ? "border-orange-400 ring-1 ring-orange-300" : "border-primary/40"}>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							Planos e Assinatura
							{bfPromo && <span className="text-xs font-bold bg-orange-500 text-white px-2 py-0.5 rounded-full">BLACK FRIDAY</span>}
						</CardTitle>
					</CardHeader>
					<CardContent>
						<p className="mb-2 text-sm text-slate-600">
							{bfPromo
								? "🔥 Sua condição Black Friday está ativa: Professional por R$97/mês ou R$780/ano. Válida até 30/11."
								: "Gerencie seu plano, forma de pagamento e renovação."}
						</p>
						<Link href="/config/plan">
							<Button>{bfPromo ? "Ver preço Black Friday" : "Ver Planos"}</Button>
						</Link>
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle>Token da Extensão Chrome</CardTitle>
					</CardHeader>
					<CardContent className="space-y-3">
						<p className="text-sm text-slate-600">Use este token para autenticar a extensão do Chrome com sua conta.</p>
						{extensionToken ? (
							<div className="flex gap-2">
								<Input value={extensionToken} readOnly className="font-mono text-xs" />
								<Button variant="outline" size="icon" onClick={handleCopyToken} title="Copiar token">
									{tokenCopied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
								</Button>
								<Button variant="outline" size="icon" onClick={handleGenerateToken} disabled={tokenLoading} title="Gerar novo token">
									<RefreshCw className={`h-4 w-4 ${tokenLoading ? "animate-spin" : ""}`} />
								</Button>
							</div>
						) : (
							<Button onClick={handleGenerateToken} disabled={tokenLoading} variant="outline">
								{tokenLoading ? "Gerando..." : "Gerar Token"}
							</Button>
						)}
					</CardContent>
				</Card>
								{isSuperAdmin && (
								<Card>
									<CardHeader>
										<CardTitle>Chave OpenAI</CardTitle>
									</CardHeader>
									<CardContent>
										<p className="mb-2 text-sm text-slate-600">Gerencie a chave de API da OpenAI utilizada pelo sistema.</p>
										<Link href="/settings">
											<Button variant="outline">Acessar Chave OpenAI</Button>
										</Link>
									</CardContent>
								</Card>
								)}
								{isSuperAdmin && (
								<Card>
									<CardHeader>
										<CardTitle>Prompts</CardTitle>
									</CardHeader>
									<CardContent>
										<p className="mb-2 text-sm text-slate-600">Gerencie prompts customizados para IA.</p>
										<Link href="/prompt-configs">
											<Button variant="outline">Acessar Prompts</Button>
										</Link>
									</CardContent>
								</Card>
								)}
								<Card>
									<CardHeader>
										<CardTitle>Empresas</CardTitle>
									</CardHeader>
									<CardContent>
										<p className="mb-2 text-sm text-slate-600">Gerencie empresas cadastradas no sistema.</p>
										<Link href="/config/companies">
											<Button variant="outline">Acessar Empresas</Button>
										</Link>
									</CardContent>
								</Card>
								<Card>
									<CardHeader>
										<CardTitle>Transportadoras</CardTitle>
									</CardHeader>
									<CardContent>
										<p className="mb-2 text-sm text-slate-600">Gerencie transportadoras cadastradas no sistema.</p>
										<Link href="/config/transportadoras">
											<Button variant="outline">Acessar Transportadoras</Button>
										</Link>
									</CardContent>
								</Card>
								<Card>
									<CardHeader>
										<CardTitle>Contas Bancárias</CardTitle>
									</CardHeader>
									<CardContent>
										<p className="mb-2 text-sm text-slate-600">Cadastro e gerenciamento de contas bancárias.</p>
										<Link href="/config/contas-bancarias">
											<Button variant="outline">Acessar Contas Bancárias</Button>
										</Link>
									</CardContent>
								</Card>
								<Card>
									<CardHeader>
										<CardTitle>Financeiro</CardTitle>
									</CardHeader>
									<CardContent>
										<p className="mb-2 text-sm text-slate-600">Cadastro financeiro com visão consolidada e acesso rápido.</p>
										<Link href="/config/financeiro">
											<Button variant="outline">Acessar Financeiro</Button>
										</Link>
									</CardContent>
								</Card>
				<Card>
					<CardHeader>
						<CardTitle>Usuários</CardTitle>
					</CardHeader>
					<CardContent>
						<p className="mb-2 text-sm text-slate-600">Gerencie todos os usuários do sistema.</p>
						<Link href="/config/users">
							<Button variant="outline">Acessar Usuários</Button>
						</Link>
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle>Relatórios</CardTitle>
					</CardHeader>
					<CardContent>
						<p className="mb-2 text-sm text-slate-600">Modelos e configurações de relatórios.</p>
						<Link href="/config/reports">
							<Button variant="outline">Acessar Relatórios</Button>
						</Link>
					</CardContent>
				</Card>
				{isSuperAdmin && (
				<Card>
					<CardHeader>
						<CardTitle>Backup</CardTitle>
					</CardHeader>
					<CardContent>
						<p className="mb-2 text-sm text-slate-600">Exporte e restaure configurações do sistema.</p>
						<Link href="/config/b">
							<Button variant="outline">Acessar Backup</Button>
						</Link>
					</CardContent>
				</Card>
				)}
					{isSuperAdmin && (
					<Card>
						<CardHeader>
							<CardTitle>Relatorios BI</CardTitle>
						</CardHeader>
						<CardContent>
							<p className="mb-2 text-sm text-slate-600">BI Studio para criar e fixar relatorios.</p>
							<Link href="/config/relatorios">
								<Button variant="outline">Acessar BI Studio</Button>
							</Link>
						</CardContent>
					</Card>
					)}
				{isSuperAdmin && (
				<Card>
					<CardHeader>
						<CardTitle>Audit Logs</CardTitle>
					</CardHeader>
					<CardContent>
						<p className="mb-2 text-sm text-slate-600">Histórico de ações e auditoria.</p>
						<Link href="/config/audit-logs">
							<Button variant="outline">Acessar Audit Logs</Button>
						</Link>
					</CardContent>
				</Card>
				)}
			</div>
		</div>
	);
}
