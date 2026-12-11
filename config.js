const API_URL = "[TEMPEL_URL_WEB_APP_KAMU_DI_SINI]";

async function callApi(action, data, token) {
  if (!API_URL || API_URL === "[TEMPEL_URL_WEB_APP_KAMU_DI_SINI]") {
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

if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("./sw.js").catch(function (error) {
      console.error("Service Worker gagal didaftarkan:", error);
    });
  });
}
