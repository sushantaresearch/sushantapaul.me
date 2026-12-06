// Service worker for sushantapaul.me
// v2 (6 Dec 2026):
//  - The offline copy of the home page is saved only from the home page itself,
//    never from a PDF, image or other file opened in the app.
//  - Site files are served from the cache and refreshed in the background,
//    so changes show on the next visit without renaming the cache.
//  - Google Fonts are kept for offline use.
// Rename CACHE (v3, v4, ...) only when you change the SHELL list.
const CACHE = "sp-shell-v2";
const FONT_CACHE = "sp-fonts-v1";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/photo.jpg"];
const FONT_CSS = "https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,300;0,6..72,400;0,6..72,500;1,6..72,300;1,6..72,400&family=Work+Sans:wght@400;500;600&display=swap";
const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
const ASSET_TYPES = ["image", "style", "script", "font", "manifest"];

// Save the font stylesheet and its Latin font files, so text keeps its fonts offline.
async function precacheFonts() {
  const cache = await caches.open(FONT_CACHE);
  const res = await fetch(FONT_CSS, { mode: "cors", credentials: "omit" });
  if (!res.ok) return;
  await cache.put(FONT_CSS, res.clone());
  const css = await res.text();
  const latin = css.split("/* ").filter((block) => block.startsWith("latin */")).join("\n");
  const urls = [...new Set([...latin.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map((m) => m[1]))];
  await Promise.all(urls.map((u) =>
    fetch(u, { mode: "cors", credentials: "omit" })
      .then((r) => (r.ok ? cache.put(u, r) : null))
      .catch(() => null)
  ));
}

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => precacheFonts().catch(() => null))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  const keep = [CACHE, FONT_CACHE];
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (FONT_HOSTS.includes(url.hostname)) {
    e.respondWith(fontResponse(e, url));
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith(pageResponse(e, url));
    return;
  }
  if (ASSET_TYPES.includes(req.destination)) {
    e.respondWith(assetResponse(e));
  }
  // Anything else (the APK, PDFs and other downloads) goes straight to the network.
});

// Pages: network first so updates show; offline, fall back to the saved home page.
async function pageResponse(e, url) {
  try {
    const res = await fetch(e.request);
    const isHome = url.pathname === "/" || url.pathname === "/index.html";
    const isHtml = (res.headers.get("content-type") || "").includes("text/html");
    if (isHome && isHtml && res.ok && !res.redirected) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put("/index.html", copy)));
    }
    return res;
  } catch (err) {
    const saved = await caches.match("/index.html");
    return saved || Response.error();
  }
}

// Site files (images, styles, scripts, manifest): serve the saved copy at once,
// and refresh it in the background for next time.
async function assetResponse(e) {
  const req = e.request;
  const cache = await caches.open(CACHE);
  const saved = await cache.match(req);
  const fresh = fetch(req).then((res) => {
    if (res.ok && res.type === "basic") {
      const copy = res.clone();
      return cache.put(req, copy).then(() => res);
    }
    return res;
  });
  if (saved) {
    e.waitUntil(fresh.catch(() => null));
    return saved;
  }
  return fresh;
}

// Google Fonts: the stylesheet is refreshed in the background; font files never change,
// so a saved font file is used as it is.
async function fontResponse(e, url) {
  const req = e.request;
  const cache = await caches.open(FONT_CACHE);
  const saved = await cache.match(req, { ignoreVary: true });
  if (saved && url.hostname === "fonts.gstatic.com") return saved;
  const fresh = fetch(req).then((res) => {
    if (res.ok || res.type === "opaque") {
      const copy = res.clone();
      return cache.put(req, copy).then(() => res);
    }
    return res;
  });
  if (saved) {
    e.waitUntil(fresh.catch(() => null));
    return saved;
  }
  return fresh;
}
