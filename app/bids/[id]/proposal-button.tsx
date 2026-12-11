"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

interface ProposalButtonProps {
  bidId: string;
  bidOrgao: string;
  proposalExists: boolean;
  proposalId?: string;
}

export function ProposalButton({ bidId, bidOrgao, proposalExists, proposalId }: ProposalButtonProps) {
  const router = useRouter();

  const handleClick = () => {
    if (proposalExists && proposalId) {
      router.push(`/proposals/${proposalId}`);
    } else {
      router.push(`/proposals?bidId=${bidId}`);
    }
  };

  return (
    <Button type="button" variant="outline" size="sm" onClick={handleClick}>
      {proposalExists ? "Ver Proposta" : "Gerar Proposta"}
    </Button>
  );
}
