const CACHE = "spisok-pokupok-v13";
const LIBS = "spisok-pokupok-libs-v1"; // библиотеки с адресом версии — не меняются
const FB = "https://www.gstatic.com/firebasejs/10.12.0/";
const LIB_ASSETS = [
  FB + "firebase-app.js",
  FB + "firebase-firestore.js",
  FB + "firebase-messaging.js",
  "https://cdn.jsdelivr.net/npm/motion@11.11.13/dist/motion.js",
];
const LIB_HOSTS = ["www.gstatic.com", "cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"];
const NET_TIMEOUT_MS = 3500; // слабый интернет: не ждём дольше, берём сохранённое
const ASSETS = ["./", "./index.html", "./style.css", "./app.js", "./icon.svg", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE).then((cache) => cache.addAll(ASSETS)),
      // библиотеки — по одной, чтобы сбой одной не ломал установку
      caches.open(LIBS).then((cache) =>
        Promise.all(LIB_ASSETS.map((u) => cache.add(new Request(u, { mode: "cors" })).catch(() => {})))
      ),
    ])
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k !== LIBS).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Библиотеки Firebase/анимаций/шрифты: сначала сохранённая копия, чтобы
  // приложение открывалось без интернета. Сама база (firestore.googleapis.com) — напрямую.
  if (url.origin !== self.location.origin) {
    if (!LIB_HOSTS.includes(url.hostname)) return;
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((response) => {
          if (response.ok || response.type === "opaque") {
            const copy = response.clone();
            caches.open(LIBS).then((cache) => cache.put(req, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Свои файлы: сначала сеть (свежая версия), без интернета или если сеть
  // тормозит дольше NET_TIMEOUT_MS — сохранённая копия
  const fromCache = () =>
    caches.match(req, { ignoreSearch: req.mode === "navigate" }).then((cached) => cached || caches.match("./index.html"));

  const network = fetch(req, { cache: "no-cache" }).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(req, copy));
    }
    return response;
  });

  event.respondWith(
    new Promise((resolve) => {
      let done = false;
      const finish = (r) => { if (!done && r) { done = true; resolve(r); } };
      const timer = setTimeout(() => fromCache().then((c) => c && finish(c)), NET_TIMEOUT_MS);
      network
        .then((r) => { clearTimeout(timer); finish(r); })
        .catch(() => { clearTimeout(timer); fromCache().then((c) => finish(c || Response.error())); });
    })
  );
});

/* ---------- push-уведомления ---------- */
self.addEventListener("push", (event) => {
  let p = {};
  try {
    const json = event.data ? event.data.json() : {};
    p = json.data || json.notification || json;
  } catch {
    p = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(p.title || "🛒 Список покупок", {
      body: p.body || "",
      icon: "./icon-192.png",
      badge: "./icon-192.png",
      tag: p.tag || undefined,
      data: { url: p.url || "./" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "./", self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.registration.scope) && "focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
