/**
 * Cria uma empresa padrão no banco de dados.
 * Vincula à primeira organização encontrada (ou sem organização se não houver nenhuma).
 *
 * Uso: node scripts/seed-company.cjs
 */

const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()

async function main() {
  // Busca a primeira organização disponível
  const org = await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } })

  if (!org) {
    console.warn('Nenhuma organização encontrada. A empresa será criada sem vínculo de organização.')
  } else {
    console.log(`Organização encontrada: ${org.name} (${org.id})`)
  }

  const dadosEmpresa = {
    name: 'MINHA EMPRESA LTDA',
    cnpj: '00.000.000/0001-00',
    ie: '',
    endereco: 'Rua Example',
    numero: '100',
    bairro: 'Centro',
    cidade: 'Cacoal',
    uf: 'RO',
    cep: '76963-000',
    telefone: '(69) 3000-0000',
    email: 'contato@minhaempresa.com.br',
    banco: 'SICOOB – 756',
    agencia: '0000',
    conta: '000.000-0',
    pix: '00.000.000/0001-00',
    representanteNome: 'NOME DO REPRESENTANTE',
    representanteNacionalidade: 'BRASILEIRO',
    representanteEstadoCivil: 'SOLTEIRO',
    representanteRg: '000000',
    representanteRgOrgao: 'SESDC RO',
    representanteCpf: '000.000.000-00',
    representanteCargo: 'PROPRIETÁRIO',
    representanteTelefone: '(69) 90000-0000',
    representanteEndereco: 'Rua Example, 100, Centro, 76963-000, Cacoal/RO',
    validadeProposta: '60',
    isActive: true,
    organizationId: org?.id ?? null,
  }

  // Verifica se já existe uma empresa com esse CNPJ na organização
  const existing = await prisma.company.findFirst({
    where: {
      cnpj: dadosEmpresa.cnpj,
      organizationId: dadosEmpresa.organizationId,
    },
  })

  if (existing) {
    console.log(`Empresa com CNPJ ${dadosEmpresa.cnpj} já existe (id: ${existing.id}). Nenhuma ação realizada.`)
    return
  }

  const empresa = await prisma.company.create({ data: dadosEmpresa })

  console.log(`\nEmpresa criada com sucesso!`)
  console.log(`  ID   : ${empresa.id}`)
  console.log(`  Nome : ${empresa.name}`)
  console.log(`  CNPJ : ${empresa.cnpj}`)
  console.log(`\nAtualize os dados em: /companies`)
}

main()
  .catch((e) => {
    console.error('Erro ao criar empresa padrão:', e)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
