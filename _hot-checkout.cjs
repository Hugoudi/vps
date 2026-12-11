const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  const orgId = 'cmwkpnsrm0000kz08xpbr87s4';
  const u = await p.user.findFirst({ where: { organizationId: orgId }, orderBy: { createdAt: 'asc' } });
  const org = await p.organization.findUnique({ where: { id: orgId }, select: { name: true } });
  let j = await p.whatsJourney.findUnique({ where: { organizationId: orgId } });
  if (!j) j = await p.whatsJourney.create({ data: { organizationId: orgId, userId: u.id } });
  // "Usuário" é default do cadastro — cumprimenta pela empresa
  const pn = (u.name || '').split(' ')[0];
  const nome = /^usu[aá]rio$/i.test(pn) ? '' : pn;
  const CON = new Set(['de','da','do','das','dos','e','di','em','com']);
  const emp = String(org?.name ?? '')
    .replace(/\b(ltda|me|epp|eireli|s\/a|s\.a\.?|sa)\b\.?/gi, '').replace(/\s{2,}/g, ' ').trim()
    .split(' ').map(w => CON.has(w.toLowerCase()) ? w.toLowerCase() : (/^([A-Z]\.)+$/.test(w) || /^[A-Z]{1,3}$/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ').split(' ')
    .reduce((a, w) => (a && (a + ' ' + w).length > 24 ? a : a ? a + ' ' + w : w), '')
    .replace(/\s+(de|da|do|das|dos|e|di|em|com)$/i, '');
  const quem = nome || emp;
  const text = `Oi${quem ? `, ${quem}` : ''}! Aqui é o Gabriel, da equipe LiciteAgora. Vi que você chegou na tela de assinatura — ficou alguma dúvida no plano ou no pagamento? Posso ajudar com o que precisar, é só responder aqui.`;
  await p.whatsJourneyMessage.create({ data: { journeyId: j.id, step: 50, kind: 'hot_checkout', text } });
  console.log('enfileirado →', u.whatsappNumber, '| jornada', j.id);
  await p.$disconnect();
})();
