/**
 * Cofre de secrets do superadmin.
 *
 * AES-256-GCM com chave-mestra em SECRETS_MASTER_KEY (env, 32 bytes hex).
 * Formato gravado no banco: `v1.<iv_b64>.<tag_b64>.<cipher_b64>`.
 * A chave-mestra nunca vai pro banco — sem ela o ciphertext é lixo.
 */

import crypto from "crypto";

const PREFIX = "v1";

function masterKey(): Buffer {
  const raw = process.env.SECRETS_MASTER_KEY ?? "";
  const buf = Buffer.from(raw, "hex");
  if (buf.length !== 32) {
    throw new Error("SECRETS_MASTER_KEY ausente ou inválida (esperado 64 chars hex)");
  }
  return buf;
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", masterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(".");
}

export function decryptSecret(ciphertext: string): string {
  const [v, ivB64, tagB64, dataB64] = ciphertext.split(".");
  if (v !== PREFIX || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("Ciphertext em formato desconhecido");
  }
  const decipher = crypto.createDecipheriv("aes-256-gcm", masterKey(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}
