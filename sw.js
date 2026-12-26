/**
 * sw.js — Offline-first Service Worker for BBC Micro Games PWAs
 *
 * Pre-caches all playable games (Knight Lore, Acornsoft Tetrapod, Galactic Firebird V2),
 * shared libraries (SN76489 WasmGC & JS audio, SAA5050 MODE 7, hardware video, gamepad, PWA),
 * interactive demos, manifests, and app icons so every game launches and plays 100% offline.
 */
"use strict";

const CACHE_NAME = "bbcgames-pwa-v2";

const PRECACHE_FILES = [
  "index.html",

  // Playable Games (each is an independent installable PWA with its own manifest id & scope)
  "games/knight-lore/index.html",
  "games/knight-lore/manifest.webmanifest",
  "games/tetrapod/index.html",
  "games/tetrapod/manifest.webmanifest",
  "games/galactic-firebird/index.html",
  "games/galactic-firebird/manifest.webmanifest",

  // Interactive Demos
  "demos/bbc-sound/index.html",
  "demos/bbc-sound/wasm.html",
  "demos/bbc-video/index.html",

  // Shared BBC Micro Libraries
  "lib/bbc-sound/wasm/bbc_sound_wasm.js",
  "lib/bbc-sound/wasm/bbcsound.wasm",
  "lib/bbc-sound/js/bbc_sound.js",
  "lib/bbc-mode7/bbc_mode7.js",
  "lib/bbc-video/bbc_video.js",
  "lib/bbc-input/bbc_gamepad.js",
  "lib/bbc-pwa/bbc_pwa.js",

  // PWA App Icons (any, maskable, Apple touch)
  "icons/bbc-games-180.png",
  "icons/bbc-games-192.png",
  "icons/bbc-games-512.png",
  "icons/bbc-games-maskable-512.png",
  "icons/knight-lore-180.png",
  "icons/knight-lore-192.png",
  "icons/knight-lore-512.png",
  "icons/knight-lore-maskable-512.png",
  "icons/tetrapod-180.png",
  "icons/tetrapod-192.png",
  "icons/tetrapod-512.png",
  "icons/tetrapod-maskable-512.png",
  "icons/galactic-firebird-180.png",
  "icons/galactic-firebird-192.png",
  "icons/galactic-firebird-512.png",
  "icons/galactic-firebird-maskable-512.png",
];

function scopeUrl(relPath) {
  return new URL(relPath, self.registration.scope).href;
}

async function cacheFileWithDirAlias(cache, urlStr, response) {
  await cache.put(urlStr, response.clone());
  // Also cache directory URL (".../games/knight-lore/") alongside ".../games/knight-lore/index.html"
  // using the non-redirected 200 response so Safari & Chrome never see a redirected SW response.
  if (urlStr.endsWith("/index.html")) {
    const dirUrl = urlStr.slice(0, -"index.html".length);
    await cache.put(dirUrl, response.clone());
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        PRECACHE_FILES.map(async (relPath) => {
          const urlStr = scopeUrl(relPath);
          const req = new Request(urlStr, { cache: "reload" });
          const resp = await fetch(req);
          if (!resp.ok) {
            throw new Error(`Precache failed for ${relPath}: HTTP ${resp.status}`);
          }
          await cacheFileWithDirAlias(cache, urlStr, resp);
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

async function matchFromCache(cache, request) {
  let cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;

  const url = new URL(request.url);
  if (url.pathname.endsWith("/")) {
    cached = await cache.match(url.origin + url.pathname + "index.html", { ignoreSearch: true });
    if (cached) return cached;
  } else if (!url.pathname.split("/").pop().includes(".")) {
    // Handle extensionless directory navigation like ".../games/knight-lore"
    cached = await cache.match(url.origin + url.pathname + "/index.html", { ignoreSearch: true });
    if (cached) return cached;
  }
  return null;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await matchFromCache(cache, req);

      // Background network refresh (stale-while-revalidate) when online
      const networkPromise = fetch(req)
        .then(async (resp) => {
          if (resp && resp.ok && resp.type === "basic" && !resp.redirected) {
            await cacheFileWithDirAlias(cache, url.origin + url.pathname, resp);
          }
          return resp;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const networkResp = await networkPromise;
      if (networkResp) return networkResp;

      // Offline navigation fallback to cached hub index.html
      if (req.mode === "navigate") {
        const fallback = await cache.match(scopeUrl("index.html"));
        if (fallback) return fallback;
      }
      return new Response("Offline — resource not yet cached.", {
        status: 503,
        statusText: "Service Unavailable",
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    })()
  );
});
