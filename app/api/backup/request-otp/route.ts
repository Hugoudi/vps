import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { sendBackupOtpEmail } from "@/lib/email";

export const runtime = "nodejs";

const OTP_EXPIRY_MINUTES = 15;

function generateOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export async function POST() {
  try {
    const [user, err] = await requirePermission("canAccessConfig");
    if (err) return err;

    if (!user.email) {
      return NextResponse.json({ error: "Usuário sem e-mail cadastrado." }, { status: 400 });
    }

    const code = generateOtp();
    const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();
    const otpKey = `backup_otp_${user.id}`;
    const otpValue = JSON.stringify({ code, expiresAt });

    // Salvar OTP no AppSettings (por usuário, não por org)
    const existing = await prisma.appSettings.findFirst({
      where: { key: otpKey, organizationId: null },
    });
    if (existing) {
      await prisma.appSettings.update({ where: { id: existing.id }, data: { value: otpValue } });
    } else {
      await prisma.appSettings.create({ data: { key: otpKey, value: otpValue, organizationId: null } });
    }

    // Enviar e-mail com o código
    await sendBackupOtpEmail(user.email, user.name ?? "Usuário", code);

    return NextResponse.json({ ok: true, message: "Código enviado para seu e-mail." });
  } catch (error) {
    console.error("Erro ao gerar OTP de backup:", error);
    return NextResponse.json({ error: "Falha ao enviar código de confirmação." }, { status: 500 });
  }
}
