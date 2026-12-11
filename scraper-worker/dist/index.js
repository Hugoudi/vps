"use strict";
/**
 * scraper-worker/src/index.ts
 *
 * Servidor HTTP (Fastify) para scraping via Playwright.
 * Porta padrão: 4000
 *
 * POST /scrape
 *   Authorization: Bearer SCRAPER_WORKER_SECRET
 *   Body: { plataforma, portal, keywords }
 *   Response: { licitacoes: LicitacaoScrapada[] }
 *
 * GET /health
 *   Response: { ok: true }
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fastify_1 = __importDefault(require("fastify"));
const playwright_1 = require("playwright");
const bll_1 = require("./scrapers/bll");
const licitanet_1 = require("./scrapers/licitanet");
const betha_1 = require("./scrapers/betha");
const generic_1 = require("./scrapers/generic");
const PORT = parseInt(process.env.PORT ?? "4000", 10);
const SECRET = process.env.SCRAPER_WORKER_SECRET ?? "";
/** Número máximo de browsers Playwright simultâneos. Evita OOM no container. */
const MAX_BROWSERS = parseInt(process.env.MAX_CONCURRENT_BROWSERS ?? "3", 10);
let activeBrowsers = 0;
async function withBrowserSlot(fn) {
    if (activeBrowsers >= MAX_BROWSERS) {
        throw Object.assign(new Error("Muitas sessões de scraping em andamento. Tente em instantes."), { code: "CONCURRENCY_LIMIT" });
    }
    activeBrowsers++;
    try {
        return await fn();
    }
    finally {
        activeBrowsers--;
    }
}
const scraperMap = {
    BLL: new bll_1.BllPlaywrightScraper(),
    LICITANET: new licitanet_1.LicitanetPlaywrightScraper(),
    BETHA: new betha_1.BethaPlaywrightScraper(),
    BBMNET: new generic_1.GenericPlaywrightScraper("BBMNET"),
    COMPRASNET_SP: new generic_1.GenericPlaywrightScraper("COMPRASNET_SP"),
    TCE_PR: new generic_1.GenericPlaywrightScraper("TCE_PR"),
    TCE_RS: new generic_1.GenericPlaywrightScraper("TCE_RS"),
    PORTAL_COMPRAS: new generic_1.GenericPlaywrightScraper("PORTAL_COMPRAS"),
    OUTROS: new generic_1.GenericPlaywrightScraper("OUTROS"),
};
const server = (0, fastify_1.default)({ logger: true });
// Health check
server.get("/health", async () => ({ ok: true, ts: new Date().toISOString() }));
// Extrair lotes de uma URL de detalhes de licitação
server.post("/extract-lotes", async (request, reply) => {
    const auth = request.headers.authorization ?? "";
    if (!SECRET || auth !== `Bearer ${SECRET}`) {
        return reply.status(401).send({ error: "Unauthorized" });
    }
    const { url } = request.body;
    if (!url) {
        return reply.status(400).send({ error: "url is required" });
    }
    try {
        return await withBrowserSlot(async () => {
            const browser = await playwright_1.chromium.launch({ headless: true });
            try {
                const page = await browser.newPage();
                await page.goto(url, { waitUntil: "networkidle", timeout: 20_000 });
                // Clicar na aba Lotes se existir
                const loteTab = page.locator('a:has-text("Lotes"), button:has-text("Lotes"), [role="tab"]:has-text("Lotes")').first();
                if (await loteTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
                    await loteTab.click();
                    await page.waitForTimeout(2_000);
                }
                // Extrair lotes de todas as tabelas
                const tables = await page.locator("table").all();
                const allItens = [];
                for (const table of tables) {
                    const rows = await table.locator("tbody tr").all();
                    if (rows.length === 0)
                        continue;
                    const headerTexts = await table.locator("th").allTextContents().catch(() => []);
                    const isLoteTable = headerTexts.some(h => /lote|especifica[çc][ãa]o|quant|val|unidade/i.test(h));
                    if (!isLoteTable)
                        continue;
                    for (const row of rows) {
                        const cells = await row.locator("td").all();
                        if (cells.length < 3)
                            continue;
                        const texts = await Promise.all(cells.map((c) => c.textContent().catch(() => "")));
                        const desc = texts.find((t) => t && t.length > 10) ?? texts[0] ?? "";
                        const qtdMatch = texts.join(" ").match(/(\d+[\.,]?\d*)\s*(un|uni|und|kg|lt|ml|mt|m²|m2|cx|pct|pcte|pacote|caixa|lote)/i);
                        const valorMatch = texts.join(" ").match(/R?\$?\s*([\d.]+,[\d]{2})/);
                        if (desc.trim()) {
                            allItens.push({
                                descricao: desc.trim(),
                                quantidade: qtdMatch ? parseFloat(qtdMatch[1].replace(".", "").replace(",", ".")) : undefined,
                                valorUnitario: valorMatch ? parseFloat(valorMatch[1].replace(".", "").replace(",", ".")) : undefined,
                            });
                        }
                    }
                    if (allItens.length > 0)
                        break; // Pegar apenas a primeira tabela válida
                }
                return reply.status(200).send({ itens: allItens });
            }
            catch (err) {
                request.log.error({ err }, "Erro ao extrair lotes");
                return reply.status(500).send({ error: "Erro ao extrair lotes", details: String(err) });
            }
            finally {
                await browser.close();
            }
        });
    }
    catch (err) {
        if (err?.code === "CONCURRENCY_LIMIT")
            return reply.status(429).send({ error: err.message });
        request.log.error({ err }, "Erro ao extrair lotes");
        return reply.status(500).send({ error: "Erro ao extrair lotes", details: String(err) });
    }
});
// Rota para requisições à API do PNCP via Playwright (contorna WAF/JA3)
server.post("/pncp-api", async (request, reply) => {
    const auth = request.headers.authorization ?? "";
    if (!SECRET || auth !== `Bearer ${SECRET}`) {
        return reply.status(401).send({ error: "Unauthorized" });
    }
    const { url, method = "GET", headers = {} } = request.body;
    if (!url) {
        return reply.status(400).send({ error: "url is required" });
    }
    try {
        return await withBrowserSlot(async () => {
            const browser = await playwright_1.chromium.launch({ headless: true });
            try {
                const context = await browser.newContext({
                    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                    extraHTTPHeaders: {
                        "Accept": "application/json",
                        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
                        "Referer": "https://pncp.gov.br/app/editais",
                        ...headers,
                    },
                });
                const page = await context.newPage();
                // Interceptar a resposta da API
                const responsePromise = page.waitForResponse((resp) => resp.url().includes("pncp.gov.br/api/consulta"), { timeout: 15000 });
                // Navegar para a URL da API via page.evaluate para fazer fetch no contexto do navegador
                const result = await page.evaluate(async (fetchUrl) => {
                    try {
                        const resp = await fetch(fetchUrl, {
                            method: "GET",
                            headers: {
                                "Accept": "application/json",
                            },
                        });
                        if (!resp.ok)
                            return { error: `HTTP ${resp.status}`, status: resp.status };
                        const data = await resp.json();
                        return { data, status: resp.status };
                    }
                    catch (e) {
                        return { error: String(e), status: 0 };
                    }
                }, url);
                await context.close();
                if (result.error) {
                    return reply.status(result.status || 502).send({ error: result.error });
                }
                return reply.status(200).send(result.data);
            }
            finally {
                await browser.close();
            }
        });
    }
    catch (err) {
        if (err?.code === "CONCURRENCY_LIMIT")
            return reply.status(429).send({ error: err.message });
        request.log.error({ err }, "Erro na requisição PNCP via Playwright");
        return reply.status(500).send({ error: "Erro interno", details: String(err) });
    }
});
// Rota principal de scraping
server.post("/scrape", async (request, reply) => {
    // Autenticação via Bearer token
    const auth = request.headers.authorization ?? "";
    if (!SECRET || auth !== `Bearer ${SECRET}`) {
        return reply.status(401).send({ error: "Unauthorized" });
    }
    const { plataforma, portal, keywords } = request.body;
    if (!plataforma || !portal || !Array.isArray(keywords)) {
        return reply
            .status(400)
            .send({ error: "Body must contain plataforma, portal, keywords[]" });
    }
    const scraper = scraperMap[plataforma.toUpperCase()];
    if (!scraper) {
        return reply
            .status(422)
            .send({ error: `Plataforma não suportada: ${plataforma}` });
    }
    try {
        const licitacoes = await withBrowserSlot(() => scraper.scrape(portal, keywords));
        const response = { licitacoes };
        return reply.status(200).send(response);
    }
    catch (err) {
        if (err?.code === "CONCURRENCY_LIMIT")
            return reply.status(429).send({ error: err.message });
        request.log.error({ err }, "Erro no scraping");
        return reply
            .status(500)
            .send({ error: "Erro interno", details: String(err) });
    }
});
server.listen({ port: PORT, host: "0.0.0.0" }, (err) => {
    if (err) {
        server.log.error(err);
        process.exit(1);
    }
    server.log.info(`scraper-worker ouvindo na porta ${PORT}`);
});
