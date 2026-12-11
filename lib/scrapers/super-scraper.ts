// @ts-nocheck
/**
 * Super Scraper Genérico para Sites de Transparência
 * Funciona para qualquer prefeitura sem scraper específico
 * Nota: puppeteer removido — este módulo roda em servidor dedicado (VPS), não na Vercel
 */

// puppeteer removido — browser/page agora são any (stub para build na Vercel)

export interface DocumentoEncontrado {
  id: string;
  tipo: 'ata' | 'empenho' | 'contrato' | 'outro';
  titulo: string;
  url: string;
  data?: string;
  valor?: string;
}

export interface ScraperResult {
  sucesso: boolean;
  documentos: DocumentoEncontrado[];
  padraoUsado?: string;
  erro?: string;
}

// Padrões CSS comuns para buscar atas/empenhos
const PADROES_CSS = {
  atas: [
    'a[href*="ata"]',
    'a[href*="pregao"]',
    'a:has-text("Ata")',
    '.ata',
    '[class*="ata"]',
  ],
  empenhos: [
    'a[href*="empenho"]',
    'a:has-text("Empenho")',
    '.empenho',
    '[class*="empenho"]',
    'a[href*="nota"]',
  ],
  contratos: [
    'a[href*="contrato"]',
    'a:has-text("Contrato")',
    '.contrato',
    '[class*="contrato"]',
  ],
  diarios: [
    'a[href*="diario"]',
    'a:has-text("Diário")',
    '.diario',
    '[class*="diario"]',
  ],
};

// Palavras-chave para identificar tipo de documento
const PALAVRAS_CHAVE = {
  ata: ['ata', 'pregão', 'licitação', 'homologação'],
  empenho: ['empenho', 'nota', 'ordem de serviço'],
  contrato: ['contrato', 'instrumento'],
};

export class SuperScraper {
  private browser: any = null;
  private page: any = null;

  async init() {
    // puppeteer removido — requer servidor dedicado com Chrome
    throw new Error('SuperScraper requer servidor dedicado (VPS) com Chrome instalado');
  }

  async close() {
    if (this.page) await this.page.close();
    if (this.browser) await this.browser.close();
  }

  private identificarTipo(titulo: string): 'ata' | 'empenho' | 'contrato' | 'outro' {
    const tituloLower = titulo.toLowerCase();
    
    for (const [tipo, palavras] of Object.entries(PALAVRAS_CHAVE)) {
      if (palavras.some(palavra => tituloLower.includes(palavra))) {
        return tipo as 'ata' | 'empenho' | 'contrato';
      }
    }
    
    return 'outro';
  }

  private extrairValor(texto: string): string | undefined {
    // Tenta extrair valor monetário do texto
    const match = texto.match(/R?\$?\s*[\d.,]+/);
    return match ? match[0] : undefined;
  }

  private extrairData(texto: string): string | undefined {
    // Tenta extrair data do texto (DD/MM/YYYY)
    const match = texto.match(/\d{2}\/\d{2}\/\d{4}/);
    return match ? match[0] : undefined;
  }

  async tentarPadrao(url: string, padroes: string[]): Promise<DocumentoEncontrado[]> {
    if (!this.page) throw new Error('Browser não inicializado');
    
    const documentos: DocumentoEncontrado[] = [];
    
    await this.page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
    
    for (const padrao of padroes) {
      try {
        const elementos = await this.page.$$(padrao);
        
        for (const elemento of elementos) {
          const texto = await elemento.evaluate((el: Element) => el.textContent?.trim() || '');
          const linkElement = await elemento.$('a');
          const url = linkElement ? await linkElement.evaluate((el: Element) => (el as HTMLAnchorElement).href) : '';
          
          if (texto && url) {
            documentos.push({
              id: `doc-${documentos.length}`,
              tipo: this.identificarTipo(texto),
              titulo: texto,
              url,
              data: this.extrairData(texto),
              valor: this.extrairValor(texto),
            });
          }
        }
        
        if (documentos.length > 0) break; // Encontrou documentos, para de tentar outros padrões
      } catch (error) {
        // Continua para o próximo padrão
        continue;
      }
    }
    
    return documentos;
  }

  async scrap(url: string): Promise<ScraperResult> {
    if (!this.browser || !this.page) {
      await this.init();
    }

    try {
      let documentos = await this.tentarPadrao(url, PADROES_CSS.diarios);
      if (documentos.length > 0) {
        return { sucesso: true, documentos, padraoUsado: 'diarios' };
      }

      documentos = await this.tentarPadrao(url, PADROES_CSS.atas);
      if (documentos.length > 0) {
        return { sucesso: true, documentos, padraoUsado: 'atas' };
      }

      documentos = await this.tentarPadrao(url, PADROES_CSS.empenhos);
      if (documentos.length > 0) {
        return { sucesso: true, documentos, padraoUsado: 'empenhos' };
      }

      documentos = await this.tentarPadrao(url, PADROES_CSS.contratos);
      if (documentos.length > 0) {
        return { sucesso: true, documentos, padraoUsado: 'contratos' };
      }

      return { sucesso: false, documentos: [], erro: 'Nenhum padrão funcionou' };
    } catch (error) {
      return { sucesso: false, documentos: [], erro: String(error) };
    }
  }
}

// Função principal para usar o super scraper
export async function scrapOrgao(url: string): Promise<ScraperResult> {
  const scraper = new SuperScraper();
  await scraper.init();
  
  try {
    const resultado = await scraper.scrap(url);
    return resultado;
  } finally {
    await scraper.close();
  }
}
