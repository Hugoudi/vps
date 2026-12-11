/**
 * Extrai texto de um PDF no browser usando pdfjs-dist.
 * Preserva estrutura de tabelas agrupando itens por linha (y) e ordenando por x.
 */
export async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;

  let fullText = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const items = content.items as any[];

    // Agrupar por linha (mesmo y aproximado) para preservar tabelas
    const rows = new Map<number, { x: number; text: string }[]>();
    for (const item of items) {
      if (!item.str?.trim()) continue;
      const y = Math.round(item.transform[5]);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push({ x: item.transform[4], text: item.str });
    }

    // Ordenar linhas de cima para baixo, e itens da esquerda para direita
    const sortedYs = Array.from(rows.keys()).sort((a, b) => b - a);
    const pageLines: string[] = [];
    for (const y of sortedYs) {
      const lineItems = rows.get(y)!.sort((a, b) => a.x - b.x);
      // Detectar gaps grandes (colunas de tabela) e inserir tab
      let line = lineItems[0].text;
      for (let j = 1; j < lineItems.length; j++) {
        const gap = lineItems[j].x - (lineItems[j - 1].x + lineItems[j - 1].text.length * 5);
        if (gap > 15) {
          line += "\t" + lineItems[j].text;
        } else {
          line += " " + lineItems[j].text;
        }
      }
      pageLines.push(line);
    }

    fullText += pageLines.join("\n") + "\n\n";
  }

  return fullText.trim();
}
