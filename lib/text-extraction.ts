import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import mammoth from "mammoth";

export type ExtractedFile = {
  text: string;
  sha256: string;
  size: number;
};

export type ExtractedWithPages = {
  text: string;
  pageTexts: string[];
  sha256: string;
  size: number;
  totalPages: number;
};

type ExtractWithPagesInput = {
  buffer: Buffer;
  mimeType?: string;
  filename?: string;
  maxPages?: number;
};

export async function saveUpload({ file, dir }: { file: File; dir: string }): Promise<ExtractedFile & { filename: string; mimeType: string; path: string }>
{
  await fs.mkdir(dir, { recursive: true });
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const filename = `${Date.now()}-${file.name}`;
  const targetPath = path.join(dir, filename);
  await fs.writeFile(targetPath, buffer);
  const extractedText = await extractText({
    buffer,
    mimeType: file.type || "application/octet-stream",
    filename: file.name,
  });

  return {
    filename,
    mimeType: file.type || "application/octet-stream",
    text: extractedText || "",
    sha256,
    size: buffer.length,
    path: targetPath,
  };
}

export async function extractFromPath({ filePath, mimeType, filename }: { filePath: string; mimeType?: string; filename?: string }) {
  const buffer = await fs.readFile(filePath);
  const text = await extractText({ buffer, mimeType, filename });
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return { text, size: buffer.length, sha256 };
}

export async function extractFromPathWithPages({ filePath, mimeType, filename, maxPages }: { filePath: string; mimeType?: string; filename?: string; maxPages?: number }): Promise<ExtractedWithPages> {
  const buffer = await fs.readFile(filePath);
  return extractFromBufferWithPages({ buffer, mimeType, filename, maxPages });
}

export async function extractFromBufferWithPages({ buffer, mimeType, filename, maxPages }: ExtractWithPagesInput): Promise<ExtractedWithPages> {
  const lowerName = (filename || "").toLowerCase();
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  
  if (mimeType?.includes("pdf") || lowerName.endsWith(".pdf")) {
    const { pageTexts, totalPages } = await extractPdfPages(buffer, maxPages);
    const text = pageTexts.join("\n");
    console.log(`📊 PDF PAGES: ${totalPages} páginas, ${text.length} caracteres`);
    return { text, pageTexts, size: buffer.length, sha256, totalPages };
  }
  
  // Para outros formatos, retornar apenas texto completo
  const text = await extractText({ buffer, mimeType, filename });
  return {
    text,
    pageTexts: [text],
    size: buffer.length,
    sha256,
    totalPages: 1
  };
}

async function extractText({ buffer, mimeType, filename }: { buffer: Buffer; mimeType?: string; filename?: string }) {
  const lowerName = (filename || "").toLowerCase();
  if (mimeType?.includes("pdf") || lowerName.endsWith(".pdf")) {
    const { pageTexts, totalPages } = await extractPdfPages(buffer);
    const text = pageTexts.join("\n");
    console.log("📊 PDF INFO:");
    console.log("  - Total de páginas:", totalPages);
    console.log("  - Texto extraído:", text.length, "caracteres");
    return text;
  }

  if (mimeType?.includes("word") || lowerName.endsWith(".docx")) {
    const result = await mammoth.extractRawText({ buffer });
    return result.value || "";
  }

  if (lowerName.endsWith(".doc")) {
    return "Conteúdo de DOC não foi extraído neste MVP. Forneça um DOCX para melhor resultado.";
  }

  return buffer.toString("utf8");
}

/**
 * Extrai texto de um PDF página a página usando pdfjs-dist.
 * Não usa o deprecated Buffer() do pdf-parse.
 */
async function extractPdfPages(buffer: Buffer, maxPages?: number): Promise<{ pageTexts: string[]; totalPages: number }> {
  // Polyfill para ambiente Node.js
  if (typeof (globalThis as any).DOMMatrix === "undefined") {
    (globalThis as any).DOMMatrix = class DOMMatrix {
      a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
      constructor(_?: any) {}
      scale(sx = 1, sy = sx) { const m = new (globalThis as any).DOMMatrix(); m.a = sx; m.d = sy; return m; }
      translate(tx = 0, ty = 0) { const m = new (globalThis as any).DOMMatrix(); m.e = tx; m.f = ty; return m; }
      multiply(o: any) { return o; }
      inverse() { return this; }
      transformPoint(p: any) { return p; }
    };
  }
  if (typeof (globalThis as any).DOMPoint === "undefined") {
    (globalThis as any).DOMPoint = class DOMPoint {
      x: number; y: number; z: number; w: number;
      constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
    };
  }

  const { pathToFileURL } = await import("url");
  const nodePath = await import("path");
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs") as any;
  const workerUrl = pathToFileURL(
    nodePath.default.join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs")
  ).href;
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

  // Cria um ArrayBuffer limpo (evita problemas com offset em buffers de pool do Node.js)
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const data = new Uint8Array(ab);
  const pdf = await pdfjsLib.getDocument({ data, stopAtErrors: false, verbosity: 0 }).promise;

  const totalPages = pdf.numPages;
  const limit = maxPages && maxPages > 0 ? Math.min(maxPages, totalPages) : totalPages;
  const pageTexts: string[] = [];

  for (let i = 1; i <= limit; i++) {
    try {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const pageText = (content.items as any[])
        .map((item: any) => item.str ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      pageTexts.push(pageText);
    } catch {
      pageTexts.push("");
    }
  }

  return { pageTexts, totalPages };
}
