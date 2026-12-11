/**
 * Sender WhatsApp via Baileys (WhatsApp Web) — número do seu celular.
 *
 *   npx tsx scripts/wa-sender.ts
 *
 * 1ª execução: imprime um QR — escaneie no celular
 *   WhatsApp → Aparelhos conectados → Conectar aparelho
 * A sessão persiste em .wa-session/ (não pede QR de novo).
 *
 * O que faz:
 *   - A cada ~60s drena WhatsJourneyMessage sentAt=null
 *   - Envia com jitter humano (30-90s entre mensagens)
 *   - Marca sentAt após envio confirmado
 *   - OUVE respostas: msg recebida de usuário em jornada marca
 *     repliedAt e te avisa via ntfy (se configurado)
 *   - "parar/sair/descadastrar" → fecha a jornada e te avisa
 *
 * Mantenha o PC ligado e o WhatsApp do celular online.
 * Volume seguro: dezenas/dia personalizadas — não usar pra blast frio.
 */
import { prisma } from "../lib/db";
import { normalizeWaNumber, sendWhatsAppText } from "../lib/whatsapp-notify";
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import qrcode from "qrcode-terminal";
import QRCode from "qrcode";

const POLL_MS = 60_000;
const JITTER_MIN = 30_000;
const JITTER_MAX = 90_000;
const STOP_WORDS = /^(parar|sair|descadastr|stop|unsubscribe|chega)$/i;
// Números que nunca recebem mensagem da jornada (conta do dono/testes)
const BLOCKLIST = new Set(["5534991981085"]);
// --phone=5514999999999 → pareamento por código (sem QR)
const PAIR_PHONE = process.argv
  .find((a) => a.startsWith("--phone="))
  ?.split("=")[1]
  ?.replace(/\D/g, "");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = () => JITTER_MIN + Math.random() * (JITTER_MAX - JITTER_MIN);

async function avisarDono(texto: string) {
  await sendWhatsAppText("", texto).catch(() => {});
}

// Lock de instância única: dois senders com a mesma sessão geram o loop de
// "conflict 440" que revoga o aparelho linkado → QR de novo. Antes de conectar,
// aborta se já existe outro wa-sender vivo.
import fs from "fs";
const LOCK = ".wa-sender.lock";
function acquireLock(): boolean {
  if (fs.existsSync(LOCK)) {
    const pid = Number(fs.readFileSync(LOCK, "utf8").trim());
    try {
      process.kill(pid, 0); // existe?
      console.error(`✗ Já existe um wa-sender rodando (PID ${pid}). Mate-o antes de subir outro — duas instâncias revogam a sessão.`);
      return false;
    } catch {
      // PID morto — lock velho, pode seguir
    }
  }
  fs.writeFileSync(LOCK, String(process.pid));
  const release = () => { try { if (fs.readFileSync(LOCK, "utf8").trim() === String(process.pid)) fs.unlinkSync(LOCK); } catch {} };
  process.on("exit", release);
  process.on("SIGINT", () => { release(); process.exit(130); });
  process.on("SIGTERM", () => { release(); process.exit(143); });
  return true;
}

async function main() {
  if (!acquireLock()) process.exit(1);
  const { state, saveCreds } = await useMultiFileAuthState(".wa-session");
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    auth: state,
    version,
    printQRInTerminal: false,
    browser: ["LiciteAgora", "Chrome", "1.0.0"],
    markOnlineOnConnect: false, // não fica "online" o tempo todo — mais humano
  });

  let pronto = false;
  let codePedido = false;
  let syncTimer: ReturnType<typeof setTimeout> | null = null;

  // Só libera envio depois do sync de sessão — enviar antes disso gera
  // "Aguardando mensagem" no destinatário (chaves ainda não distribuídas).
  function liberarEnvio(motivo: string) {
    if (pronto) return;
    pronto = true;
    console.log(`✅ sessão pronta (${motivo}) — drenando fila da jornada...`);
    avisarDono("wa-sender conectado — enviando fila da jornada").catch(() => {});
  }

  sock.ev.on("messaging-history.set", () => liberarEnvio("histórico sincronizado"));

  sock.ev.on("creds.update", saveCreds);
  sock.ev.on("connection.update", async ({ connection, qr, lastDisconnect }) => {
    if (qr) {
      if (PAIR_PHONE && !codePedido) {
        codePedido = true;
        try {
          const code = await sock.requestPairingCode(PAIR_PHONE);
          console.log(`\n▶ Código de pareamento: ${code}`);
          console.log("  No celular: Aparelhos conectados → Conectar → 'Conectar com número de telefone'\n");
        } catch (e: any) {
          console.log(`pairing code falhou (${e.message})`);
        }
      }
      // sempre salva o QR como imagem — escanear pelo arquivo se o código falhar
      await QRCode.toFile("scripts/wa-qr.png", qr, { width: 420 }).catch(() => {});
      console.log("  QR atualizado em scripts/wa-qr.png — abra a imagem e escaneie.");
    }
    if (connection === "open") {
      console.log("✅ WhatsApp conectado — aguardando sync antes de enviar...");
      // Fallback: se o evento de sync não vier em 2min (reconexão de sessão
      // já sincronizada), libera pelo tempo — melhor que nunca enviar.
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => liberarEnvio("sync aguardado 60s"), 60_000);
      syncTimer.unref?.();
    }
    if (connection === "close") {
      pronto = false;
      if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
      const code = (lastDisconnect?.error as any)?.output?.statusCode;
      console.log(`⚠️ conexão caiu (${code})`);
      if (code === DisconnectReason.loggedOut) {
        console.log("Sessão expirada — apague .wa-session/ e rode de novo pra novo QR.");
        process.exit(1);
      }
      setTimeout(() => main().catch(console.error), 5000); // reconecta
    }
  });

  // ── Respostas dos clientes → marca jornada + avisa dono ──
  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      const jid = msg.key.remoteJid ?? "";
      if (!jid.endsWith("@s.whatsapp.net")) continue;
      const texto =
        msg.message?.conversation ??
        msg.message?.extendedTextMessage?.text ??
        "";
      if (!texto.trim()) continue;
      const numero = jid.split("@")[0];
      await handleResposta(numero, texto.trim()).catch((e) =>
        console.error("handleResposta:", e.message),
      );
    }
  });

  async function handleResposta(numero: string, texto: string) {
    // achar usuário pelo whatsappNumber (últimos 10-11 dígitos)
    const sufixo = numero.replace(/^55/, "").slice(-10);
    const u = await prisma.user.findFirst({
      where: { whatsappNumber: { contains: sufixo } },
      include: { organization: true },
    });
    if (!u?.organization) {
      console.log(`  ← msg de número desconhecido ${numero}`);
      return;
    }
    const org = u.organization;
    const journey = await prisma.whatsJourney.findUnique({
      where: { organizationId: org.id },
    });
    const parar = STOP_WORDS.test(texto.trim());
    if (journey && journey.status === "active") {
      await prisma.whatsJourney.update({
        where: { id: journey.id },
        data: {
          repliedAt: new Date(),
          status: parar ? "closed" : "attendant",
          outcome: parar ? "optout_zap" : journey.outcome,
        },
      });
    }
    console.log(`  ← ${org.name}: "${texto.slice(0, 80)}"${parar ? " [PEDIU PARA PARAR]" : ""}`);
    await avisarDono(
      `💬 ${org.name} respondeu no WhatsApp:\n"${texto.slice(0, 200)}"${parar ? "\n\n⚠️ Pediu para parar — jornada encerrada." : ""}`,
    );
  }

  // ── Drena a fila ──
  async function drenar() {
    const msgs = await prisma.whatsJourneyMessage.findMany({
      where: { sentAt: null },
      orderBy: { createdAt: "asc" },
      include: {
        journey: {
          include: { organization: { include: { user: { orderBy: { createdAt: "asc" }, take: 1 } } } },
        },
      },
      take: 5,
    });
    for (const m of msgs) {
      const u = m.journey.organization.user[0];
      const n = normalizeWaNumber(u?.whatsappNumber);
      if (!n || BLOCKLIST.has(n)) {
        // número inválido (fixo) — encerra a mensagem sem tentar de novo
        await prisma.whatsJourneyMessage.update({
          where: { id: m.id },
          data: { sentAt: new Date(), waLink: null },
        });
        console.log(`  ✗ ${m.journey.organization.name}: número inválido, pulando`);
        continue;
      }
      try {
        await sock.sendMessage(`${n}@s.whatsapp.net`, { text: m.text });
        await prisma.whatsJourneyMessage.update({
          where: { id: m.id },
          data: { sentAt: new Date() },
        });
        console.log(`  → ${m.journey.organization.name} passo ${m.step} enviado`);
      } catch (e: any) {
        console.log(`  ✗ ${m.journey.organization.name}: ${e.message}`);
      }
      await sleep(jitter()); // ritmo humano
    }
  }

  // comandos via stdin: "send <numero> <texto>" | "status"
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", async (chunk) => {
    const line = String(chunk).trim();
    if (line === "status") {
      console.log(`[cmd] pronto=${pronto}`);
      return;
    }
    if (line.startsWith("send ")) {
      const [, num, ...rest] = line.split(" ");
      const texto = rest.join(" ");
      if (!num || !texto) return console.log("[cmd] uso: send <numero> <texto>");
      if (!pronto) return console.log("[cmd] socket não está pronto ainda");
      try {
        await sock.sendMessage(`${num.replace(/\D/g, "")}@s.whatsapp.net`, { text: texto });
        console.log(`[cmd] → enviado pra ${num}`);
      } catch (e: any) {
        console.log(`[cmd] ✗ erro: ${e.message}`);
      }
    }
  });

  // ── Outbox manual: scripts/wa-outbox.json = [{numero, texto}, ...]
  async function drenarOutbox() {
    const fs = await import("fs");
    const path = "scripts/wa-outbox.json";
    if (!fs.existsSync(path)) return;
    let itens: { numero: string; texto: string }[];
    try {
      itens = JSON.parse(fs.readFileSync(path, "utf8"));
    } catch { return; }
    if (!Array.isArray(itens) || !itens.length) return;
    fs.writeFileSync(path, "[]");
    for (const it of itens) {
      const n = normalizeWaNumber(it.numero);
      if (!n) { console.log(`  ✗ outbox: número inválido ${it.numero}`); continue; }
      try {
        await sock.sendMessage(`${n}@s.whatsapp.net`, { text: it.texto });
        console.log(`  → outbox: enviado pra ${n}`);
      } catch (e: any) {
        console.log(`  ✗ outbox ${n}: ${e.message}`);
      }
      await sleep(2_000);
    }
  }

  // loop
  while (true) {
    if (pronto) {
      await drenar().catch((e) => console.error("drenar:", e.message));
      await drenarOutbox().catch((e) => console.error("outbox:", e.message));
    }
    await sleep(POLL_MS);
  }
}

main().catch((e) => {
  console.error("ERR:", e.message ?? e);
  process.exit(1);
});
