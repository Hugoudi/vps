param([string]$file = "c:\controle\app\app\page.tsx")

$lines = [System.IO.File]::ReadAllLines($file, [System.Text.Encoding]::UTF8)

# Localiza indices (1-based)
$startIdx = -1; $endIdx = -1
for ($i = 0; $i -lt $lines.Length; $i++) {
    if ($lines[$i] -eq "function LandingPage() {" -and $startIdx -lt 0) { $startIdx = $i }
    if ($lines[$i] -eq "export default function Home() {" -and $endIdx -lt 0) { $endIdx = $i }
}

if ($startIdx -lt 0 -or $endIdx -lt 0) {
    Write-Error "Marcadores nao encontrados: start=$startIdx end=$endIdx"
    exit 1
}

Write-Host "Substituindo linhas $($startIdx+1) ate $endIdx de $($lines.Length)"

$before = $lines[0..($startIdx-1)]
$after  = $lines[$endIdx..($lines.Length-1)]

$newFn = @'
function LandingPage() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const GRAD = `linear-gradient(135deg, ${ACCENT} 0%, #f0b860 100%)`;

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "#030b18", color: "white" }}>

      {/* ======= HEADER ======= */}
      <header
        className="sticky top-0 z-50"
        style={{ background: "rgba(3,11,24,0.85)", backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)", borderBottom: "1px solid rgba(255,255,255,0.07)" }}
      >
        <div className="max-w-7xl mx-auto px-6 flex items-center justify-between h-16">
          <Link href="/"><Image src="/Logo.png" alt="Logo" width={140} height={48} className="h-8 w-auto object-contain" priority /></Link>
          <nav className="hidden md:flex items-center gap-8">
            {([["Módulos","#modulos"],["Como Funciona","#processo"],["Segurança","#seguranca"],["Preços","#precos"],["Apresentação","/apresentacao"]] as [string,string][]).map(([l,h]) => (
              <a key={l} href={h} className="text-sm text-gray-400 hover:text-white transition-colors">{l}</a>
            ))}
          </nav>
          <div className="hidden md:flex items-center gap-3">
            <Link href="/login"><button className="text-sm text-gray-400 hover:text-white transition-colors px-4 py-2">Entrar</button></Link>
            <Link href="/signup">
              <button className="px-5 py-2 rounded-lg text-sm font-semibold text-black transition-all hover:opacity-90" style={{ background: GRAD }}>
                Começar Grátis
              </button>
            </Link>
          </div>
          <button className="md:hidden text-white" onClick={() => setMobileOpen(!mobileOpen)}>
            {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
        {mobileOpen && (
          <div className="md:hidden border-t px-6 py-4 flex flex-col gap-4" style={{ background: "#030b18", borderColor: "rgba(255,255,255,0.07)" }}>
            {([["Módulos","#modulos"],["Como Funciona","#processo"],["Segurança","#seguranca"],["Preços","#precos"],["Apresentação","/apresentacao"]] as [string,string][]).map(([l,h]) => (
              <a key={l} href={h} className="text-gray-400 hover:text-white text-sm" onClick={() => setMobileOpen(false)}>{l}</a>
            ))}
            <div className="flex gap-3 pt-2 border-t border-white/10">
              <Link href="/login" className="flex-1"><button className="w-full px-4 py-2 rounded-lg border border-white/15 text-sm text-white">Entrar</button></Link>
              <Link href="/signup" className="flex-1"><button className="w-full px-4 py-2 rounded-lg text-sm font-semibold text-black" style={{ background: GRAD }}>Começar</button></Link>
            </div>
          </div>
        )}
      </header>

      {/* ======= HERO ======= */}
      <section className="relative overflow-hidden flex items-center" style={{ background: "#030b18", minHeight: "100vh" }}>
        {/* Glow orbs */}
        <div className="pointer-events-none absolute" style={{ top: "-300px", left: "-200px", width: "700px", height: "700px", borderRadius: "50%", background: "radial-gradient(circle, rgba(200,150,62,0.10) 0%, transparent 65%)" }} />
        <div className="pointer-events-none absolute" style={{ bottom: "-200px", right: "-100px", width: "600px", height: "600px", borderRadius: "50%", background: "radial-gradient(circle, rgba(59,130,246,0.07) 0%, transparent 65%)" }} />
        <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: "radial-gradient(rgba(200,150,62,0.045) 1px, transparent 1px)", backgroundSize: "40px 40px" }} />

        <div className="relative z-10 max-w-5xl mx-auto px-6 text-center py-32 w-full">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-medium tracking-wide mb-8" style={{ background: "rgba(200,150,62,0.09)", border: "1px solid rgba(200,150,62,0.22)", color: ACCENT }}>
            <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: ACCENT }} />
            Especialista em Licitações Públicas · PNCP Nativo
          </div>

          {/* Headline */}
          <h1 className="text-5xl md:text-[72px] font-black text-white mb-6 leading-[1.08] tracking-tight">
            Mais licitações ganhas.<br />
            <span style={{ background: `linear-gradient(120deg, ${ACCENT} 0%, #f0c87a 55%, ${ACCENT} 100%)`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
              Com a metade do esforço.
            </span>
          </h1>

          {/* Subtitle */}
          <p className="text-lg md:text-xl text-gray-400 mb-10 max-w-2xl mx-auto leading-relaxed">
            Da descoberta no PNCP ao controle de empenhos — todo o ciclo licitatório em uma única plataforma com IA jurídica integrada.
          </p>

          {/* CTAs */}
          <div className="flex flex-wrap justify-center gap-4 mb-16">
            <Link href="/signup">
              <button className="px-8 py-4 rounded-xl text-black font-bold text-base flex items-center gap-2 hover:opacity-90 transition-all" style={{ background: GRAD, boxShadow: "0 8px 32px rgba(200,150,62,0.28)" }}>
                Começar Gratuitamente — 14 dias grátis <ArrowRight className="w-4 h-4" />
              </button>
            </Link>
            <Link href="/apresentacao">
              <button className="px-8 py-4 rounded-xl text-white font-semibold text-base transition-all hover:bg-white/5" style={{ border: "1px solid rgba(255,255,255,0.14)" }}>
                Ver Apresentação
              </button>
            </Link>
          </div>

          {/* Stats strip */}
          <div className="grid grid-cols-3 max-w-md mx-auto gap-6 pt-8" style={{ borderTop: "1px solid rgba(255,255,255,0.07)" }}>
            {([["14 dias","trial gratuito, sem cartão"],["100%","baseado no edital real"],["15+","módulos integrados"]] as [string,string][]).map(([num,label]) => (
              <div key={label} className="text-center">
                <p className="text-2xl md:text-3xl font-black" style={{ background: `linear-gradient(135deg, ${ACCENT}, #f0c87a)`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>{num}</p>
                <p className="text-xs text-gray-600 mt-1 leading-snug">{label}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-32 pointer-events-none" style={{ background: "linear-gradient(transparent, #030b18)" }} />
      </section>

      {/* ======= PORTAIS STRIP ======= */}
      <section className="py-8 border-y" style={{ background: "#07101d", borderColor: "rgba(255,255,255,0.06)" }}>
        <div className="max-w-7xl mx-auto px-6">
          <p className="text-center text-xs text-gray-700 uppercase tracking-widest mb-5">Compatível com os principais portais de licitação</p>
          <div className="flex flex-wrap justify-center gap-3">
            {portais.map((portal) => (
              <div key={portal.name} className="h-10 px-4 rounded-xl flex items-center gap-2.5 transition-all cursor-default" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}
                onMouseEnter={(e) => (e.currentTarget.style.borderColor = "rgba(200,150,62,0.25)")}
                onMouseLeave={(e) => (e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)")}
              >
                <img src={portal.logo} alt={portal.name} className="h-5 w-5 object-contain" style={{ filter: "grayscale(1) opacity(0.55)" }} referrerPolicy="no-referrer"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                />
                <span className="text-xs font-medium text-gray-400">{portal.name}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ======= MÓDULOS ======= */}
      <section id="modulos" className="py-28" style={{ background: "#030b18" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="text-xs uppercase tracking-widest font-semibold mb-3" style={{ color: ACCENT }}>PLATAFORMA COMPLETA</p>
            <h2 className="text-4xl md:text-5xl font-black text-white mb-4 leading-tight">Tudo que você precisa.<br /><span className="text-gray-600">Em um só lugar.</span></h2>
            <p className="text-gray-500 max-w-xl mx-auto text-sm">Módulos construídos para funcionar em conjunto, cobrindo o ciclo completo do processo licitatório.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {modules.map((m) => {
              const Icon = m.icon;
              return (
                <div key={m.num} className="group p-6 rounded-2xl transition-all duration-200 hover:-translate-y-1 cursor-default" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "rgba(200,150,62,0.28)")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)")}
                >
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-4" style={{ background: "rgba(200,150,62,0.09)" }}>
                    <Icon className="w-5 h-5" style={{ color: ACCENT }} />
                  </div>
                  <span className="text-xs font-bold" style={{ color: "rgba(200,150,62,0.45)" }}>{m.num}</span>
                  <h3 className="font-bold text-white mt-1 mb-2 text-sm">{m.title}</h3>
                  <p className="text-xs text-gray-600 leading-relaxed">{m.desc}</p>
                </div>
              );
            })}
          </div>
          <div className="text-center mt-10">
            <Link href="/apresentacao">
              <button className="px-6 py-3 rounded-xl text-sm text-gray-500 hover:text-white transition-all inline-flex items-center gap-2" style={{ border: "1px solid rgba(255,255,255,0.09)" }}>
                Ver todos os 15 módulos <ChevronRight className="w-4 h-4" />
              </button>
            </Link>
          </div>
        </div>
      </section>

      {/* ======= COMO FUNCIONA ======= */}
      <section id="processo" className="py-28" style={{ background: "#07101d" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="text-xs uppercase tracking-widest font-semibold mb-3" style={{ color: ACCENT }}>CICLO COMPLETO</p>
            <h2 className="text-4xl md:text-5xl font-black text-white mb-4 leading-tight">Do edital<br /><span className="text-gray-600">ao empenho.</span></h2>
            <p className="text-gray-500 max-w-xl mx-auto text-sm">4 etapas integradas para que nenhuma oportunidade seja perdida.</p>
          </div>
          <div className="grid md:grid-cols-4 gap-6 relative">
            {steps.map((s, i) => (
              <div key={s.num} className="relative">
                {i < steps.length - 1 && (
                  <div className="hidden md:block absolute top-8 left-[calc(50%+2.5rem)] right-0 h-px" style={{ background: `linear-gradient(90deg, rgba(200,150,62,0.35), transparent)` }} />
                )}
                <div className="text-center">
                  <div className="w-16 h-16 rounded-2xl mx-auto mb-4 flex items-center justify-center text-2xl font-black relative z-10" style={{ background: "rgba(200,150,62,0.09)", border: "1px solid rgba(200,150,62,0.22)", color: ACCENT }}>
                    {s.num}
                  </div>
                  <h3 className="font-bold text-white mb-2 text-sm">{s.title}</h3>
                  <p className="text-xs text-gray-600 leading-relaxed">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ======= IA ======= */}
      <section className="py-28" style={{ background: "#030b18" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-16 items-center">
            <div>
              <p className="text-xs uppercase tracking-widest font-semibold mb-3" style={{ color: ACCENT }}>ANÁLISE COM IA</p>
              <h2 className="text-4xl md:text-5xl font-black text-white mb-5 leading-tight">
                Análise jurídica<br />
                <span style={{ background: `linear-gradient(120deg, ${ACCENT}, #f0c87a)`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                  em segundos.
                </span>
              </h2>
              <p className="text-gray-500 mb-8 leading-relaxed text-sm">Cada edital analisado gera um parecer completo organizado em blocos temáticos — para que sua equipe tome decisões com segurança e agilidade.</p>
              <div className="space-y-2">
                {([
                  ["01","Resumo Executivo","Visão geral com os dados essenciais do processo"],
                  ["02","Pontos de Atenção","Riscos e critérios que podem impactar sua participação"],
                  ["03","Proposta Comercial","Requisitos de precificação e obrigações contratuais"],
                  ["04","Habilitação","Documentos exigidos para habilitação no certame"],
                  ["05","Checklist Prático","Resumo acionável de todas as etapas do processo"],
                  ["06","Análise Jurídica","Avaliação das cláusulas e condições do edital"],
                  ["07","Estratégia Competitiva","Orientações para maximizar competitividade"],
                  ["08","Itens do Certame","Tabela de itens com descrições e quantidades"],
                ] as [string,string,string][]).map(([num,title,desc]) => (
                  <div key={num} className="flex gap-3 px-4 py-3 rounded-xl transition-all" style={{ border: "1px solid rgba(255,255,255,0.05)" }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(255,255,255,0.02)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <span className="text-xs font-bold shrink-0 mt-0.5" style={{ color: "rgba(200,150,62,0.45)" }}>{num}</span>
                    <div>
                      <p className="text-sm font-semibold text-white">{title}</p>
                      <p className="text-xs text-gray-600 mt-0.5">{desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-3xl p-8" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)" }}>
              <div className="text-center mb-8">
                <div className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center" style={{ background: "rgba(200,150,62,0.09)", border: "1px solid rgba(200,150,62,0.18)" }}>
                  <Upload className="w-7 h-7" style={{ color: ACCENT }} />
                </div>
                <h3 className="font-black text-white text-lg mb-2">Segurança e Confiabilidade</h3>
                <p className="text-gray-600 text-xs">Resultados consistentes, rastreabilidade total e zero tolerância a omissões</p>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center mb-6">
                {["Alta Precisão","Rastreável","Zero Omissão"].map((l) => (
                  <div key={l} className="p-3 rounded-xl" style={{ background: "rgba(200,150,62,0.05)", border: "1px solid rgba(200,150,62,0.13)" }}>
                    <CheckCircle className="w-4 h-4 mx-auto mb-1.5" style={{ color: ACCENT }} />
                    <p className="text-xs text-gray-500">{l}</p>
                  </div>
                ))}
              </div>
              <div className="p-4 rounded-xl mb-6" style={{ background: "rgba(200,150,62,0.04)", border: "1px solid rgba(200,150,62,0.11)" }}>
                <p className="text-xs font-semibold mb-3" style={{ color: ACCENT }}>O que a análise cobre:</p>
                <ol className="space-y-2">
                  {[
                    "Objeto, modalidade e critério de julgamento",
                    "Requisitos técnicos e de habilitação",
                    "Exigências de proposta e documentação",
                    "Cláusulas, prazos e condições contratuais",
                  ].map((item, i) => (
                    <li key={i} className="text-xs text-gray-600 flex gap-2">
                      <span style={{ color: ACCENT }}>{i + 1}.</span> {item}
                    </li>
                  ))}
                </ol>
              </div>
              <Link href="/signup">
                <button className="w-full py-3 rounded-xl font-bold text-black text-sm hover:opacity-90 transition-all" style={{ background: GRAD }}>
                  Enviar Edital para Análise
                </button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ======= SEGURANÇA ======= */}
      <section id="seguranca" className="py-28" style={{ background: "#07101d" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="text-xs uppercase tracking-widest font-semibold mb-3" style={{ color: ACCENT }}>INFRAESTRUTURA</p>
            <h2 className="text-4xl md:text-5xl font-black text-white mb-4 leading-tight">Segurança<br /><span className="text-gray-600">de nível empresarial.</span></h2>
            <p className="text-gray-500 max-w-xl mx-auto text-sm">Construído com as melhores práticas para proteger dados sensíveis de licitações.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {securityFeatures.map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="p-6 rounded-2xl transition-all duration-200 hover:-translate-y-1" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "rgba(200,150,62,0.25)")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)")}
                >
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center mb-4" style={{ background: "rgba(200,150,62,0.09)" }}>
                    <Icon className="w-5 h-5" style={{ color: ACCENT }} />
                  </div>
                  <h3 className="text-sm font-bold text-white mb-1">{s.title}</h3>
                  <p className="text-xs text-gray-600">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ======= DEMO PNCP ======= */}
      <PncpDemoSection />

      {/* ======= PREÇOS ======= */}
      <section id="precos" className="py-28" style={{ background: "#030b18" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="text-xs uppercase tracking-widest font-semibold mb-3" style={{ color: ACCENT }}>PLANOS</p>
            <h2 className="text-4xl md:text-5xl font-black text-white mb-4 leading-tight">Oferta de Lançamento<br /><span className="text-gray-600">· Early Access</span></h2>
            <p className="text-gray-500 mb-8 text-sm">14 dias de trial gratuito. Sem cartão de crédito. Cancele quando quiser.</p>
            <div className="max-w-sm mx-auto p-4 rounded-2xl" style={{ background: "rgba(200,150,62,0.06)", border: "1px solid rgba(200,150,62,0.18)" }}>
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-semibold text-amber-400">🔥 Vagas Fundador</span>
                <span className="text-xs font-bold text-white">Restam <span style={{ color: ACCENT }}>88</span> de 100</span>
              </div>
              <div className="w-full rounded-full h-1.5 bg-white/10">
                <div className="h-1.5 rounded-full" style={{ width: "12%", background: GRAD }} />
              </div>
              <p className="text-xs text-gray-600 mt-2">Preço travado para sempre para quem entrar agora.</p>
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {plans.map((p: any) => (
              <div key={p.name} className="p-8 rounded-2xl relative transition-all" style={{
                background: p.highlight ? "linear-gradient(135deg, rgba(200,150,62,0.07) 0%, rgba(255,255,255,0.025) 100%)" : "rgba(255,255,255,0.025)",
                border: p.highlight ? "1px solid rgba(200,150,62,0.32)" : "1px solid rgba(255,255,255,0.07)",
              }}>
                {p.highlight && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="px-4 py-1 rounded-full text-xs font-black text-black whitespace-nowrap" style={{ background: GRAD }}>{p.badge}</span>
                  </div>
                )}
                <div className="mb-6 mt-2">
                  <p className="text-xs uppercase tracking-widest text-gray-600 mb-2">{p.name}</p>
                  {p.priceAnual ? (
                    <div className="mb-1">
                      <div className="flex items-end gap-2">
                        <span className="text-4xl font-black text-white">{p.priceAnual}</span>
                        <span className="text-gray-600 text-sm pb-1">/mês</span>
                      </div>
                      <p className="text-xs text-gray-700 mt-1">cobrado anualmente · R$ 4.764/ano</p>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full inline-block mt-2" style={{ background: "rgba(200,150,62,0.1)", color: ACCENT }}>
                        Preço travado para sempre
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-end gap-1 mb-1">
                      <span className="text-4xl font-black text-white">{p.price}</span>
                      <span className="text-gray-600 text-sm pb-1">{p.period}</span>
                    </div>
                  )}
                  <p className="text-xs text-gray-600 mt-2">{p.desc}</p>
                </div>
                <ul className="space-y-2.5 mb-8">
                  {p.features.map((f: string) => (
                    <li key={f} className={`flex items-start gap-2.5 text-xs ${f.startsWith("Sem ") ? "text-gray-700" : "text-gray-400"}`}>
                      <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" style={f.startsWith("Sem ") ? { color: "#374151" } : { color: ACCENT }} />
                      {f}
                    </li>
                  ))}
                </ul>
                <Link href={p.href}>
                  <button className={`w-full py-3 rounded-xl font-bold text-sm transition-all ${p.highlight ? "text-black hover:opacity-90" : "text-gray-400 hover:text-white"}`}
                    style={p.highlight ? { background: GRAD } : { border: "1px solid rgba(255,255,255,0.11)" }}>
                    {p.cta}
                  </button>
                </Link>
              </div>
            ))}
          </div>
          <p className="text-center text-xs text-gray-700 mt-8">* Concorrentes cobram até R$ 969/mês por funcionalidades similares.</p>
        </div>
      </section>

      {/* ======= DEPOIMENTOS ======= */}
      <section className="py-28" style={{ background: "#07101d" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-16">
            <p className="text-xs uppercase tracking-widest font-semibold mb-3" style={{ color: ACCENT }}>DEPOIMENTOS</p>
            <h2 className="text-4xl md:text-5xl font-black text-white mb-4 leading-tight">O que dizem<br /><span className="text-gray-600">nossos clientes.</span></h2>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {testimonials.map((t) => (
              <div key={t.author} className="p-6 rounded-2xl transition-all duration-200 hover:-translate-y-1" style={{ background: "rgba(255,255,255,0.025)", border: "1px solid rgba(255,255,255,0.07)" }}>
                <div className="flex gap-0.5 mb-4">
                  {[1,2,3,4,5].map((s) => <Star key={s} className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />)}
                </div>
                <p className="text-sm text-gray-400 mb-6 leading-relaxed">&quot;{t.quote}&quot;</p>
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-black text-black shrink-0" style={{ background: GRAD }}>
                    {t.author.charAt(0)}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-white">{t.author}</p>
                    <p className="text-xs text-gray-600">{t.role} · {t.company}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ======= CTA FINAL ======= */}
      <section className="py-28 relative overflow-hidden" style={{ background: "#030b18" }}>
        <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 70% 55% at 50% 100%, rgba(200,150,62,0.07) 0%, transparent 70%)" }} />
        <div className="relative z-10 max-w-3xl mx-auto px-6 text-center">
          <p className="text-xs uppercase tracking-widest font-semibold mb-4" style={{ color: ACCENT }}>COMECE AGORA</p>
          <h2 className="text-4xl md:text-6xl font-black text-white mb-5 leading-tight">
            Sua gestão de licitações<br />
            <span style={{ background: `linear-gradient(120deg, ${ACCENT}, #f0c87a)`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
              começa hoje.
            </span>
          </h2>
          <p className="text-gray-500 mb-10 text-lg">14 dias grátis. Sem cartão. Configure em minutos.</p>
          <div className="flex flex-wrap justify-center gap-4">
            <Link href="/signup">
              <button className="px-10 py-4 rounded-xl text-black font-black text-base flex items-center gap-2 hover:opacity-90 transition-all" style={{ background: GRAD, boxShadow: "0 8px 40px rgba(200,150,62,0.22)" }}>
                Começar Gratuitamente <ArrowRight className="w-5 h-5" />
              </button>
            </Link>
            <Link href="/apresentacao">
              <button className="px-10 py-4 rounded-xl text-white font-semibold text-base transition-all hover:bg-white/5" style={{ border: "1px solid rgba(255,255,255,0.14)" }}>
                Ver Apresentação
              </button>
            </Link>
          </div>
        </div>
      </section>

      {/* ======= FOOTER ======= */}
      <footer className="py-16" style={{ background: "#020810", borderTop: "1px solid rgba(255,255,255,0.05)" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid md:grid-cols-4 gap-10 mb-12">
            <div>
              <Image src="/Logo.png" alt="Logo" width={140} height={48} className="h-7 w-auto object-contain mb-4 opacity-80" />
              <p className="text-xs text-gray-700 leading-relaxed">Gestão completa de licitações públicas. Da descoberta ao empenho.</p>
            </div>
            <div>
              <h4 className="text-xs font-bold text-gray-500 mb-4 uppercase tracking-widest">Navegação</h4>
              <ul className="space-y-2">
                {([["Módulos","#modulos"],["Segurança","#seguranca"],["Preços","#precos"],["Apresentação","/apresentacao"]] as [string,string][]).map(([l,h]) => (
                  <li key={l}><a href={h} className="text-xs text-gray-700 hover:text-white transition-colors">{l}</a></li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-bold text-gray-500 mb-4 uppercase tracking-widest">Produto</h4>
              <ul className="space-y-2">
                {([["Entrar","/login"],["Cadastrar","/signup"],["Recuperar Senha","/forgot-password"]] as [string,string][]).map(([l,h]) => (
                  <li key={l}><Link href={h} className="text-xs text-gray-700 hover:text-white transition-colors">{l}</Link></li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-bold text-gray-500 mb-4 uppercase tracking-widest">Fundamentação Legal</h4>
              <ul className="space-y-2">
                {["Lei nº 14.133/2021","LC 123/2006 · ME/EPP/MEI","Decreto nº 10.024/2019","PNCP e Comprasnet"].map((l) => (
                  <li key={l} className="text-xs text-gray-800">{l}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="pt-8 flex flex-col md:flex-row justify-between items-center gap-4" style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
            <p className="text-xs text-gray-800">© {new Date().getFullYear()} Controle. Todos os direitos reservados.</p>
            <p className="text-xs text-gray-800">Especialista em Licitações Públicas · Lei nº 14.133/2021</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
'@

$combined = $before + $newFn.Split("`n") + $after
[System.IO.File]::WriteAllLines($file, $combined, [System.Text.Encoding]::UTF8)
Write-Host "Concluido: $($combined.Length) linhas escritas"
