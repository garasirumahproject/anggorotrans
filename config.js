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

async function callApi(action, data, token) {
  if (!API_URL || API_URL.includes("TEMPEL_URL")) {
    throw new Error("URL Google Apps Script belum dikonfigurasi di config.js.");
  }

  token = token || "";
  data = data || {};
  const response = await fetch(API_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, token, data })
  });

  let result;
  try {
    result = await response.json();
  } catch (error) {
    throw new Error("Respons API bukan JSON yang valid.");
  }

  if (!response.ok) {
    throw new Error("Permintaan API gagal (HTTP " + response.status + ").");
  }
  if (!result || result.success !== true) {
    throw new Error(result && result.error ? result.error : "Permintaan API gagal.");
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
