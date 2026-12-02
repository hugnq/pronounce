const APP_CACHE = "speakclear-app-v7";
const DICT_CACHE = "speakclear-dict-misc-v1";
const CDN_CACHE = "speakclear-cdn-v2";

const LOCAL_PRECACHE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./studio-core.js",
  "./youtube-controller.js",
  "./dictation-engine.js",
  "./dictation-ui.js",
  "./youtube-shadowing.js",
  "./audio-processor.js",
  "./whisper-worker.js",
  "./scoring-engine.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) =>
        Promise.all(
          LOCAL_PRECACHE.map((url) =>
            cache.add(new Request(url, { cache: "reload" }))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const keep = new Set([APP_CACHE, DICT_CACHE, CDN_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!keep.has(key)) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

function isModelHostOrWeight(url) {
  const host = url.hostname.toLowerCase();
  if (
    host === "huggingface.co" ||
    host.endsWith(".huggingface.co") ||
    host === "hf.co" ||
    host.endsWith(".hf.co")
  ) {
    return true;
  }
  return /\.(onnx|onnx_data|bin|safetensors)(\?.*)?$/i.test(url.pathname);
}

function isCacheableCdnAsset(url) {
  const host = url.hostname.toLowerCase();
  if (host !== "cdn.jsdelivr.net") {
    return false;
  }
  if (isModelHostOrWeight(url)) {
    return false;
  }
  return (
    /\.(js|mjs|wasm)(\?.*)?$/i.test(url.pathname) ||
    url.pathname.endsWith("/+esm")
  );
}

function isIpaDictionaryRequest(url) {
  return url.origin === self.location.origin && url.pathname.endsWith("/dict/_misc.json");
}

function isHtmlRequest(request, url) {
  if (request.mode === "navigate") {
    return true;
  }
  const accept = request.headers.get("accept") || "";
  if (accept.includes("text/html")) {
    return true;
  }
  const scopeUrl = new URL(self.registration.scope);
  return (
    url.pathname === scopeUrl.pathname ||
    url.pathname === `${scopeUrl.pathname}index.html` ||
    url.pathname.endsWith(".html")
  );
}

function withIsolationHeaders(response, { includeCoop = true } = {}) {
  if (
    !response ||
    response.status === 0 ||
    response.type === "opaque" ||
    response.type === "opaqueredirect"
  ) {
    return response;
  }
  const headers = new Headers(response.headers);
  if (includeCoop) {
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
  }
  headers.set("Cross-Origin-Embedder-Policy", "credentialless");
  headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response && (response.ok || response.type === "opaque")) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function networkFirstHtml(request) {
  const cache = await caches.open(APP_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      await cache.put(request, response.clone());
    }
    return withIsolationHeaders(response, { includeCoop: true });
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) {
      return withIsolationHeaders(cached, { includeCoop: true });
    }
    const fallbackIndex = await cache.match("./index.html");
    if (fallbackIndex) {
      return withIsolationHeaders(fallbackIndex, { includeCoop: true });
    }
    throw err;
  }
}

async function staleWhileRevalidate(request, cacheName, event) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then(async (response) => {
      if (response && response.ok) {
        await cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(networkPromise);
    return withIsolationHeaders(cached, { includeCoop: false });
  }

  const networkResponse = await networkPromise;
  if (networkResponse) {
    return withIsolationHeaders(networkResponse, { includeCoop: false });
  }
  throw new Error("Offline and resource is not cached.");
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return;
  }

  if (isModelHostOrWeight(url)) {
    return;
  }

  if (url.origin === self.location.origin) {
    if (isIpaDictionaryRequest(url)) {
      event.respondWith(cacheFirst(request, DICT_CACHE));
      return;
    }
    if (isHtmlRequest(request, url)) {
      event.respondWith(networkFirstHtml(request));
      return;
    }
    event.respondWith(staleWhileRevalidate(request, APP_CACHE, event));
    return;
  }

  if (isCacheableCdnAsset(url)) {
    event.respondWith(cacheFirst(request, CDN_CACHE));
  }
});
