/**
 * bbc_pwa.js — Shared PWA registration, Install App button & offline status helper
 *
 * Works from any page depth inside the site (hub, games/*, demos/*) by resolving
 * the root Service Worker URL relative to this script's own location.
 */
(function (global) {
  "use strict";

  const currentScript = document.currentScript;
  const scriptSrc = currentScript && currentScript.src ? currentScript.src : "";
  const rootUrl = scriptSrc ? new URL("../../", scriptSrc).href : new URL("./", location.href).href;
  const swUrl = new URL("sw.js", rootUrl).href;

  let deferredPrompt = null;
  let offlineReady = false;
  let installed = isStandaloneMode();
  const listeners = new Set();

  function isStandaloneMode() {
    return (
      (global.matchMedia && global.matchMedia("(display-mode: standalone)").matches) ||
      (global.navigator && global.navigator.standalone === true)
    );
  }

  function getState() {
    return {
      canInstall: !!deferredPrompt && !installed,
      installed: installed,
      offlineReady: offlineReady,
      online: typeof navigator !== "undefined" ? navigator.onLine !== false : true,
    };
  }

  function updateDom() {
    const st = getState();
    const installBtns = document.querySelectorAll("[data-pwa-install], #btnInstall");
    for (const btn of installBtns) {
      btn.hidden = !st.canInstall;
      btn.style.display = st.canInstall ? "" : "none";
    }
    const statusEls = document.querySelectorAll("[data-pwa-status]");
    for (const el of statusEls) {
      if (!st.online) {
        el.textContent = "Offline Mode";
        el.dataset.state = "offline";
        el.hidden = false;
        el.style.display = "";
      } else if (st.offlineReady) {
        el.textContent = st.installed ? "App · Offline Ready" : "Offline Ready";
        el.dataset.state = "ready";
        el.hidden = false;
        el.style.display = "";
      }
    }
    for (const fn of listeners) {
      try { fn(st); } catch (_) {}
    }
  }

  async function promptInstall() {
    if (!deferredPrompt) return false;
    const ev = deferredPrompt;
    deferredPrompt = null;
    updateDom();
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      return !!(choice && choice.outcome === "accepted");
    } catch (_) {
      return false;
    }
  }

  function bindInstallButtons() {
    const installBtns = document.querySelectorAll("[data-pwa-install], #btnInstall");
    for (const btn of installBtns) {
      if (btn.dataset.pwaBound) continue;
      btn.dataset.pwaBound = "1";
      btn.addEventListener("click", async () => {
        await promptInstall();
        btn.blur();
        const canvas = document.querySelector("canvas[tabindex]");
        if (canvas && canvas.focus) canvas.focus();
      });
    }
    updateDom();
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    // Service Workers require HTTPS or localhost/127.0.0.1
    const isSecure =
      location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1" ||
      location.hostname === "[::1]";
    if (!isSecure) return;

    const doRegister = () => {
      navigator.serviceWorker
        .register(swUrl, { scope: rootUrl })
        .then((reg) => {
          const markReady = () => {
            if (reg.active || navigator.serviceWorker.controller) {
              offlineReady = true;
              updateDom();
            }
          };
          markReady();
          if (reg.installing) {
            reg.installing.addEventListener("statechange", markReady);
          }
          if (reg.waiting) {
            reg.waiting.addEventListener("statechange", markReady);
          }
          reg.addEventListener("updatefound", () => {
            const w = reg.installing;
            if (w) w.addEventListener("statechange", markReady);
          });
          return navigator.serviceWorker.ready.then(() => {
            offlineReady = true;
            updateDom();
          });
        })
        .catch(() => {
          // Non-fatal: game still runs normally without SW
        });
    };

    if (document.readyState === "complete") {
      doRegister();
    } else {
      global.addEventListener("load", doRegister, { once: true });
    }
  }

  global.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    updateDom();
  });

  global.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installed = true;
    updateDom();
  });

  global.addEventListener("online", updateDom);
  global.addEventListener("offline", updateDom);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindInstallButtons, { once: true });
  } else {
    bindInstallButtons();
  }

  registerServiceWorker();

  global.BBCPWA = {
    getState,
    promptInstall,
    onStateChange(fn) {
      listeners.add(fn);
      fn(getState());
      return () => listeners.delete(fn);
    },
  };
})(window);
