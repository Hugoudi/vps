"use client";

import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

/**
 * White-Label — stub pronto para ativação.
 *
 * Para ativar:
 * 1. Habilite "whiteLabelEnabled" em /admin/feature-flags
 * 2. Adicione campos à tabela Organization (ou crie WhiteLabelConfig separada):
 *    - logoUrl: String?
 *    - primaryColor: String?
 *    - customDomain: String?
 *    - brandName: String?
 * 3. Implemente GET/PATCH /api/admin/whitelabel
 * 4. No middleware, resolva a org pelo customDomain e injete o tema no layout
 */
export default function WhiteLabelPage() {
  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="White-Label"
        subtitle="Personalize a plataforma para seus clientes"
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Admin", href: "/admin" },
          { label: "White-Label" },
        ]}
      />

      {/* Banner */}
      <Card className="border-green-200 bg-green-50">
        <CardContent className="p-4 flex items-start gap-3">
          <span className="text-2xl shrink-0">🎨</span>
          <div>
            <p className="font-semibold text-green-800 text-sm">Feature em desenvolvimento</p>
            <p className="text-xs text-green-700 mt-0.5 leading-relaxed">
              White-label permite que escritórios de assessoria ofereçam o LiciteAgora com sua
              própria identidade visual. Habilite em{" "}
              <code className="bg-green-100 px-1 rounded">/admin/feature-flags</code> quando
              estiver pronto para implementar.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Configuração (desabilitada) */}
      <div className="grid gap-5 lg:grid-cols-2 opacity-50 pointer-events-none select-none">
        {/* Identidade visual */}
        <Card>
          <CardContent className="p-5 space-y-4">
            <p className="font-semibold text-sm text-slate-700">Identidade visual</p>
            <div>
              <Label>Nome da plataforma</Label>
              <Input className="mt-1" placeholder="Minha Licitações" disabled />
            </div>
            <div>
              <Label>Logo (URL ou upload)</Label>
              <Input className="mt-1" placeholder="https://..." disabled />
            </div>
            <div>
              <Label>Cor primária</Label>
              <div className="flex gap-2 mt-1">
                <Input type="color" className="w-12 h-9 p-1 cursor-pointer" defaultValue="#1c3572" disabled />
                <Input placeholder="#1c3572" className="flex-1 font-mono text-xs" disabled />
              </div>
            </div>
            <div>
              <Label>Cor de destaque</Label>
              <div className="flex gap-2 mt-1">
                <Input type="color" className="w-12 h-9 p-1 cursor-pointer" defaultValue="#f07a0a" disabled />
                <Input placeholder="#f07a0a" className="flex-1 font-mono text-xs" disabled />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Domínio */}
        <Card>
          <CardContent className="p-5 space-y-4">
            <p className="font-semibold text-sm text-slate-700">Domínio customizado</p>
            <div>
              <Label>Domínio</Label>
              <Input className="mt-1 font-mono text-xs" placeholder="app.seuescritorio.com.br" disabled />
              <p className="text-xs text-slate-500 mt-1">
                Aponte um CNAME para o domínio da plataforma e configure o SSL.
              </p>
            </div>
            <div>
              <Label>E-mail de suporte white-label</Label>
              <Input className="mt-1" placeholder="suporte@seuescritorio.com.br" disabled />
            </div>
            <div>
              <Label>E-mail de remetente (from)</Label>
              <Input className="mt-1" placeholder="contato@seuescritorio.com.br" disabled />
              <p className="text-xs text-slate-500 mt-1">
                Requer SPF/DKIM configurado no domínio.
              </p>
            </div>
            <div className="pt-1">
              <Button disabled>Salvar configuração</Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Requisitos técnicos */}
      <Card>
        <CardContent className="p-5">
          <p className="text-sm font-semibold text-slate-700 mb-3">Requisitos técnicos para ativação</p>
          <ul className="space-y-2 text-sm text-slate-600">
            {[
              "Adicionar campos whiteLabelConfig ao schema Prisma (logoUrl, primaryColor, customDomain, brandName)",
              "Middleware: resolver org pelo customDomain via header X-Forwarded-Host",
              "Layout: injetar CSS variables de cores a partir da config da org",
              "DNS: cada cliente aponta CNAME para o domínio principal",
              "SSL: Vercel/Cloudflare configura certificados automaticamente por domínio",
              "Email: Resend suporta domínios customizados por organização",
            ].map((req, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-0.5 shrink-0 text-slate-400">→</span>
                {req}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
