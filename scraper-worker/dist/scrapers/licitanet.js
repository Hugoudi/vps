"use strict";
/**
 * scraper-worker/src/scrapers/licitanet.ts
 *
 * Scraper Playwright para Licitanet (licitanet.com.br).
 *
 * Estratégia:
 * 1. Abre a página de busca pública
 * 2. Intercepta chamadas à API /api/licitacao/lista-publica
 * 3. Submete busca por keyword
 * 4. Normaliza resultados
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LicitanetPlaywrightScraper = void 0;
const playwright_1 = require("playwright");
const LICITANET_BASE = "https://www.licitanet.com.br";
class LicitanetPlaywrightScraper {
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
                const captured = [];
                // Interceptar respostas da API de licitações
                page.on("response", async (response) => {
                    if (response.url().includes("/api/licitacao/lista-publica") &&
                        response.status() === 200) {
                        try {
                            const json = await response.json();
                            const items = json?.data ?? json?.Data ?? json?.items ?? json?.Items ?? [];
                            if (Array.isArray(items))
                                captured.push(...items);
                        }
                        catch {
                            // ignorar
                        }
                    }
                });
                try {
                    await page.goto(`${LICITANET_BASE}/busca`, {
                        waitUntil: "networkidle",
                        timeout: 30_000,
                    });
                    // Preencher campo de busca
                    const searchInput = page
                        .locator('input[type="text"][placeholder*="busca"], input[type="search"], input[name="descricao"]')
                        .first();
                    if (await searchInput.isVisible()) {
                        await searchInput.fill(kw.keyword);
                    }
                    // Estado/UF
                    if (kw.uf) {
                        const ufSelect = page
                            .locator('select[name="estado"], select[name="uf"]')
                            .first();
                        if (await ufSelect.isVisible()) {
                            await ufSelect.selectOption(kw.uf);
                        }
                    }
                    // Só licitações abertas
                    const abertoCheckbox = page
                        .locator('input[type="checkbox"][value*="aberta"], label:has-text("Em andamento")')
                        .first();
                    if (await abertoCheckbox.isVisible()) {
                        await abertoCheckbox.check().catch(() => null);
                    }
                    // Disparar busca
                    await Promise.all([
                        page
                            .waitForResponse((r) => r.url().includes("/api/licitacao/lista-publica") &&
                            r.status() === 200, { timeout: 20_000 })
                            .catch(() => null),
                        page
                            .locator('button[type="submit"]:has-text("Buscar"), button:has-text("Pesquisar"), button:has-text("Buscar")')
                            .first()
                            .click(),
                    ]);
                    // Se não capturou via XHR, tenta paginação direta via URL
                    if (captured.length === 0) {
                        const apiUrl = `${LICITANET_BASE}/api/licitacao/lista-publica?descricao=${encodeURIComponent(kw.keyword)}&pagina=1&quantidade=50&situacao=A${kw.uf ? `&uf=${kw.uf}` : ""}`;
                        const apiResp = await page.goto(apiUrl, { timeout: 20_000 });
                        if (apiResp && apiResp.status() === 200) {
                            try {
                                const json = await apiResp.json();
                                const items = json?.data ?? json?.Data ?? json?.items ?? json?.Items ?? [];
                                if (Array.isArray(items))
                                    captured.push(...items);
                            }
                            catch {
                                // ignorar
                            }
                        }
                    }
                    // Processar itens
                    for (const item of captured) {
                        const it = item;
                        const externalId = String(it.Id ?? it.id ?? it.NumeroLicitacao ?? "");
                        if (!externalId || vistos.has(externalId))
                            continue;
                        vistos.add(externalId);
                        const objeto = String(it.Objeto ?? it.Descricao ?? it.descricao ?? "");
                        if (!objeto.toLowerCase().includes(kw.keyword.toLowerCase()))
                            continue;
                        resultados.push(normalizar(it, externalId, objeto, kw.keyword));
                    }
                }
                catch (err) {
                    console.error(`Licitanet scraper error para keyword "${kw.keyword}":`, err);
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
exports.LicitanetPlaywrightScraper = LicitanetPlaywrightScraper;
function normalizar(it, externalId, objeto, matchedKeyword) {
    const valor = parseFloat(String(it.ValorEstimado ?? it.Valor ?? "0")) || undefined;
    const dataPublicacao = parseData(it.DataPublicacao ?? it.dataPublicacao);
    const dataEncerramento = parseData(it.DataEncerramentoProposta ??
        it.dataEncerramentoProposta ??
        it.DataEncerramento);
    const urlEdital = it.UrlEdital ?? it.urlEdital
        ? String(it.UrlEdital ?? it.urlEdital)
        : `https://www.licitanet.com.br/licitacoes/${externalId}`;
    const tags = [];
    if (valor && valor > 100_000)
        tags.push("alto_valor");
    if (dataEncerramento) {
        const dias = Math.ceil((new Date(dataEncerramento).getTime() - Date.now()) / 86_400_000);
        if (dias <= 3)
            tags.push("urgente");
    }
    return {
        portalExternalId: externalId,
        orgaoNome: String(it.OrgaoNome ?? it.orgaoNome ?? it.Orgao ?? it.Municipio ?? ""),
        objeto,
        modalidade: String(it.Modalidade ?? it.modalidade ?? ""),
        valorEstimado: valor,
        dataPublicacao,
        dataEncerramentoProposta: dataEncerramento,
        urlEdital,
        urlPortal: "https://www.licitanet.com.br",
        matchedKeyword,
        score: calcScore(objeto, matchedKeyword, valor, dataEncerramento),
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
