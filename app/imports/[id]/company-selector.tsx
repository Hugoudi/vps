"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";

interface Company {
  id: string;
  name: string;
}

export default function CompanySelector({
  importJobId,
  initialCompanyId,
}: {
  importJobId: string;
  initialCompanyId?: string | null;
}) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState<string>(initialCompanyId || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const loadCompanies = async () => {
      const res = await fetch("/api/companies");
      const data = await res.json();
      setCompanies(data.companies || []);
    };
    loadCompanies();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      await fetch(`/api/import-jobs/${importJobId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: companyId || null }),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
        <option value="">Selecione a empresa</option>
        {companies.map((company) => (
          <option key={company.id} value={company.id}>
            {company.name}
          </option>
        ))}
      </Select>
      <Button onClick={handleSave} disabled={saving}>
        {saving ? "Salvando..." : "Vincular Empresa"}
      </Button>
    </div>
  );
}
