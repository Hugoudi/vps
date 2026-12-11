import "dotenv/config";
const { prisma } = await import("../lib/db.ts");
const { sendSecondChanceEmail } = await import("../lib/email.ts");
const editaisNovos = await prisma.pncpNotification.count({
  where: { organizationId: "cmv1a6tmk0000l506gnc4fkf1", createdAt: { gte: new Date("2026-10-26") } },
});
await sendSecondChanceEmail({ to: "gfmeirelles.gf@gmail.com", name: "gf cerimonial & eventos", editaisNovos, trialDays: 7 });
console.log("✅ enviado — editaisNovos =", editaisNovos);
await prisma.$disconnect();
