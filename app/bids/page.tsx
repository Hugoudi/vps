import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";
import { formatDate } from "@/lib/utils";
import BidsTable from "@/components/bids-table";
import { PageHeader } from "@/components/ui/page-header";
import { getBidsList } from "@/lib/bids-data";

export const dynamic = "force-dynamic";

export default async function BidsPage() {
  const { bids } = await getBidsList();

  return (
    <div className="space-y-5">
      <PageHeader
        title="Licitações"
        subtitle="Lista completa de licitações importadas"
        breadcrumbs={[{ label: "Início", href: "/" }, { label: "Licitações" }]}
      />
      <Card>
        <CardHeader>
          <CardTitle>Lista de Licitações</CardTitle>
        </CardHeader>
        <CardContent>
          {bids.length === 0 && <p className="text-sm text-slate-600">Nenhuma licitação ainda.</p>}
          {bids.length > 0 && <BidsTable bids={bids} />}
        </CardContent>
      </Card>
    </div>
  );
}
