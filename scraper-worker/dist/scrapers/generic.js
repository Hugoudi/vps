"use strict";
/**
 * scraper-worker/src/scrapers/generic.ts
 *
 * Scraper Playwright genérico para plataformas sem integração dedicada.
 *
 * Estratégia (beta):
 * 1. Abre páginas candidatas de busca/listagem
 * 2. Extrai links com sinais de licitação e textos relacionados às keywords
 * 3. Normaliza para o formato padrão de licitação
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.GenericPlaywrightScraper = void 0;
const playwright_1 = require("playwright");
class GenericPlaywrightScraper {
    plataforma;
    constructor(plataforma) {
        this.plataforma = plataforma;
    }
    async scrape(portal, keywords) {
        const browser = await playwright_1.chromium.launch({ headless: true });
        const resultados = [];
        const vistos = new Set();
        try {
            const context = await browser.newContext({
                userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            });
            for (const kw of keywords) {
                const page = await context.newPage();
                try {
                    const urls = candidateUrls(portal.baseUrl, kw.keyword);
                    for (const url of urls) {
                        try {
                            await page.goto(url, { waitUntil: "domcontentloaded", timeout: 35_000 });
                        }
                        catch {
                            continue;
                        }
                        const links = await page
                            .$$eval("a[href]", (anchors, keyword) => {
                            const out = [];
                            for (const a of anchors) {
                                const href = a.href || "";
                                const text = (a.textContent || "").replace(/\s+/g, " ").trim();
                                if (!href || !text)
                                    continue;
                                const procurement = /licit|preg[aã]o|edital|dispensa|concorr|chamad/i.test(text) || /licit|preg[aã]o|edital|dispensa|concorr|chamad/i.test(href);
                                const hasKeyword = text.toLowerCase().includes(String(keyword).toLowerCase());
                                if (!(procurement || hasKeyword))
                                    continue;
                                out.push({ href, text: text.slice(0, 300) });
                                if (out.length >= 80)
                                    break;
                            }
                            return out;
                        }, kw.keyword)
                            .catch(() => []);
                        for (const item of links) {
                            const id = `${this.plataforma}:${simpleId(`${item.href}|${kw.keyword}`)}`;
                            if (vistos.has(id))
                                continue;
                            vistos.add(id);
                            resultados.push({
                                portalExternalId: id,
                                orgaoNome: portal.nome,
                                objeto: item.text,
                                modalidade: inferModalidade(item.text),
                                urlEdital: item.href,
                                urlPortal: item.href,
                                matchedKeyword: kw.keyword,
                                score: calcScore(item.text, kw.keyword),
                                tags: ["worker", "generic"],
                            });
                        }
                        if (links.length > 0)
                            break;
                    }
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
exports.GenericPlaywrightScraper = GenericPlaywrightScraper;
function candidateUrls(baseUrl, keyword) {
    const base = baseUrl.replace(/\/$/, "");
    const q = encodeURIComponent(keyword);
    return [
        `${base}/licitacoes?search=${q}`,
        `${base}/licitacoes?q=${q}`,
        `${base}/licitacoes?termo=${q}`,
        `${base}/pregoes?search=${q}`,
        `${base}/pregoes?q=${q}`,
        `${base}/editais?search=${q}`,
        `${base}/editais?q=${q}`,
        `${base}/busca?search=${q}`,
        `${base}/busca?q=${q}`,
        `${base}`,
    ];
}
function simpleId(input) {
    let hash = 0;
    for (let i = 0; i < input.length; i++) {
        hash = (hash << 5) - hash + input.charCodeAt(i);
        hash |= 0;
    }
    return Math.abs(hash).toString(36);
}
function calcScore(objeto, keyword) {
    let score = 50;
    const obj = objeto.toLowerCase();
    const kw = keyword.toLowerCase();
    if (obj.startsWith(kw))
        score += 20;
    else if (obj.includes(kw))
        score += 10;
    return Math.min(100, Math.max(0, score));
}
function inferModalidade(text) {
    if (/preg[aã]o/i.test(text))
        return "Pregão";
    if (/concorr/i.test(text))
        return "Concorrência";
    if (/dispensa/i.test(text))
        return "Dispensa";
    if (/inexig/i.test(text))
        return "Inexigibilidade";
    return undefined;
}
