import Link from "next/link";
import Image from "next/image";

export const metadata = {
  title: "Termos de Uso e Privacidade | LiciteAgora",
};

const ACCENT = "#f07a0a";
const DARK = "#1c3572";

export default function TermosPage() {
  const lastUpdated = "11 de setembro de 2026";

  return (
    <div className="min-h-screen" style={{ background: "linear-gradient(180deg, #f7f9fc 0%, #eef4ff 100%)" }}>
      <header className="px-6 py-6">
        <div className="max-w-4xl mx-auto flex items-center justify-between rounded-2xl border bg-white px-5 py-4 shadow-sm" style={{ borderColor: "#dbe4f0" }}>
          <Link href="/">
            <Image src="/logo_light.png" alt="LiciteAgora" width={160} height={54} className="h-10 w-auto object-contain" />
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <Link href="/login" className="text-gray-500 hover:text-[#1c3572] transition-colors">Entrar</Link>
            <Link
              href="/signup"
              className="px-4 py-2 rounded-xl font-semibold text-white text-xs"
              style={{ background: ACCENT }}
            >
              Criar conta
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 pb-14 pt-4">
        <div className="rounded-3xl border bg-white p-8 shadow-[0_20px_60px_rgba(28,53,114,0.08)] sm:p-10" style={{ borderColor: "#dbe4f0" }}>
        <div className="mb-10 text-center">
          <p className="text-xs uppercase tracking-widest mb-2" style={{ color: ACCENT }}>
            Documentos Legais
          </p>
          <h1 className="text-3xl font-bold mb-3" style={{ color: DARK }}>Termos de Uso e Política de Privacidade</h1>
          <p className="text-sm text-gray-500">Última atualização: {lastUpdated}</p>
        </div>

        <div className="space-y-10 text-gray-600 text-sm leading-7">

          {/* TERMOS DE USO */}
          <section>
            <h2 className="text-xl font-bold mb-4 pb-2 border-b" style={{ color: DARK, borderColor: "#e7edf5" }}>
              1. Termos de Uso
            </h2>

            <div className="space-y-4">
              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.1 Aceitação</h3>
                <p>
                  Ao criar uma conta ou utilizar a plataforma <strong style={{ color: DARK }}>LiciteAgora</strong>, você
                  concorda integralmente com estes Termos de Uso. Caso não concorde, não utilize a plataforma.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.2 Descrição do Serviço</h3>
                <p>
                  O LiciteAgora é uma plataforma SaaS de gestão de licitações públicas destinada a fornecedores que
                  participam de processos licitatórios regulados pela Lei nº 14.133/2021 e legislação correlata.
                  O serviço inclui monitoramento do Portal Nacional de Contratações Públicas (PNCP), análise de
                  editais com inteligência artificial, gestão de propostas, atas de registro de preços e empenhos.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.3 Cadastro e Conta</h3>
                <p>
                  O usuário é responsável pela veracidade das informações fornecidas no cadastro e pela
                  confidencialidade de suas credenciais de acesso. Cada organização pode ter múltiplos usuários
                  conforme o plano contratado. É proibido compartilhar credenciais entre organizações distintas.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.4 Uso Aceitável</h3>
                <p>É vedado ao usuário:</p>
                <ul className="list-disc list-inside mt-2 space-y-1 text-gray-500">
                  <li>Utilizar a plataforma para fins ilegais ou prejudiciais a terceiros;</li>
                  <li>Tentar acessar dados de outras organizações sem autorização;</li>
                  <li>Realizar engenharia reversa, descompilar ou copiar o software;</li>
                  <li>Utilizar bots, scrapers ou automações não autorizadas;</li>
                  <li>Sobrecarregar intencionalmente a infraestrutura da plataforma.</li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.5 Planos e Pagamento</h3>
                <p>
                  O serviço é oferecido mediante assinatura de plano pago. Os preços, condições e formas de
                  pagamento estão disponíveis na página de planos e podem ser alterados mediante aviso prévio
                  de 30 dias. Não solicitamos dados de cartão de crédito no cadastro.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.6 Disponibilidade</h3>
                <p>
                  Nos esforçamos para manter a plataforma disponível 24/7, mas não garantimos disponibilidade
                  ininterrupta. Manutenções programadas serão comunicadas com antecedência. Não nos
                  responsabilizamos por perdas decorrentes de indisponibilidade temporária.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.7 Limitação de Responsabilidade</h3>
                <p>
                  As análises geradas por inteligência artificial têm caráter informativo e de apoio à decisão.
                  Não substitui consulta a profissional jurídico habilitado. O usuário é o único responsável pelas
                  decisões tomadas com base nas informações da plataforma. Nossa responsabilidade máxima
                  limita-se ao valor pago pelo usuário nos últimos 3 meses de serviço.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>1.8 Encerramento</h3>
                <p>
                  O usuário pode cancelar sua conta a qualquer momento. Reservamo-nos o direito de suspender ou
                  encerrar contas que violem estes Termos, com ou sem aviso prévio, conforme a gravidade da
                  infração.
                </p>
              </div>
            </div>
          </section>

          {/* POLÍTICA DE PRIVACIDADE */}
          <section>
            <h2 className="text-xl font-bold mb-4 pb-2 border-b" style={{ color: DARK, borderColor: "#e7edf5" }}>
              2. Política de Privacidade
            </h2>

            <div className="space-y-4">
              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>2.1 Dados Coletados</h3>
                <p>Coletamos os seguintes dados:</p>
                <ul className="list-disc list-inside mt-2 space-y-1 text-gray-500">
                  <li><strong className="text-gray-700">Cadastro:</strong> nome, e-mail, nome da empresa;</li>
                  <li><strong className="text-gray-700">Uso:</strong> licitações pesquisadas, propostas cadastradas, logs de acesso;</li>
                  <li><strong className="text-gray-700">Técnicos:</strong> endereço IP, tipo de navegador, timestamps de sessão;</li>
                  <li><strong className="text-gray-700">Pagamento:</strong> processado pelo Mercado Pago — não armazenamos dados de cartão.</li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>2.2 Uso dos Dados</h3>
                <p>Seus dados são utilizados para:</p>
                <ul className="list-disc list-inside mt-2 space-y-1 text-gray-500">
                  <li>Prestar e melhorar o serviço contratado;</li>
                  <li>Enviar alertas, notificações e comunicações operacionais;</li>
                  <li>Cumprir obrigações legais e regulatórias;</li>
                  <li>Prevenir fraudes e garantir a segurança da plataforma.</li>
                </ul>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>2.3 Compartilhamento</h3>
                <p>
                  Não vendemos ou alugamos seus dados pessoais. Compartilhamos dados apenas com:
                  provedores de infraestrutura (hospedagem, banco de dados), processadores de pagamento (Mercado Pago),
                  e quando exigido por lei ou ordem judicial.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>2.4 Segurança</h3>
                <p>
                  Adotamos medidas técnicas e organizacionais para proteger seus dados: criptografia em trânsito
                  (TLS), hash de senha (bcrypt), autenticação com código de verificação (OTP), controle de acesso
                  por organização e logs de auditoria.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>2.5 Retenção</h3>
                <p>
                  Mantemos seus dados enquanto a conta estiver ativa. Após o encerramento, os dados são
                  anonimizados ou excluídos em até 90 dias, exceto quando a retenção for exigida por lei.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>2.6 Seus Direitos (LGPD)</h3>
                <p>
                  Nos termos da Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você tem direito a:
                  acessar seus dados, corrigi-los, solicitar sua exclusão, revogar consentimentos e obter
                  informações sobre o tratamento realizado. Para exercer esses direitos, entre em contato pelo
                  e-mail abaixo.
                </p>
              </div>

              <div>
                <h3 className="font-semibold mb-1" style={{ color: DARK }}>2.7 Cookies</h3>
                <p>
                  Utilizamos cookies estritamente necessários para autenticação e funcionamento da sessão.
                  Não utilizamos cookies de rastreamento ou publicidade de terceiros.
                </p>
              </div>
            </div>
          </section>

          {/* CONTATO */}
          <section>
            <h2 className="text-xl font-bold mb-4 pb-2 border-b" style={{ color: DARK, borderColor: "#e7edf5" }}>
              3. Contato
            </h2>
            <p>
              Dúvidas sobre estes termos ou sobre o tratamento dos seus dados? Entre em contato:
            </p>
            <div className="mt-3 rounded-2xl border p-5" style={{ background: "#fbfcfe", borderColor: "#e7edf5" }}>
              <p className="font-semibold" style={{ color: DARK }}>LiciteAgora — Gestão de Licitações Públicas</p>
              <p className="mt-1 text-gray-500">CNPJ: 59.829.237/0001-22 — Hugo Vieira Alves (LiciteAgora)</p>
              <p className="text-gray-500">Sede: Cacoal/RO, CEP 76960-440</p>
              <p className="mt-1 text-gray-500">E-mail: <a href="mailto:contato@liciteagora.com.br" className="transition-colors hover:text-[#1c3572]" style={{ color: ACCENT }}>contato@liciteagora.com.br</a></p>
              <p className="text-gray-500">Foro: Comarca de Cacoal/RO</p>
            </div>
          </section>

          <p className="text-xs text-gray-400 pt-4 border-t" style={{ borderColor: "#e7edf5" }}>
            Estes termos aplicam-se a partir da data de criação da sua conta. Alterações substanciais serão
            comunicadas por e-mail com no mínimo 15 dias de antecedência.
          </p>
        </div>
        </div>
      </main>
    </div>
  );
}
