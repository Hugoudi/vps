import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
for (const line of fs.readFileSync(".env.vercel-prod", "utf8").split("\n")) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)="?(.*?)"?\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const p = new PrismaClient();
const us = await p.user.findMany({
  where: { name: { contains: "flavio", mode: "insensitive" } },
  include: { organization: { include: { whatsJourney: true } } },
});
for (const u of us) {
  const dias = u.organization?.trialEndsAt ? Math.ceil((new Date(u.organization.trialEndsAt) - Date.now()) / 864e5) : null;
  console.log(JSON.stringify({
    user: u.name, email: u.email, zap: u.whatsappNumber,
    org: u.organization?.name, status: u.organization?.status, plan: u.organization?.plan, trialDias: dias,
    jornada: u.organization?.whatsJourney?.status, respondeu: !!u.organization?.whatsJourney?.repliedAt,
  }));
}
await p.$disconnect();
