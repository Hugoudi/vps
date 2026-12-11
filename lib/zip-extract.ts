/**
 * Descompacta arquivos ZIP no browser usando JSZip.
 * Extrai apenas arquivos PDF, ignorando diretórios e outros tipos.
 */
export async function extractPdfsFromZip(file: File): Promise<File[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const pdfs: File[] = [];
  const allEntries = Object.entries(zip.files);
  console.log(`[zip-extract] ZIP "${file.name}" contém ${allEntries.length} entradas:`, allEntries.map(([p]) => p));

  for (const [path, entry] of allEntries) {
    if (entry.dir) continue;
    // Aceita .pdf, .PDF, ou qualquer arquivo que pareça PDF pelo nome
    const lowerPath = path.toLowerCase();
    if (!lowerPath.endsWith(".pdf")) {
      console.log(`[zip-extract] Ignorando (não é PDF): ${path}`);
      continue;
    }

    const blob = await entry.async("blob");
    const filename = path.split("/").pop() || path;
    const pdfFile = new File([blob], filename, { type: "application/pdf" });
    pdfs.push(pdfFile);
    console.log(`[zip-extract] PDF extraído: ${filename} (${(blob.size / 1024 / 1024).toFixed(2)}MB)`);
  }

  // Ordena por nome para ordem consistente (parte1.pdf, parte2.pdf, ...)
  pdfs.sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));

  console.log(`[zip-extract] Total: ${pdfs.length} PDF(s) extraídos de ${file.name}`);
  return pdfs;
}
