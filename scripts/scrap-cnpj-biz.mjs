/**
 * Scraper do cnpj.biz para extrair email, telefone e dados de contato
 */

const CNPJ = "78597150000200";
const CNPJ_FMT = "78.597.150/0002-00";

async function scrapCnpjBiz(cnpj) {
  try {
    const res = await fetch(`https://cnpj.biz/${cnpj}`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return { ok: false, status: res.status };
    const html = await res.text();
    
    // Extrai dados com regex
    const result = {
      ok: true,
      cnpj: cnpj,
      razaoSocial: null,
      email: null,
      telefone: null,
      endereco: null,
      cep: null,
      municipio: null,
      uf: null,
    };

    // Razao Social - busca em h1, title ou meta
    const titleMatch = html.match(/<title>([^<]+)/i);
    if (titleMatch) {
      const title = titleMatch[1].trim();
      result.razaoSocial = title.split(" - ")[0].trim();
    }

    // Email - busca padrao mailto: ou texto com @
    const mailtoMatch = html.match(/mailto:([^"'\s]+)/i);
    const emailTextMatch = html.match(/E-mail:\s*<a[^>]*>([^<]+)/i) || html.match(/E-mail:\s*([^\s<]+@[^\s<]+)/i);
    result.email = mailtoMatch ? decodeURIComponent(mailtoMatch[1]) : (emailTextMatch ? emailTextMatch[1].trim() : null);

    // Telefone
    const telMatch = html.match(/Telefone\(s\):\s*<a[^>]*>([^<]+)/i) || html.match(/\((\d{2})\)\s*(\d{4,5}-\d{4})/);
    if (telMatch) result.telefone = telMatch[1].trim();

    // Endereco
    const endMatch = html.match(/Logradouro:\s*<[^>]*>([^<]+)/i) || html.match(/Logradouro:\s*([^<]+)/i);
    if (endMatch) result.endereco = endMatch[1].trim();

    // CEP
    const cepMatch = html.match(/CEP:\s*<[^>]*>([^<]+)/i) || html.match(/CEP:\s*(\d{5}-?\d{3})/);
    if (cepMatch) result.cep = cepMatch[1].trim();

    // Municipio
    const munMatch = html.match(/Munic[ií]pio:\s*<[^>]*>([^<]+)/i) || html.match(/Munic[ií]pio:\s*([^<]+)/i);
    if (munMatch) result.municipio = munMatch[1].trim();

    // UF
    const ufMatch = html.match(/UF:\s*<[^>]*>([^<]+)/i) || html.match(/UF:\s*([A-Z]{2})/);
    if (ufMatch) result.uf = ufMatch[1].trim();

    return result;
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function main() {
  console.log(`=== Scraping cnpj.biz: ${CNPJ_FMT} ===\n`);
  const r = await scrapCnpjBiz(CNPJ);
  
  if (!r.ok) {
    console.log(`Erro: ${r.status || r.error}`);
    return;
  }

  console.log(`Razao Social: ${r.razaoSocial || "n/a"}`);
  console.log(`Email:        ${r.email || "n/a"}`);
  console.log(`Telefone:     ${r.telefone || "n/a"}`);
  console.log(`Endereco:     ${r.endereco || "n/a"}`);
  console.log(`CEP:          ${r.cep || "n/a"}`);
  console.log(`Municipio:    ${r.municipio || "n/a"}`);
  console.log(`UF:           ${r.uf || "n/a"}`);
}

main().catch(console.error);
