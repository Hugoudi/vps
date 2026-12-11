/**
 * lib/push-client.ts (client-side)
 *
 * Registra o service worker e gerencia a inscrição Web Push do dispositivo.
 * Usado pela tela /monitor (botão "Ativar notificações").
 */

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/sw.js");
}

/** Retorna a inscrição atual do browser (ou null). */
export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? reg.pushManager.getSubscription() : null;
}

/**
 * Fluxo completo: registra SW → pede permissão → subscribe → manda pro servidor.
 * Retorna a PushSubscription ou lança erro com mensagem amigável.
 */
export async function enablePush(): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error("Este navegador não suporta notificações push");
  }
  if (!VAPID_PUBLIC_KEY) {
    throw new Error("Push não configurado no servidor (VAPID ausente)");
  }

  const reg = await registerServiceWorker();

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "Notificações bloqueadas. Libere nas configurações do navegador."
        : "Permissão de notificação negada",
    );
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
    });
  }

  const json = sub.toJSON();
  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: sub.endpoint,
      keys: json.keys,
      userAgent: navigator.userAgent,
    }),
  });
  if (!res.ok) throw new Error("Falha ao registrar dispositivo no servidor");

  return sub;
}

/** Remove a inscrição do browser e do servidor. */
export async function disablePush(): Promise<void> {
  const sub = await getCurrentSubscription();
  if (sub) {
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}
