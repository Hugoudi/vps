"use client";

import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

/**
 * e-CNPJ — stub pronto para ativação.
 *
 * Para ativar:
 * 1. Habilite "ecnpjEnabled" em /admin/feature-flags
 * 2. Escolha um provedor de assinatura digital:
 *    - BirdSign (https://birdsign.com.br)
 *    - SafeSign (https://safesign.com.br)
 *    - DocuSign Gov (https://docusign.com/solutions/government)
 * 3. Implemente upload do certificado A1 (.pfx) e armazenamento seguro
 * 4. Integre assinatura nos PDFs de proposta (/proposals → gerar PDF)
 */
export default function ECnpjPage() {
  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="Assinatura Digital e-CNPJ"
        subtitle="Configure o certificado digital para assinar documentos licitatórios"
        breadcrumbs={[
          { label: "Início", href: "/" },
          { label: "Configuração", href: "/config" },
          { label: "e-CNPJ" },
        ]}
      />

      {/* Banner */}
      <Card className="border-green-200 bg-green-50">
        <CardContent className="p-4 flex items-start gap-3">
          <span className="text-2xl shrink-0">🖊️</span>
          <div>
            <p className="font-semibold text-green-800 text-sm">Feature em desenvolvimento</p>
            <p className="text-xs text-green-700 mt-0.5 leading-relaxed">
              Assinatura digital via e-CNPJ A1/A3 eliminará a necessidade de assinatura física
              em propostas, declarações e outros documentos licitatórios. Habilite em{" "}
              <code className="bg-green-100 px-1 rounded">/admin/feature-flags</code> para ativar.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2 opacity-50 pointer-events-none select-none">
        {/* Upload do certificado */}
        <Card>
          <CardContent className="p-5 space-y-4">
            <p className="font-semibold text-sm text-slate-700">Certificado e-CNPJ</p>

            <div className="border-2 border-dashed border-slate-300 rounded-lg p-8 text-center">
              <div className="text-3xl mb-2">📂</div>
              <p className="text-sm font-medium text-slate-600">Arraste o arquivo .pfx aqui</p>
              <p className="text-xs text-slate-400 mt-1">Certificado A1 — formato .pfx ou .p12</p>
              <Button className="mt-4" size="sm" disabled>
                Selecionar arquivo
              </Button>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600">Senha do certificado</label>
              <input
                type="password"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                placeholder="••••••••"
                disabled
              />
              <p className="text-xs text-slate-400 mt-1">
                A senha é usada apenas no momento da assinatura e não é armazenada.
              </p>
            </div>

            <Button disabled>Instalar certificado</Button>
          </CardContent>
        </Card>

        {/* Informações do certificado */}
        <Card>
          <CardContent className="p-5 space-y-4">
            <p className="font-semibold text-sm text-slate-700">Status do certificado</p>

            <div className="space-y-3">
              {[
                { label: "Tipo",       value: "—" },
                { label: "CNPJ",       value: "—" },
                { label: "Titular",    value: "—" },
                { label: "Validade",   value: "—" },
                { label: "Emissor",    value: "—" },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-center justify-between py-1 border-b border-slate-100 last:border-0">
                  <span className="text-xs text-slate-500">{label}</span>
                  <span className="text-xs font-medium text-slate-700">{value}</span>
                </div>
              ))}
            </div>

            <div className="pt-2">
              <p className="text-sm font-medium text-slate-700 mb-2">Documentos a assinar</p>
              {[
                "Propostas comerciais (.pdf)",
                "Declaração de ME/EPP",
                "Declaração de habilitação",
                "Procuração eletrônica",
              ].map((doc) => (
                <label key={doc} className="flex items-center gap-2 text-xs text-slate-600 py-1 cursor-pointer">
                  <input type="checkbox" defaultChecked disabled />
                  {doc}
                </label>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Provedores */}
      <Card>
        <CardContent className="p-5">
          <p className="text-sm font-semibold text-slate-700 mb-3">Provedores de PKI compatíveis</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { name: "BirdSign",     desc: "API REST simples, homologado ICP-Brasil.", url: "https://birdsign.com.br" },
              { name: "SafeSign",     desc: "SDK para A3 USB token e cartão.",          url: "https://safesign.com.br" },
              { name: "DocuSign Gov", desc: "Enterprise. Integração com portais gov.",  url: "https://docusign.com" },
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
