---
name: gas-instant-ux
description: Master the 4 architectural principles for building blazingly fast Google Apps Script (GAS) web applications with instant, reactive user experience (Client-Side SPA, Optimistic UI & LocalStorage, Server-Side Caching with CacheService, and Efficient Batch Processing). Gunakan saat merancang, mengoptimasi performa, atau menulis kode GAS agar bebas lag dan bottleneck RTT.
---
# GAS Instant UX — 4 Prinsip Optimasi Arsitektur

Master the 4 architectural principles for building blazingly fast Google Apps Script web applications with instant, reactive user experience. This skill provides deep-dive patterns, code examples, and decision trees for every component of a high-performance GAS app.

Semua komunikasi dalam Bahasa Indonesia kecuali diminta lain oleh pengguna.

---

## 🎯 Mengapa Skill Ini Penting?

GAS `google.script.run` memiliki Round-Trip Time (RTT) 1–3 detik — ini adalah bottleneck utama. Aplikasi GAS yang lambat selalu disebabkan oleh:
- ❌ Navigasi halaman via `google.script.run` (loading 1–3 detik).
- ❌ Query Google Sheets berulang kali tanpa cache.
- ❌ Loop individual `getValue()` / `setValue()` (overhead Sheets API).
- ❌ UI menunggu response server (blocking, spinner menggantung).

**Solusi:** Shift semua beban render dan state ke frontend, gunakan backend hanya sebagai API/Database batch.

---

## 4 Prinsip Wajib (Non-Negotiable)

### 1️⃣ Client-Side SPA (Single Page Application)
- Muat seluruh aplikasi (HTML + CSS + JS) sekali saat `doGet()` dipanggil.
- Navigasi antar halaman dilakukan via JavaScript (tampil/sembunyikan `<section>`).
- Tidak ada `google.script.run` untuk berpindah tampilan (0ms delay).

```javascript
// ✅ SPA Navigation Instant (0ms)
function navigateTo(sectionId) {
  document.querySelectorAll('.content-section').forEach(s => s.classList.remove('active'));
  const target = document.getElementById(`section-${sectionId}`);
  if (target) target.classList.add('active');
  document.querySelectorAll('[data-section]').forEach(link => {
    link.classList.toggle('active', link.dataset.section === sectionId);
  });
}
```

### 2️⃣ Optimistic UI & LocalStorage
- Setiap interaksi user (klik, form input, keranjang belanja) mengupdate UI secara instan (synchronous).
- Simpan state ke `localStorage` secara langsung.
- Lakukan sinkronisasi backend secara asynchronous di latar belakang (fire & forget, tanpa blocking).

```javascript
// ✅ Optimistic UI Pattern
function addToCartOptimistic(product) {
  cart.push(product);
  updateCartUI(); // Instant feedback (0ms)
  localStorage.setItem('app_cart', JSON.stringify(cart));
  showToast('✅ Berhasil ditambahkan', 'success');

  // Background Sync (Fire & Forget)
  google.script.run
    .withFailureHandler(err => console.warn('Sync tertunda:', err))
    .syncCartToServer(cart);
}
```

### 3️⃣ Server-Side Caching (CacheService)
- Jangan query Google Sheets berulang kali untuk data yang sama.
- Simpan data master (katalog, kategori, referensi) di `CacheService`.
- Tentukan TTL yang tepat: Statis = 3600 detik (1 jam), Semi-dinamis = 600 detik (10 menit).
- Invalidate cache setiap kali ada operasi Create, Update, atau Delete.

```javascript
// ✅ Caching Pattern di Backend (Kode.gs)
function getCachedData(sheetName, ttl = 3600) {
  const cache = CacheService.getScriptCache();
  const cacheKey = `app_${sheetName}`.toLowerCase();
  const cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const records = data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => obj[h] = row[i]);
    return obj;
  });

  cache.put(cacheKey, JSON.stringify(records), ttl);
  return records;
}

function invalidateCache(sheetName) {
  CacheService.getScriptCache().remove(`app_${sheetName}`.toLowerCase());
}
```

### 4️⃣ Efficient Batch Processing
- Jangan pernah menjalankan `getValue()` / `setValue()` di dalam loop perulangan.
- Gunakan `getValues()` dan `setValues()` untuk operasi baca/tulis masal sekaligus.
- Satukan multiple operasi (simpan transaksi + potong stok + log + kirim email) dalam satu fungsi backend composite.

```javascript
// ✅ Batch Insert
function addRecordsBatch(sheetName, recordsArray) {
  const ss = getSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];

  const rowsToAdd = recordsArray.map(rec => {
    rec.ID = rec.ID || Utilities.getUuid();
    return headers.map(h => rec[h] !== undefined ? rec[h] : '');
  });

  sheet.getRange(sheet.getLastRow() + 1, 1, rowsToAdd.length, headers.length)
    .setValues(rowsToAdd);
  invalidateCache(sheetName);
  return { success: true, count: rowsToAdd.length };
}
```

---

## 📋 Checklist Arsitektur GAS Cepat

- [ ] **SPA Navigation**: Semua section dirender sekali, navigasi client-side tanpa reload.
- [ ] **Frontend Cache**: `window.appState` menyimpan data awal, search & filter lokal dengan debounce 300ms.
- [ ] **Backend Cache**: `CacheService` digunakan untuk sheet data master, di-invalidate setelah operasi tulis.
- [ ] **Batch Operations**: Menggunakan `getValues()` / `setValues()` array 2D, hindari Sheets API di dalam perulangan loop.
- [ ] **Optimistic UI**: Aksi pengguna langsung mengupdate DOM dan `localStorage`, sinkronisasi server via background sync.
- [ ] **LockService**: Lindungi operasi tulis batch concurrent pada sheet transaksi dan inventaris.
- [ ] **Composite Backend Endpoint**: 1 fungsi backend menangani seluruh alur transaksi (checkout, inventory update, log).
