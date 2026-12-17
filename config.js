const API_URL = "https://script.google.com/macros/s/AKfycbx6-xrGhSuh5XtZ53lQK5WPCDvXbmUdnepbJtf6bMzonmlET-o2En4uw0qZHVDOiYZjmw/exec";
const APP_SNAPSHOT_STORAGE_KEY = "anggoro.appSnapshot.v1";

function getStoredSessionUser() {
  try {
    const rawUser = sessionStorage.getItem("anggoro.user");
    return rawUser ? JSON.parse(rawUser) : null;
  } catch (error) {
    return null;
  }
}

function saveAppSnapshot(snapshot) {
  const sessionUser = getStoredSessionUser();
  if (!snapshot || !sessionUser) return;
  try {
    localStorage.setItem(APP_SNAPSHOT_STORAGE_KEY, JSON.stringify({
      savedAt: Date.now(),
      sessionIdentity: {
        id: String(sessionUser.id || ""),
        username: String(sessionUser.username || "").toLowerCase(),
        role: String(sessionUser.role || "").toLowerCase()
      },
      snapshot: snapshot
    }));
  } catch (error) {}
}

function loadAppSnapshot(maxAgeMs) {
  const sessionUser = getStoredSessionUser();
  if (!sessionUser) return null;
  try {
    const cached = JSON.parse(localStorage.getItem(APP_SNAPSHOT_STORAGE_KEY));
    if (!cached || !cached.snapshot || !cached.sessionIdentity) return null;
    if (Date.now() - Number(cached.savedAt || 0) > (maxAgeMs || 30 * 60 * 1000)) return null;
    const identity = cached.sessionIdentity;
    if (String(identity.id || "") !== String(sessionUser.id || "")) return null;
    if (String(identity.username || "").toLowerCase() !== String(sessionUser.username || "").toLowerCase()) return null;
    if (String(identity.role || "").toLowerCase() !== String(sessionUser.role || "").toLowerCase()) return null;
    return cached.snapshot;
  } catch (error) {
    return null;
  }
}

function clearAppSnapshot() {
  try { localStorage.removeItem(APP_SNAPSHOT_STORAGE_KEY); } catch (error) {}
}

function mutateAppSnapshot(mutator) {
  try {
    const cached = loadAppSnapshot(24 * 60 * 60 * 1000);
    if (!cached || typeof mutator !== "function") return null;
    const snapshot = normalizeAppSnapshot(cached);
    mutator(snapshot);
    saveAppSnapshot(snapshot);
    return snapshot;
  } catch (error) {
    return null;
  }
}

function normalizeAppSnapshot(snapshot) {
  snapshot = snapshot && typeof snapshot === "object" ? snapshot : {};
  return {
    user: snapshot.user && typeof snapshot.user === "object" ? snapshot.user : null,
    fleets: Array.isArray(snapshot.fleets) ? snapshot.fleets : [],
    bookings: Array.isArray(snapshot.bookings) ? snapshot.bookings : [],
    todayBookings: Array.isArray(snapshot.todayBookings) ? snapshot.todayBookings : [],
    users: Array.isArray(snapshot.users) ? snapshot.users : [],
    webAppUrl: snapshot.webAppUrl || ""
  };
}

(function installClientSideNavigation() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const SPA_PAGES = new Set(["beranda.html", "pesanan.html", "detail_armada.html", "tambah_armada.html", "tambah_user.html"]);
  document.head.querySelectorAll("style, link[rel=stylesheet]").forEach(function (node) {
    node.setAttribute("data-spa-page", "true");
  });
  const pageCache = new Map();
  let navigationSequence = 0;
  window.__anggoroSpaNavigationId = navigationSequence;

  function pageName(url) {
    try {
      const target = new URL(url, window.location.href);
      if (target.origin !== window.location.origin) return "";
      const name = target.pathname.split("/").pop().toLowerCase();
      return SPA_PAGES.has(name) ? name : "";
    } catch (error) {
      return "";
    }
  }

  async function fetchPage(url) {
    const target = new URL(url, window.location.href);
    const key = target.pathname + (target.pathname.endsWith("detail_armada.html") ? "" : target.search);
    if (pageCache.has(key)) return pageCache.get(key);
    const request = fetch(target.href, { credentials: "same-origin" })
      .then(function (response) {
        if (!response.ok) throw new Error("Halaman gagal dimuat (HTTP " + response.status + ").");
        return response.text();
      })
      .then(function (html) {
        pageCache.set(key, Promise.resolve(html));
        return html;
      })
      .catch(function (error) {
        pageCache.delete(key);
        throw error;
      });
    pageCache.set(key, request);
    return request;
  }

  function copyPageHead(sourceDocument) {
    document.title = sourceDocument.title || document.title;
    document.head.querySelectorAll("style[data-spa-page], link[data-spa-page]").forEach(function (node) {
      node.remove();
    });
    sourceDocument.head.querySelectorAll("style, link[rel=stylesheet], meta[name=theme-color]").forEach(function (node) {
      const copy = node.cloneNode(true);
      copy.setAttribute("data-spa-page", "true");
      document.head.appendChild(copy);
    });
  }

  function executeInlineScripts(container) {
    Array.from(container.querySelectorAll("script")).forEach(function (oldScript) {
      if (oldScript.src || oldScript.hasAttribute("data-app-config")) return;
      const script = document.createElement("script");
      script.text = oldScript.textContent || "";
      oldScript.replaceWith(script);
    });
  }

  async function navigateSpa(url, replaceState) {
    const target = new URL(url, window.location.href);
    const name = pageName(target.href);
    if (!name) {
      window.location.href = target.href;
      return;
    }
    const currentNavigation = ++navigationSequence;
    window.__anggoroSpaNavigationId = currentNavigation;
    try {
      const html = await fetchPage(target.href);
      if (currentNavigation !== navigationSequence) return;
      const parser = new DOMParser();
      const nextDocument = parser.parseFromString(html, "text/html");
      if (replaceState) history.replaceState({ spa: true }, "", target.pathname + target.search);
      else history.pushState({ spa: true }, "", target.pathname + target.search);
      copyPageHead(nextDocument);
      document.body.style.overflow = "";
      document.body.innerHTML = nextDocument.body.innerHTML;
      executeInlineScripts(document.body);
      window.scrollTo(0, 0);
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(prefetchNavigationPages, { timeout: 800 });
      } else {
        window.setTimeout(prefetchNavigationPages, 100);
      }
    } catch (error) {
      if (currentNavigation !== navigationSequence) return;
      document.querySelectorAll('.page-loader').forEach(function (loader) {
        loader.classList.add('is-hidden');
        loader.setAttribute('aria-hidden', 'true');
      });
      window.location.assign(target.href);
    }
  }

  document.addEventListener("click", function (event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest ? event.target.closest("a[href]") : null;
    if (!link) return;
    const target = link.getAttribute("target");
    if (target && target !== "_self" && target !== "_top") return;
    const href = link.getAttribute("href");
    if (!href || href.charAt(0) === "#" || pageName(href) === "") return;
    event.preventDefault();
    navigateSpa(href, false);
  });

  document.addEventListener("pointerover", function (event) {
    const link = event.target.closest ? event.target.closest("a[href]") : null;
    if (link && pageName(link.href)) fetchPage(link.href).catch(function () {});
  });

  function prefetchNavigationPages() {
    document.querySelectorAll("a[href]").forEach(function (link) {
      if (pageName(link.href)) fetchPage(link.href).catch(function () {});
    });
  }

  if ("requestIdleCallback" in window) window.requestIdleCallback(prefetchNavigationPages, { timeout: 1200 });
  else window.setTimeout(prefetchNavigationPages, 300);

  window.addEventListener("popstate", function () {
    navigateSpa(window.location.href, true);
  });
})();

async function callApi(action, data, token) {
  if (!API_URL || API_URL.includes("TEMPEL_URL")) {
    throw new Error("URL Google Apps Script belum dikonfigurasi.");
  }

  token = token || "";
  data = data || {};
  const controller = new AbortController();
  const timeoutId = window.setTimeout(function () { controller.abort(); }, 20000);
  let response;
  let result;
  try {
    response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, token, data }),
      signal: controller.signal
    });
    result = await response.json();
  } catch (error) {
    if (error && error.name === "AbortError") {
      throw new Error("Server terlalu lama merespons. Periksa koneksi internet, lalu coba lagi.");
    }
    if (error instanceof TypeError) {
      throw new Error("Tidak dapat terhubung ke server. Periksa koneksi internet, lalu coba lagi.");
    }
    throw new Error("Respons API bukan JSON yang valid.");
  } finally {
    window.clearTimeout(timeoutId);
  }

  if (!response.ok) {
    throw new Error("Permintaan API gagal (HTTP " + response.status + ").");
  }
  if (!result || result.success !== true) {
    const apiError = result && result.error ? result.error : "Permintaan API gagal.";
    if (action === "getAppSnapshot" && /Aksi API tidak dikenal|belum diisi/i.test(apiError)) {
      const sessionUser = getStoredSessionUser();
      const requests = [
        callApi("getDashboardData", {}, token),
        callApi("getBookings", {}, token)
      ];
      if (sessionUser && sessionUser.role === "owner") {
        requests.push(callApi("getUsers", {}, token));
      }
      const legacyResults = await Promise.all(requests);
      const dashboard = legacyResults[0] || {};
      const bookings = Array.isArray(legacyResults[1]) ? legacyResults[1] : [];
      const users = Array.isArray(legacyResults[2]) ? legacyResults[2] : [];
      return normalizeAppSnapshot({
        user: sessionUser,
        fleets: Array.isArray(dashboard.fleets) ? dashboard.fleets : [],
        bookings: bookings,
        todayBookings: Array.isArray(dashboard.todayBookings) ? dashboard.todayBookings : [],
        users: users,
        webAppUrl: dashboard.webAppUrl || ""
      });
    }
    throw new Error(apiError);
  }
  return result.data;
}

if (typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("./sw.js").catch(function (error) {
      console.error("Service Worker gagal didaftarkan:", error);
    });
  });
}
