"use client";

import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

/**
 * Página de configuração do WhatsApp — stub pronto para ativação.
 *
 * Para ativar:
 * 1. Habilite "whatsappEnabled" em /admin/feature-flags
 * 2. Implemente GET/PATCH /api/config/whatsapp para ler/salvar as configs por org
 * 3. Integre sendWhatsApp() nos alertas (Monitor, PNCP, ATA, Certidão)
 */
export default function WhatsAppConfigPage() {
  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="Notificações WhatsApp"
        subtitle="Configure o canal de alertas por WhatsApp"
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Configuração", href: "/config" },
          { label: "WhatsApp" },
        ]}
      />

      {/* Banner de feature desabilitada */}
      <Card className="border-amber-200 bg-amber-50">
        <CardContent className="p-4 flex items-start gap-3">
          <span className="text-2xl shrink-0">💬</span>
          <div>
            <p className="font-semibold text-amber-800 text-sm">Feature em desenvolvimento</p>
            <p className="text-xs text-amber-700 mt-0.5 leading-relaxed">
              O módulo de WhatsApp está scaffolded e pronto para ativação. Habilite a feature flag
              <strong className="mx-1">whatsappEnabled</strong>
              em <code className="bg-amber-100 px-1 rounded">/admin/feature-flags</code> e configure
              as env vars <code className="bg-amber-100 px-1 rounded">WHATSAPP_API_URL</code> e{" "}
              <code className="bg-amber-100 px-1 rounded">WHATSAPP_API_TOKEN</code>.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Formulário (desabilitado até ativar a feature) */}
      <Card>
        <CardContent className="p-5 space-y-5 opacity-50 pointer-events-none select-none">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label>Provedor</Label>
              <select className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                <option>Z-API</option>
                <option>Evolution API</option>
                <option>Twilio</option>
              </select>
            </div>
            <div>
              <Label>Número padrão de envio</Label>
              <Input className="mt-1" placeholder="5511999990000" disabled />
              <p className="text-xs text-slate-500 mt-1">Formato internacional sem +</p>
            </div>
          </div>

          <div>
            <Label>URL da API</Label>
            <Input
              className="mt-1 font-mono text-xs"
              placeholder="https://api.z-api.io/instances/SEU_ID/token/SEU_TOKEN"
              disabled
            />
          </div>

          <div>
            <Label>Token de autenticação</Label>
            <Input className="mt-1" type="password" placeholder="••••••••••••••••" disabled />
          </div>

          <div className="border rounded-lg p-4 space-y-3 bg-slate-50">
            <p className="text-sm font-medium">Alertas habilitados</p>
            {[
              "Monitor de Pregão (keyword detectada)",
              "Scanner PNCP (nova licitação)",
              "ATA vencendo (7, 15, 30 dias)",
              "Certidão vencendo (7, 15, 30 dias)",
            ].map((alert) => (
              <label key={alert} className="flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" className="rounded" defaultChecked />
                {alert}
              </label>
            ))}
          </div>

          <div>
            <Label>Números para receber alertas (separados por vírgula)</Label>
            <Input
              className="mt-1"
              placeholder="5511999990000, 5521888880000"
              disabled
            />
          </div>

          <div className="pt-2">
            <Button disabled>Salvar configuração</Button>
          </div>
        </CardContent>
      </Card>

      {/* Provedores suportados */}
      <Card>
        <CardContent className="p-5">
          <p className="text-sm font-semibold text-slate-700 mb-3">Provedores suportados</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { name: "Z-API", desc: "Simples e brasileiro. R$ ~50/mês.", url: "https://z-api.io" },
              { name: "Evolution API", desc: "Open-source, self-hosted, gratuito.", url: "https://github.com/EvolutionAPI" },
              { name: "Twilio", desc: "Enterprise. USD 0,005/msg.", url: "https://twilio.com" },
            ].map((p) => (
              <div key={p.name} className="border border-slate-200 rounded-lg p-3 text-sm">
                <p className="font-semibold text-slate-800">{p.name}</p>
                <p className="text-xs text-slate-500 mt-0.5">{p.desc}</p>
                <a
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-600 hover:underline mt-1 block"
                >
                  Ver documentação →
                </a>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
