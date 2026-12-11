// Simulação ponta-a-ponta: email → homologação → convite → signup → welcome → scan/pca
// Roda contra PRODUÇÃO para detectar onde o usuário real trava.
// Limpa os dados de teste ao final.
//
// Uso: node scripts/tmp-e2e-walkthrough.cjs
//
// Requer .env.local com DATABASE_URL (para limpeza via Prisma).

require("dotenv").config({ path: ".env.local" });
const { PrismaClient } = require("@prisma/client");

const BASE = "https://www.liciteagora.com.br";
const TEST_EMAIL = `e2e-test-${Date.now()}@liciteagora-test.dev`;
const TEST_NAME = "Teste E2E";

// Dados reais do email NUTRIPORT/Garopaba (do resumo da conversa anterior)
const TOKEN_DATA = {
  orgao: "MUNICIPIO DE GAROPABA",
  uf: "SC",
  pncp: "NUTRIPORT-COMERCIAL-LTDA-2024",
  valor: "13310.00",
  vigenciaFim: "2026-12-14",
  cnpjForn: "12.345.678/0001-90", // CNPJ fictício para teste
  objeto: "AQUISICAO DE PRODUTOS ALIMENTICIOS PARA A SECRETARIA MUNICIPAL DE EDUCACAO",
  compraKey: "15380293000106/2024/1", // fictício
  nomeForn: "NUTRIPORT COMERCIAL LTDA",
  emailForn: TEST_EMAIL,
  telForn: "(48) 99999-9999",
  cnaeForn: "Comércio varejista de produtos alimentícios",
  utm_source: "email",
  utm_campaign: "upgrade_pro",
};

function ts() { return new Date().toISOString().slice(11, 23); }
function log(msg) { console.log(`[${ts()}] ${msg}`); }

async function timedFetch(url, opts = {}, timeoutMs = 60000) {
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: opts.signal ?? ctrl.signal });
    const elapsed = Date.now() - t0;
    return { res, elapsed };
  } catch (err) {
    return { res: null, elapsed: Date.now() - t0, error: err };
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const results = { steps: [], blockers: [] };
  let sessionCookie = null;
  let orgId = null;
  let userId = null;

  function record(name, elapsed, status, detail = "") {
    const entry = { name, elapsedMs: elapsed, status, detail };
    results.steps.push(entry);
    const icon = status === "OK" ? "✓" : status === "BLOCKER" ? "✗" : "⚠";
    log(`${icon} ${name}: ${elapsed}ms — ${status} ${detail}`);
    if (status === "BLOCKER") results.blockers.push(entry);
  }

  // ── PASSO 0: Página de homologação (simula clique no email) ──
  log("\n=== PASSO 0: Página de homologação ===");
  {
    // URL fictícia — só medimos se a rota responde
    const url = `${BASE}/homologacao/12345678000190/2024/1`;
    const { res, elapsed, error } = await timedFetch(url, {}, 15000);
    if (error) {
      record("GET /homologacao/[...]", elapsed, "BLOCKER", `fetch error: ${error.message}`);
    } else if (res.status === 200) {
      record("GET /homologacao/[...]", elapsed, "OK", `HTTP 200`);
    } else {
      record("GET /homologacao/[...]", elapsed, "WARN", `HTTP ${res.status}`);
    }
  }

  // ── PASSO 1: Criar token de signup (simula geração do email) ──
  log("\n=== PASSO 1: Criar token de signup ===");
  let token = null;
  {
    const { res, elapsed, error } = await timedFetch(`${BASE}/api/auth/signup-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(TOKEN_DATA),
    }, 15000);
    if (error || !res.ok) {
      record("POST /api/auth/signup-token", elapsed, "BLOCKER", error ? error.message : `HTTP ${res?.status}`);
      return finish(results);
    }
    const j = await res.json();
    token = j.token;
    record("POST /api/auth/signup-token", elapsed, "OK", `token=${token.slice(0, 8)}...`);
  }

  // ── PASSO 2: Resolver token (simula /convite?t=TOKEN) ──
  log("\n=== PASSO 2: Resolver token (GET /convite?t=...) ===");
  {
    const { res, elapsed, error } = await timedFetch(`${BASE}/api/auth/signup-token?t=${token}`, {}, 15000);
    if (error || !res.ok) {
      record("GET /api/auth/signup-token?t=", elapsed, "BLOCKER", error ? error.message : `HTTP ${res?.status}`);
      return finish(results);
    }
    const j = await res.json();
    record("GET /api/auth/signup-token?t=", elapsed, "OK", `data.orgao=${j.data?.orgao}`);
  }

  // ── PASSO 3: Página /convite (renderiza o form) ──
  log("\n=== PASSO 3: GET /convite?t=TOKEN (página) ===");
  {
    const { res, elapsed, error } = await timedFetch(`${BASE}/convite?t=${token}`, {}, 15000);
    if (error) {
      record("GET /convite?t=TOKEN", elapsed, "BLOCKER", error.message);
    } else if (res.status === 200) {
      record("GET /convite?t=TOKEN", elapsed, "OK", "HTTP 200");
    } else {
      record("GET /convite?t=TOKEN", elapsed, "BLOCKER", `HTTP ${res.status} — redirecionou?`);
    }
  }

  // ── PASSO 4: Signup (POST /api/auth/signup) ──
  log("\n=== PASSO 4: POST /api/auth/signup ===");
  {
    const body = {
      name: TEST_NAME,
      email: TEST_EMAIL,
      // passwordless flow — vem de homologação com token
      orgName: TOKEN_DATA.nomeForn,
      acceptedTerms: true,
      orgao: TOKEN_DATA.orgao,
      uf: TOKEN_DATA.uf,
      pncp: TOKEN_DATA.pncp,
      valor: TOKEN_DATA.valor,
      vigenciaFim: TOKEN_DATA.vigenciaFim,
      cnpjForn: TOKEN_DATA.cnpjForn,
      objeto: TOKEN_DATA.objeto,
      compraKey: TOKEN_DATA.compraKey,
      nomeForn: TOKEN_DATA.nomeForn,
      emailForn: TOKEN_DATA.emailForn,
      telForn: TOKEN_DATA.telForn,
      cnaeForn: TOKEN_DATA.cnaeForn,
      utm_source: "email",
      utm_campaign: "upgrade_pro",
    };
    const { res, elapsed, error } = await timedFetch(`${BASE}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }, 30000);

    if (error) {
      record("POST /api/auth/signup", elapsed, "BLOCKER", error.message);
      return finish(results);
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      record("POST /api/auth/signup", elapsed, "BLOCKER", `HTTP ${res.status} — ${txt.slice(0, 200)}`);
      return finish(results);
    }
    const j = await res.json();
    userId = j.user?.id;
    orgId = j.user?.organizationId;
    // Extrai cookie de sessão
    const setCookie = res.headers.get("set-cookie") || res.headers.get("Set-Cookie") || "";
    const match = setCookie.match(/sessionToken=([^;]+)/);
    sessionCookie = match ? match[1] : null;
    record("POST /api/auth/signup", elapsed, "OK", `orgId=${orgId?.slice(0, 8)}... session=${sessionCookie ? "yes" : "NO!"}`);

    if (!sessionCookie) {
      results.blockers.push({ name: "session cookie", elapsedMs: 0, status: "BLOCKER", detail: "Cookie de sessão não retornado" });
      log("✗ BLOCKER: Cookie de sessão não retornado");
    }
  }

  if (!sessionCookie) {
    log("\nSem sessão — não é possível continuar o teste.");
    return finish(results, orgId);
  }

  const authHeaders = {
    Cookie: `sessionToken=${sessionCookie}`,
    Accept: "text/event-stream",
  };

  // ── PASSO 5: GET /welcome (página) ──
  log("\n=== PASSO 5: GET /welcome (página) ===");
  {
    const { res, elapsed, error } = await timedFetch(`${BASE}/welcome`, {
      headers: { Cookie: `sessionToken=${sessionCookie}` },
    }, 15000);
    if (error) {
      record("GET /welcome", elapsed, "BLOCKER", error.message);
    } else if (res.status === 200) {
      record("GET /welcome", elapsed, "OK", "HTTP 200");
    } else {
      record("GET /welcome", elapsed, "BLOCKER", `HTTP ${res.status} — redirecionou para login?`);
    }
  }

  // ── PASSO 6: SSE /api/welcome/stream ──
  log("\n=== PASSO 6: SSE /api/welcome/stream (onboarding) ===");
  {
    const t0 = Date.now();
    let gotComplete = false;
    let gotError = false;
    let logs = [];
    let completeData = null;
    try {
      const res = await fetch(`${BASE}/api/welcome/stream`, {
        headers: authHeaders,
      });
      if (!res.ok) {
        record("SSE /api/welcome/stream", Date.now() - t0, "BLOCKER", `HTTP ${res.status}`);
      } else {
        // Lê o stream SSE
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let currentEvent = "";
        const streamTimeout = setTimeout(() => {
          record("SSE /api/welcome/stream", Date.now() - t0, "WARN", "stream ainda rodando após 120s — parando leitura");
          reader.cancel().catch(() => {});
        }, 120000);

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          for (const line of lines) {
            if (line.startsWith("event:")) {
              currentEvent = line.slice(6).trim();
            } else if (line.startsWith("data:") && currentEvent) {
              try {
                const data = JSON.parse(line.slice(6).trim());
                if (currentEvent === "log") {
                  logs.push(data.message);
                } else if (currentEvent === "complete") {
                  gotComplete = true;
                  completeData = data;
                  log(`  ← complete: ok=${data.ok} empty=${data.empty} reason=${data.reason} keywords=${data.keywords?.length ?? 0}`);
                } else if (currentEvent === "error") {
                  gotError = true;
                  log(`  ← error: ${data.message}`);
                }
              } catch {}
              currentEvent = "";
            }
          }
        }
        clearTimeout(streamTimeout);
        const elapsed = Date.now() - t0;
        if (gotComplete) {
          record("SSE /api/welcome/stream", elapsed, "OK", `complete recebido, ${logs.length} logs, keywords=${completeData?.keywords?.length ?? 0}`);
        } else if (gotError) {
          record("SSE /api/welcome/stream", elapsed, "BLOCKER", "recebeu event:error");
        } else {
          record("SSE /api/welcome/stream", elapsed, "BLOCKER", "stream fechou sem complete");
        }
      }
    } catch (err) {
      record("SSE /api/welcome/stream", Date.now() - t0, "BLOCKER", `fetch error: ${err.message}`);
    }
  }

  // ── PASSO 7: /api/welcome/scan (editais abertos) ──
  log("\n=== PASSO 7: /api/welcome/scan (editais) ===");
  {
    const kws = ["material", "alimento", "fornecimento"];
    const termoParams = kws.map(k => `termo=${encodeURIComponent(k)}`).join("&");
    const { res, elapsed, error } = await timedFetch(`${BASE}/api/welcome/scan?${termoParams}&uf=SC`, {
      headers: { Cookie: `sessionToken=${sessionCookie}` },
    }, 60000);
    if (error) {
      const isTimeout = error.name === "AbortError";
      record("GET /api/welcome/scan", elapsed, isTimeout ? "WARN" : "BLOCKER", isTimeout ? "timeout (frontend desistiria)" : error.message);
    } else if (!res.ok) {
      record("GET /api/welcome/scan", elapsed, "BLOCKER", `HTTP ${res.status}`);
    } else {
      const j = await res.json();
      record("GET /api/welcome/scan", elapsed, "OK", `results=${j.results?.length ?? 0} total=${j.totalEncontrado}`);
    }
  }

  // ── PASSO 8: /api/welcome/pca-scan (futuras licitações) ──
  log("\n=== PASSO 8: /api/welcome/pca-scan (PCA) ===");
  {
    const { res, elapsed, error } = await timedFetch(`${BASE}/api/welcome/pca-scan`, {
      headers: { Cookie: `sessionToken=${sessionCookie}` },
    }, 90000);
    if (error) {
      const isTimeout = error.name === "AbortError";
      record("GET /api/welcome/pca-scan", elapsed, isTimeout ? "WARN" : "BLOCKER", isTimeout ? "timeout" : error.message);
    } else if (!res.ok) {
      record("GET /api/welcome/pca-scan", elapsed, "BLOCKER", `HTTP ${res.status}`);
    } else {
      const j = await res.json();
      record("GET /api/welcome/pca-scan", elapsed, "OK", `matches=${j.matches?.length ?? 0}`);
    }
  }

  // ── PASSO 9: Verificar funnel events no banco ──
  log("\n=== PASSO 9: Funnel events no banco ===");
  if (orgId) {
    try {
      const prisma = new PrismaClient();
      const events = await prisma.funnelEvent.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "asc" },
        select: { event: true, createdAt: true },
      });
      log(`  eventos encontrados: ${events.length}`);
      for (const e of events) {
        log(`    ${e.event} @ ${e.createdAt.toISOString()}`);
      }
      const expected = ["signup:complete", "trial:started", "onboarding:started", "onboarding:completed"];
      for (const ev of expected) {
        const found = events.some(e => e.event === ev);
        log(`  ${found ? "✓" : "✗"} ${ev}`);
        if (!found) {
          results.blockers.push({ name: `funnel: ${ev}`, elapsedMs: 0, status: "BLOCKER", detail: "evento não registrado" });
        }
      }
      await prisma.$disconnect();
    } catch (err) {
      log(`  erro ao consultar banco: ${err.message}`);
    }
  }

  return finish(results, orgId, userId);
}

async function finish(results, orgId, userId) {
  console.log("\n" + "=".repeat(70));
  console.log("RESUMO DA SIMULAÇÃO PONTA-A-PONTA");
  console.log("=".repeat(70));
  console.log(`Passos executados: ${results.steps.length}`);
  console.log(`Blockers encontrados: ${results.blockers.length}`);
  if (results.blockers.length > 0) {
    console.log("\n🚨 BLOCKERS:");
    for (const b of results.blockers) {
      console.log(`  ✗ ${b.name}: ${b.detail}`);
    }
  } else {
    console.log("\n✅ Nenhum blocker encontrado!");
  }
  console.log("\nTimeline:");
  for (const s of results.steps) {
    const icon = s.status === "OK" ? "✓" : s.status === "BLOCKER" ? "✗" : "⚠";
    console.log(`  ${icon} ${s.elapsedMs.toString().padStart(6)}ms  ${s.name} — ${s.detail}`);
  }

  // ── Limpeza ──
  if (orgId) {
    console.log("\n=== LIMPEZA ===");
    try {
      const prisma = new PrismaClient();
      log(`Limpando orgId=${orgId}...`);
      // Deleta em cascata manual (Prisma não tem cascade automático)
      await prisma.funnelEvent.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.session.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.pncpKeyword.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.pncpContratoCache.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.licitanteProspecto.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.auditLog.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.company.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.user.deleteMany({ where: { organizationId: orgId } }).catch(() => {});
      await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
      log("Limpeza concluída.");
      await prisma.$disconnect();
    } catch (err) {
      log(`Erro na limpeza: ${err.message}`);
    }
  }
}

main().catch((e) => {
  console.error("ERRO FATAL:", e);
  process.exit(1);
});
