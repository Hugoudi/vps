/**
 * Seed para criar usuário de teste com NEW COMPANY INFORMÁTICA LTDA ME
 * CNPJ: 05.207.997/0001-79
 */

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Criando seed para NEW COMPANY INFORMÁTICA LTDA ME...\n');

  const cnpj = '05207997000179';
  const email = 'teste@newcompany.com.br';
  const password = 'senha123';

  try {
    // 1. Verifica se a organização já existe
    let org = await prisma.organization.findFirst({
      where: { cnpj },
    });

    if (org) {
      console.log('✅ Organização já existe:', org.name);
    } else {
      // Cria a organização
      org = await prisma.organization.create({
        data: {
          cnpj,
          name: 'NEW COMPANY INFORMÁTICA LTDA ME',
          slug: 'new-company-informatica',
          plan: 'PROFESSIONAL',
          status: 'ACTIVE',
          trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 dias
        },
      });
      console.log('✅ Organização criada:', org.name);
    }

    // 2. Verifica se o usuário já existe
    let user = await prisma.user.findFirst({
      where: { email },
    });

    if (user) {
      console.log('✅ Usuário já existe:', user.email);
    } else {
      // Cria o usuário
      const hashedPassword = await bcrypt.hash(password, 10);
      user = await prisma.user.create({
        data: {
          email,
          name: 'Usuário Teste',
          password: hashedPassword,
          organizationId: org.id,
          role: 'ADMIN',
          emailVerifiedAt: new Date(),
        },
      });
      console.log('✅ Usuário criado:', user.email);
    }

    // 3. Cria uma sessão para login automático
    const sessionToken = `test-session-${Date.now()}`;
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 dias

    const session = await prisma.session.create({
      data: {
        id: randomUUID(),
        token: sessionToken,
        userId: user.id,
        expiresAt,
      },
    });

    console.log('✅ Sessão criada:', sessionToken);

    console.log('\n📊 Resumo:');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log('🏢 Organização:', org.name);
    console.log('📋 CNPJ:', cnpj);
    console.log('👤 Email:', email);
    console.log('🔑 Senha:', password);
    console.log('🎫 Session Token:', sessionToken);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    console.log('\n🔧 Para fazer login local:');
    console.log('1. Abra o navegador em: http://localhost:3000/login');
    console.log(`2. Email: ${email}`);
    console.log(`3. Senha: ${password}`);
    console.log('\nOu use o cookie de sessão diretamente:');
    console.log(`   sessionToken=${sessionToken}`);

  } catch (error) {
    console.error('❌ Erro:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
