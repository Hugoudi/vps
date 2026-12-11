/**
 * Cria Organization + User ADMIN a partir dos dados do SignupToken
 * quando um pagamento de signup é aprovado no Mercado Pago.
 *
 * Usada pelo webhook (fast path) e pela reconciliação (safety net) —
 * extraída do route porque route.ts não pode exportar helpers.
 */
import { prisma } from "@/lib/db";
import { logger } from "@/lib/logger";

export async function createOrgAndUserFromSignup(ref: any, payment: any) {
  const { userName, userPhone, orgName, passwordHash, email } = ref;

  const existing = await prisma.user.findFirst({ where: { email } });
  if (existing) {
    logger.info({ email }, "[signup-org] User already exists, skipping creation");
    return prisma.organization.findFirst({ where: { id: existing.organizationId! } });
  }

  const slug = orgName
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .substring(0, 60);

  let finalSlug = slug;
  let attempt = 0;
  while (await prisma.organization.findUnique({ where: { slug: finalSlug } })) {
    attempt++;
    finalSlug = `${slug}-${attempt}`;
  }

  const org = await prisma.$transaction(async (tx) => {
    const organization = await tx.organization.create({
      data: {
        name: orgName,
        slug: finalSlug,
        plan: "PROFESSIONAL",
        status: "ACTIVE",
        updatedAt: new Date(),
        mpCustomerId: payment.payer?.id ? String(payment.payer.id) : null,
        mpPaymentId: String(payment.id),
      },
    });

    await tx.user.create({
      data: {
        name: userName,
        email,
        password: passwordHash,
        role: "ADMIN",
        organizationId: organization.id,
        isActive: true,
        acceptedTermsAt: new Date(),
        emailVerifiedAt: new Date(),
        updatedAt: new Date(),
        canCreateBids: true,
        canEditBids: true,
        canDeleteBids: true,
        canCreateProposals: true,
        canEditProposals: true,
        canDeleteProposals: true,
        canCreateAtas: true,
        canEditAtas: true,
        canDeleteAtas: true,
        canCreateCommitments: true,
        canEditCommitments: true,
        canDeleteCommitments: true,
        canAccessConfig: true,
        canManageUsers: true,
      },
    });

    return organization;
  });

  logger.info({ orgId: org.id, email }, "[signup-org] Created org and user from signup");

  const { sendWelcomeEmail } = await import("@/lib/email");
  sendWelcomeEmail(email, userName, orgName).catch((e: any) =>
    logger.warn({ e: e?.message }, "[signup-org] Failed to send welcome email")
  );

  return org;
}
