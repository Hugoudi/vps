import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    // Retorna dados vazios se não autenticado (página pública)
    return NextResponse.json({ 
      user: null, 
      org: null,
      message: "Sessão não encontrada - continuando sem dados de usuário"
    });
  }

  const org = await prisma.organization.findUnique({
    where: { id: user.organizationId! },
    select: {
      id: true,
      name: true,
      onboardingOrgao: true,
      onboardingUf: true,
      trialEndsAt: true,
      status: true,
    },
  });

  if (!org) {
    return NextResponse.json({ error: "Organização não encontrada" }, { status: 404 });
  }

  return NextResponse.json({
    user: {
      name: user.name,
      email: user.email,
    },
    org: {
      name: org.name,
      onboardingOrgao: org.onboardingOrgao,
      onboardingUf: org.onboardingUf,
      status: org.status,
    },
  });
}
