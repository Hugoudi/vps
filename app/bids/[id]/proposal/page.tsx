'use client';

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";

export default function ProposalPage({ params }: { params: { id: string } }) {
  const [proposalId, setProposalId] = useState<string | null>(null);
  const [items, setItems] = useState<any[]>([]);
  const [status, setStatus] = useState<string>("EM_PREPARACAO");
  const [loading, setLoading] = useState(false);

  const load = async () => {
    const res = await fetch(`/api/bids/${params.id}`);
    const data = await res.json();
    const proposal = data.bid.proposals[0];
    setProposalId(proposal?.id ?? null);
    setStatus(proposal?.status ?? "EM_PREPARACAO");
    setItems(proposal?.items ?? []);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, []);

  const ensureProposal = async () => {
    if (proposalId) return proposalId;
    const res = await fetch(`/api/bids/${params.id}/proposal`, { method: "POST", body: JSON.stringify({ status }) });
    const data = await res.json();
    setProposalId(data.proposalId);
    await load();
    return data.proposalId as string;
  };

  const handleSuggest = async (itemId: string) => {
    setLoading(true);
    await ensureProposal();
    const res = await fetch(`/api/proposal-items/${itemId}/suggest`, { method: "POST" });
    if (res.ok) await load();
    setLoading(false);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex items-center justify-between">
          <CardTitle>Proposta</CardTitle>
          <Badge>{status}</Badge>
        </CardHeader>
        <CardContent>
          <Button onClick={ensureProposal}>Criar/Atualizar proposta</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Itens e IA Sugestão</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <THead>
              <TR>
                <TH>Descrição</TH>
                <TH>Sugestão IA</TH>
                <TH></TH>
              </TR>
            </THead>
            <TBody>
              {items.map((item) => (
                <TR key={item.id}>
                  <TD className="max-w-md text-slate-800">{item.bidItem.description}</TD>
                  <TD>
                    {item.iaSuggestion ? (
                      <div className="space-y-1 text-xs">
                        <div className="font-medium">Status: {item.iaSuggestion.status}</div>
                        <div>Confiança: {item.iaSuggestion.confidence}</div>
                        <div>Checklist: {(item.iaSuggestion.checklist || []).join(", ")}</div>
                      </div>
                    ) : (
                      <span className="text-slate-500">Sem sugestão</span>
                    )}
                  </TD>
                  <TD className="text-right">
                    <Button size="sm" variant="outline" disabled={loading} onClick={() => handleSuggest(item.id)}>
                      Gerar sugestão
                    </Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
