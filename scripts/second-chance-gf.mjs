const { prisma } = await import("../lib/db.ts");
const { sendSecondChanceEmail } = await import("../lib/email.ts");

const org = await prisma.organization.update({
  where: { id: "cmv1a6tmk0000l506gnc4fkf1" },
  data: { status: "TRIAL", trialEndsAt: new Date(Date.now() + 7 * 86400e3) },
  include: { user: true },
});
const u = org.user.find(x => x.email === "gfmeirelles.gf@gmail.com") ?? org.user[0];
const editaisNovos = await prisma.pncpNotification.count({
  where: { organizationId: org.id, createdAt: { gte: new Date("2026-10-26") } },
});
console.log(`org=${org.name} status=${org.status} trialEnds=${org.trialEndsAt.toISOString().slice(0,10)} editaisNovos=${editaisNovos}`);
await sendSecondChanceEmail({ to: u.email, name: u.name ?? org.name, editaisNovos, trialDays: 7 });
console.log("✅ email segunda chance enviado para", u.email);
await prisma.$disconnect();
