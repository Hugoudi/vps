"use strict";
/**
 * scraper-worker/src/scrapers/bll.ts
 *
 * Scraper Playwright para BLL (bllcompras.com).
 *
 * Estratégia:
 * 1. Abre o portal de busca pública
 * 2. Intercepta a chamada XHR /Home/GetLicitacoesPublicas para capturar JSON
 * 3. Submete a busca por cada keyword
 * 4. Normaliza e retorna resultados filtrados
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.BllPlaywrightScraper = void 0;
const playwright_1 = require("playwright");
class BllPlaywrightScraper {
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
                // Intercepção da resposta JSON da API interna do BLL
                const captured = [];
                page.on("response", async (response) => {
                    if (response.url().includes("GetLicitacoesPublicas") &&
                        response.status() === 200) {
                        try {
                            const json = await response.json();
                            const items = json?.data ?? json?.Data ?? [];
                            if (Array.isArray(items))
                                captured.push(...items);
                        }
                        catch {
                            // ignorar erros de parsing
                        }
                    }
                });
                try {
                    await page.goto(`${portal.baseUrl}/Home/BuscarLicitacoes`, {
                        waitUntil: "networkidle",
                        timeout: 30_000,
                    });
                    // Preencher campo de busca
                    const searchInput = page
                        .locator('input[name="descricao"], input[placeholder*="busca"], input[placeholder*="pesquisa"]')
                        .first();
                    if (await searchInput.isVisible()) {
                        await searchInput.fill(kw.keyword);
                    }
                    // Filtro por UF se disponível
                    if (kw.uf) {
                        const ufSelect = page.locator('select[name="uf"], select[id*="uf"]').first();
                        if (await ufSelect.isVisible()) {
                            await ufSelect.selectOption(kw.uf);
                        }
                    }
                    // Submeter busca
                    await Promise.all([
                        page.waitForResponse((r) => r.url().includes("GetLicitacoesPublicas") &&
                            r.status() === 200, { timeout: 20_000 }),
                        page.locator('button[type="submit"], button:has-text("Buscar"), button:has-text("Pesquisar")').first().click(),
                    ]);
                    // Processar itens capturados
                    for (const item of captured) {
                        const it = item;
                        const externalId = String(it.Id ?? it.id ?? it.NumLicitacao ?? it.Numero ?? "");
                        if (!externalId || vistos.has(externalId))
                            continue;
                        vistos.add(externalId);
                        const objeto = String(it.Objeto ?? it.Descricao ?? "");
                        if (!objeto.toLowerCase().includes(kw.keyword.toLowerCase()))
                            continue;
                        const lic = normalizar(it, externalId, objeto, kw.keyword, portal.baseUrl);
                        // Tentar extrair lotes da página de detalhes
                        try {
                            const detailUrl = buildDetailUrl(it, portal.baseUrl);
                            if (detailUrl) {
                                const detailPage = await context.newPage();
                                try {
                                    await detailPage.goto(detailUrl, { waitUntil: "networkidle", timeout: 15_000 });
                                    // Clicar na aba Lotes se existir
                                    const loteTab = detailPage.locator('a:has-text("Lotes"), button:has-text("Lotes"), [role="tab"]:has-text("Lotes")').first();
                                    if (await loteTab.isVisible({ timeout: 3_000 }).catch(() => false)) {
                                        await loteTab.click();
                                        await detailPage.waitForTimeout(1_500);
                                    }
                                    // Extrair linhas de lotes
                                    const lotes = await detailPage.locator("table tbody tr, .lote-item, [class*='lote']").all();
                                    const itens = [];
                                    for (const row of lotes) {
                                        const cells = await row.locator("td, .lote-desc, .lote-qtd, .lote-valor").all();
                                        if (cells.length === 0)
                                            continue;
                                        const texts = await Promise.all(cells.map((c) => c.textContent().catch(() => "")));
                                        const desc = texts.find((t) => t && t.length > 10) ?? texts[0] ?? "";
                                        const qtdMatch = texts.join(" ").match(/(\d+[\.,]?\d*)\s*(un|uni|und|kg|lt|ml|mt|m²|m2|cx|pct|pcte|pacote|caixa|lote)/i);
                                        const valorMatch = texts.join(" ").match(/R?\$?\s*([\d.]+,[\d]{2})/);
                                        if (desc.trim()) {
                                            itens.push({
                                                descricao: desc.trim(),
                                                quantidade: qtdMatch ? parseFloat(qtdMatch[1].replace(".", "").replace(",", ".")) : undefined,
                                                valorUnitario: valorMatch ? parseFloat(valorMatch[1].replace(".", "").replace(",", ".")) : undefined,
                                            });
                                        }
                                    }
                                    if (itens.length > 0)
                                        lic.itens = itens;
                                }
                                finally {
                                    await detailPage.close();
                                }
                            }
                        }
                        catch (e) {
                            // Falha na extração de lotes não quebra o fluxo
                            console.error(`[BLL] Erro ao extrair lotes de ${externalId}:`, e);
                        }
                        resultados.push(lic);
                    }
                }
                catch (err) {
                    console.error(`BLL scraper error para keyword "${kw.keyword}":`, err);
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
exports.BllPlaywrightScraper = BllPlaywrightScraper;
function buildDetailUrl(it, baseUrl) {
    // Tenta extrair URL direta da API
    const url = String(it.Url ?? it.url ?? it.UrlDetalhe ?? it.Link ?? "");
    if (url && url.includes("ProcessView")) {
        return url.startsWith("http") ? url : `${baseUrl}${url}`;
    }
    // Tenta construir a partir do ID do processo
    const id = String(it.IdProcesso ?? it.ProcessoId ?? it.Processo ?? "");
    if (id) {
        return `${baseUrl}/Process/ProcessView?param1=${encodeURIComponent(id)}`;
    }
    return null;
}
function normalizar(it, externalId, objeto, matchedKeyword, baseUrl) {
    const valor = parseFloat(String(it.ValorEstimado ?? it.Valor ?? "0")) || undefined;
    const dataPublicacao = parseData(it.DataPublicacao ?? it.DataAbertura);
    const dataEncerramento = parseData(it.DataEncerramentoProposta ?? it.DataEncerramento ?? it.DataPrazo);
    const urlEdital = it.UrlEdital
        ? String(it.UrlEdital)
        : `${baseUrl}/licitacao/${externalId}`;
    const tags = [];
    if (valor && valor > 100_000)
        tags.push("alto_valor");
    if (dataEncerramento) {
        const dias = Math.ceil((new Date(dataEncerramento).getTime() - Date.now()) / 86_400_000);
        if (dias <= 3)
            tags.push("urgente");
    }
    const score = calcScore(objeto, matchedKeyword, valor, dataEncerramento);
    return {
        portalExternalId: externalId,
        orgaoNome: String(it.OrgaoNome ?? it.Orgao ?? it.Municipio ?? ""),
        objeto,
        modalidade: String(it.Modalidade ?? ""),
        valorEstimado: valor,
        dataPublicacao,
        dataEncerramentoProposta: dataEncerramento,
        urlEdital,
        urlPortal: baseUrl,
        matchedKeyword,
        score,
        tags,
    };
}
function parseData(val) {
    if (!val)
        return undefined;
    try {
        const d = new Date(String(val));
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
    const kw = keyword.toLowerCase();
    const palavras = kw.split(" ").filter((p) => p.length > 2);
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
