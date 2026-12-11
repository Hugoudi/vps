"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PromptManager } from "@/components/PromptManager";

export default function IaLab() {
  return (
    <div className="p-6 max-w-6xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>IA Lab - Teste de Prompts</CardTitle>
          <p className="text-sm text-slate-600">
            Espaço reservado para testes futuros de prompts.
          </p>
        </CardHeader>
        <CardContent>
          <p className="text-slate-600">Em desenvolvimento...</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Configurar Prompts de IA</CardTitle>
          <p className="text-sm text-slate-600 mt-2">
            Crie e gerencie prompts personalizados para uso da IA. O prompt ativo será utilizado em toda a plataforma.
          </p>
        </CardHeader>
        <CardContent>
          <PromptManager />
        </CardContent>
      </Card>
    </div>
  );
}

