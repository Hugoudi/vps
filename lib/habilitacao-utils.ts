export function parseDocumentosFromBloco(bloco: any): string[] {
  if (!bloco) return [];
  const docs: string[] = [];
  // Formato parecer_tecnico
  if (bloco.juridica && Array.isArray(bloco.juridica)) {
    bloco.juridica.forEach((item: any) => {
      if (typeof item === "string") docs.push(item);
      else if (item?.item || item?.documento) docs.push(item.item || item.documento);
    });
  }
  if (bloco.fiscal_trabalhista && Array.isArray(bloco.fiscal_trabalhista)) {
    bloco.fiscal_trabalhista.forEach((item: any) => {
      if (typeof item === "string") docs.push(item);
      else if (item?.item || item?.documento) docs.push(item.item || item.documento);
    });
  }
  if (bloco.declaracoes && Array.isArray(bloco.declaracoes)) {
    bloco.declaracoes.forEach((item: any) => {
      if (typeof item === "string") docs.push(item);
      else if (item?.item || item?.documento) docs.push(item.item || item.documento);
    });
  }
  // Formato antigo (strings)
  if (Array.isArray(bloco)) {
    bloco.forEach((item: any) => {
      if (typeof item === "string") docs.push(item);
      else if (item?.item || item?.documento) docs.push(item.item || item.documento);
    });
  }
  return docs.filter(Boolean);
}

export function extractDocsFromText(text?: string | null): string[] {
  if (!text) return [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const docs: string[] = [];
  let inList = false;
  for (const line of lines) {
    if (/^(HABILITAÇÃO|DOCUMENTOS|JURÍDICA|FISCAL|TÉCNICA|ECONÔMICA)/i.test(line)) {
      inList = true;
      continue;
    }
    if (inList && (line.startsWith("-") || line.startsWith("•") || /^\d+\./.test(line))) {
      const clean = line.replace(/^[-•\d.\s]+/, "").trim();
      if (clean.length > 3) docs.push(clean);
    }
  }
  return docs;
}
