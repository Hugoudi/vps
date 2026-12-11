"use strict";
/**
 * scraper-worker/src/scrapers/betha.ts
 *
 * Scraper Playwright para portais Betha (JSF/e-Compras).
 *
 * Estratégia:
 * 1. Navega para o portal de editais
 * 2. Preenche formulário JSF de busca (keywords)
 * 3. Aguarda tabela de resultados renderizar
 * 4. Extrai dados das linhas da tabela
 * 5. Normaliza e retorna resultados
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BethaPlaywrightScraper = void 0;
const playwright_1 = require("playwright");
class BethaPlaywrightScraper {
    async scrape(portal, keywords) {
        const browser = await playwright_1.chromium.launch({ headless: true });
        const resultados = [];
        const vistos = new Set();
        try {
            const context = await browser.newContext({
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            });
            for (const kw of keywords) {
                const page = await context.newPage();
                try {
                    // Betha e-Compras: URI padrão de editais
                    const url = `${portal.baseUrl}/compras01-view/edital.faces`;
                    await page.goto(url, { waitUntil: "load", timeout: 45_000 });
                    // Aguardar formulário rendering (JSF precisa de tempo)
                    await page.waitForSelector("form", { timeout: 15_000 });
                    // Tentar preencher campo de palavras-chave
                    const inputCandidates = [
                        'input[id*="palavrasChave"]',
                        'input[id*="palavraChave"]',
                        'input[id*="descricao"]',
                        'input[placeholder*="busca"]',
                        'input[placeholder*="palavra"]',
                    ];
                    let inputFilled = false;
                    for (const selector of inputCandidates) {
                        const input = page.locator(selector).first();
                        if (await input.isVisible()) {
                            await input.fill(kw.keyword);
                            inputFilled = true;
                            break;
                        }
                    }
                    if (!inputFilled) {
                        // Fallback: navegar via URL com query string
                        await page.goto(`${url}?palavrasChave=${encodeURIComponent(kw.keyword)}`, { waitUntil: "networkidle", timeout: 30_000 });
                    }
                    else {
                        // Submeter formulário JSF
                        const btnCandidates = [
                            'input[type="submit"][value*="Pesquisar"]',
                            'button[type="submit"]',
                            'input[type="submit"]',
                            'a:has-text("Pesquisar")',
                            'button:has-text("Buscar")',
                        ];
                        for (const selector of btnCandidates) {
                            const btn = page.locator(selector).first();
                            if (await btn.isVisible()) {
                                await Promise.all([
                                    page.waitForNavigation({ waitUntil: "networkidle", timeout: 25_000 }).catch(() => null),
                                    btn.click(),
                                ]);
                                break;
                            }
                        }
                    }
                    // Aguardar tabela carregar
                    await page
                        .waitForSelector("table tr.linha, table tbody tr", {
                        timeout: 20_000,
                    })
                        .catch(() => null);
                    // Extrair linhas da tabela
                    const rows = await page.$$eval("table tr.linha, table tbody tr:not(:first-child)", (rows) => rows.map((row) => {
                        const cells = Array.from(row.querySelectorAll("td, th")).map((td) => td.textContent?.trim() ?? "");
                        const links = Array.from(row.querySelectorAll("a")).map((a) => a.getAttribute("href") ?? "");
                        return { cells, links };
                    }));
                    for (const row of rows) {
                        if (row.cells.length < 2)
                            continue;
                        // Heurística de mapeamento: variações de layout do Betha
                        const objeto = (row.cells[3] ??
                            row.cells[2] ??
                            row.cells[1] ??
                            "").trim();
                        if (!objeto)
                            continue;
                        if (!objeto.toLowerCase().includes(kw.keyword.toLowerCase()))
                            continue;
                        // Extrair ID externo do link ou da primeira célula
                        const link = row.links.find((l) => l.includes("edital")) ?? row.links[0] ?? "";
                        const externalId = extrairId(link, row.cells[0]);
                        if (!externalId || vistos.has(externalId))
                            continue;
                        vistos.add(externalId);
                        const orgao = (row.cells[1] ?? row.cells[0] ?? "").trim();
                        const modalidade = (row.cells[2] ?? "").trim();
                        const valorStr = row.cells.find((c) => c.match(/R\$|^\d/)) ?? "";
                        const valor = parseValor(valorStr) || undefined;
                        const dataStr = row.cells.find((c) => c.match(/\d{2}\/\d{2}\/\d{4}/)) ?? "";
                        const dataEncerramento = parseBRDate(dataStr);
                        const urlEdital = link.startsWith("http")
                            ? link
                            : `${portal.baseUrl}${link}`;
                        const tags = [];
                        if (valor && valor > 100_000)
                            tags.push("alto_valor");
                        if (dataEncerramento) {
                            const dias = Math.ceil((new Date(dataEncerramento).getTime() - Date.now()) / 86_400_000);
                            if (dias <= 3)
                                tags.push("urgente");
                        }
                        resultados.push({
                            portalExternalId: externalId,
                            orgaoNome: orgao || portal.nome,
                            objeto,
                            modalidade,
                            valorEstimado: valor,
                            dataPublicacao: undefined,
                            dataEncerramentoProposta: dataEncerramento,
                            urlEdital,
                            urlPortal: portal.baseUrl,
                            matchedKeyword: kw.keyword,
                            score: calcScore(objeto, kw.keyword, valor, dataEncerramento),
                            tags,
                        });
                    }
                }
                catch (err) {
                    console.error(`Betha scraper error para keyword "${kw.keyword}" em ${portal.baseUrl}:`, err);
                }
                finally {
                    await page.close();
                }
            }
        }
        finally {
            await browser.close();
        }
        return resultados;
    }
}
exports.BethaPlaywrightScraper = BethaPlaywrightScraper;
function extrairId(link, primeiraCell) {
    // Tentar extrair do link
    const m = link.match(/[?&]?(?:id|edital|numero)=?([A-Za-z0-9_-]+)/i);
    if (m)
        return m[1];
    // Fallback: usar conteúdo da primeira célula (número do edital)
    const num = primeiraCell.replace(/\s+/g, "_").replace(/[^A-Za-z0-9_-]/g, "");
    return num || "";
}
function parseValor(str) {
    const cleaned = str.replace(/R\$\s?/g, "").replace(/\./g, "").replace(",", ".");
    return parseFloat(cleaned) || 0;
}
function parseBRDate(str) {
    const m = str.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (!m)
        return undefined;
    try {
        const d = new Date(`${m[3]}-${m[2]}-${m[1]}T00:00:00.000Z`);
        if (!isNaN(d.getTime()))
            return d.toISOString();
    }
    catch {
        // ignore
    }
    return undefined;
}
function calcScore(objeto, keyword, valor, dataEncerramento) {
    let score = 50;
    const obj = objeto.toLowerCase();
    const palavras = keyword.toLowerCase().split(" ").filter((p) => p.length > 2);
    const matches = palavras.filter((p) => obj.includes(p)).length;
    score += Math.round((matches / Math.max(palavras.length, 1)) * 30);
    if (valor) {
        if (valor > 500_000)
            score += 10;
        else if (valor > 50_000)
            score += 5;
    }
    if (dataEncerramento) {
        const dias = Math.ceil((new Date(dataEncerramento).getTime() - Date.now()) / 86_400_000);
        if (dias >= 5 && dias <= 30)
            score += 10;
    }
    return Math.min(100, Math.max(0, score));
}
