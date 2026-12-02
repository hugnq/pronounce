const APP_CACHE = "speakclear-app-v3";
const CDN_CACHE = "speakclear-ai-v1";

const LOCAL_PRECACHE = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./audio-processor.js",
  "./whisper-worker.js",
  "./scoring-engine.js",
  "./ipa-dict.json"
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
  const keep = new Set([APP_CACHE, CDN_CACHE]);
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

function isExternalModelOrCdn(url) {
  const host = url.hostname.toLowerCase();
  if (
    host === "cdn.jsdelivr.net" ||
    host === "huggingface.co" ||
    host.endsWith(".huggingface.co") ||
    host === "hf.co" ||
    host.endsWith(".hf.co")
  ) {
    return true;
  }
  if (url.origin !== self.location.origin) {
    return /\.(onnx|wasm|json|mjs|js|bin|txt)(\?.*)?$/i.test(url.pathname);
  }
  return false;
}

async function networkFirst(request) {
  const cache = await caches.open(APP_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    if (request.mode === "navigate") {
      const fallbackIndex = await cache.match("./index.html");
      if (fallbackIndex) {
        return fallbackIndex;
      }
    }
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CDN_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response && (response.ok || response.type === "opaque")) {
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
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

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
    return;
  }

  if (isExternalModelOrCdn(url)) {
    event.respondWith(cacheFirst(request));
  }
});
