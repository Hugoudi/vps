import Link from "next/link";
import Image from "next/image";

export const metadata = {
  title: "Política de Cookies | LiciteAgora",
};

const ACCENT = "#f07a0a";
const DARK = "#1c3572";

export default function CookiesPage() {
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
            <Link href="/privacidade" className="text-gray-500 hover:text-[#1c3572] transition-colors">Privacidade</Link>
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
            <h1 className="text-3xl font-bold mb-3" style={{ color: DARK }}>Política de Cookies</h1>
            <p className="text-sm text-gray-500">Última atualização: {lastUpdated}</p>
          </div>

          <div className="space-y-6 text-gray-600 text-sm leading-7">
            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>1. O que são cookies</h2>
              <p>
                Cookies são pequenos arquivos armazenados no seu navegador para manter sessão, preferências e melhorar
                a experiência de navegação.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>2. Cookies utilizados</h2>
              <ul className="list-disc list-inside space-y-1 text-gray-500">
                <li>Cookies estritamente necessários para autenticação e segurança da sessão.</li>
                <li>Cookies funcionais para manter preferências básicas da plataforma.</li>
              </ul>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>3. Cookies não utilizados</h2>
              <p>
                Não utilizamos cookies de publicidade comportamental nem de rastreamento de terceiros para venda de dados.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>4. Gerenciamento</h2>
              <p>
                Você pode bloquear cookies no navegador. Nesse caso, partes da aplicação podem deixar de funcionar
                corretamente, especialmente login e sessão.
              </p>
            </section>

            <section>
              <h2 className="text-lg font-bold mb-2" style={{ color: DARK }}>5. Contato</h2>
              <p>
                Em caso de dúvidas sobre cookies, fale com a equipe em{" "}
                <a href="mailto:contato@liciteagora.com.br" className="underline" style={{ color: ACCENT }}>
                  contato@liciteagora.com.br
                </a>
                .
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
