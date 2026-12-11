const { prisma } = await import("../lib/db.ts");
const u = await prisma.user.findFirst({
  where: { email: "gfmeirelles.gf@gmail.com" },
  include: { organization: true },
});
console.log(JSON.stringify({
  user: u ? { id: u.id, email: u.email, wa: u.whatsappNumber, active: u.isActive } : null,
  org: u?.organization ? { id: u.organization.id, name: u.organization.name, status: u.organization.status, trialEnds: u.organization.trialEndsAt } : null,
}, null, 2));
await prisma.$disconnect();
