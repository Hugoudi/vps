/**
 * sw.js — Service Worker do LiciteAgora (PWA)
 *
 * Recebe Web Push do monitor de pregões e abre /monitor ao clicar.
 * Não faz cache/offline — só push notifications.
 */

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Licite Agora Monitor", body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "Licite Agora Monitor";
  const options = {
    body: data.body || "Nova mensagem no chat do pregão",
    icon: data.icon || "/logo_oficial.png",
    badge: "/logo_oficial.png",
    tag: data.tag || "liciteagora-monitor",
    renotify: true,
    data: { url: data.url || "/monitor" },
    vibrate: [200, 100, 200],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/monitor";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      // Se já tem uma aba do app aberta, foca nela em vez de abrir outra
      for (const client of clients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(url).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
