import Link from "next/link";
import Image from "next/image";

export const metadata = {
  title: "Direitos LGPD | LiciteAgora",
};

const ACCENT = "#f07a0a";
const DARK = "#1c3572";

export default function LgpdPage() {
  const lastUpdated = "6 de abril de 2026";

  return (
    <div className="min-h-screen" style={{ background: "linear-gradient(180deg, #f7f9fc 0%, #eef4ff 100%)" }}>
      <header className="px-6 py-6">
        <div className="max-w-4xl mx-auto flex items-center justify-between rounded-2xl border bg-white px-5 py-4 shadow-sm" style={{ borderColor: "#dbe4f0" }}>
          <Link href="/">
            <Image src="/logo_light.png" alt="LiciteAgora" width={160} height={54} className="h-10 w-auto object-contain" />
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <Link href="/termos" className="text-gray-500 hover:text-[#1c3572] transition-colors">Termos</Link>
            <Link href="/privacidade" className="text-gray-500 hover:text-[#1c3572] transition-colors">Privacidade</Link>
            <Link href="/cookies" className="text-gray-500 hover:text-[#1c3572] transition-colors">Cookies</Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 pb-14 pt-4">
        <div className="rounded-3xl border bg-white p-8 shadow-[0_20px_60px_rgba(28,53,114,0.08)] sm:p-10" style={{ borderColor: "#dbe4f0" }}>
          <div className="mb-8 text-center">
            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: ACCENT }}>
              Documento Legal
            </p>
            <h1 className="text-3xl font-bold mb-3" style={{ color: DARK }}>Direitos do Titular (LGPD)</h1>
            <p className="text-sm text-gray-500">Última atualização: {lastUpdated}</p>
          </div>

          <div className="space-y-6 text-gray-600 text-sm leading-7">
            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>1. Base legal</h2>
              <p>
                Esta página resume os direitos do titular previstos na Lei Geral de Proteção de Dados Pessoais
                (Lei nº 13.709/2018).
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>2. Seus direitos</h2>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li>Confirmação da existência de tratamento de dados.</li>
                <li>Acesso aos dados pessoais tratados.</li>
                <li>Correção de dados incompletos, inexatos ou desatualizados.</li>
                <li>Anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos.</li>
                <li>Portabilidade dos dados, quando aplicável.</li>
                <li>Informação sobre compartilhamento de dados.</li>
                <li>Revogação de consentimento, quando o tratamento depender dele.</li>
                <li>Solicitação de eliminação de dados tratados com consentimento.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>3. Como solicitar</h2>
              <p>
                Para exercer seus direitos, envie solicitação para{" "}
                <a href="mailto:contato@liciteagora.com.br" className="underline" style={{ color: ACCENT }}>
                  contato@liciteagora.com.br
                </a>
                , informando nome, e-mail cadastrado e o direito que deseja exercer.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>4. Prazos</h2>
              <p>
                As solicitações serão analisadas conforme os prazos legais e regulatórios, com retorno em prazo razoável,
                considerando a complexidade e a natureza do pedido.
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
