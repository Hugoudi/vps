import Link from "next/link";
import Image from "next/image";

export const metadata = {
  title: "Política de Privacidade | LiciteAgora",
  description: "Política de Privacidade do LiciteAgora em conformidade com a LGPD (Lei nº 13.709/2018) e GDPR.",
};

const ACCENT = "#f07a0a";
const DARK = "#1c3572";

export default function PrivacidadePage() {
  const lastUpdated = "11 de setembro de 2026";

  return (
    <div className="min-h-screen" style={{ background: "linear-gradient(180deg, #f7f9fc 0%, #eef4ff 100%)" }}>
      <header className="px-6 py-6">
        <div className="max-w-4xl mx-auto flex items-center justify-between rounded-2xl border bg-white px-5 py-4 shadow-sm" style={{ borderColor: "#dbe4f0" }}>
          <Link href="/">
            <Image src="/logo_light.png" alt="LiciteAgora" width={160} height={54} className="h-10 w-auto object-contain" />
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <Link href="/termos" className="text-gray-500 hover:text-[#1c3572] transition-colors">Termos</Link>
            <Link href="/cookies" className="text-gray-500 hover:text-[#1c3572] transition-colors">Cookies</Link>
            <Link href="/lgpd" className="text-gray-500 hover:text-[#1c3572] transition-colors">LGPD</Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 pb-14 pt-4">
        <div className="rounded-3xl border bg-white p-8 shadow-[0_20px_60px_rgba(28,53,114,0.08)] sm:p-10" style={{ borderColor: "#dbe4f0" }}>
          <div className="mb-8 text-center">
            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: ACCENT }}>
              Documento Legal
            </p>
            <h1 className="text-3xl font-bold mb-3" style={{ color: DARK }}>Política de Privacidade</h1>
            <p className="text-sm text-gray-500">Última atualização: {lastUpdated}</p>
          </div>

          <div className="space-y-6 text-gray-600 text-sm leading-7">
            <section>
              <p className="text-gray-500">
                Esta Política de Privacidade descreve como a plataforma LiciteAgora (&ldquo;nós&rdquo;, &ldquo;nosso&rdquo; ou &ldquo;LiciteAgora&rdquo;),
                operada por LiciteAgora (Hugo Vieira Alves, CNPJ 59.829.237/0001-22), com sede em Cacoal/RO, CEP 76960-440,
                coleta, utiliza, armazena, compartilha e protege os dados pessoais dos usuários (&ldquo;titulares&rdquo;) de seus serviços.
              </p>
              <p className="text-gray-500 mt-2">
                Este documento está em conformidade com a <strong>Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018 &mdash; LGPD)</strong>,
                com o <strong>Regulamento Geral de Proteção de Dados (GDPR &mdash; Regulamento 2016/679 da União Europeia)</strong>,
                quando aplicável a titulares residentes na União Europeia, e com o <strong>Marco Civil da Internet (Lei nº 12.965/2014)</strong>.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>1. Dados pessoais coletados</h2>
              <p className="mb-2">Coletamos as seguintes categorias de dados pessoais:</p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li><strong>Dados de identificação e cadastro:</strong> nome completo, e-mail, telefone, CPF/CNPJ, razão social, cargo e departamento.</li>
                <li><strong>Dados de empresa:</strong> CNPJ, endereço comercial, CNAE, porte da empresa e dados de faturamento informados voluntariamente.</li>
                <li><strong>Dados de uso da plataforma:</strong> licitações importadas, propostas elaboradas, documentos carregados, histórico de ações, preferências de configuração e interações com a interface.</li>
                <li><strong>Dados de documentos:</strong> editais, propostas, certidões e demais documentos carregados pelo usuário para processamento pela plataforma, incluindo análise por IA.</li>
                <li><strong>Dados técnicos:</strong> endereço IP, tipo e versão de navegador, sistema operacional, dados de geolocalização aproximada (por IP), cookies e logs de sessão.</li>
                <li><strong>Dados de pagamento:</strong> processados exclusivamente por nosso provedor de pagamentos (Mercado Pago). Não armazenamos números de cartão, códigos de segurança ou dados bancários sensíveis em nossos servidores.</li>
                <li><strong>Dados de comunicação:</strong> conteúdo de e-mails, mensagens e tickets de suporte enviados à nossa equipe.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>2. Bases legais para o tratamento</h2>
              <p className="mb-2">Tratamos dados pessoais com fundamento nas seguintes bases legais previstas no art. 7º da LGPD:</p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li><strong>Consentimento (art. 7º, I):</strong> para envio de comunicações de marketing, newsletters e alertas opcionais. O consentimento pode ser retirado a qualquer momento.</li>
                <li><strong>Execução de contrato (art. 7º, V):</strong> para prestar os serviços contratados, processar pagamentos, importar licitações e gerar análises.</li>
                <li><strong>Cumprimento de obrigação legal ou regulatória (art. 7º, II):</strong> para atender obrigações fiscais, contábeis, legais e regulatórias, inclusive do Banco Central e Receita Federal.</li>
                <li><strong>Legítimo interesse (art. 7º, IX):</strong> para melhorar a segurança da plataforma, prevenir fraudes, analisar métricas de uso e desenvolver novas funcionalidades, sempre respeitando os direitos fundamentais do titular.</li>
                <li><strong>Proteção do crédito (art. 7º, X):</strong> para verificação de crédito e prevenção de inadimplência junto a bureaus de crédito.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>3. Finalidades do tratamento</h2>
              <p className="mb-2">Os dados pessoais coletados são utilizados para as seguintes finalidades:</p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li>Criar e gerenciar a conta do usuário e autenticar o acesso à plataforma.</li>
                <li>Importar, processar e analisar dados públicos de licitações (PNCP, ComprasNet, portais estaduais e municipais).</li>
                <li>Processar editais e documentos por inteligência artificial para extração de informações, análise de riscos e geração de impugnações.</li>
                <li>Enviar alertas de novas licitações, vencimentos de documentos, empenhos, pagamentos e prazos contratuais.</li>
                <li>Permitir a gestão de propostas, certidões, ATAs, empenhos e contratos.</li>
                <li>Processar pagamentos e emitir notas fiscais.</li>
                <li>Providenciar suporte técnico e atendimento ao cliente.</li>
                <li>Melhorar a segurança, estabilidade, performance e usabilidade da plataforma.</li>
                <li>Desenvolver novas funcionalidades e produtos baseados em dados de uso agregados e anonimizados.</li>
                <li>Cumprir obrigações legais, regulatórias e contratuais.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>4. Compartilhamento de dados</h2>
              <p className="mb-2">
                Não vendemos, alugamos ou comercializamos dados pessoais. O compartilhamento ocorre apenas nas seguintes hipóteses:
              </p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li><strong>Provedores de infraestrutura:</strong> Vercel (hospedagem), Amazon Web Services (armazenamento), Google Cloud (serviços de IA), que atuam como subencarregados sob contratos com cláusulas de confidencialidade e proteção de dados.</li>
                <li><strong>Provedores de pagamento:</strong> Mercado Pago, para processamento de transações financeiras, sob conformidade PCI-DSS.</li>
                <li><strong>Provedores de e-mail:</strong> Resend, SendGrid ou similares, para envio de alertas e comunicações.</li>
                <li><strong>APIs públicas governamentais:</strong> PNCP, ComprasNet, Receita Federal, CNPJ.ws, para consulta e importação de dados públicos de licitações e dados cadastrais.</li>
                <li><strong>Provedores de IA:</strong> OpenAI, Google AI e similares, para processamento de editais e documentos, sob contratos que proíbem o uso dos dados para treinamento de modelos.</li>
                <li><strong>Obrigação legal:</strong> quando exigido por ordem judicial, requisição de autoridade competente ou obrigação legal.</li>
              </ul>
              <p className="mt-2">
                Todos os fornecedores que tratam dados pessoais atuam como <strong>operadores</strong> ou <strong>subencarregados</strong>,
                vinculados a contratos com cláusulas de proteção de dados em conformidade com o art. 39 da LGPD.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>5. Transferência internacional de dados</h2>
              <p>
                Alguns de nossos provedores de infraestrutura e serviços de IA estão localizados fora do Brasil (Estados Unidos, União Europeia).
                A transferência internacional de dados pessoais é realizada em conformidade com o art. 33 da LGPD e com cláusulas contratuais padrão (SCCs)
                aprovadas pelo ANPD, garantindo nível adequado de proteção nos países de destino. Para transferências para a União Europeia,
                observamos também as regras do GDPR para transferências internacionais (Capítulo V).
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>6. Segurança dos dados</h2>
              <p className="mb-2">
                Adotamos medidas técnicas e organizacionais para proteger os dados pessoais contra acessos não autorizados, alteração, divulgação ou destruição.
                Estas medidas incluem:
              </p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li>Criptografia de dados em trânsito (TLS 1.3 / HTTPS) e em repouso (AES-256).</li>
                <li>Autenticação com senhas hasheadas (bcrypt).</li>
                <li>Controle de acesso baseado em funções (RBAC) com princípio do menor privilégio.</li>
                <li>Monitoramento de segurança, logs de auditoria e detecção de intrusão.</li>
                <li>Backups automáticos e criptografados com retenção conforme política.</li>
                <li>Testes de segurança periódicos e revisão de código.</li>
                <li>Treinamento de equipe em proteção de dados e LGPD.</li>
              </ul>
              <p className="mt-2">
                Em caso de incidente de segurança que possa acarretar risco ou dano relevante aos titulares, comunicaremos ao ANPD e aos titulares afetados
                no prazo previsto no art. 48 da LGPD (em até 3 dias úteis).
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>7. Retenção e eliminação de dados</h2>
              <p className="mb-2">
                Mantemos os dados pessoais pelo tempo necessário para cumprir as finalidades descritas nesta política, observando os seguintes critérios:
              </p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li><strong>Dados de conta ativa:</strong> enquanto a conta estiver ativa ou enquanto necessário para prestar os serviços.</li>
                <li><strong>Dados de pagamento e fiscais:</strong> por 5 anos, conforme obrigação fiscal e contábil.</li>
                <li><strong>Logs de segurança e auditoria:</strong> por 2 anos, para fins de investigação de incidentes.</li>
                <li><strong>Dados de comunicação (suporte):</strong> por 1 ano após a resolução do ticket.</li>
                <li><strong>Dados de documentos do usuário:</strong> até a exclusão da conta ou solicitação expressa do titular.</li>
                <li><strong>Dados anonimizados:</strong> podem ser mantidos indefinidamente para fins estatísticos e de melhoria, desde que não permitam identificação do titular.</li>
              </ul>
              <p className="mt-2">
                Após o prazo de retenção, os dados são excluídos de forma segura ou anonimizados, conforme o caso.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>8. Direitos do titular (LGPD &mdash; art. 18)</h2>
              <p className="mb-2">O titular dos dados pessoais tem direito a solicitar, a qualquer momento:</p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li><strong>Confirmação de tratamento:</strong> saber se tratamos seus dados.</li>
                <li><strong>Acesso aos dados:</strong> obter cópia dos dados pessoais que possuímos.</li>
                <li><strong>Correção:</strong> solicitar a retificação de dados incompletos, inexatos ou desatualizados.</li>
                <li><strong>Anonimização, bloqueio ou eliminação:</strong> de dados desnecessários, excessivos ou tratados em desconformidade.</li>
                <li><strong>Portabilidade:</strong> receber seus dados em formato estruturado e interoperável.</li>
                <li><strong>Eliminação:</strong> solicitar a exclusão de seus dados, ressalvadas obrigações legais de retenção.</li>
                <li><strong>Informação sobre compartilhamento:</strong> saber com quem seus dados foram compartilhados.</li>
                <li><strong>Revogação do consentimento:</strong> retirar o consentimento prestado, a qualquer momento, sem afetar a licitude do tratamento anterior.</li>
                <li><strong>Oposição:</strong> opor-se ao tratamento baseado em legítimo interesse.</li>
              </ul>
              <p className="mt-2">
                Para exercer qualquer um destes direitos, envie solicitação para{" "}
                <a href="mailto:contato@liciteagora.com.br" className="underline" style={{ color: ACCENT }}>
                  contato@liciteagora.com.br
                </a>{" "}
                ou pelo formulário de contato na plataforma. Responderemos no prazo de 15 dias corridos (art. 19 da LGPD).
              </p>
              <p className="mt-2">
                O titular também pode reclamar diretamente à <strong>Autoridade Nacional de Proteção de Dados (ANPD)</strong> caso entenda que seus direitos foram violados.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>9. Cookies e tecnologias de rastreamento</h2>
              <p className="mb-2">
                Utilizamos cookies e tecnologias similares para operar a plataforma, lembrar preferências, analisar tráfego e melhorar a experiência.
                Classificamos os cookies em:
              </p>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li><strong>Essenciais:</strong> necessários para o funcionamento da plataforma (autenticação, sessão, segurança). Não podem ser desativados.</li>
                <li><strong>Analíticos:</strong> Vercel Analytics (anonimizado, agregado, sem cookies de rastreamento pessoal).</li>
              </ul>
              <p className="mt-2">
                Não utilizamos cookies de marketing, Meta Pixel, Google Ads ou rastreamento de terceiros.
                O banner exibido na primeira visita informa nossos <Link href="/termos" className="underline" style={{ color: ACCENT }}>Termos de Uso</Link> e esta Política.
                Mais detalhes em nossa <Link href="/cookies" className="underline" style={{ color: ACCENT }}>Política de Cookies</Link>.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>10. Dados de crianças e adolescentes</h2>
              <p>
                A plataforma LiciteAgora é destinada a profissionais e empresas participantes de licitações públicas, não sendo direcionada a menores de 18 anos.
                Não coletamos deliberadamente dados de crianças ou adolescentes. Caso identifiquos que dados de menores foram coletados, procederemos à exclusão imediata,
                conforme o art. 14 da LGPD e o Estatuto da Criança e do Adolescente (Lei nº 8.069/1990).
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>11. Dados sensíveis</h2>
              <p>
                Não coletamos nem tratamos dados pessoais sensíveis (origem racial, convicção religiosa, opinião política, filiação a sindicato ou organização de caráter religioso,
                filosófico ou político, dado referente à saúde, à vida sexual, à orientação sexual, dado genético ou biométrico), salvo quando estritamente necessário e com consentimento
                específico e destacado, conforme art. 11 da LGPD. Documentos carregados pelos usuários (editais, certidões) podem conter dados que, isoladamente, não são sensíveis,
                mas são tratados com o mesmo nível de proteção.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>12. Decisões automatizadas e IA</h2>
              <p>
                A plataforma utiliza inteligência artificial para processar editais, extrair informações, analisar riscos, gerar impugnações e sugerir estratégias.
                Essas funcionalidades são ferramentas de apoio à decisão e <strong>não substituem a análise humana</strong>. O usuário mantém controle total sobre as decisões tomadas
                com base nas informações geradas. Em conformidade com o art. 20 da LGPD, o titular pode solicitar a revisação de decisões tomadas unicamente com base em tratamento
                automatizado de dados.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>13. Encarregado pelo tratamento de dados (DPO)</h2>
              <p>
                Em conformidade com o art. 41 da LGPD, designamos um encarregado pelo tratamento de dados pessoais (DPO) para receber reclamações e comunicações dos titulares:
              </p>
              <ul className="list-disc list-inside space-y-1 text-gray-500 mt-2">
                <li><strong>E-mail:</strong> <a href="mailto:contato@liciteagora.com.br" className="underline" style={{ color: ACCENT }}>contato@liciteagora.com.br</a></li>
                <li><strong>Endereço:</strong> Cacoal/RO, CEP 76960-440</li>
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>14. Alterações desta política</h2>
              <p>
                Esta Política de Privacidade pode ser atualizada periodicamente para refletir mudanças em nossas práticas, serviços ou obrigações legais.
                Notificaremos os usuários sobre alterações significativas por e-mail ou por aviso destacado na plataforma. A data de &ldquo;última atualização&rdquo; no topo deste documento
                indica a versão vigente. Recomendamos a consulta periódica desta página.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>15. Disposições finais</h2>
              <p>
                Esta Política de Privacidade é parte integrante dos <Link href="/termos" className="underline" style={{ color: ACCENT }}>Termos de Uso</Link> da plataforma.
                Em caso de conflito entre este documento e os Termos de Uso, prevalecerá o mais específico em relação a proteção de dados.
                Fica eleito o foro da Comarca de Cacoal/RO para dirimir quaisquer controvérsias decorrentes desta Política.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>16. Contato</h2>
              <p>
                Para quaisquer dúvidas, solicitações ou reclamações relacionadas a esta Política de Privacidade ou ao tratamento de dados pessoais, entre em contato:
              </p>
              <ul className="list-disc list-inside space-y-1 text-gray-500 mt-2">
                <li><strong>E-mail:</strong> <a href="mailto:contato@liciteagora.com.br" className="underline" style={{ color: ACCENT }}>contato@liciteagora.com.br</a></li>
                <li><strong>ANPD:</strong> <a href="https://www.gov.br/anpd" target="_blank" rel="noopener noreferrer" className="underline" style={{ color: ACCENT }}>www.gov.br/anpd</a></li>
              </ul>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
