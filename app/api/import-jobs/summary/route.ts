import { extractFromBufferWithPages } from "@/lib/text-extraction";
import { getOpenAIKey } from "@/lib/settings";
import { LLMProvider } from "@/lib/llm";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { checkAiLimit } from "@/lib/ai-limit";
import { NextResponse, type NextRequest } from "next/server";
import OpenAI from "openai";
import { acquireSlot, releaseSlot } from "@/lib/concurrency";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

type ProgressCallback = (msg: string, step?: number, total?: number) => Promise<void>;

const DEFER_ITEM_IMPORT_TO_CONFIRM = false;
const GENERATE_FULL_REPORT_IN_SUMMARY = false;

/**
 * Tenta extrair texto de um PDF escaneado usando a OpenAI Files API.
 * Faz upload do PDF, solicita transcrição ao gpt-4o e deleta o arquivo.
 */
async function extractTextViaFilesApi(
  buffer: Buffer,
  filename: string,
  client: OpenAI,
  sendProgress?: ProgressCallback
): Promise<string> {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await sendProgress?.(
      attempt === 1
        ? "Enviando PDF para OpenAI Files API..."
        : `Tentativa ${attempt}/${maxAttempts}...`
    );
    let fileId: string | null = null;
    try {
      const uploadedFile = await client.files.create({
        file: new File([new Uint8Array(buffer)], filename || "edital.pdf", { type: "application/pdf" }),
        purpose: "user_data" as any,
      });
      fileId = uploadedFile.id;
      await sendProgress?.(`Arquivo enviado. Aguardando leitura pelo GPT-4o...`);

      const completion = await client.chat.completions.create({
        model: "gpt-4o",
        messages: [
          {
            role: "user",
            content: [
              { type: "file" as any, file: { file_id: fileId } },
              {
                type: "text",
                text:
                  "Transcreva fielmente todo o texto visível deste PDF (edital ou licitação) em português do Brasil. " +
                  "Mantenha campos, rótulos e números (processo, edital, datas, valores) exatamente como estão. " +
                  "Responda apenas com o texto extraído, sem comentários adicionais.",
              },
            ],
          },
        ],
        max_tokens: 8000,
      });

      const result = completion.choices[0]?.message?.content?.trim() ?? "";
      if (result.length > 0) {
        await sendProgress?.(`PDF lido: ${result.length} caracteres.`);
        return result;
      }
      return result;
    } catch (e: any) {
      const is5xx = /^5\d\d/.test(String(e?.status ?? ""));
      // Limpar arquivo temporário se foi criado
      if (fileId) {
        try {
          const delFn = (client.files as any).del ?? (client.files as any).delete;
          if (typeof delFn === "function") await delFn.call(client.files, fileId).catch(() => {});
        } catch { /* ignorar */ }
      }
      if (is5xx && attempt < maxAttempts) {
        const wait = attempt * 3000;
        await sendProgress?.(`OpenAI retornou erro ${e?.status} — aguardando ${wait / 1000}s e tentando novamente...`);
        await new Promise((r) => setTimeout(r, wait));
        continue;
      }
      throw e;
    }
  }
  return "";
}

/**
 * Tenta extrair texto de um PDF escaneado convertendo as primeiras páginas
 * em imagens e enviando ao gpt-4o como image_url (fallback sem Files API).
 */
async function extractTextViaCanvasVision(
  buffer: Buffer,
  filename: string,
  client: OpenAI,
  sendProgress?: ProgressCallback
): Promise<string> {
  // Import dinâmico para evitar que fs/pdfjs sejam carregados desnecessariamente
  const os = await import("os");
  const fs = await import("fs/promises");
  const { pathToFileURL } = await import("url");
  const nodePath = await import("path");

  const tempPdfPath = nodePath.default.join(
    os.default.tmpdir(),
    `import-ocr-${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`
  );

  try {
    await fs.default.writeFile(tempPdfPath, buffer);

    // Polyfill DOMMatrix antes de carregar o pdfjs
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

    const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs") as any;
    const workerUrl = pathToFileURL(
      nodePath.default.join(process.cwd(), "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs")
    ).href;
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

    const data = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    // stopAtErrors:false + verbosity:0 para tolerar PDFs com streams corrompidos
    const pdf = await pdfjsLib.getDocument({ data, stopAtErrors: false, verbosity: 0 }).promise;
    const pagesToProcess = Math.min(5, pdf.numPages);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const nodeCanvas = require("canvas");
    const images: string[] = [];

    for (let pageNum = 1; pageNum <= pagesToProcess; pageNum++) {
      try {
        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = nodeCanvas.createCanvas(viewport.width, viewport.height);
        const ctx = canvas.getContext("2d");
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        images.push(canvas.toDataURL("image/jpeg", 0.85).split(",")[1]);
      } catch (pageErr) {
        console.warn(`⚠️ Falha ao renderizar página ${pageNum}:`, (pageErr as any)?.message);
      }
    }

    if (images.length === 0) {
      throw new Error("Nenhuma página renderizada pelo canvas/pdfjs.");
    }

    await sendProgress?.(`${images.length} página(s) renderizada(s). Enviando ao GPT-4o...`);

    const userContent: any[] = [
      {
        type: "text",
        text:
          "Transcreva fielmente o texto visível destas páginas de edital em português do Brasil. " +
          "Responda apenas com texto corrido, sem explicações adicionais.",
      },
      ...images.map((b64) => ({
        type: "image_url",
        image_url: { url: `data:image/jpeg;base64,${b64}` },
      })),
    ];

    const completion = await client.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { role: "system", content: "Você é um OCR para editais brasileiros. Não resuma, apenas transcreva." },
        { role: "user", content: userContent },
      ],
      temperature: 0,
      max_tokens: 4000,
    });

    return completion.choices[0]?.message?.content?.trim() ?? "";
  } finally {
    const fs2 = await import("fs/promises");
    await fs2.default.unlink(tempPdfPath).catch(() => undefined);
  }
}

async function extractTextWithVisionFromPdf(
  buffer: Buffer,
  originalFilename: string,
  sendProgress?: ProgressCallback
): Promise<string> {
  const apiKey = await getOpenAIKey();
  if (!apiKey) {
    await sendProgress?.("OCR ignorado: chave de API OpenAI não configurada em Configurações.");
    return "";
  }

  const client = new OpenAI({ apiKey });
  const errors: string[] = [];

  // ── 1ª tentativa: Files API (mais confiável — sem dependências de canvas/pdfjs) ──
  try {
    const result = await extractTextViaFilesApi(buffer, originalFilename, client, sendProgress);
    if (result.length > 0) return result;
    errors.push("Files API: retornou texto vazio.");
  } catch (e: any) {
    const msg = e?.message ?? String(e);
    errors.push(`Files API: ${msg}`);
    console.warn("⚠️ OCR Files API falhou:", msg);
    await sendProgress?.(`Files API falhou (${msg.substring(0, 120)}). Tentando OCR por imagem...`);
  }

  // ── 2ª tentativa: renderizar páginas com canvas e enviar como imagens ──
  try {
    const result = await extractTextViaCanvasVision(buffer, originalFilename, client, sendProgress);
    if (result.length > 0) return result;
    errors.push("Canvas Vision: retornou texto vazio.");
  } catch (e: any) {
    const msg = e?.message ?? String(e);
    errors.push(`Canvas Vision: ${msg}`);
    console.warn("⚠️ OCR Canvas Vision falhou:", msg);
    await sendProgress?.(`OCR por imagem falhou (${msg.substring(0, 120)}).`);
  }

  console.warn("⚠️ Todos os métodos OCR falharam:", errors);
  return "";
}

/**
 * Extrai itens de licitação usando IA com paginação por lotes de 20.
 * Divide o texto em janelas sobrepostas para garantir que itens próximos
 * à fronteira de 120k chars não sejam perdidos.
 * Para quando a IA retorna lista vazia (sem itens no intervalo solicitado).
 */
async function extractItemsViaQuickAI(
  text: string,
  apiKey: string,
  sendProgress?: ProgressCallback,
  onBatch?: (items: Array<{ numero: string; descricao: string; quantidade: string; valorUnitario: string; valorTotal: string; unidade: string; origem: string }>) => Promise<void>
): Promise<Array<{
  numero: string;
  descricao: string;
  quantidade: string;
  valorUnitario: string;
  valorTotal: string;
  unidade: string;
  origem: string;
}>> {
  const client = new OpenAI({ apiKey });

  // Divide o texto em janelas de 120k com sobreposição de 10k
  // para garantir que itens na fronteira não sejam cortados
  const WINDOW_SIZE = 120_000;
  const OVERLAP = 10_000;
  const windows: string[] = [];
  if (text.length <= WINDOW_SIZE) {
    windows.push(text);
  } else {
    for (let start = 0; start < text.length; start += WINDOW_SIZE - OVERLAP) {
      windows.push(text.slice(start, start + WINDOW_SIZE));
      if (start + WINDOW_SIZE >= text.length) break;
    }
  }

  const systemPrompt = `Você é um extrator especializado em tabelas de itens de editais de licitação pública brasileira.
Sua única tarefa: extrair itens de um intervalo específico da tabela de produtos/serviços.
REGRAS OBRIGATÓRIAS:
- Extraia SOMENTE itens explicitamente listados, dentro do intervalo de números solicitado
- PROIBIDO inventar ou criar itens que não existam literalmente no texto
- Se não houver itens no intervalo solicitado, retorne {"items": []}
- Responda APENAS JSON válido, sem texto adicional`;

  const BATCH_SIZE = 10;
  const MAX_BATCHES = 60; // proteção: máximo 600 itens
  const allItems: Array<{
    numero: string; descricao: string; quantidade: string;
    valorUnitario: string; valorTotal: string; unidade: string; origem: string;
  }> = [];
  const seenNums = new Set<string>();
  let consecutiveEmpty = 0;

  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const startItem = batch * BATCH_SIZE + 1;
    const endItem = (batch + 1) * BATCH_SIZE;

    await sendProgress?.(
      batch === 0
        ? `Extraindo itens 1–${BATCH_SIZE}...`
        : `Extraindo itens ${startItem}–${endItem}...`,
      batch + 1,
      MAX_BATCHES
    );

    // Usa a janela de texto mais provável de conter esses itens
    // Distribui uniformemente pelas janelas conforme o número do batch
    const windowIdx = Math.min(
      Math.floor((batch / MAX_BATCHES) * windows.length),
      windows.length - 1
    );
    const textSlice = windows[windowIdx];

    const userPrompt = `Extraia SOMENTE os itens de número ${startItem} até ${endItem} do edital abaixo.
Se não existirem itens nesse intervalo, retorne {"items": []}.
Retorne APENAS JSON:
{"items":[{"numero":"${startItem}","descricao":"...","unidade":"UND","quantidade":"1","valorUnitario":"0","valorTotal":"0"}]}

TRECHO DO EDITAL:
${textSlice}`;

    let raw = "{}";
    try {
      const completion = await client.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0,
        max_tokens: 4096,
        response_format: { type: "json_object" },
      });
      raw = completion.choices[0]?.message?.content ?? "{}";
    } catch (err) {
      console.warn(`[extractItemsViaQuickAI] Lote ${batch + 1} falhou:`, err);
      break;
    }

    let parsed: any = {};
    try { parsed = JSON.parse(raw); } catch { break; }

    const items = Array.isArray(parsed.items) ? parsed.items : [];
    if (items.length === 0) {
      consecutiveEmpty++;
      // Para após 2 lotes consecutivos vazios (garante que não para cedo demais)
      if (consecutiveEmpty >= 2) break;
      continue;
    }
    consecutiveEmpty = 0;

    let added = 0;
    const batchItems: typeof allItems = [];
    for (const item of items) {
      const descricao = String(item?.descricao || item?.descricaoTecnica || item?.description || "").trim();
      if (!descricao || descricao.length < 5) continue;
      const num = String(item?.numero ?? startItem + added);
      if (seenNums.has(num)) continue;
      seenNums.add(num);
      const entry = {
        numero: num,
        descricao,
        quantidade: String(item?.quantidade || item?.quantity || ""),
        valorUnitario: String(item?.valorUnitario || item?.valorUnitarioEstimado || ""),
        valorTotal: String(item?.valorTotal || item?.valorTotalEstimado || ""),
        unidade: String(item?.unidade || item?.unit || ""),
        origem: "ia_paginado",
      };
      allItems.push(entry);
      batchItems.push(entry);
      added++;
    }
    if (batchItems.length > 0) {
      await onBatch?.(batchItems);
    }
    console.log(`[extractItemsViaQuickAI] Lote ${batch + 1}: +${added} itens (total: ${allItems.length})`);
  }

  await sendProgress?.(`Extração paginada concluída: ${allItems.length} itens.`);
  // Ordena por número antes de retornar
  return allItems.sort((a, b) => {
    const na = parseInt(a.numero, 10) || 0;
    const nb = parseInt(b.numero, 10) || 0;
    return na - nb;
  });
}

const AI_SUMMARY_KEY = "ai-summary"
const AI_SUMMARY_MAX = 10  // máx 10 análises de edital simultâneas (SSE de até 5min cada)

export async function POST(req: NextRequest) {
  const slot = await acquireSlot(AI_SUMMARY_KEY, AI_SUMMARY_MAX)
  if (!slot.ok) {
    return NextResponse.json(
      { error: `Sistema ocupado (${slot.current}/${slot.max} análises em andamento). Tente em instantes.` },
      { status: 429 },
    )
  }

  const [user, permErr] = await requirePermission("canCreateBids");
  if (permErr) { void releaseSlot(AI_SUMMARY_KEY); return permErr; }

  const contentType = req.headers.get('content-type') || '';
  let fileBuffer: Buffer;
  let fileName: string;
  let preExtractedText: string | null = null;

  // ── Modo texto (frontend extraiu o PDF no browser) ─────────────────────────
  if (contentType.includes('application/json')) {
    try {
      const json = await req.json();
      const textFromJson = (json.text as string) || '';
      preExtractedText = textFromJson;
      fileName = json.filename || 'edital.pdf';
      fileBuffer = Buffer.from(textFromJson);
      console.log(`📥 Texto recebido: ${fileName} | ${textFromJson.length} chars`);
    } catch (e: any) {
      return NextResponse.json({ error: "Falha ao receber JSON: " + (e?.message || String(e)) }, { status: 400 });
    }
  } else {
    // ── Modo binário (PDF enviado diretamente) ───────────────────────────────
    try {
      const chunks: Buffer[] = [];
      const reader = req.body!.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) chunks.push(Buffer.from(value));
      }
      fileBuffer = Buffer.concat(chunks);
      fileName = decodeURIComponent(req.headers.get('x-filename') || 'edital.pdf');
      const header = fileBuffer.slice(0, 5).toString('ascii');
      console.log(`📥 Arquivo recebido: ${fileName} | ${(fileBuffer.length / 1024 / 1024).toFixed(2)} MB | header: "${header}"`);
    } catch (e: any) {
      const msg = e?.message || String(e);
      console.error("❌ Erro ao receber arquivo:", msg);
      return NextResponse.json({ error: "Falha ao receber arquivo: " + msg }, { status: 400 });
    }
  }

  const encoder = new TextEncoder();
  const stream = new TransformStream();
  const writer = stream.writable.getWriter();
  let streamClosed = false;

  req.signal.addEventListener("abort", () => {
    streamClosed = true;
  });

  const safeWrite = async (chunk: Uint8Array) => {
    if (streamClosed) return false;
    try {
      await writer.write(chunk);
      return true;
    } catch {
      streamClosed = true;
      return false;
    }
  };

  const safeClose = async () => {
    if (streamClosed) return;
    streamClosed = true;
    try {
      await writer.close();
    } catch {
      // ignora: conexão já encerrada pelo cliente
    }
  };

  const sendProgress = async (message: string, step?: number, total?: number) => {
    if (streamClosed) return;
    const payload: Record<string, unknown> = { progress: message };
    if (step !== undefined) payload.step = step;
    if (total !== undefined) payload.total = total;
    const jsonStr = JSON.stringify(payload);
    const encoded = encoder.encode("data: " + jsonStr + "\n\n");
    await safeWrite(encoded);
  };

  (async () => {
    const os = await import("os");
    const fsNode = await import("fs/promises");
    const pathNode = await import("path");
    let tempPdfPath: string | null = null;

    try {
      let text = "";
      let page39Text = "";

      // ── Texto já extraído no frontend (PDF grande) ──────────────────────────
      if (preExtractedText) {
        text = preExtractedText;
        page39Text = text;
        await sendProgress(`Texto recebido do frontend: ${text.length} caracteres.`);
      } else {
        await sendProgress(`Arquivo recebido: ${(fileBuffer.length / 1024 / 1024).toFixed(2)} MB. Processando...`);

        // Salvar em disco temporariamente — garante que pdfjs lê do filesystem
        tempPdfPath = pathNode.default.join(
          os.default.tmpdir(),
          `import-${Date.now()}-${fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`
        );
        await fsNode.default.writeFile(tempPdfPath, fileBuffer);
        console.log(`📁 Salvo em disco: ${tempPdfPath} (${(fileBuffer.length / 1024 / 1024).toFixed(2)} MB)`);

        // ── 1ª tentativa: pdfjs-dist lendo do disco (texto nativo, sem IA) ─────
        await sendProgress("Extraindo texto do PDF...");
        try {
          const { extractFromPathWithPages } = await import("@/lib/text-extraction");
          const withPages = await extractFromPathWithPages({
            filePath: tempPdfPath,
            mimeType: "application/pdf",
            filename: fileName,
          });
          text = withPages.text || "";
          if (withPages.pageTexts.length >= 39) {
            page39Text = withPages.pageTexts[38];
          } else {
            page39Text = text;
          }
          if (text.trim().length >= 100) {
            await sendProgress(`Texto extraído: ${text.length} caracteres em ${withPages.totalPages} página(s).`);
          } else {
            console.warn(`⚠️ pdfjs retornou ${text.length} chars para ${fileName} (${(fileBuffer.length/1024/1024).toFixed(2)} MB, ${withPages.totalPages} págs)`);
            await sendProgress(`PDF sem texto nativo (${withPages.totalPages} pág., ${text.length} chars). Parece ser um PDF escaneado — tentando OCR...`);
          }
        } catch (extractErr: any) {
          console.error("⚠️ Falha ao extrair texto do PDF:", extractErr);
          await sendProgress(`Erro na extração nativa: ${extractErr?.message || String(extractErr)}. Tentando OCR...`);
        }

        // ── 2ª tentativa: OCR via OpenAI Files API (apenas para PDFs escaneados) ─
        if (!text || text.trim().length < 100) {
          const apiKeyOcr = await getOpenAIKey();
          if (apiKeyOcr) {
            const ocrClient = new OpenAI({ apiKey: apiKeyOcr });
            const bufForOcr = await fsNode.default.readFile(tempPdfPath);

            // 2a. Files API
            try {
              const ocrText = await extractTextViaFilesApi(bufForOcr, fileName || "edital.pdf", ocrClient, sendProgress);
              if (ocrText && ocrText.trim().length >= 100) {
                text = ocrText;
                page39Text = ocrText;
                await sendProgress(`OCR concluído: ${text.length} caracteres extraídos.`);
              } else {
                await sendProgress("Files API não retornou texto. Tentando leitura por imagem...");
              }
            } catch (ocrErr: any) {
              console.warn("⚠️ Files API falhou:", ocrErr?.message);
              await sendProgress(`Files API indisponível (${String(ocrErr?.message || "").substring(0, 60)}). Tentando leitura por imagem...`);
            }

            // 2b. Canvas Vision (fallback quando Files API falha ou retorna pouco)
            if (!text || text.trim().length < 100) {
              try {
                const visionText = await extractTextViaCanvasVision(bufForOcr, fileName || "edital.pdf", ocrClient, sendProgress);
                if (visionText && visionText.trim().length >= 100) {
                  text = visionText;
                  page39Text = visionText;
                  await sendProgress(`Leitura por imagem concluída: ${text.length} caracteres.`);
                }
              } catch (visionErr: any) {
                console.warn("⚠️ Canvas Vision falhou:", visionErr?.message);
                await sendProgress(`Leitura por imagem falhou: ${String(visionErr?.message || "").substring(0, 60)}.`);
              }
            }
          } else {
            await sendProgress("Chave OpenAI não configurada — não é possível processar PDFs escaneados. Configure em Configurações → IA.");
          }
        }
      }

      if (!text || text.trim().length < 100) {
        const emptyData = {
          error:
            `Não foi possível extrair conteúdo do PDF (arquivo: ${(fileBuffer.length / 1024).toFixed(0)} KB, texto: ${text.length} chars). ` +
            "O PDF parece ser escaneado (sem texto nativo). Configure a chave OpenAI em Configurações → IA para habilitar OCR automático.",
          done: true,
        };
        const emptyJson = JSON.stringify(emptyData);
        const emptyEncoded = encoder.encode("data: " + emptyJson + "\n\n");
        await writer.write(emptyEncoded);
        await writer.close();
        return;
      }

      await sendProgress(`Conteúdo extraído: ${text.length} caracteres. Iniciando análise...`);

      const normalizeValue = (value?: string | null) => {
        if (!value || typeof value !== "string") return "";
        const cleaned = value.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
        if (!cleaned) return "";
        const lower = cleaned.toLowerCase();
        if (lower === "não informado" || lower === "nao informado" || lower === "n/a") return "";
        return cleaned;
      };

      const extractLabel = (source: string, labelRegex: string) => {
        const regex = new RegExp(`${labelRegex}\\s*:\\s*([^\\n\\r]+)`, "i");
        const match = source.match(regex);
        return normalizeValue(match?.[1]);
      };

      // ========== VERIFICAÇÃO DE LIMITE DE IA ==========
      if (user.organizationId) {
        const aiLimit = await checkAiLimit(user.organizationId);
        if (!aiLimit.allowed) {
          await sendProgress(`⚠️ Limite de IA atingido (${aiLimit.used}/${aiLimit.limit} análises este mês). Faça upgrade do plano para continuar.`);
          const payload = JSON.stringify({ ai_limit_reached: true, used: aiLimit.used, limit: aiLimit.limit });
          await safeWrite(encoder.encode("data: " + payload + "\n\n"));
          await safeWrite(encoder.encode("data: [DONE]\n\n"));
          await writer.close();
          return;
        }
        if (aiLimit.remaining <= 1 && aiLimit.limit > 0) {
          await sendProgress(`Atenção: esta é sua última análise gratuita (${aiLimit.used + 1}/${aiLimit.limit}).`);
        }
      }

      // ========== EXTRAÇÃO PRINCIPAL VIA IA ==========
      await sendProgress("Iniciando leitura do edital com IA...");
      const headerData: Record<string, string> = {};
      const textForMetadata = text;
      let aiParsedFallback: Awaited<ReturnType<LLMProvider["parseBidFromText"]>> | null = null;
      // Buscar prompt ativo: tenta da organização primeiro, depois o global (padrão para todos)
      const activePrompt =
        (user.organizationId
          ? await prisma.promptConfig.findFirst({ where: { isActive: true, organizationId: user.organizationId } })
          : null) ??
        await prisma.promptConfig.findFirst({ where: { isActive: true, organizationId: null } });
      const customPrompt = activePrompt
        ? { systemPrompt: activePrompt.systemPrompt, userPromptTemplate: activePrompt.userPromptTemplate }
        : undefined;

      if (activePrompt) {
        await sendProgress(`Usando PromptConfig ativo: ${activePrompt.name}`);
      }

      // ── IA PRIMEIRO: lê metadados + itens em uma única chamada ──────────────
      const apiKeyMain = await getOpenAIKey();
      if (apiKeyMain) {
        await sendProgress("IA lendo o edital com IA...");
        try {
          const llm = new LLMProvider(apiKeyMain, {
            organizationId: user.organizationId ?? undefined,
            userId: user.id,
          });
          const openaiClient = (llm as any).client as OpenAI;

          // ── Modo Bloco a Bloco (prompt customizado parecer_tecnico) ──────────
          if (activePrompt && openaiClient) {
            const sysPrompt = activePrompt.systemPrompt;
            const userTpl   = activePrompt.userPromptTemplate;
            const fullText  = text.length > 200000 ? text.slice(0, 200000) : text;

            // ── Segmentação do texto por relevância ───────────────────────────
            // Cada bloco recebe apenas a fatia mais provável de conter seus dados,
            // reduzindo tokens por chamada de ~50k para ~10-20k.
            const slice = (start: number, end: number) =>
              fullText.slice(
                Math.floor(start * fullText.length),
                Math.floor(end * fullText.length)
              );

            const itemSectionPatterns = [
              /ITENS?\s+LICITADOS/i,
              /TABELA\s+DE\s+PRE[ÇC]OS/i,
              /LISTA\s+DE\s+ITENS/i,
              /OBJETO\s+DA\s+LICITA/i,
              /PLANILHA\s+(DE\s+)?ITENS/i,
              /\bItem\s+\d{1,3}\b/i,
              /\bITEM\s+\d{1,3}\b/,
            ];
            let itemSectionIdx = -1;
            for (const pat of itemSectionPatterns) {
              const m = fullText.search(pat);
              if (m > 0) { itemSectionIdx = m; break; }
            }
            const itemStart = itemSectionIdx > 0
              ? itemSectionIdx / fullText.length
              : 0.5;

            const BLOCK_GROUPS: Array<{ keys: string[]; label: string; textSlice: string }> = [
              {
                keys: ["identificacao", "bloco_1_resumo_executivo"],
                label: "Bloco 1 — Resumo Executivo",
                textSlice: fullText.slice(0, Math.min(30000, fullText.length * 0.25)),
              },
              {
                keys: ["bloco_2_pontos_criticos"],
                label: "Bloco 2 — Pontos Críticos",
                textSlice: fullText.slice(0, Math.min(60000, fullText.length * 0.5)),
              },
              {
                keys: ["bloco_3_estruturacao_proposta", "bloco_4_habilitacao"],
                label: "Blocos 3-4 — Proposta e Habilitação",
                // Ampliado: habilitação costuma estar na segunda metade do edital
                textSlice: slice(0.05, 0.85),
              },
              {
                // Blocos de síntese: dependem do documento inteiro para gerar
                // checklist, análise jurídica e sugestões táticas com qualidade.
                keys: ["bloco_5_checklist_participacao", "bloco_6_analise_juridica_estrategica", "bloco_7_sugestoes_taticas"],
                label: "Blocos 5-6-7 — Checklist, Jurídica e Táticas",
                textSlice: fullText, // texto completo para síntese
              },
              {
                keys: ["bloco_8_itens_licitados_destaque"],
                label: "Bloco 8 — Itens Licitados",
                textSlice: fullText.slice(Math.floor(itemStart * fullText.length)),
              },
            ];

            const callBlock = async (group: typeof BLOCK_GROUPS[number]) => {
              // Instruções específicas por bloco para orientar o AI sobre o que extrair
              const blockInstructions: Record<string, string> = {
                "identificacao": `Extraia: cliente (nome do órgão/empresa contratante), assunto (título resumido), data_analise, especialista (se houver).`,

                "bloco_1_resumo_executivo": `Extraia do edital os seguintes campos:
- cnpj: CNPJ do órgão licitante no formato XX.XXX.XXX/XXXX-XX (ou null se não encontrado)
- orgao_licitante: nome completo do órgão licitante
- modalidade_numero: ex. "Pregão Eletrônico nº 002/2026"
- processo_administrativo: número do processo
- objeto: descrição completa do objeto da licitação
- valor_estimado_total: valor total estimado (ex. "R$ 3.571.971,59")
- criterio_julgamento: critério de julgamento (ex. "Menor Preço Por Lote")
- modo_disputa: modo de disputa (ex. "Aberto", "Fechado")
- tratamento_me_epp: se há tratamento diferenciado para ME/EPP ("Sim"/"Não")
- portal_eletronico: URL do portal eletrônico
- data_sessao_publica: data e hora da sessão pública`,

                "bloco_2_pontos_criticos": `Extraia os PONTOS CRÍTICOS E RISCOS JURÍDICOS do edital. Retorne um ARRAY com TODOS os itens encontrados. Para cada item:
- item_edital: seção ou cláusula do edital (ex. "Art. 15", "Item 3.2")
- risco: descrição do risco (ex. "Desclassificação por proposta com valor acima do estimado")
- consequencia: consequência do risco (ex. "Impedimento de participação")
- recomendacao: recomendação prática (ex. "Verificar planilha de preços de referência")
Inclua riscos sobre: habilitação, prazos, requisitos técnicos, vedações, condições de participação, exigências de documentação.`,

                "bloco_3_estruturacao_proposta": `Extraia a estrutura da proposta comercial:
- dados_obrigatorios: lista de campos obrigatórios na proposta (array de strings)
- prazo_validade_proposta: prazo de validade da proposta (ex. "60 dias")
- criterio_aceitabilidade: critérios de aceitação de preços
- forma_apresentacao: forma de apresentação da proposta
- requisitos_tecnicos: requisitos técnicos obrigatórios (array)
- informacoes_adicionais: outras informações relevantes`,

                "bloco_4_habilitacao": `Extraia TODOS os documentos de habilitação exigidos, separados por categoria:
- juridica: array de documentos de habilitação jurídica (ex. ["Ato constitutivo/contrato social", "RG e CPF dos sócios"])
- fiscal_trabalhista: array de certidões fiscais e trabalhistas (ex. ["CND Federal", "FGTS", "CNDT"])
- economica: array de requisitos econômico-financeiros (ex. ["Certidão de falência", "Balanço patrimonial", "Índices financeiros LG/SG/LC"])
- declaracoes: array de declarações exigidas (ex. ["Declaração de idoneidade", "Declaração de trabalho infantil"])
Inclua TODOS os documentos mencionados no edital.`,

                "bloco_5_checklist_participacao": `Gere um CHECKLIST PRÁTICO completo de participação com base no edital. Retorne um ARRAY de itens onde cada um tem:
- passo: número sequencial
- tarefa: descrição da tarefa a realizar
- prazo: prazo ou momento em que deve ser feito (ex. "Antes da sessão", "No momento da proposta")
- documento: documento ou item a preparar (se aplicável)
- observacao: observação importante (se houver)
Inclua passos para: cadastro no portal, credenciamento, proposta, habilitação jurídica, fiscal, trabalhista, econômico-financeira, qualificação técnica, declarações obrigatórias, envio de anexos, sessão pública, recursos e assinatura.
Em cada passo de habilitação, cite nominalmente os documentos exigidos no edital e a cláusula/seção de origem quando identificável.`,

                "bloco_6_analise_juridica_estrategica": `Elabore uma análise jurídica e estratégica com:
- base_legal: leis e normas aplicáveis (ex. "Lei 14.133/2021", "LC 123/2006")
- pontos_atencao: array de pontos de atenção jurídica (cláusulas restritivas, exigências excessivas)
- oportunidades: array de oportunidades estratégicas (ex. benefícios para ME/EPP, possibilidade de consórcio)
- riscos_juridicos: array de riscos jurídicos identificados
- recomendacoes: array de recomendações jurídicas para participação`,

                "bloco_7_sugestoes_taticas": `Elabore sugestões táticas práticas para participar desta licitação:
- sugestoes: array de sugestões táticas, onde cada uma tem:
  - titulo: título curto da sugestão
  - descricao: descrição detalhada
  - prioridade: "alta", "média" ou "baixa"
Inclua sugestões sobre: precificação, composição de proposta, documentação, prazos, estratégia de lance.`,

                "bloco_8_itens_licitados_destaque": `Extraia TODOS os itens licitados. Retorne um ARRAY com TODOS os itens encontrados (não omita nenhum). Para cada item:
- item: número do item
- descricao: descrição completa do item
- quantidade: quantidade (número)
- unidade: unidade de medida (ex. "UN", "CX")
- valor_unitario: valor unitário estimado (número ou null se não informado)
- valor_total: valor total estimado (número ou null se não informado)
Não resuma a descrição e não agrupe itens distintos.`,
              };

              const relevantInstructions = group.keys
                .map(k => blockInstructions[k])
                .filter(Boolean)
                .join("\n\n");

              // Usa o systemPrompt do activePrompt como base (contexto e papel do analista),
              // e acrescenta as instruções específicas de extração JSON para este bloco.
              const focusedSys = `${sysPrompt}

---
INSTRUÇÃO DESTA CHAMADA — extraia SOMENTE estes campos em formato JSON:
${group.keys.map(k => `- parecer_tecnico.${k}`).join("\n")}

${relevantInstructions}

REGRAS DE SAÍDA:
- Retorne APENAS um JSON válido no formato: {"parecer_tecnico": {${group.keys.map(k => `"${k}": ...`).join(", ")}}}
- NÃO inclua campos fora da lista acima
- NÃO use "Ver edital" como resposta — extraia o conteúdo real do texto
- Se uma informação não estiver no texto, use null para campos simples ou [] para arrays
- Seja específico, fiel ao conteúdo do edital e fundamentado conforme sua formação jurídica`;

              const userMsg = `Analise o seguinte trecho do edital e extraia as informações solicitadas:\n\n${group.textSlice}`;

              // Retry com backoff em caso de 429
              const MAX_RETRIES = 4;
              for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
                try {
                  const isItemsBlock = group.keys.includes("bloco_8_itens_licitados_destaque");
                  const completion = await openaiClient.chat.completions.create({
                    model: "gpt-4o-mini",
                    messages: [
                      { role: "system", content: focusedSys },
                      { role: "user",   content: userMsg },
                    ],
                    temperature: 0.2,
                    max_tokens: isItemsBlock ? 16384 : 8000,
                    response_format: { type: "json_object" },
                  }, { timeout: 120000 });

                  const raw = completion.choices[0]?.message?.content ?? "{}";
                  let parsed: any;
                  try { parsed = JSON.parse(raw); }
                  catch { parsed = {}; }
                  return parsed?.parecer_tecnico ?? {};
                } catch (e: any) {
                  if (e?.status === 429 && attempt < MAX_RETRIES) {
                    // Respeita o retry-after da API, ou usa backoff exponencial
                    const retryAfterMs = e?.headers?.["retry-after-ms"]
                      ? Number(e.headers["retry-after-ms"])
                      : Math.min(attempt * 15000, 60000);
                    await sendProgress(`Rate limit no ${group.label} — aguardando ${Math.round(retryAfterMs / 1000)}s (tentativa ${attempt}/${MAX_RETRIES})...`).catch(() => {});
                    await new Promise(r => setTimeout(r, retryAfterMs));
                    continue;
                  }
                  console.warn(`⚠️ Falha no ${group.label}:`, e);
                  return {};
                }
              }
              return {};
            };

            // Rodar blocos SEQUENCIALMENTE para não estourar o TPM (200k/min)
            // Cada bloco recebe só sua fatia do texto → ~10-20k tokens por chamada.
            const mergedPt: Record<string, any> = {};
            // Rodar blocos em paralelo — cada um usa fatia focada do texto,
            // reduzindo tokens por chamada. Retry de 429 já está em callBlock().
            await sendProgress(`Analisando ${BLOCK_GROUPS.length} blocos em paralelo...`, 0, BLOCK_GROUPS.length);
            const blockResults = await Promise.all(
              BLOCK_GROUPS.map(async (group, gi) => {
                sendProgress(`→ Iniciando ${group.label} (${Math.round(group.textSlice.length / 1000)}k chars)...`).catch(() => {});
                const partial = await callBlock(group);
                sendProgress(`✓ ${group.label} concluído.`, gi + 1, BLOCK_GROUPS.length).catch(() => {});
                return partial;
              })
            );
            for (const partial of blockResults) {
              for (const [k, v] of Object.entries(partial)) {
                if (v !== null && v !== undefined) {
                  if (Array.isArray(v) && Array.isArray(mergedPt[k])) {
                    mergedPt[k] = [...mergedPt[k], ...v];
                  } else if (!mergedPt[k]) {
                    mergedPt[k] = v;
                  }
                }
              }
            }

            await sendProgress(
              GENERATE_FULL_REPORT_IN_SUMMARY
                ? "✓ Todos os blocos concluídos. Gerando parecer jurídico completo..."
                : "✓ Todos os blocos concluídos. Montando resumo estruturado..."
            );

            let parecerFull = "";
            if (GENERATE_FULL_REPORT_IN_SUMMARY) {
              try {
                const userMsg = userTpl && userTpl !== "{{TEXT}}"
                  ? userTpl.replace("{{TEXT}}", fullText.slice(0, 120000))
                  : `Analise o seguinte edital e produza os 8 blocos analíticos completos conforme suas instruções:\n\n${fullText.slice(0, 120000)}`;

                const parecerCompletion = await openaiClient.chat.completions.create({
                  model: "gpt-4o-mini",
                  messages: [
                    { role: "system", content: sysPrompt },
                    { role: "user",   content: userMsg },
                  ],
                  temperature: 0.3,
                  max_tokens: 8000,
                }, { timeout: 180000 });
                parecerFull = parecerCompletion.choices[0]?.message?.content?.trim() ?? "";
                if (parecerFull) await sendProgress("✓ Parecer jurídico completo gerado.");
              } catch (e: any) {
                console.warn("⚠️ Falha ao gerar parecer completo:", e?.message || e);
              }
            }

            // Monta um objeto compatível com aiParsedFallback
            // pt1 pode ser string (narrativa do parecerFull) ou objeto (JSON extraído)
            const pt1Raw = mergedPt.bloco_1_resumo_executivo ?? {};
            const pt1 = typeof pt1Raw === "object" && pt1Raw !== null && !Array.isArray(pt1Raw) ? pt1Raw : {} as any;
            const ptIdRaw = mergedPt.identificacao ?? {};
            const ptId = typeof ptIdRaw === "object" && ptIdRaw !== null && !Array.isArray(ptIdRaw) ? ptIdRaw : {} as any;
            const synthetic: any = {
              parecer_tecnico: mergedPt,
              parecerFull,
              orgao:          pt1.orgao_licitante   ?? ptId.cliente  ?? "",
              cnpj:           pt1.cnpj              ?? null,
              numeroProcesso: pt1.processo_administrativo             ?? "",
              numeroEdital:   pt1.modalidade_numero                   ?? "",
              title:          pt1.objeto                              ?? "",
              description:    pt1.objeto                              ?? "",
              dataAbertura:   pt1.data_sessao_publica                 ?? null,
              items: (Array.isArray(mergedPt.bloco_8_itens_licitados_destaque) ? mergedPt.bloco_8_itens_licitados_destaque : []).map((x: any, i: number) => ({
                numero:               String(x.item ?? x.numero ?? i + 1),
                descricaoTecnica:     x.descricao ?? x.description ?? "",
                quantidade:           x.quantidade ?? x.quantidade_estimada ?? "",
                unidade:              x.unidade ?? "",
                valorUnitarioEstimado: x.valor_unitario ?? x.valorUnitario ?? "",
                valorTotalEstimado:    x.valor_total    ?? x.valorTotal    ?? "",
              })),
            };
            aiParsedFallback = synthetic;

          } else {
            // ── Modo chamada única (sem prompt customizado) ──────────────────
            const heartbeatMsgs = [
              "IA analisando cláusulas e requisitos do edital...",
              "IA mapeando habilitação, sanções e prazos...",
              "IA extraindo itens e valores estimados...",
              "IA quase terminando a análise...",
              "IA ainda processando (edital grande)... aguarde mais um momento...",
            ];
            let hbIdx = 0;
            const heartbeat = setInterval(() => {
              sendProgress(heartbeatMsgs[Math.min(hbIdx++, heartbeatMsgs.length - 1)]).catch(() => {});
            }, 20_000);

            let parsed: Awaited<ReturnType<LLMProvider["parseBidFromText"]>>;
            try {
              parsed = await llm.parseBidFromText(text, customPrompt);
            } finally {
              clearInterval(heartbeat);
            }
            aiParsedFallback = parsed;
          }

          // Preencher headerData a partir da resposta da IA
          const fp = aiParsedFallback as any;
          if (fp?.orgao)           headerData.orgao          = normalizeValue(fp.orgao);
          if (fp?.cnpj)            headerData.cnpj            = normalizeValue(fp.cnpj);
          if (fp?.numeroProcesso)  headerData.processo        = normalizeValue(fp.numeroProcesso);
          if (fp?.numeroEdital)    headerData.numeroEdital    = normalizeValue(fp.numeroEdital);
          if (fp?.title || fp?.description)
            headerData.objeto = normalizeValue(fp.title || fp.description);
          if (fp?.dataAbertura) {
            const d = new Date(fp.dataAbertura);
            if (!Number.isNaN(d.getTime())) headerData.dataSessao = d.toLocaleString("pt-BR");
          }
          if (fp?.dataEncerramento) {
            const d = new Date(fp.dataEncerramento);
            if (!Number.isNaN(d.getTime())) headerData.dataPublicacao = d.toLocaleDateString("pt-BR");
          }
          const joined = `${fp?.numeroEdital || ""} ${fp?.title || ""} ${fp?.description || ""}`.toLowerCase();
          if (!headerData.modalidade) {
            if (joined.includes("pregão") || joined.includes("pregao")) headerData.modalidade = "Pregão Eletrônico";
            else if (joined.includes("concorrência") || joined.includes("concorrencia")) headerData.modalidade = "Concorrência";
            else if (joined.includes("dispensa")) headerData.modalidade = "Dispensa de Licitação";
          }
          // Campos extras do bloco de análise
          const analise = fp?.analise || {};
          const resumo = analise.resumoExecutivo || analise.bloco1_identificacao?.tabelaCompleta
            || fp?.parecer_tecnico?.bloco_1_resumo_executivo || {};
          if (!headerData.valorEstimado && resumo.valorEstimadoTotal)
            headerData.valorEstimado = normalizeValue(resumo.valorEstimadoTotal);
          if (!headerData.valorEstimado && resumo.valor_estimado_total)
            headerData.valorEstimado = normalizeValue(resumo.valor_estimado_total);
          if (!headerData.portal && resumo.portalEletronico)
            headerData.portal = normalizeValue(resumo.portalEletronico);
          if (!headerData.portal && resumo.portal_eletronico)
            headerData.portal = normalizeValue(resumo.portal_eletronico);
          if (!headerData.dataSessao && resumo.dataHoraSessao)
            headerData.dataSessao = normalizeValue(resumo.dataHoraSessao);
          if (!headerData.criterio && resumo.criterioJulgamento)
            headerData.criterio = normalizeValue(resumo.criterioJulgamento);
        } catch (llmErr) {
          console.warn("⚠️ IA falhou na leitura principal, complementando com regex:", llmErr);
          await sendProgress("IA encontrou dificuldade. Complementando com extração por padrões...");
        }
      } else {
        await sendProgress("Chave OpenAI não configurada — usando extração por padrões (regex)...");
      }

      // ── Regex CNPJ (fallback se IA não encontrou) ─────────────────────────
      if (!headerData.cnpj) {
        const cnpjMatch = textForMetadata.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
        if (cnpjMatch) headerData.cnpj = cnpjMatch[0];
      }

      // ── REGEX COMPLEMENTA campos ainda vazios ───────────────────────────────
      const fill = (key: string, value: string | undefined) => {
        if (value && !headerData[key]) headerData[key] = value;
      };

      fill("orgao",        extractLabel(textForMetadata, "(?:Órgão\\s+Responsável|Orgao\\s+Responsavel|Órgão|Orgao)"));
      fill("localizacao",  extractLabel(textForMetadata, "(?:Localização\\/UF|Localizacao\\/UF|Localização|Localizacao)"));
      fill("empresa",      extractLabel(textForMetadata, "(?:Empresa\\/Contratante|Empresa|Contratante)"));
      fill("modalidade",   extractLabel(textForMetadata, "(?:Modalidade\\s+de\\s+Licitação|Modalidade\\s+de\\s+Licitacao|Modalidade)"));
      fill("numeroEdital", extractLabel(textForMetadata, "(?:Número\\s+do\\s+Edital|Numero\\s+do\\s+Edital|N[úu]mero\\s+Edital)"));
      fill("processo",     extractLabel(textForMetadata, "(?:Número\\s+do\\s+Processo|Numero\\s+do\\s+Processo|Processo)"));
      fill("objeto",       extractLabel(textForMetadata, "(?:Objeto\\s+do\\s+Certame|Objeto)"));
      fill("valorEstimado",extractLabel(textForMetadata, "(?:Valor\\s+Estimado|Valor\\s+Estimado\\s+Total)"));
      fill("valorTotal",   extractLabel(textForMetadata, "(?:Valor\\s+Total|Valor\\s+Global)"));
      fill("dataPublicacao",extractLabel(textForMetadata, "(?:Data\\s+de\\s+Publicação|Data\\s+de\\s+Publicacao)"));
      fill("dataSessao",   extractLabel(textForMetadata, "(?:Data\\/Hora\\s+Sessão\\s+Pública|Data\\/Hora\\s+Sessao\\s+Publica)"));
      fill("portal",       extractLabel(textForMetadata, "(?:Portal\\s+Eletrônico|Portal\\s+Eletronico|Portal)"));
      fill("responsavel",  extractLabel(textForMetadata, "(?:Responsável\\/Gestor|Responsavel\\/Gestor|Responsável|Responsavel|Gestor|Pregoeiro)"));
      fill("telefone",     extractLabel(textForMetadata, "(?:Telefone|Contato)"));
      fill("email",        extractLabel(textForMetadata, "(?:Email|E-mail)"));
      fill("local",        extractLabel(textForMetadata, "(?:Local\\s+de\\s+Realização|Local\\s+de\\s+Realizacao|Local\\s+de\\s+Entrega)"));
      fill("criterio",     extractLabel(textForMetadata, "(?:Critério\\s+de\\s+Julgamento|Criterio\\s+de\\s+Julgamento|Critério)"));
      fill("prazo",        extractLabel(textForMetadata, "(?:Prazo\\s+de\\s+Execução|Prazo\\s+de\\s+Execucao|Vigência)"));

      // Regex específicos adicionais para campos comuns
      if (!headerData.orgao) {
        const m = textForMetadata.match(/(?:PREFEITURA\s+MUNICIPAL(?:\s+DO)?\s+(?:MUNICIPIO\s+DE\s+)?([A-ZÀÁÃÂÉÊÍÓÔÕÚ\s'-]+))/i);
        if (m) headerData.orgao = m[0].replace(/\s+/g, " ").trim().substring(0, 120);
      }
      if (!headerData.localizacao) {
        // Sem /i para que UF seja maiúsculo e não confunda terminais de palavras (ex: "Neves" com "ES")
        const m = textForMetadata.match(/([A-ZÀÁÃÂÉÊÍÓÔÕÚ][a-zàáãâéêíóôõú\s'-]+)\s*\/\s*(RO|AC|AM|RR|PA|AP|TO|MA|PI|CE|RN|PB|PE|AL|SE|BA|MG|ES|RJ|SP|PR|SC|RS|MS|MT|GO|DF)\b/);
        if (m) headerData.localizacao = `${m[1].trim()}/${m[2]}`;
      }
      if (!headerData.modalidade || !headerData.numeroEdital) {
        const m = textForMetadata.match(/PREGÃO\s+ELETRÔNICO\s+(?:Nº|N[°º]|n[ºo°]?)?\s*(\d+\/\d{4})/i);
        if (m) { fill("modalidade", "Pregão Eletrônico"); fill("numeroEdital", m[1]); }
      }
      if (!headerData.processo) {
        const m = textForMetadata.match(/(?:Processo|PROCESSO)\s*[:=]?\s*([\d.\s\/\-]{8,30})/i);
        if (m) headerData.processo = m[1].trim().substring(0, 50);
      }
      if (!headerData.objeto) {
        const m = textForMetadata.match(/objeto[\s\S]{0,50}?:[\s\n]*(.*?(?:aquisição|contratação|prestação|fornecimento)[^.]{10,200})/i);
        if (m) headerData.objeto = m[1].replace(/\s+/g, " ").trim().substring(0, 300);
      }
      if (!headerData.valorEstimado) {
        const m = textForMetadata.match(/(?:valor|VALOR)[\s\S]{0,50}?(?:estimado|total|global)[\s\S]{0,30}?R\$\s*([\d.,]+)/i);
        if (m) headerData.valorEstimado = `R$ ${m[1]}`;
      }
      if (!headerData.valorTotal) {
        const m = textForMetadata.match(/(?:Valor\s+Total|Valor\s+Global)[\s\S]{0,50}?R\$\s*([\d.,]+)/i);
        if (m) headerData.valorTotal = `R$ ${m[1]}`;
      }
      if (!headerData.email) {
        const m = textForMetadata.match(/([a-zA-Z0-9._%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
        if (m) headerData.email = m[1];
      }
      if (!headerData.dataSessao) {
        const m = textForMetadata.match(/(?:sessão\s+pública|abertura)[\s\S]{0,200}?(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/i);
        if (m) headerData.dataSessao = m[1];
      }
      if (!headerData.portal) {
        const m = textForMetadata.match(/(?:https?:\/\/)?(licitanet\.com\.br|comprasnet\.gov\.br|pncp\.gov\.br)/i);
        if (m) headerData.portal = m[1];
      }
      
      // Localização — UF deve ser maiúsculo (sem /i) para não confundir terminações de palavras como "Neves" com "ES"
      const locMatch = textForMetadata.match(/(?:Munic[íi]pio\s+de\s+|MUNICIPIO\s+DE\s+)?([A-ZÀÁÃÂÉÊÍÓÔÕÚ][A-ZÀÁÃÂÉÊÍÓÔÕÚa-zàáãâéêíóôõú\s'-]+(?:D'OESTE|DO\s+[A-Z]+)?)\s*\/\s*(RO|AC|AM|RR|PA|AP|TO|MA|PI|CE|RN|PB|PE|AL|SE|BA|MG|ES|RJ|SP|PR|SC|RS|MS|MT|GO|DF)\b/);
      if (locMatch) {
        headerData.localizacao = `${locMatch[1].trim()}/${locMatch[2]}`;
      }
      
      // Processo - padrões MUITO mais genéricos e agressivos
      let procMatch = textForMetadata.match(/(?:Número\s+do\s+Processo|Processo|PROCESSO|Proc\.?|Nº Processo)\s*[:=]?\s*([\d\.\s\/\-]{8,40})/i);
      if (procMatch) {
        const procRaw = procMatch[1].trim();
        const digitCount = (procRaw.match(/\d/g) || []).length;
        if (digitCount >= 5) { // ignora números de seção tipo "1.1.2"
          const procFormatted = procRaw.match(/(\d+)\/(\d{4})/);
          headerData.processo = procFormatted ? `${procFormatted[1]}/${procFormatted[2]}` : procRaw.substring(0, 50);
        }
      } else {
        // Fallback: busca QUALQUER sequência de números/pontos/barras que pareça um processo (8-15 dígitos)
        procMatch = textForMetadata.match(/(\d{4,8}[\.\s\-]?\d{4}[\.\s\-]?\d{1,8})/i);
        if (procMatch) {
          headerData.processo = procMatch[1].trim();
        }
      }
      
      // Último fallback: procura por "Processo:" seguido de qualquer coisa que pareça um número
      if (!headerData.processo) {
        procMatch = textForMetadata.match(/Processo[\s\S]{0,50}?(\d{4,})/i);
        if (procMatch && procMatch.index != null) {
          const extracted = textForMetadata.substring(procMatch.index + procMatch[0].length - 10, procMatch.index + procMatch[0].length + 50);
          const numMatch = extracted.match(/(\d+\/\d{4,})/);
          if (numMatch) {
            headerData.processo = numMatch[1];
          }
        }
      }
      
      // Modalidade e Número do Edital
      const editalMatch = textForMetadata.match(/PREGÃO\s+ELETRÔNICO\s+(?:Nº|N[°º]|n[ºo°]?)?\s*(\d+\/\d{4})/i);
      if (editalMatch) {
        headerData.modalidade = "Pregão Eletrônico";
        headerData.numeroEdital = editalMatch[1];
      }
      
      // Objeto - procurar no texto
      const objetoMatch = textForMetadata.match(/(?:objeto|OBJETO)[\s\S]{0,50}?:[\s\n]*(.*?(?:aquisição|contratação|prestação|fornecimento)[^\.]{10,200})/i);
      if (objetoMatch) {
        headerData.objeto = objetoMatch[1].replace(/\s+/g, ' ').trim().substring(0, 300);
      }
      
      // Valor Estimado
      const valorMatch = textForMetadata.match(/(?:valor|VALOR)[\s\S]{0,50}?(?:estimado|total|global)[\s\S]{0,30}?R\$\s*([\d.,]+)/i);
      if (valorMatch) {
        headerData.valorEstimado = `R$ ${valorMatch[1]}`;
      }
      
      // Data/Hora da Sessão Pública - padrões MUITO mais agressivos
      let sessaoMatch = textForMetadata.match(/(?:data\s+(?:e\s+)?hora|hora\s+da|data\s+da|sessão\s+pública|abertura|encerramento)[\s\S]{0,200}?(\d{1,2}[\.\/\-]\d{1,2}[\.\/\-]\d{4})[\s\S]{0,100}?(\d{1,2}:?\d{2}(?::?\d{2})?)?/i);
      
      if (sessaoMatch && sessaoMatch[1]) {
        if (sessaoMatch[2]) {
          const hora = sessaoMatch[2].replace(/[^0-9:]/g, ':').replace(/:+/g, ':');
          headerData.dataSessao = `${sessaoMatch[1]} às ${hora}`;
        } else {
          headerData.dataSessao = sessaoMatch[1];
        }
      } else {
        // Fallback: busca por qualquer data próxima a "sessão pública" ou "abertura"
        sessaoMatch = textForMetadata.match(/(?:sessão\s+pública|abertura\s+da\s+sessão|encerramento\s+da\s+sessão|data\s+de\s+realização|dia\s+da\s+sessão)[\s\S]{0,150}?(\d{1,2}[\.\/\-]\d{1,2}[\.\/\-]\d{4})/i);
        if (sessaoMatch) {
          headerData.dataSessao = sessaoMatch[1];
        }
      }
      
      // Último fallback: busca por data em formato extenso
      if (!headerData.dataSessao) {
        sessaoMatch = textForMetadata.match(/(?:sessão\s+pública|abertura|encerramento)[\s\S]{0,150}?(\d{1,2})\s+de\s+([a-záàâãéèêíïóôõöúçñ]+)\s+de\s+(\d{4})/i);
        if (sessaoMatch) {
          headerData.dataSessao = `${sessaoMatch[1]} de ${sessaoMatch[2]} de ${sessaoMatch[3]}`;
        }
      }
      
      // Portal - várias variações
      const portalMatch = textForMetadata.match(/(?:https?:\/\/)?(licitanet\.com\.br|comprasnet\.gov\.br)|(?:plataforma|portal|sistema)[\s\S]{0,50}?(LICITANET|ComprasNet|PNCP|Portal\s+Nacional)/i);
      if (portalMatch) {
        headerData.portal = portalMatch[1] || portalMatch[2] || portalMatch[0];
      }
      
      // Data de Publicação - padrões MUITO mais agressivos e genéricos
      // Estratégia: começar com busca bem genérica e depois fazer match de datas
      let pubMatch = textForMetadata.match(/(?:data\s+de\s+)?publica[çc]ã?o[\s\S]{0,100}?(\d{1,2}[\.\/\-]\d{1,2}[\.\/\-]\d{4})/i);
      
      if (pubMatch) {
        headerData.dataPublicacao = pubMatch[1];
      } else {
        // Fallback: busca genérica por qualquer data (dd/mm/yyyy, dd.mm.yyyy, etc) próxima a "publicação"
        pubMatch = textForMetadata.match(/publica[çc]ã?o[\s\S]{0,200}?(\d{1,2}[\.\/\-]\d{1,2}[\.\/\-]\d{4})/i);
        if (pubMatch) {
          headerData.dataPublicacao = pubMatch[1];
        }
      }
      
      // Fallback: busca por data em formato extenso (dd de mês de yyyy)
      if (!headerData.dataPublicacao) {
        pubMatch = textForMetadata.match(/publica[çc]ã?o[\s\S]{0,200}?(\d{1,2})\s+de\s+([a-záàâãéèêíïóôõöúçñ]+)\s+de\s+(\d{4})/i);
        if (pubMatch) {
          headerData.dataPublicacao = `${pubMatch[1]} de ${pubMatch[2]} de ${pubMatch[3]}`;
        }
      }
      
      // Último fallback: busca pelo nome do jornal (DOU, DOM, etc) + data após
      if (!headerData.dataPublicacao) {
        pubMatch = textForMetadata.match(/(?:D\.O\.U|D\.O\.M|Diário|Oficial)[\s\S]{0,150}?(\d{1,2}[\.\/\-]\d{1,2}[\.\/\-]\d{4})/i);
        if (pubMatch) {
          headerData.dataPublicacao = pubMatch[1];
        }
      }
      // Padrão 5: Busca genérica por qualquer data em formato dd/mm/yyyy ou dd de mês de yyyy próxima à palavra "publica"
      if (!headerData.dataPublicacao) {
        pubMatch = textForMetadata.match(/publica[çc]ã?o.{0,300}?((?:\d{1,2}\/\d{1,2}\/\d{4})|(?:\d{1,2}\s+de\s+\w+\s+de\s+\d{4}))/i);
        if (pubMatch) {
          headerData.dataPublicacao = pubMatch[1];
        }
      }

      // Empresa/Contratante - extrair nome da entidade
      const empresaMatch = textForMetadata.match(/(?:CONTRATANTE|Empresa Responsável|SOLICITANTE)[\s\S]{0,100}?:[\s\n]*(.*?)(?:\n|Processo|Modalidade|Órgão)/i);
      if (empresaMatch) {
        headerData.empresa = empresaMatch[1].trim().substring(0, 150);
      }

      // Helper: detecta texto de marca d'água/rodapé digital (ex: "ATHUS - PREFEITURA... Pág.: X / 133 - ASSINADO POR")
      const isWatermark = (v: string) => /ATHUS|Pág\.\s*:|ID\.\s*do\s*Doc\.|ASSINADO\s+POR/i.test(v);

      // Responsável/Gestor - procurar por padrões comuns
      const responsavelMatch = textForMetadata.match(/(?:Gestor|Responsável|Ordenador de Despesa|Pregoeiro)[\s\S]{0,100}?:[\s\n]*(.*?)(?:\n|Tel|Email|CPF)/i);
      if (responsavelMatch) {
        const val = responsavelMatch[1].trim().substring(0, 150);
        if (!isWatermark(val)) headerData.responsavel = val;
      }

      // Contato/Telefone — exige pelo menos 8 dígitos para ser telefone real
      const teleMatch = textForMetadata.match(/(?:tel[eé]fone|Tel|Contato)[\s\S]{0,50}?:?[\s]*([\d()\s\-]{10,20})/i);
      if (teleMatch) {
        const val = teleMatch[1].trim();
        const digits = (val.match(/\d/g) || []).length;
        if (digits >= 8 && !isWatermark(val)) headerData.telefone = val;
      }

      // Email
      const emailMatch = textForMetadata.match(/([a-zA-Z0-9._%-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
      if (emailMatch) {
        headerData.email = emailMatch[1];
      }

      // Local de Realização/Entrega
      const localMatch = textForMetadata.match(/(?:Local\s+(?:de|da)(?:\s+Realiza|Entrega)|Endereço|Localização)[\s\S]{0,100}?:[\s\n]*(.*?)(?:\n|CEP|Processo|Modalidade)/i);
      if (localMatch) {
        headerData.local = localMatch[1].trim().substring(0, 200);
      }

      // Critério de Julgamento
      const criterioMatch = textForMetadata.match(/(?:Critério|Julgamento)[\s\S]{0,100}?:[\s\n]*(.*?)(?:\n|Processo|Itemização|Item \d)/i);
      if (criterioMatch) {
        const val = criterioMatch[1].trim().substring(0, 200);
        if (!isWatermark(val)) headerData.criterio = val;
      }

      // Valor Total (diferente de Estimado)
      const valorTotalMatch = textForMetadata.match(/(?:Valor\s+Total|Valor\s+Global)[\s\S]{0,50}?:?[\s]*R\$\s*([\d.,]+)/i);
      if (valorTotalMatch && !headerData.valorEstimado) {
        headerData.valorTotal = `R$ ${valorTotalMatch[1]}`;
      } else if (valorTotalMatch) {
        headerData.valorTotal = `R$ ${valorTotalMatch[1]}`;
      }

      // Prazo de Execução/Vigência
      const prazoMatch = textForMetadata.match(/(?:Prazo|Vigência|Duração)[\s\S]{0,100}?:[\s\n]*(.*?)(?:dias|meses|anos)[\s]*(?:\n|,|\.)/i);
      if (prazoMatch) {
        const val = prazoMatch[0].substring(0, 150);
        if (!isWatermark(val)) headerData.prazo = val;
      }

      // ========== EXTRAÇÃO DE ITENS ==========
      // Na etapa de resumo, os itens são extraídos junto com os blocos para que
      // o parecer e a confirmação já cheguem completos.

      // Foca na seção de itens para reduzir tokens e acelerar as chamadas.
      const textoParaItens = text || page39Text;
      const itemSectionPatterns = [
        /ITENS?\s+LICITADOS/i,
        /TABELA\s+DE\s+PRE[ÇC]OS/i,
        /LISTA\s+DE\s+ITENS/i,
        /PLANILHA\s+(DE\s+)?ITENS/i,
        /OBJETO\s+DA\s+LICITA/i,
        /\bITEM\s+\d{1,3}\b/i,
      ];
      let itemSectionStart = -1;
      for (const pattern of itemSectionPatterns) {
        const idx = textoParaItens.search(pattern);
        if (idx > 0) {
          itemSectionStart = idx;
          break;
        }
      }
      const textoParaItensFocado = itemSectionStart > 0
        ? textoParaItens.slice(Math.max(0, itemSectionStart - 5_000))
        : textoParaItens;

      const uniqueItens: Array<{
        numero: string;
        descricao: string;
        quantidade: string;
        valorUnitario: string;
        valorTotal: string;
        origem: string;
      }> = [];

      const currentAiItemsCount = Array.isArray((aiParsedFallback as any)?.items)
        ? (aiParsedFallback as any).items.length
        : 0;

      if (apiKeyMain && textoParaItensFocado.length > 10_000 && textoParaItensFocado.length <= 120_000 && currentAiItemsCount === 0) {
        await sendProgress("Extraindo itens com tokens dedicados...");
        try {
          const llmItems = new LLMProvider(apiKeyMain, {
            organizationId: user.organizationId ?? undefined,
            userId: user.id,
          });
          const dedicatedItems = await llmItems.parseItemsOnly(textoParaItensFocado, sendProgress);
          const currentCount = Array.isArray(aiParsedFallback?.items) ? (aiParsedFallback as any).items.length : 0;
          if (dedicatedItems.length > currentCount) {
            await sendProgress(`Chamada dedicada: ${dedicatedItems.length} itens (vs ${currentCount} da análise principal). Usando chamada dedicada.`);
            if (!aiParsedFallback) (aiParsedFallback as any) = {};
            (aiParsedFallback as any).items = dedicatedItems;
          }
        } catch (err) {
          console.warn("⚠️ parseItemsOnly na summary falhou:", err);
        }
      }

      const aiParsedItems = Array.isArray(aiParsedFallback?.items) ? (aiParsedFallback as any).items : [];
      if (aiParsedItems.length > 0) {
        await sendProgress(`IA já extraiu ${aiParsedItems.length} item(ns) na leitura do edital.`);
        for (let i = 0; i < aiParsedItems.length; i++) {
          const item = aiParsedItems[i] as any;
          const descricao = String(item?.descricaoTecnica || item?.descricao || item?.description || "").trim();
          if (!descricao || descricao.length < 5) continue;
          uniqueItens.push({
            numero: String(item?.numero || i + 1),
            descricao,
            quantidade: String(item?.quantidade || item?.quantity || ""),
            valorUnitario: String(item?.valorUnitarioEstimado || item?.valorUnitario || ""),
            valorTotal: String(item?.valorTotalEstimado || item?.valorTotal || ""),
            origem: "ia_principal",
          });
        }
        await sendProgress(`${uniqueItens.length} itens mapeados da leitura principal.`);
      }

      // ── Tentativa 2: extração paginada de itens ─
      // Executa se: nenhum item encontrado OU texto grande (texto > 80k pode ter mais itens do que a IA principal capturou)
      // Sem limite de quantos itens já foram encontrados: 200 itens num edital grande exigem varredura paginada completa
      const shouldRunPaged = uniqueItens.length === 0 ||
        textoParaItensFocado.length > 80_000;

      if (shouldRunPaged) {
        const apiKeyForItems = await getOpenAIKey();
        if (apiKeyForItems) {
          await sendProgress(
            uniqueItens.length === 0
              ? "Nenhum item encontrado. Iniciando extração paginada..."
              : `Apenas ${uniqueItens.length} itens encontrados em edital grande. Complementando com extração paginada...`,
            0, 0
          );
          try {
            let aiItems: Awaited<ReturnType<typeof extractItemsViaQuickAI>> = [];
            try {
              aiItems = await extractItemsViaQuickAI(
                textoParaItensFocado,
                apiKeyForItems,
                sendProgress,
                async (batchItems) => {
                  // Envia lote imediatamente pelo stream SSE
                  const normalizedBatch = batchItems.map(it => ({
                    numero: it.numero,
                    descricaoTecnica: it.descricao,
                    quantidade: it.quantidade,
                    valorUnitario: it.valorUnitario,
                    valorTotal: it.valorTotal,
                    unidade: it.unidade,
                    origem: it.origem,
                  }));
                  const payload = JSON.stringify({ items_batch: normalizedBatch });
                  await safeWrite(encoder.encode("data: " + payload + "\n\n"));
                }
              );
            } catch (innerErr) {
              console.warn("⚠️ extração paginada retornou erro:", innerErr);
            }
            if (aiItems.length > 0) {
              if (uniqueItens.length === 0) {
                uniqueItens.push(...aiItems);
              } else {
                // Mescla por número de item — evita duplicatas
                const existingNums = new Set(uniqueItens.map(i => i.numero));
                let added = 0;
                for (const item of aiItems) {
                  if (!existingNums.has(item.numero)) {
                    uniqueItens.push(item);
                    existingNums.add(item.numero);
                    added++;
                  }
                }
                await sendProgress(`Mesclagem concluída: ${uniqueItens.length} itens no total (+${added} novos).`);
              }
            } else {
              await sendProgress("IA não encontrou itens. Tentando regex como último recurso...");
            }
          } catch (aiErr) {
            console.warn("⚠️ IA paginada para itens falhou:", aiErr);
            await sendProgress("IA falhou. Tentando regex...");
          }
        } else {
          await sendProgress("Chave OpenAI não configurada. Usando regex para extrair itens...");
        }
      }

      // ── Tentativa 2: Regex (fallback quando IA não encontrou ou sem API key) ─
      if (uniqueItens.length === 0) {
        const skipItemExtraction = fileBuffer.length > 15 * 1024 * 1024 || textoParaItensFocado.length > 500000;
        // REGEX para tabela com pipes: |ITEM|COD|DESCRIÇÃO|UND|QTD|V.UNT|V.TOTAL|
        const pipeTableRegex = /\|\s*(\d{1,3})\s*\|\s*([^\|]*?)\s*\|\s*([^\|]{10,150}?)\s*\|\s*([^\|]{1,10}?)\s*\|\s*(\d+(?:[.,]\d+)?)\s*\|\s*(?:R\$\s*)?([\d.,]+)\s*\|\s*(?:R\$\s*)?([\d.,]+)?\s*\|/gm;
        let match;
        const tempItens: Array<{
          numero: string; codigo: string; descricao: string;
          unidade: string; quantidade: string; valorUnitario: string; valorTotal: string;
        }> = [];
      if (!skipItemExtraction) {
        while ((match = pipeTableRegex.exec(textoParaItensFocado)) !== null) {
          tempItens.push({
            numero: match[1],
            codigo: match[2].trim(),
            descricao: match[3].trim(),
            unidade: match[4].trim(),
            quantidade: match[5],
            valorUnitario: match[6],
            valorTotal: match[7] || ''
          });
        }

        const textLines = textoParaItensFocado
          .split(/\r?\n/)
          .map((line) => line.replace(/\s+/g, " ").trim())
          .filter((line) => line.length > 0 && line.length < 320);

        const plainTableLineRegex = /^(\d{1,4})\s+(?:([A-Z0-9\-.]{1,20})\s+)?(.{10,220}?)\s+(UN|UND|UNID|PC|PÇ|CX|PCT|KG|G|L|LT|M|M2|M3)\s+(\d+(?:[.,]\d+)?)\s+(?:R\$\s*)?([\d.,]+)(?:\s+(?:R\$\s*)?([\d.,]+))?$/i;
        const delimitedLineRegex = /^(\d{1,4})\s*[;|]\s*([^;|]{10,220})\s*[;|]\s*(UN|UND|UNID|PC|PÇ|CX|PCT|KG|G|L|LT|M|M2|M3)\s*[;|]\s*(\d+(?:[.,]\d+)?)\s*[;|]\s*(?:R\$\s*)?([\d.,]+)(?:\s*[;|]\s*(?:R\$\s*)?([\d.,]+))?$/i;

        for (const line of textLines) {
          let parsedLine = line.match(plainTableLineRegex);
          let isDelimited = false;
          if (!parsedLine) {
            parsedLine = line.match(delimitedLineRegex);
            isDelimited = !!parsedLine;
          }
          if (!parsedLine) continue;

          const numero = parsedLine[1]?.trim() || "";
          const codigo = isDelimited ? "" : (parsedLine[2]?.trim() || "");
          const descricao = (isDelimited ? parsedLine[2] : parsedLine[3])?.trim() || "";
          const unidade = (isDelimited ? parsedLine[3] : parsedLine[4])?.trim() || "";
          const quantidade = (isDelimited ? parsedLine[4] : parsedLine[5])?.trim() || "";
          const valorUnitario = (isDelimited ? parsedLine[5] : parsedLine[6])?.trim() || "";
          const valorTotal = (isDelimited ? parsedLine[6] : parsedLine[7])?.trim() || "";

          if (descricao.length < 12) continue;
          if (/^(na hipótese|o valor|caso o|são obrigações|comunicar|o descumprimento|no caso|local de|o termo|nenhum|das\b|da\b|em caso|a presente|a listagem|a subcontratação|do descumprimento|será|este|parágrafo|artigo|§)/i.test(descricao)) continue;

          tempItens.push({
            numero,
            codigo,
            descricao,
            unidade,
            quantidade,
            valorUnitario,
            valorTotal,
          });
        }

        // ── Extrator de bloco multilinha ──────────────────────────────────────────
        // Captura padrões onde o nº do item fica numa linha, a descrição em várias
        // linhas seguintes e a última linha contém unidade + qtd + preços.
        // Ex:
        //   1.
        //   RELÓGIO DE PONTO BIOMÉTRICO, com garantia ...
        //   UND  15  R$2.671,25  R$ 40.068,75
        if (tempItens.length === 0) {
          const UNIT_RE = /^(.*?)\s*(UN|UND|UNID|SV|SERV|SERVIÇO|PC|PÇ|CX|PCT|KG|G|LT?|M3?|M2|HR?|DI?A|MES|MÊS|ITEM)\s+(\d+(?:[.,]\d+)?)\s+R?\$?\s*([\d.,]+)\s+R?\$?\s*([\d.,]+)\s*$/i;
          const ITEM_START_RE = /^\s*(\d{1,4})[.\s)]\s*(.*)$/;

          interface BlockItem {
            numero: string;
            descLines: string[];
          }
          let currentBlock: BlockItem | null = null;

          const allLines = textoParaItensFocado
            .split(/\r?\n/)
            .map((l) => l.replace(/\s+/g, " ").trim())
            .filter((l) => l.length > 0);

          const closeBlock = (block: BlockItem, term: RegExpMatchArray) => {
            const descFromTerm = term[1].trim();
            if (descFromTerm && descFromTerm.length > 3) block.descLines.push(descFromTerm);
            const descricao = block.descLines.join(" ").trim();
            if (descricao.length < 15) return;
            tempItens.push({
              numero: block.numero,
              codigo: "",
              descricao,
              unidade: term[2].toUpperCase(),
              quantidade: term[3],
              valorUnitario: term[4],
              valorTotal: term[5],
            });
          };

          for (const line of allLines) {
            const termMatch = line.match(UNIT_RE);

            if (termMatch && currentBlock) {
              // Linha-terminador: fecha o item atual
              closeBlock(currentBlock, termMatch);
              currentBlock = null;
              continue;
            }

            if (termMatch && !currentBlock) {
              // Linha-terminador sem bloco aberto — descrição pode estar na parte [1]
              const desc = termMatch[1].trim();
              if (desc.length >= 15) {
                tempItens.push({
                  numero: String(tempItens.length + 1),
                  codigo: "",
                  descricao: desc,
                  unidade: termMatch[2].toUpperCase(),
                  quantidade: termMatch[3],
                  valorUnitario: termMatch[4],
                  valorTotal: termMatch[5],
                });
              }
              continue;
            }

            const itemStart = line.match(ITEM_START_RE);
            // Linha de cabeçalho da tabela ou total — ignorar
            if (itemStart && /^(ITEM|N[Oº°]|ESPECIF|DESCRI|TOTAL|VALOR|OBJETO|CABEÇ|QTD|UND|UNT)/i.test(itemStart[2])) {
              continue;
            }

            if (itemStart) {
              // Fecha bloco anterior se existir
              if (currentBlock) {
                // Bloco sem linha-terminador: ignorar (dados incompletos)
                currentBlock = null;
              }
              // Abre novo bloco
              currentBlock = { numero: itemStart[1], descLines: [] };
              if (itemStart[2].length > 3) currentBlock.descLines.push(itemStart[2]);
              continue;
            }

            if (currentBlock) {
              // Linha de descrição contínua — ignorar linhas que parecem rodapé/total
              if (/^(VALOR\s+TOTAL|TOTAL\s+GERAL|SUBTOTAL|Lote)/i.test(line)) {
                currentBlock = null;
              } else {
                currentBlock.descLines.push(line);
              }
            }
          }
        }
        // ── fim extrator bloco multilinha ─────────────────────────────────────────
        } else {
          await sendProgress("PDF grande detectado: pulando extração regex de itens para acelerar...");
        }

        // Normalizar e filtrar itens encontrados pelo regex
        if (tempItens.length > 0) {
          const normalized = tempItens
            .map(item => ({
              numero: item.numero,
              descricao: item.descricao,
              quantidade: item.quantidade,
              valorUnitario: item.valorUnitario ? `R$ ${item.valorUnitario}` : '',
              valorTotal: item.valorTotal ? `R$ ${item.valorTotal}` : '',
              origem: item.codigo ? 'tabela_colunas' : 'tabela_pipes',
            }))
            .filter(item => item.descricao.length >= 15)
            .filter(item => !/^(Na hipótese|O valor|Caso o|São obrigações|Comunicar|O descumprimento|No caso|Local de|O termo|Nenhum|DAS|DA|Em caso|A presente|A listagem|A subcontratação|Do descumprimento|Será|Este|Parágrafo|artigo|§)/i.test(item.descricao.trim()));
          // Deduplicar por numero
          const seen = new Map<string, typeof normalized[0]>();
          for (const item of normalized) seen.set(item.numero, item);
          uniqueItens.push(...seen.values());
        }
      } // fim if (uniqueItens.length === 0) — bloco regex

      // Ordena itens por número antes de montar o resumo
      uniqueItens.sort((a, b) => (parseInt(a.numero, 10) || 0) - (parseInt(b.numero, 10) || 0));

      await sendProgress(`${uniqueItens.length} itens extraídos. Montando resumo...`);

      // ========== MONTAR RESUMO E DADOS ESTRUTURADOS ==========
      // Prioridade: usar a análise real da IA quando disponível.
      // Fallback: template baseado nos campos extraídos.

      const analise = (aiParsedFallback as any)?.analise || {};
      // Suporte ao formato "parecer_tecnico" retornado por prompts customizados:
      // o AI retorna parecer_tecnico na raiz do JSON, não aninhado em analise.
      const ptRoot = (aiParsedFallback as any)?.parecer_tecnico || {};

      // Resumo estruturado: texto completo gerado pela IA (8 blocos)
      // Se a IA retornou a análise completa, montar o parecer a partir dela.
      // Caso contrário, usar o template simples com os campos de headerData.
      let summary: string;
      if (aiParsedFallback) {
        const str = (v: any): string => {
          if (!v) return "";
          if (typeof v === "string") return v.replace(/\*\*/g, "").trim();
          if (typeof v === "number" || typeof v === "boolean") return String(v);
          return "";
        };
        const listItems = (v: any): string => {
          if (!v) return "";
          if (typeof v === "string") return v.replace(/\*\*/g, "").trim();
          if (Array.isArray(v)) return v.map((x: any) => {
            if (typeof x === "string") return `  - ${x}`;
            if (typeof x === "object" && x !== null) {
              return "  - " + Object.entries(x)
                .filter(([, val]) => val !== null && val !== undefined && val !== "")
                .map(([k, val]) => `${k}: ${val}`)
                .join(" | ");
            }
            return `  - ${x}`;
          }).join("\n");
          return "";
        };

        // ── Formato parecer_tecnico (prompts customizados) ──────────────────────
        if (Object.keys(ptRoot).length > 0) {
          // Se a IA gerou o parecer completo como texto livre, usa diretamente
          const parecerFull = (aiParsedFallback as any)?.parecerFull;
          if (parecerFull) {
            summary = parecerFull;
          } else {
          const pt = ptRoot;
          const ptId  = pt.identificacao || {};
          const pt1   = pt.bloco_1_resumo_executivo || {};
          const pt2   = pt.bloco_2_pontos_criticos || [];
          const pt3   = pt.bloco_3_estruturacao_proposta || {};
          const pt4   = pt.bloco_4_habilitacao || {};
          const pt5   = pt.bloco_5_checklist_participacao || [];
          const pt6   = pt.bloco_6_analise_juridica_estrategica || {};
          const pt7   = pt.bloco_7_sugestoes_taticas || {};
          const pt8   = pt.bloco_8_itens_licitados_destaque || [];

          const kvBlock = (obj: Record<string, any>): string =>
            Object.entries(obj)
              .filter(([, v]) => v !== null && v !== undefined && v !== "" && v !== "N/A")
              .map(([k, v]) => `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? "\n" + listItems(v) : str(v) || JSON.stringify(v)}`)
              .join("\n");

          const listBlock = (arr: any[]): string =>
            arr.map((x, i) => {
              if (typeof x === "string") return `${i + 1}. ${x}`;
              if (typeof x === "object" && x !== null) {
                const parts = Object.entries(x)
                  .filter(([, v]) => v !== null && v !== undefined && v !== "")
                  .map(([k, v]) => `  ${k.replace(/_/g, " ")}: ${v}`);
                return `${i + 1}.\n${parts.join("\n")}`;
              }
              return `${i + 1}. ${x}`;
            }).join("\n");

          summary = `PARECER JURÍDICO — ANÁLISE COMPLETA DO EDITAL
Conforme Lei nº 14.133/2021
${str(ptId.cliente) ? `Cliente: ${str(ptId.cliente)}` : ""}
${str(ptId.especialista) ? `Especialista: ${str(ptId.especialista)}` : ""}

════════════════════════════════════════════
1. RESUMO EXECUTIVO
════════════════════════════════════════════
${kvBlock(pt1)}

════════════════════════════════════════════
2. PONTOS CRÍTICOS (Riscos Jurídicos e de Inabilitação)
════════════════════════════════════════════
${pt2.length > 0 ? listBlock(pt2) : 'Nenhum ponto crítico identificado.'}

════════════════════════════════════════════
3. ESTRUTURAÇÃO DA PROPOSTA COMERCIAL
════════════════════════════════════════════
${kvBlock(pt3) || 'Ver edital.'}

════════════════════════════════════════════
4. DOCUMENTOS E DECLARAÇÕES DE HABILITAÇÃO
════════════════════════════════════════════
${pt4.juridica ? "Habilitação Jurídica:\n" + listItems(pt4.juridica) : ''}
${pt4.fiscal_trabalhista ? "\nFiscal / Trabalhista:\n" + listItems(pt4.fiscal_trabalhista) : ''}
${pt4.economica ? "\nQualificação Econômica:\n" + listItems(pt4.economica) : ''}
${pt4.declaracoes ? "\nDeclarações:\n" + listItems(pt4.declaracoes) : ''}
${!pt4.juridica && !pt4.fiscal_trabalhista && !pt4.economica && !pt4.declaracoes ? 'Ver edital.' : ''}

════════════════════════════════════════════
5. CHECKLIST PRÁTICO DE PARTICIPAÇÃO
════════════════════════════════════════════
${pt5.length > 0 ? listBlock(pt5) : 'Ver edital.'}

════════════════════════════════════════════
6. ANÁLISE JURÍDICA E ESTRATÉGICA
════════════════════════════════════════════
${kvBlock(pt6) || 'Ver edital.'}

════════════════════════════════════════════
7. SUGESTÕES TÁTICAS
════════════════════════════════════════════
${kvBlock(pt7) || 'Ver edital.'}

════════════════════════════════════════════
8. ITENS LICITADOS (${pt8.length || uniqueItens.length} item(ns))
════════════════════════════════════════════
${pt8.length > 0
  ? pt8.map((it: any) => `Item ${it.item || it.numero || ""}: ${it.descricao || it.description || ""} | Qtd: ${it.quantidade || it.quantidade_estimada || "-"} | V.Unit: ${it.valor_unitario || it.valorUnitario || "-"} | V.Total: ${it.valor_total || it.valorTotal || "-"}`).join("\n")
  : uniqueItens.map(it => `Item ${it.numero}: ${it.descricao} | Qtd: ${it.quantidade || '-'} | V.Unit: ${it.valorUnitario || '-'} | V.Total: ${it.valorTotal || '-'}`).join('\n') || 'Ver tabela de itens extraídos.'}

🔐 Análise elaborada com base nos dados literais do edital. Aconselha-se a leitura integral do edital e anexos.
`;
          } // fim do else (fallback JSON → texto)

        } else {
          // ── Formato analise.bloco* (prompts padrão) ─────────────────────────
          const r = analise.resumoExecutivo || {};
          const b2 = analise.bloco2_objeto || {};
          const b3 = analise.bloco3_habilitacao_juridica || {};
          const b4 = analise.bloco4_qualificacao_economica || {};
          const b5 = analise.bloco5_qualificacao_tecnica || {};
          const b6 = analise.bloco6_sancoes || {};
          const b7 = analise.bloco7_pagamento || analise.bloco7_proposta || {};
          const bloco1 = analise.bloco1_identificacao || {};

          summary = `PARECER JURÍDICO — ANÁLISE COMPLETA DO EDITAL

════════════════════════════════════════════
1. RESUMO EXECUTIVO
════════════════════════════════════════════
Modalidade: ${str(r.modalidade) || headerData.modalidade || 'Não informado'}
Número: ${str(r.numeroCompleto) || headerData.numeroEdital || 'Não informado'}
Órgão: ${str(r.orgao) || headerData.orgao || 'Não informado'}
Objeto: ${str(r.objeto) || headerData.objeto || 'Não informado'}
Valor Estimado Total: ${str(r.valorEstimadoTotal) || headerData.valorEstimado || 'Não informado'}
Critério de Julgamento: ${str(r.criterioJulgamento) || headerData.criterio || 'Não informado'}
Modo de Disputa: ${str(r.modoDisputa) || 'Não informado'}
Exclusividade ME/EPP/MEI: ${str(r.exclusividadeMEEPP) || 'Não informado'}
Portal Eletrônico: ${str(r.portalEletronico) || headerData.portal || 'Não informado'}
Data/Hora da Sessão: ${str(r.dataHoraSessao) || headerData.dataSessao || 'Não informado'}
Regime de Execução: ${str(r.regimeExecucao) || 'Não informado'}
Legislação: ${str(r.legislacao) || 'Lei nº 14.133/2021'}

════════════════════════════════════════════
2. OBJETO E ESPECIFICAÇÕES
════════════════════════════════════════════
${str(b2.descricaoLiteral) || headerData.objeto || 'Ver edital'}
${b2.obrigatoriedadesTecnicas ? `\nObrigatoriedades técnicas:\n${str(b2.obrigatoriedadesTecnicas)}` : ''}

════════════════════════════════════════════
3. IDENTIFICAÇÃO E PRAZOS-CHAVE
════════════════════════════════════════════
Órgão Responsável: ${headerData.orgao || 'Não informado'}
Número do Processo: ${headerData.processo || 'Não informado'}
Número do Edital: ${headerData.numeroEdital || 'Não informado'}
Data de Publicação: ${headerData.dataPublicacao || 'Não informado'}
Data/Hora Sessão Pública: ${headerData.dataSessao || 'Não informado'}
Portal: ${headerData.portal || 'Não informado'}
Email de Contato: ${headerData.email || 'Não informado'}
Telefone: ${headerData.telefone || 'Não informado'}
${bloco1.tabelaCompleta ? `\nPrazos:\n${str(bloco1.tabelaCompleta?.prazoImpugnacoes) ? `  Impugnações: ${str(bloco1.tabelaCompleta.prazoImpugnacoes)}` : ''}\n${str(bloco1.tabelaCompleta?.prazoEsclarecimentos) ? `  Esclarecimentos: ${str(bloco1.tabelaCompleta.prazoEsclarecimentos)}` : ''}` : ''}

════════════════════════════════════════════
4. HABILITAÇÃO JURÍDICA
════════════════════════════════════════════
${b3.documentosJuridicos ? "Documentos jurídicos:\n" + listItems(b3.documentosJuridicos) : 'Ver edital'}
${b3.documentosFiscais ? "\nDocumentos fiscais:\n" + listItems(b3.documentosFiscais) : ''}
${b3.observacoes ? `\nObservações: ${str(b3.observacoes)}` : ''}

════════════════════════════════════════════
5. QUALIFICAÇÃO ECONÔMICO-FINANCEIRA
════════════════════════════════════════════
Certidão de Falência: ${str(b4.certidaoFalencia) || 'Ver edital'}
Balanço Patrimonial: ${str(b4.balancoPatrimonial) || 'Ver edital'}
Índices Financeiros (LG/SG/LC): ${str(b4.indicesFinanceiros) || 'Ver edital'}
Patrimônio Líquido Mínimo: ${str(b4.patrimonioLiquido) || 'Ver edital'}

════════════════════════════════════════════
6. QUALIFICAÇÃO TÉCNICA
════════════════════════════════════════════
Atestado de Capacidade: ${str(b5.atestadoCapacidade) || 'Ver edital'}
${b5.requisitosEspecificos ? `Requisitos específicos: ${str(b5.requisitosEspecificos)}` : ''}

════════════════════════════════════════════
7. SANÇÕES
════════════════════════════════════════════
Multas: ${str(b6.multas) || 'Ver edital'}
Impedimento de licitar: ${str(b6.impedimentoLicitar) || 'Ver edital'}

════════════════════════════════════════════
8. ESTRUTURAÇÃO DA PROPOSTA
════════════════════════════════════════════
${str(b7.instrucoes) || str(b7) || 'Preencher conforme modelo de proposta do edital.'}

════════════════════════════════════════════
9. ITENS LICITADOS (${uniqueItens.length} item(ns))
════════════════════════════════════════════
${uniqueItens.map(it => `Item ${it.numero}: ${it.descricao} | Qtd: ${it.quantidade || '-'} | V.Unit: ${it.valorUnitario || '-'} | V.Total: ${it.valorTotal || '-'}`).join('\n') || 'Ver tabela de itens extraídos.'}
`;
        }
      } else {
        // Template simples quando IA não foi usada ou falhou
        summary = `PARECER JURÍDICO

IDENTIFICAÇÃO

Órgão Responsável: ${headerData.orgao || 'Não informado'}
Localização/UF: ${headerData.localizacao || 'Não informado'}
Modalidade de Licitação: ${headerData.modalidade || 'Não informado'}
Número do Edital: ${headerData.numeroEdital || 'Não informado'}
Número do Processo: ${headerData.processo || 'Não informado'}
Objeto do Certame: ${headerData.objeto || 'Não informado'}
Valor Estimado: ${headerData.valorEstimado || 'Não informado'}
Valor Total: ${headerData.valorTotal || 'Não informado'}
Data de Publicação: ${headerData.dataPublicacao || 'Não informado'}
Data/Hora Sessão Pública: ${headerData.dataSessao || 'Não informado'}
Portal Eletrônico: ${headerData.portal || 'Não informado'}

CONTATOS E RESPONSÁVEIS

Responsável/Gestor: ${headerData.responsavel || 'Não informado'}
Telefone: ${headerData.telefone || 'Não informado'}
Email: ${headerData.email || 'Não informado'}

LOCALIZAÇÃO E PRAZOS

Local de Realização: ${headerData.local || 'Não informado'}
Prazo de Execução: ${headerData.prazo || 'Não informado'}

CRITÉRIOS

Critério de Julgamento: ${headerData.criterio || 'Não informado'}

ITENS LICITADOS

${uniqueItens.map(it => `Item ${it.numero}: ${it.descricao} | Qtd: ${it.quantidade || '-'} | V.Unit: ${it.valorUnitario || '-'}`).join('\n') || 'Itens não extraídos.'}
`;
      }

      await sendProgress("Resumo montado. Preparando resposta final...");

      // Construir extractedData consolidando IA + campos complementados por regex
      const extractedData = {
        cabecalho: {
          orgao: headerData.orgao || "",
          cnpj: headerData.cnpj || "",
          localizacao: headerData.localizacao || "",
          empresa: headerData.empresa || "",
          modalidade: headerData.modalidade || "",
          numeroEdital: headerData.numeroEdital || "",
          numeroProcesso: headerData.processo || "",
          objeto: headerData.objeto || "",
          valorEstimado: headerData.valorEstimado || "",
          valorTotal: headerData.valorTotal || "",
          dataPublicacao: headerData.dataPublicacao || "",
          dataHorarioSessao: headerData.dataSessao || "",
          portal: headerData.portal || ""
        },
        contatos: {
          responsavel: headerData.responsavel || "",
          telefone: headerData.telefone || "",
          email: headerData.email || ""
        },
        localizacao: {
          local: headerData.local || "",
          prazo: headerData.prazo || ""
        },
        criterios: {
          julgamento: headerData.criterio || ""
        },
        // Mescla analise (formato bloco*) com parecer_tecnico (formato root) para que
        // preview-edital-tabs.tsx encontre analise.parecer_tecnico independente do formato.
        analise: {
          ...((aiParsedFallback as any)?.analise || {}),
          ...(Object.keys(ptRoot).length > 0 ? { parecer_tecnico: ptRoot } : {}),
        },
        resumoExecutivo: (aiParsedFallback as any)?.analise?.resumoExecutivo?.objeto || ptRoot.bloco_1_resumo_executivo?.objeto || headerData.objeto || "",
        pontosCriticos: `${uniqueItens.length} itens extraídos do edital`,
        estruturaProposta: (aiParsedFallback as any)?.analise?.bloco7_pagamento || (aiParsedFallback as any)?.analise?.bloco7_proposta || ptRoot.bloco_3_estruturacao_proposta || "",
        documentosHabilitacao: ptRoot.bloco_4_habilitacao || "",
        checklist: ptRoot.bloco_5_checklist_participacao || "",
        analiseJuridica: ptRoot.bloco_6_analise_juridica_estrategica || "",
        sugestoesTaticas: ptRoot.bloco_7_sugestoes_taticas || "",
        parecer_completo: summary,
        itens: uniqueItens
      };

      const cleanedSummary = summary.replace(/\*\*/g, '');

      const responseData = {
        summary: cleanedSummary,
        text: "",
        extractedData,
        cabecalho: extractedData.cabecalho,
        itens: uniqueItens,
        totalItens: uniqueItens.length,
        done: true
      };
      
      const respJson = JSON.stringify(responseData);
      const respEncoded = encoder.encode("data: " + respJson + "\n\n");
      await safeWrite(respEncoded);
      await safeClose();
    } catch (error) {
      console.error("❌ ERRO NO PROCESSAMENTO DO PDF:");
      if (error instanceof Error) {
        console.error("  Message:", error.message);
        console.error("  Stack:", error.stack);
      } else {
        console.error("  Error:", error);
      }
      
      const errorMessage = error instanceof Error ? error.message : String(error);
      const errorData = { error: "Erro ao processar PDF: " + errorMessage.substring(0, 300), done: true };
      const errJson = JSON.stringify(errorData);
      const errEncoded = encoder.encode("data: " + errJson + "\n\n");
      try {
        await safeWrite(errEncoded);
        await safeClose();
      } catch (e) {
        console.error("Erro ao enviar resposta de erro:", e);
      }
    } finally {
      // Limpar arquivo temporário do disco
      if (tempPdfPath) {
        const fs2 = await import("fs/promises");
        await fs2.default.unlink(tempPdfPath).catch(() => {});
      }
      // Libera slot de concorrência ao encerrar o stream
      await releaseSlot(AI_SUMMARY_KEY);
    }
  })();

  return new Response(stream.readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
}
