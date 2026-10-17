// Service worker da app Família: mostra as notificações de atividade e abre a app ao tocar nelas.
// Não guarda páginas em cache: a app funciona como antes.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Família", {
      body: data.body || "",
      icon: "/icon-192.png?v=2",
      // ícone pequeno da barra de estado (Android): só a forma conta
      badge: "/badge-96.png?v=2",
      // uma notificação por árvore: a mais recente substitui a anterior, e volta a avisar
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/" },
      lang: "pt",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      // a app já aberta passa para a frente e vai para a atividade; senão abre-se uma janela nova
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        await open.focus();
        try {
          await open.navigate(url);
          return;
        } catch {
          // janela que o service worker não controla: abre outra
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
