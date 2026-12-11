import { writeFileSync, readFileSync } from 'fs';

const file = 'c:/controle/app/app/page.tsx';
const full = readFileSync(file, 'utf8');
const lines = full.split('\n');

const startIdx = lines.findIndex(l => l.includes('function LandingPage()'));
const endIdx   = lines.findIndex(l => l.includes('export default function Home()'));

const before = lines.slice(0, startIdx).join('\n');
const after  = lines.slice(endIdx).join('\n');

const landingFn = `function LandingPage() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const GRAD = \`linear-gradient(135deg, \${ACCENT} 0%, #f0b860 100%)\`;
  const NAVY = "#0c1120";

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
          }
        });
      },
      { threshold: 0.1 }
    );

    document.querySelectorAll(".reveal-on-scroll").forEach((el) => {
      observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "#fff", color: NAVY }}>
      <style dangerouslySetInnerHTML={{__html: \`
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(30px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-10px); }
        }
        .animate-fade-in-up {
          opacity: 0;
          animation: fadeInUp 0.8s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
        .animate-float {
          animation: float 5s ease-in-out infinite;
        }
        .reveal-on-scroll {
          opacity: 0;
          transform: translateY(30px);
          transition: opacity 0.8s cubic-bezier(0.16, 1, 0.3, 1), transform 0.8s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .reveal-on-scroll.is-visible {
          opacity: 1;
          transform: translateY(0);
        }
      \`}} />

      {/* ======= HEADER ======= */}
      <header className="animate-fade-in-up" style={{ animationDelay: "0.1s", background: "rgba(12,17,32,0.96)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", borderBottom: "1px solid rgba(255,255,255,0.06)", position: "sticky", top: 0, zIndex: 50 }}>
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
              <button className="px-5 py-2 rounded-lg text-sm font-semibold text-black hover:opacity-90 transition-all" style={{ background: GRAD }}>
                Começar Grátis
              </button>
            </Link>
          </div>
          <button className="md:hidden text-white" onClick={() => setMobileOpen(!mobileOpen)}>
            {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
        {mobileOpen && (
          <div className="md:hidden border-t px-6 py-4 flex flex-col gap-4 animate-fade-in-up" style={{ background: NAVY, borderColor: "rgba(255,255,255,0.07)" }}>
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

      {/* ======= HERO — DARK ======= */}
      <section className="relative overflow-hidden" style={{ background: NAVY, minHeight: "92vh", display: "flex", alignItems: "center" }}>
        {/* Dot grid */}
        <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: "radial-gradient(rgba(200,150,62,0.06) 1px, transparent 1px)", backgroundSize: "38px 38px" }} />
        {/* Glow */}
        <div className="pointer-events-none absolute animate-fade-in-up" style={{ animationDelay: "0.2s", top: "-280px", left: "50%", transform: "translateX(-50%)", width: "900px", height: "900px", borderRadius: "50%", background: "radial-gradient(circle, rgba(200,150,62,0.08) 0%, transparent 60%)" }} />

        <div className="relative z-10 max-w-6xl mx-auto px-6 py-28 w-full">
          <div className="max-w-3xl mx-auto text-center mb-16">
            {/* Badge */}
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold tracking-wide mb-6 animate-fade-in-up" style={{ animationDelay: "0.3s", background: "rgba(200,150,62,0.1)", border: "1px solid rgba(200,150,62,0.25)", color: ACCENT }}>
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: ACCENT }} />
              Plataforma Líder em Licitações Públicas · PNCP Nativo
            </div>

            <h1 className="text-5xl md:text-[68px] font-black text-white leading-[1.05] tracking-tight mb-6 animate-fade-in-up" style={{ animationDelay: "0.4s" }}>
              Ganhe mais licitações{" "}
              <span style={{ background: \`linear-gradient(120deg, \${ACCENT} 0%, #f5c76a 50%, \${ACCENT} 100%)\`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text", display: "inline" }}>
                com IA.
              </span>
            </h1>

            <p className="text-xl text-gray-400 mb-10 leading-relaxed max-w-2xl mx-auto animate-fade-in-up" style={{ animationDelay: "0.5s" }}>
              Da descoberta no PNCP ao controle de empenhos — ciclo completo de licitações com inteligência artificial integrada.
            </p>

            <div className="flex flex-wrap justify-center gap-4 mb-14 animate-fade-in-up" style={{ animationDelay: "0.6s" }}>
              <Link href="/signup">
                <button className="px-9 py-4 rounded-xl text-black font-bold text-base flex items-center gap-2 hover:opacity-90 hover:scale-105 transition-all" style={{ background: GRAD, boxShadow: "0 6px 28px rgba(200,150,62,0.30)" }}>
                  Testar Grátis por 14 Dias <ArrowRight className="w-4 h-4" />
                </button>
              </Link>
              <Link href="/apresentacao">
                <button className="px-9 py-4 rounded-xl text-white font-semibold text-base transition-all hover:bg-white/5 hover:scale-105" style={{ border: "1px solid rgba(255,255,255,0.14)" }}>
                  Ver Demonstração
                </button>
              </Link>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-3 gap-6 max-w-sm mx-auto pt-8 transition-all animate-fade-in-up" style={{ animationDelay: "0.7s", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
              {([["14 dias","Trial sem cartão"],["15+","Módulos integrados"],["100%","Baseado no edital real"]] as [string,string][]).map(([n,l]) => (
                <div key={l} className="text-center group">
                  <p className="text-2xl md:text-3xl font-black transition-transform group-hover:scale-110" style={{ background: \`linear-gradient(135deg, \${ACCENT}, #f5c76a)\`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>{n}</p>
                  <p className="text-xs text-gray-600 mt-1">{l}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Fake UI Preview Card */}
          <div className="max-w-4xl mx-auto rounded-2xl overflow-hidden animate-fade-in-up animate-float" style={{ animationDelay: "0.8s", border: "1px solid rgba(255,255,255,0.08)", boxShadow: "0 30px 80px rgba(0,0,0,0.5)" }}>
            <div className="flex items-center gap-2 px-4 py-3" style={{ background: "rgba(255,255,255,0.04)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="w-3 h-3 rounded-full bg-red-500/60" />
              <div className="w-3 h-3 rounded-full bg-yellow-500/60" />
              <div className="w-3 h-3 rounded-full bg-green-500/60" />
              <div className="ml-3 flex-1 rounded-md px-3 py-1 text-xs text-gray-600" style={{ background: "rgba(255,255,255,0.04)", maxWidth: "200px" }}>controle.app/bids</div>
            </div>
            <div className="p-6" style={{ background: "rgba(255,255,255,0.025)" }}>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-white font-bold text-sm">Scanner de Licitações</p>
                  <p className="text-gray-600 text-xs mt-0.5">23 novas oportunidades hoje</p>
                </div>
                <div className="flex gap-2">
                  <div className="px-3 py-1 rounded-full text-xs font-semibold hover:scale-105 transition-transform cursor-pointer" style={{ background: GRAD, color: "#000" }}>+ Nova Análise</div>
                </div>
              </div>
              <div className="space-y-2">
                {[
                  { obj: "Aquisição de equipamentos de TI — TJSP", val: "R$ 840.000", status: "Aberta", days: "3d" },
                  { obj: "Fornecimento de material de limpeza — Prefeitura de SP", val: "R$ 215.000", status: "Análise IA", days: "1d" },
                  { obj: "Serviços de manutenção predial — DETRAN-RJ", val: "R$ 1.200.000", status: "Nova", days: "5d" },
                ].map((row, i) => (
                  <div key={i} className="flex items-center justify-between px-4 py-3 rounded-xl hover:bg-white/[0.06] transition-colors cursor-pointer" style={{ background: "rgba(255,255,255,0.045)", border: "1px solid rgba(255,255,255,0.06)" }}>
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-xs font-medium truncate">{row.obj}</p>
                      <p className="text-gray-600 text-xs mt-0.5">{row.val} · Encerra em {row.days}</p>
                    </div>
                    <span className="ml-4 text-xs px-2.5 py-1 rounded-full font-semibold shrink-0" style={{
                      background: row.status === "Nova" ? "rgba(34,197,94,0.12)" : row.status === "Análise IA" ? "rgba(200,150,62,0.12)" : "rgba(59,130,246,0.12)",
                      color: row.status === "Nova" ? "#22c55e" : row.status === "Análise IA" ? ACCENT : "#60a5fa",
                    }}>{row.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-24 pointer-events-none" style={{ background: "linear-gradient(transparent, #fff)" }} />
      </section>

      {/* ======= PORTAIS — WHITE ======= */}
      <section className="reveal-on-scroll" style={{ background: "#fff", borderBottom: "1px solid #f1f5f9", paddingTop: "52px", paddingBottom: "52px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <p className="text-center text-xs text-slate-400 uppercase tracking-widest font-semibold mb-6">Compatível com os principais portais de licitação do Brasil</p>
          <div className="flex flex-wrap justify-center gap-3">
            {portais.map((portal, i) => (
              <div key={portal.name} className="reveal-on-scroll h-11 px-5 rounded-xl flex items-center gap-2.5 transition-all cursor-default hover:shadow-sm" style={{ transitionDelay: \`\${i * 0.05}s\`, background: "#f8fafc", border: "1px solid #e8ecf2" }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = ACCENT; e.currentTarget.style.color = ACCENT; e.currentTarget.style.transform = "translateY(-2px)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#e8ecf2"; e.currentTarget.style.color = "inherit"; e.currentTarget.style.transform = "translateY(0)"; }}
              >
                <img src={portal.logo} alt={portal.name} className="h-5 w-5 object-contain opacity-70" referrerPolicy="no-referrer"
                  onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                />
                <span className="text-sm font-medium text-slate-600">{portal.name}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ======= MÓDULOS — WHITE ======= */}
      <section id="modulos" className="reveal-on-scroll" style={{ background: "#fff", paddingTop: "100px", paddingBottom: "100px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-14 reveal-on-scroll">
            <p className="text-sm uppercase tracking-widest font-bold mb-3" style={{ color: ACCENT }}>PLATAFORMA COMPLETA</p>
            <h2 className="text-4xl md:text-5xl font-black mb-4 leading-tight" style={{ color: NAVY }}>
              Tudo que você precisa.<br />
              <span className="text-slate-400">Em um só lugar.</span>
            </h2>
            <p className="text-slate-500 max-w-xl mx-auto">Módulos integrados cobrindo o ciclo completo do processo licitatório.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {modules.map((m, i) => {
              const Icon = m.icon;
              return (
                <div key={m.num} className="reveal-on-scroll group p-6 rounded-2xl transition-all duration-300 hover:-translate-y-1.5 hover:shadow-xl cursor-default" style={{ transitionDelay: \`\${i * 0.1}s\`, background: "#f8fafc", border: "1px solid #e8ecf2" }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = ACCENT; e.currentTarget.style.background = "#fff"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#e8ecf2"; e.currentTarget.style.background = "#f8fafc"; }}
                >
                  <div className="w-11 h-11 rounded-xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110" style={{ background: "rgba(200,150,62,0.1)" }}>
                    <Icon className="w-5 h-5" style={{ color: ACCENT }} />
                  </div>
                  <span className="text-xs font-bold" style={{ color: "rgba(200,150,62,0.5)" }}>{m.num}</span>
                  <h3 className="font-bold mt-1 mb-2 text-sm" style={{ color: NAVY }}>{m.title}</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">{m.desc}</p>
                </div>
              );
            })}
          </div>
          <div className="text-center mt-10 reveal-on-scroll">
            <Link href="/apresentacao">
              <button className="px-6 py-3 rounded-xl text-sm text-slate-500 hover:text-slate-900 transition-all inline-flex items-center gap-2 hover:bg-slate-50" style={{ border: "1px solid #e8ecf2" }}>
                Ver todos os módulos <ChevronRight className="w-4 h-4" />
              </button>
            </Link>
          </div>
        </div>
      </section>

      {/* ======= COMO FUNCIONA — LIGHT GRAY ======= */}
      <section id="processo" className="reveal-on-scroll" style={{ background: "#f5f7ff", paddingTop: "100px", paddingBottom: "100px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-14 reveal-on-scroll">
            <p className="text-sm uppercase tracking-widest font-bold mb-3" style={{ color: ACCENT }}>CICLO COMPLETO</p>
            <h2 className="text-4xl md:text-5xl font-black mb-4 leading-tight" style={{ color: NAVY }}>
              Do edital ao empenho.<br />
              <span className="text-slate-400">4 etapas integradas.</span>
            </h2>
          </div>
          <div className="grid md:grid-cols-4 gap-6 relative">
            {steps.map((s, i) => (
              <div key={s.num} className="reveal-on-scroll relative text-center group" style={{ transitionDelay: \`\${i * 0.15}s\` }}>
                {i < steps.length - 1 && (
                  <div className="hidden md:block absolute top-8 left-[calc(50%+2.5rem)] right-0 h-px" style={{ background: "linear-gradient(90deg, rgba(200,150,62,0.4), transparent)" }} />
                )}
                <div className="w-16 h-16 rounded-2xl mx-auto mb-5 flex items-center justify-center text-2xl font-black relative z-10 transition-transform group-hover:scale-110" style={{ background: "rgba(200,150,62,0.1)", border: "2px solid rgba(200,150,62,0.2)", color: ACCENT }}>
                  {s.num}
                </div>
                <h3 className="font-bold mb-2 group-hover:text-amber-600 transition-colors" style={{ color: NAVY }}>{s.title}</h3>
                <p className="text-sm text-slate-500 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ======= IA — DARK ======= */}
      <section className="reveal-on-scroll" style={{ background: NAVY, paddingTop: "100px", paddingBottom: "100px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid lg:grid-cols-2 gap-16 items-start">
            <div className="reveal-on-scroll">
              <p className="text-sm uppercase tracking-widest font-bold mb-4" style={{ color: ACCENT }}>ANÁLISE COM IA JURÍDICA</p>
              <h2 className="text-4xl md:text-5xl font-black text-white mb-5 leading-tight">
                Análise de edital{" "}
                <span style={{ background: \`linear-gradient(120deg, \${ACCENT}, #f5c76a)\`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                  em segundos.
                </span>
              </h2>
              <p className="text-gray-400 mb-10 leading-relaxed">Cada edital gera um parecer jurídico completo em 8 blocos temáticos. Sua equipe decide com informação, não com achismo.</p>
              <div className="space-y-2">
                {([
                  ["01","Resumo Executivo","Visão geral com dados essenciais do processo"],
                  ["02","Pontos de Atenção","Riscos e critérios que impactam sua participação"],
                  ["03","Proposta Comercial","Requisitos de precificação e obrigações contratuais"],
                  ["04","Habilitação","Documentos exigidos para habilitação no certame"],
                  ["05","Checklist Prático","Lista acionável de todas as etapas do processo"],
                  ["06","Análise Jurídica","Avaliação de cláusulas e condições do edital"],
                  ["07","Estratégia Competitiva","Orientações para maximizar competitividade"],
                  ["08","Itens do Certame","Tabela de itens com descrições e quantidades"],
                ] as [string,string,string][]).map(([num,title,desc], i) => (
                  <div key={num} className="reveal-on-scroll flex gap-3 px-4 py-3 rounded-xl transition-all cursor-default"
                    style={{ transitionDelay: \`\${i * 0.05}s\`, border: "1px solid transparent" }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(255,255,255,0.04)"; e.currentTarget.style.borderColor = "rgba(200,150,62,0.2)"; e.currentTarget.style.transform = "translateX(5px)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.borderColor = "transparent"; e.currentTarget.style.transform = "translateX(0)"; }}
                  >
                    <span className="text-xs font-bold shrink-0 mt-0.5" style={{ color: "rgba(200,150,62,0.4)" }}>{num}</span>
                    <div>
                      <p className="text-sm font-semibold text-white">{title}</p>
                      <p className="text-xs text-gray-600 mt-0.5">{desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-2xl p-7 reveal-on-scroll group hover:shadow-2xl transition-all duration-300" style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", transitionDelay: "0.4s" }}>
              <div className="text-center mb-6">
                <div className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center group-hover:scale-110 transition-transform" style={{ background: "rgba(200,150,62,0.1)", border: "1px solid rgba(200,150,62,0.2)" }}>
                  <Upload className="w-7 h-7" style={{ color: ACCENT }} />
                </div>
                <h3 className="font-black text-white text-lg mb-1">Resultado garantido</h3>
                <p className="text-gray-500 text-xs">Alta precisão · Rastreável · Zero omissão</p>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center mb-6">
                {(["Alta Precisão","Rastreável","Zero Omissão"] as string[]).map((l, i) => (
                  <div key={l} className="reveal-on-scroll p-3 rounded-xl hover:bg-white/[0.05] transition-colors" style={{ transitionDelay: \`\${(i * 0.1) + 0.5}s\`, background: "rgba(200,150,62,0.06)", border: "1px solid rgba(200,150,62,0.14)" }}>
                    <CheckCircle className="w-4 h-4 mx-auto mb-1.5" style={{ color: ACCENT }} />
                    <p className="text-xs text-gray-500">{l}</p>
                  </div>
                ))}
              </div>
              <div className="space-y-3 mb-6">
                {(["Objeto, modalidade e critério de julgamento","Requisitos técnicos e de habilitação","Exigências de proposta e documentação","Cláusulas, prazos e condições contratuais" ] as string[]).map((item, i) => (
                  <div key={i} className="reveal-on-scroll flex gap-2 items-start hover:bg-white/[0.02] p-1.5 rounded-lg transition-colors" style={{ transitionDelay: \`\${(i * 0.1) + 0.6}s\`, borderLeft: \`2px solid rgba(200,150,62,0.2)\`, paddingLeft: "10px" }}>
                    <p className="text-xs text-gray-500">{item}</p>
                  </div>
                ))}
              </div>
              <Link href="/signup">
                <button className="w-full py-3 rounded-xl font-bold text-black text-sm hover:opacity-90 hover:scale-[1.02] transition-all" style={{ background: GRAD }}>
                  Analisar Edital Agora
                </button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ======= SEGURANÇA — WHITE ======= */}
      <section id="seguranca" className="reveal-on-scroll" style={{ background: "#fff", paddingTop: "100px", paddingBottom: "100px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-14 reveal-on-scroll">
            <p className="text-sm uppercase tracking-widest font-bold mb-3" style={{ color: ACCENT }}>INFRAESTRUTURA</p>
            <h2 className="text-4xl md:text-5xl font-black mb-4 leading-tight" style={{ color: NAVY }}>
              Segurança de nível<br /><span className="text-slate-400">empresarial.</span>
            </h2>
            <p className="text-slate-500 max-w-xl mx-auto">Construído com as melhores práticas para proteger dados sensíveis de licitações.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {securityFeatures.map((s, i) => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="reveal-on-scroll p-6 rounded-2xl transition-all duration-300 hover:-translate-y-1 hover:shadow-xl cursor-default group" style={{ transitionDelay: \`\${i * 0.1}s\`, background: "#f8fafc", border: "1px solid #e8ecf2" }}
                  onMouseEnter={(e) => { e.currentTarget.style.borderColor = ACCENT; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = "#e8ecf2"; }}
                >
                  <div className="w-11 h-11 rounded-xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110 group-hover:rotate-3" style={{ background: "rgba(200,150,62,0.1)" }}>
                    <Icon className="w-5 h-5" style={{ color: ACCENT }} />
                  </div>
                  <h3 className="text-sm font-bold mb-1" style={{ color: NAVY }}>{s.title}</h3>
                  <p className="text-xs text-slate-500">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ======= DEMO PNCP — LIGHT GRAY ======= */}
      <section className="reveal-on-scroll" style={{ background: "#f5f7ff" }}>
        <PncpDemoSection />
      </section>

      {/* ======= PREÇOS — WHITE ======= */}
      <section id="precos" className="reveal-on-scroll" style={{ background: "#fff", paddingTop: "100px", paddingBottom: "100px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-14 reveal-on-scroll">
            <p className="text-sm uppercase tracking-widest font-bold mb-3" style={{ color: ACCENT }}>PLANOS</p>
            <h2 className="text-4xl md:text-5xl font-black mb-4 leading-tight" style={{ color: NAVY }}>
              Early Access.<br /><span className="text-slate-400">100 vagas apenas.</span>
            </h2>
            <p className="text-slate-500 mb-8">14 dias de trial gratuito. Sem cartão de crédito.</p>
            <div className="max-w-sm mx-auto p-4 rounded-2xl hover:scale-105 transition-transform" style={{ background: "#fff8ec", border: "1px solid rgba(200,150,62,0.25)" }}>
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs font-bold text-amber-700">🔥 Vagas Fundador</span>
                <span className="text-xs font-bold" style={{ color: NAVY }}>Restam <span style={{ color: ACCENT }}>88</span> de 100</span>
              </div>
              <div className="w-full rounded-full h-2 bg-amber-100 overflow-hidden">
                <div className="h-2 rounded-full relative" style={{ width: "12%", background: GRAD }}>
                  <div className="absolute inset-0 bg-white/20 animate-pulse"></div>
                </div>
              </div>
              <p className="text-xs text-amber-700/70 mt-2">Preço travado para sempre para quem entrar agora.</p>
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-6 max-w-5xl mx-auto">
            {plans.map((p: any, i: number) => (
              <div key={p.name} className="reveal-on-scroll p-8 rounded-2xl relative transition-all hover:-translate-y-2 hover:shadow-2xl" style={{
                transitionDelay: \`\${i * 0.15}s\`,
                background: p.highlight ? NAVY : "#fff",
                border: p.highlight ? \`2px solid \${ACCENT}\` : "2px solid #e8ecf2",
                boxShadow: p.highlight ? "0 20px 50px rgba(12,17,32,0.15)" : "none",
              }}>
                {p.highlight && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <span className="px-4 py-1 rounded-full text-xs font-black text-black whitespace-nowrap" style={{ background: GRAD }}>{p.badge}</span>
                  </div>
                )}
                <div className="mb-6 mt-2">
                  <p className="text-xs uppercase tracking-widest font-bold mb-2" style={{ color: p.highlight ? "rgba(255,255,255,0.4)" : "rgba(12,17,32,0.35)" }}>{p.name}</p>
                  {p.priceAnual ? (
                    <div>
                      <div className="flex items-end gap-2">
                        <span className="text-4xl font-black" style={{ color: p.highlight ? "#fff" : NAVY }}>{p.priceAnual}</span>
                        <span className="pb-1 text-sm" style={{ color: p.highlight ? "rgba(255,255,255,0.4)" : "#94a3b8" }}>/mês</span>
                      </div>
                      <p className="text-xs mt-1" style={{ color: p.highlight ? "rgba(255,255,255,0.35)" : "#94a3b8" }}>cobrado anualmente · R$ 4.764/ano</p>
                      <div className="inline-block px-2 py-0.5 rounded-full text-xs font-bold mt-2" style={{ background: "rgba(200,150,62,0.12)", color: ACCENT }}>
                        Preço travado para sempre
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-end gap-1 mb-1">
                      <span className="text-4xl font-black" style={{ color: p.highlight ? "#fff" : NAVY }}>{p.price}</span>
                      <span className="pb-1 text-sm" style={{ color: p.highlight ? "rgba(255,255,255,0.4)" : "#94a3b8" }}>{p.period}</span>
                    </div>
                  )}
                  <p className="text-xs mt-2" style={{ color: p.highlight ? "rgba(255,255,255,0.4)" : "#94a3b8" }}>{p.desc}</p>
                </div>
                <ul className="space-y-2.5 mb-8">
                  {p.features.map((f: string) => (
                    <li key={f} className="flex items-start gap-2.5 text-xs" style={{ color: p.highlight ? (f.startsWith("Sem") ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.75)") : (f.startsWith("Sem") ? "#cbd5e1" : "#475569") }}>
                      <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: f.startsWith("Sem") ? (p.highlight ? "rgba(255,255,255,0.15)" : "#cbd5e1") : ACCENT }} />
                      {f}
                    </li>
                  ))}
                </ul>
                <Link href={p.href}>
                  <button className="w-full py-3.5 rounded-xl font-bold text-sm transition-all hover:opacity-90 hover:scale-[1.02]" style={p.highlight ? { background: GRAD, color: "#000" } : { border: "2px solid #e2e8f0", color: "#475569", background: "#fff" }}>
                    {p.cta}
                  </button>
                </Link>
              </div>
            ))}
          </div>
          <p className="text-center text-xs text-slate-400 mt-8 reveal-on-scroll">* Concorrentes cobram até R$ 969/mês por funcionalidades similares.</p>
        </div>
      </section>

      {/* ======= DEPOIMENTOS — LIGHT GRAY ======= */}
      <section className="reveal-on-scroll" style={{ background: "#f5f7ff", paddingTop: "100px", paddingBottom: "100px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-14 reveal-on-scroll">
            <p className="text-sm uppercase tracking-widest font-bold mb-3" style={{ color: ACCENT }}>DEPOIMENTOS</p>
            <h2 className="text-4xl md:text-5xl font-black mb-4 leading-tight" style={{ color: NAVY }}>
              O que dizem nossos clientes.
            </h2>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {testimonials.map((t, i) => (
              <div key={t.author} className="reveal-on-scroll p-6 rounded-2xl bg-white transition-all duration-300 hover:-translate-y-2 hover:shadow-xl group" style={{ transitionDelay: \`\${i * 0.1}s\`, border: "1px solid #e8ecf2" }}>
                <div className="flex gap-0.5 mb-4 opacity-80 group-hover:opacity-100 transition-opacity">
                  {[1,2,3,4,5].map((s) => <Star key={s} className="w-4 h-4 fill-amber-400 text-amber-400" />)}
                </div>
                <p className="text-sm text-slate-600 mb-6 leading-relaxed">&quot;{t.quote}&quot;</p>
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-black text-black shrink-0 transition-transform group-hover:scale-110 group-hover:rotate-[5deg]" style={{ background: GRAD }}>
                    {t.author.charAt(0)}
                  </div>
                  <div>
                    <p className="text-xs font-bold" style={{ color: NAVY }}>{t.author}</p>
                    <p className="text-xs text-slate-400">{t.role} · {t.company}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ======= CTA FINAL — DARK ======= */}
      <section className="relative overflow-hidden reveal-on-scroll" style={{ background: NAVY, paddingTop: "100px", paddingBottom: "100px" }}>
        <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 70% 60% at 50% 100%, rgba(200,150,62,0.08) 0%, transparent 70%)" }} />
        <div className="relative z-10 max-w-3xl mx-auto px-6 text-center">
          <p className="text-sm uppercase tracking-widest font-bold mb-5 reveal-on-scroll" style={{ color: ACCENT }}>COMECE AGORA</p>
          <h2 className="text-4xl md:text-6xl font-black text-white mb-5 leading-tight reveal-on-scroll" style={{ transitionDelay: "0.1s" }}>
            Sua gestão de licitações{" "}
            <span style={{ background: \`linear-gradient(120deg, \${ACCENT}, #f5c76a)\`, WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
              começa hoje.
            </span>
          </h2>
          <p className="text-gray-400 mb-10 text-lg reveal-on-scroll" style={{ transitionDelay: "0.2s" }}>14 dias grátis. Sem cartão. Configure em minutos.</p>
          <div className="flex flex-wrap justify-center gap-4 reveal-on-scroll" style={{ transitionDelay: "0.3s" }}>
            <Link href="/signup">
              <button className="px-10 py-4 rounded-xl text-black font-black text-base flex items-center gap-2 hover:opacity-90 hover:scale-105 transition-all" style={{ background: GRAD, boxShadow: "0 8px 36px rgba(200,150,62,0.22)" }}>
                Começar Gratuitamente <ArrowRight className="w-5 h-5" />
              </button>
            </Link>
            <Link href="/apresentacao">
              <button className="px-10 py-4 rounded-xl text-white font-semibold text-base transition-all hover:bg-white/5 hover:scale-105" style={{ border: "1px solid rgba(255,255,255,0.14)" }}>
                Ver Apresentação
              </button>
            </Link>
          </div>
        </div>
      </section>

      {/* ======= FOOTER — DARKEST ======= */}
      <footer className="reveal-on-scroll" style={{ background: "#060c18", borderTop: "1px solid rgba(255,255,255,0.05)", paddingTop: "64px", paddingBottom: "40px" }}>
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid md:grid-cols-4 gap-10 mb-12">
            <div>
              <Image src="/Logo.png" alt="Logo" width={140} height={48} className="h-7 w-auto object-contain mb-4 opacity-70" />
              <p className="text-xs text-gray-700 leading-relaxed">Gestão completa de licitações públicas. Da descoberta ao empenho.</p>
            </div>
            <div>
              <h4 className="text-xs font-bold text-gray-600 mb-4 uppercase tracking-widest">Navegação</h4>
              <ul className="space-y-2.5">
                {([["Módulos","#modulos"],["Segurança","#seguranca"],["Preços","#precos"],["Apresentação","/apresentacao"]] as [string,string][]).map(([l,h]) => (
                  <li key={l}><a href={h} className="text-xs text-gray-600 hover:text-white transition-colors">{l}</a></li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-bold text-gray-600 mb-4 uppercase tracking-widest">Produto</h4>
              <ul className="space-y-2.5">
                {([["Entrar","/login"],["Cadastrar","/signup"],["Recuperar Senha","/forgot-password"]] as [string,string][]).map(([l,h]) => (
                  <li key={l}><Link href={h} className="text-xs text-gray-600 hover:text-white transition-colors">{l}</Link></li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-xs font-bold text-gray-600 mb-4 uppercase tracking-widest">Fundamentação Legal</h4>
              <ul className="space-y-2.5">
                {["Lei nº 14.133/2021","LC 123/2006 · ME/EPP/MEI","Decreto nº 10.024/2019","PNCP e Comprasnet"].map((l) => (
                  <li key={l} className="text-xs text-gray-700">{l}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="flex flex-col md:flex-row justify-between items-center gap-4 pt-8" style={{ borderTop: "1px solid rgba(255,255,255,0.05)" }}>
            <p className="text-xs text-gray-700">© {new Date().getFullYear()} Controle. Todos os direitos reservados.</p>
            <p className="text-xs text-gray-700">Especialista em Licitações Públicas · Lei nº 14.133/2021</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
`;

const newContent = before + '\n' + landingFn + '\n' + after;
writeFileSync(file, newContent, 'utf8');

console.log('OK: Re-injected with IntersectionObserver and reveal-on-scroll animations.');
