/**
 * Scraper do cnpj.biz v2 - com headers mais completos
 */

const CNPJ = "78597150000200";

async function scrapCnpjBiz(cnpj) {
  try {
    const res = await fetch(`https://cnpj.biz/${cnpj}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
        "Accept-Encoding": "gzip, deflate, br",
        "Connection": "keep-alive",
        "Upgrade-Insecure-Requests": "1",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
        "Sec-Fetch-User": "?1",
        "Cache-Control": "max-age=0",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, status: res.status, body: await res.text().catch(() => "") };
    const html = await res.text();
    
    // Extrai email
    const emailMatch = html.match(/mailto:([^"'\s]+)/i) || html.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    const email = emailMatch ? emailMatch[1] : null;

    // Extrai telefone
    const telMatch = html.match(/\((\d{2})\)\s*(\d{4,5}-\d{4})/);
    const telefone = telMatch ? `(${telMatch[1]}) ${telMatch[2]}` : null;

    return { ok: true, email, telefone, htmlLength: html.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function main() {
  console.log(`=== Scraping cnpj.biz v2: ${CNPJ} ===\n`);
  const r = await scrapCnpjBiz(CNPJ);
  
  if (!r.ok) {
    console.log(`Erro: ${r.status || r.error}`);
    if (r.body) console.log(`Body: ${r.body.slice(0, 200)}`);
    return;
  }

  console.log(`Email:    ${r.email || "n/a"}`);
  console.log(`Telefone: ${r.telefone || "n/a"}`);
  console.log(`HTML:     ${r.htmlLength} chars`);
}

main().catch(console.error);
