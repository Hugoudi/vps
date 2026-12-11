/**
 * Teste de simulação Chrome para contornar WAF do PNCP
 * Usa Playwright com headers EXATOS do Chrome 148
 * 
 * Passo 1: Navega no portal PNCP primeiro (pega cookies de sessão)
 * Passo 2: Faz a requisição API com contexto de navegador real
 */

import { chromium } from "playwright";

const TEST_URL = "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta?dataFinal=20261231&pagina=1&tamanhoPagina=10";
const PORTAL_URL = "https://pncp.gov.br/app/editais";

async function simulateChrome() {
  console.log("🚀 Iniciando simulação Chrome 148...\n");
  
  const browser = await chromium.launch({ 
    headless: true,
    // Args para parecer mais com Chrome normal
    args: [
      "--disable-blink-features=AutomationControlled",
      "--disable-web-security",
      "--disable-features=IsolateOrigins,site-per-process",
    ]
  });
  
  try {
    // Contexto com headers EXATOS do Chrome real capturado
    const context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36",
      extraHTTPHeaders: {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
        "Accept-Encoding": "gzip, deflate, br",
        "DNT": "1",
        "Upgrade-Insecure-Requests": "1",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
        "Sec-Fetch-User": "?1",
        "sec-ch-ua": `"Chromium";v="148", "Google Chrome";v="148", "Not/A)Brand";v="99"`,
        "sec-ch-ua-mobile": "?0",
        "sec-ch-ua-platform": `"Windows"`,
      },
      viewport: { width: 1920, height: 1080 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
    });
    
    const page = await context.newPage();
    
    // PASSO 1: Navegar no portal primeiro (simula comportamento humano)
    console.log("📍 Passo 1: Navegando no portal PNCP...");
    await page.goto(PORTAL_URL, { 
      waitUntil: "networkidle",
      timeout: 15000 
    });
    console.log("✅ Portal carregado. Cookies de sessão obtidos.\n");
    
    // Aguardar um pouco (comportamento humano)
    await page.waitForTimeout(2000);
    
    // PASSO 2: Fazer a requisição API
    console.log("📡 Passo 2: Fazendo requisição API...");
    console.log(`URL: ${TEST_URL}\n`);
    
    const result = await page.evaluate(async (apiUrl) => {
      try {
        const response = await fetch(apiUrl, {
          method: "GET",
          headers: {
            "Accept": "application/json",
            "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
          },
          credentials: "include", // Inclui cookies de sessão
        });
        
        if (!response.ok) {
          const text = await response.text();
          return { 
            success: false, 
            status: response.status,
            error: text.substring(0, 200)
          };
        }
        
        const data = await response.json();
        return { 
          success: true, 
          status: response.status,
          data,
          totalRegistros: data.totalRegistros,
          totalPaginas: data.totalPaginas
        };
      } catch (e) {
        return { 
          success: false, 
          status: 0,
          error: e.message 
        };
      }
    }, TEST_URL);
    
    // Resultado
    console.log("📊 RESULTADO:\n");
    console.log("═══════════════════════════════════════════════════");
    
    if (result.success) {
      console.log("✅ SUCESSO! API respondeu corretamente!");
      console.log(`📈 Total de registros: ${result.totalRegistros}`);
      console.log(`📄 Total de páginas: ${result.totalPaginas}`);
      console.log(`🔢 Status HTTP: ${result.status}`);
      console.log("\n🎉 SIMULAÇÃO FUNCIONOU!");
      console.log("A implementação no scraper-worker deve funcionar!");
      return true;
    } else {
      console.log("❌ FALHA - WAF ainda bloqueia");
      console.log(`Status: ${result.status}`);
      console.log(`Erro: ${result.error}`);
      console.log("\n⚠️ Precisa de ajustes adicionais");
      return false;
    }
    
  } catch (err) {
    console.error("❌ Erro na simulação:", err.message);
    return false;
  } finally {
    await browser.close();
    console.log("\n═══════════════════════════════════════════════════");
    console.log("🔚 Simulação finalizada");
  }
}

// Executar
simulateChrome().then(success => {
  process.exit(success ? 0 : 1);
});
