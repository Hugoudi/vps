import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json({ user: null });
    }

    const userPayload: any = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      organizationId: user.organizationId,
      organization: (user as any).organization ?? null,
      emailVerifiedAt: user.emailVerifiedAt ?? null,
      whatsappNumber: (user as any).whatsappNumber ?? null,
      canViewBids: user.canViewBids,
      canCreateBids: user.canCreateBids,
      canEditBids: user.canEditBids,
      canDeleteBids: user.canDeleteBids,
      canViewProposals: user.canViewProposals,
      canCreateProposals: user.canCreateProposals,
      canEditProposals: user.canEditProposals,
      canDeleteProposals: user.canDeleteProposals,
      canViewAtas: user.canViewAtas,
      canCreateAtas: user.canCreateAtas,
      canEditAtas: user.canEditAtas,
      canDeleteAtas: user.canDeleteAtas,
      canViewCommitments: user.canViewCommitments,
      canCreateCommitments: user.canCreateCommitments,
      canEditCommitments: user.canEditCommitments,
      canDeleteCommitments: user.canDeleteCommitments,
      canAccessConfig: user.canAccessConfig,
      canManageUsers: user.canManageUsers,
      canViewHomeBids: user.canViewHomeBids,
      canViewHomeAtas: user.canViewHomeAtas,
      canViewHomeProposals: user.canViewHomeProposals,
      canViewHomeCommitments: user.canViewHomeCommitments,
      canViewHomeExpiredAtas: user.canViewHomeExpiredAtas,
      canViewHomeExpiringSoonAtas: user.canViewHomeExpiringSoonAtas,
      canViewHomePinnedReports: user.canViewHomePinnedReports,
      isSuperAdmin: (user as any).isSuperAdmin ?? false,
    };

    return NextResponse.json({ user: userPayload });
  } catch (error) {
    console.error("Erro ao buscar usuário atual:", error);
    return NextResponse.json({ user: null });
  }
}
