const SHEETS = {
  Armada: ['id', 'nama', 'plat', 'model', 'kapasitas', 'status', 'warna', 'catatan', 'fotoId', 'fasilitas', 'jenisArmada'],
  Booking: ['id', 'namaPelanggan', 'telepon', 'tujuan', 'tanggalMulai', 'tanggalSelesai', 'armadaId', 'total', 'dp', 'status', 'catatan', 'jamBerangkat', 'periodeBerangkat'],
  Pengguna: ['id', 'nama', 'username', 'role', 'passwordHash', 'salt', 'aktif', 'fleetIds'],
  DB_WEBAUTHN: ['username', 'role', 'credential_id', 'public_key', 'device_label', 'created_at']
};

function doGet(e) {
  const page = e && e.parameter && e.parameter.page;
  const action = e && e.parameter && e.parameter.action;
  if (action) return handleApiRequest_(action, e.parameter, false);

  let htmlFile = 'login';
  if (page === 'beranda') htmlFile = 'beranda';
  else if (page === 'tambah_armada') htmlFile = 'tambah_armada';
  else if (page === 'tambah_user') htmlFile = 'tambah_user';
  else if (page === 'detail_armada') htmlFile = 'detail_armada';
  else if (page === 'pesanan') htmlFile = 'pesanan';
  return HtmlService.createTemplateFromFile(htmlFile).evaluate()
    .setTitle('Anggoro Trans')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
}

function doPost(e) {
  let params = Object.assign({}, e && e.parameter || {});
  const contents = e && e.postData && e.postData.contents;
  if (contents) {
    let body;
    try {
      body = JSON.parse(contents);
    } catch (error) {
      return apiJsonOutput_({ success: false, error: 'Body permintaan harus berupa JSON yang valid.' });
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiJsonOutput_({ success: false, error: 'Body permintaan harus berupa objek JSON.' });
    }
    params = Object.assign(params, body);
  }
  return handleApiRequest_(params.action, params, true);
}

function handleApiRequest_(action, params, allowWrite) {
  try {
    const handlers = {
      getLoginStatus: function () { return getLoginStatus(); },
      login: function (p) {
        const data = apiData_(p);
        return loginUser(data.username, data.password, data.loginMode);
      },
      loginUser: function (p) {
        const data = apiData_(p);
        return loginUser(data.username, data.password, data.loginMode);
      },
      generateChallenge: function (p) { return generateChallenge(apiData_(p).username); },
      verifyWebAuthnLogin: function (p) { return verifyWebAuthnLogin(apiData_(p)); },
      getWebAuthnCredential: function (p) {
        return getWebAuthnCredential(apiData_(p).username, apiToken_(p));
      },
      generateWebAuthnRegistrationOptions: function (p) {
        return generateWebAuthnRegistrationOptions(apiToken_(p));
      },
      saveWebAuthnCredential: function (p) {
        return saveWebAuthnCredential(apiData_(p), apiToken_(p));
      },
      revokeWebAuthnCredential: function (p) {
        const data = apiData_(p);
        return revokeWebAuthnCredential(data.username, data.credentialId, apiToken_(p));
      },
      loginKernetGuest: function () { return loginKernetGuest(); },
      logoutUser: function (p) { return logoutUser(apiToken_(p)); },
      getAppSnapshot: function (p) { return getAppSnapshot(apiToken_(p)); },
      getDashboardData: function (p) { return getDashboardData(apiToken_(p)); },
      getFleets: function (p) { return getFleets(apiToken_(p)); },
      getFleetPageData: function (p) { return getFleetPageData(apiToken_(p)); },
      getFleetPhotoDataUrl: function (p) { return getFleetPhotoDataUrl(apiToken_(p), apiData_(p).id); },
      saveFleet: function (p) { return saveFleet(apiToken_(p), apiData_(p)); },
      deleteFleet: function (p) { return deleteFleet(apiToken_(p), apiData_(p).id); },
      getBookings: function (p) { return getBookings(apiToken_(p)); },
      getBookingsPageData: function (p) { return getBookingsPageData(apiToken_(p)); },
      getFleetDetailPageData: function (p) { return getFleetDetailPageData(apiToken_(p), apiData_(p).id); },
      saveBooking: function (p) { return saveBooking(apiToken_(p), apiData_(p)); },
      updateBookingStatus: function (p) {
        const data = apiData_(p);
        return updateBookingStatus(apiToken_(p), data.id, data.status);
      },
      deleteBooking: function (p) { return deleteBooking(apiToken_(p), apiData_(p).id); },
      getUsers: function (p) { return getUsers(apiToken_(p)); },
      getUsersPageData: function (p) { return getUsersPageData(apiToken_(p)); },
      saveUser: function (p) { return saveUser(apiToken_(p), apiData_(p)); },
      deleteUser: function (p) { return deleteUser(apiToken_(p), apiData_(p).id); }
    };
    const readOnlyActions = [
      'getLoginStatus', 'getAppSnapshot', 'getDashboardData', 'getFleets', 'getFleetPageData',
      'getFleetPhotoDataUrl', 'getBookings', 'getBookingsPageData',
      'getFleetDetailPageData', 'getUsers', 'getUsersPageData'
    ];
    if (!action || !Object.prototype.hasOwnProperty.call(handlers, action)) {
      throw new Error('Aksi API tidak dikenal atau belum diisi.');
    }
    if (!allowWrite && readOnlyActions.indexOf(action) === -1) {
      throw new Error('Aksi ini hanya dapat dipanggil melalui POST.');
    }
    return apiJsonOutput_({ success: true, data: handlers[action](params || {}) });
  } catch (error) {
    return apiJsonOutput_({ success: false, error: error && error.message ? error.message : String(error) });
  }
}

function apiToken_(params) {
  return params.token || params.access_token || '';
}

function apiData_(params) {
  return params.data && typeof params.data === 'object' ? params.data : params;
}

function apiJsonOutput_(response) {
  return ContentService.createTextOutput(JSON.stringify(response))
    .setMimeType(ContentService.MimeType.JSON);
}

function getWebAppUrl() {
  const url = ScriptApp.getService().getUrl();
  if (!url) throw new Error('Web App belum di-deploy.');
  return url;
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function getLoginStatus() {
  return { needsOwner: readRows_('Pengguna').length === 0 };
}

function setupInitialOwner() {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const users = readRows_('Pengguna');
    if (users.length) throw new Error('Akun owner pertama sudah dibuat. Silakan masuk.');
    const properties = PropertiesService.getScriptProperties();
    const name = requiredText_(properties.getProperty('INITIAL_OWNER_NAME'), 'Script Property INITIAL_OWNER_NAME');
    const username = requiredText_(properties.getProperty('INITIAL_OWNER_USERNAME'), 'Script Property INITIAL_OWNER_USERNAME').toLowerCase();
    const password = requiredText_(properties.getProperty('INITIAL_OWNER_PASSWORD'), 'Script Property INITIAL_OWNER_PASSWORD');
    const salt = Utilities.getUuid();
    appendRow_('Pengguna', {
      id: Utilities.getUuid(),
      nama: name,
      username: username,
      role: 'owner',
      passwordHash: hashPassword_(password, salt),
      salt: salt,
      aktif: true
    });
    properties.deleteProperty('INITIAL_OWNER_PASSWORD');
    return 'Akun owner berhasil dibuat. Buka aplikasi dan masuk dengan username serta password yang telah disiapkan.';
  } finally {
    lock.releaseLock();
  }
}

function loginUser(username, password, loginMode) {
  const cleanUsername = requiredText_(username, 'Username').toLowerCase();
  const cleanPassword = requiredText_(password, 'Password');
  const user = readRows_('Pengguna').filter(function (row) {
    return String(row.username).toLowerCase() === cleanUsername;
  })[0];
  if (!user || !toBoolean_(user.aktif) || hashPassword_(cleanPassword, user.salt) !== user.passwordHash) {
    throw new Error('Username atau password salah, atau akun tidak aktif.');
  }
  if (loginMode === 'kernet' && user.role !== 'kernet') {
    throw new Error('Akun ini bukan akun Kernet.');
  }
  const session = createSession_(user);
  session.webAppUrl = getWebAppUrl();
  return session;
}

function loginKernetGuest() {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  const session = {
    id: '',
    username: 'kernet',
    nama: 'Kernet',
    role: 'kernet',
    guest: true
  };
  CacheService.getScriptCache().put(sessionKey_(token), JSON.stringify(session), 21600);
  return {
    token: token,
    user: session,
    webAppUrl: getWebAppUrl()
  };
}

function logoutUser(token) {
  const key = sessionKey_(token);
  CacheService.getScriptCache().remove(key);
  return true;
}

function getAppSnapshot(token) {
  const user = requireSession_(token);
  const fleets = fleetsWithPhotoUrls_(getAccessibleFleets_(user));
  const bookings = getAccessibleBookings_(user).sort(sortByDateDescending_);
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const todayBookings = bookings.filter(function (booking) {
    const startDate = dateValue_(booking.tanggalMulai);
    const endDate = dateValue_(booking.tanggalSelesai || booking.tanggalMulai);
    return startDate && startDate <= today && endDate >= today;
  });
  let users = [];
  if (user.role === 'owner') {
    users = readCachedRows_('Pengguna', 600).map(function (item) {
      return {
        id: item.id,
        nama: item.nama,
        username: item.username,
        role: item.role,
        aktif: toBoolean_(item.aktif),
        fleetIds: Array.isArray(item.fleetIds) ? item.fleetIds : []
      };
    });
  }
  return {
    user: {
      id: user.id || '',
      nama: user.nama || '',
      username: user.username || '',
      role: user.role || '',
      guest: Boolean(user.guest)
    },
    fleets: fleets,
    bookings: bookings,
    todayBookings: todayBookings,
    users: users,
    webAppUrl: getWebAppUrl()
  };
}

function getDashboardData(token) {
  const user = requireSession_(token);
  const fleets = getAccessibleFleets_(user);
  const bookings = getAccessibleBookings_(user);
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const todayBookings = bookings.filter(function (booking) {
    const startDate = dateValue_(booking.tanggalMulai);
    const endDate = dateValue_(booking.tanggalSelesai || booking.tanggalMulai);
    return startDate && startDate <= today && endDate >= today;
  });
  return {
    fleets: fleetsWithPhotoUrls_(fleets),
    fleetCount: fleets.length,
    availableCount: fleets.filter(function (fleet) {
      return String(fleet.status).toLowerCase() === 'tersedia';
    }).length,
    todayBookingCount: todayBookings.length,
    todayBookings: todayBookings.slice().sort(sortByDateDescending_),
    bookings: bookings.slice().sort(sortByDateDescending_).slice(0, 5),
    webAppUrl: getWebAppUrl()
  };
}

function getFleets(token) {
  const user = requireSession_(token);
  return fleetsWithPhotoUrls_(getAccessibleFleets_(user));
}

function getFleetPageData(token) {
  const user = requireRole_(token, ['owner', 'dispatcher']);
  return {
    fleets: fleetsWithPhotoUrls_(getAccessibleFleets_(user)),
    webAppUrl: getWebAppUrl()
  };
}

function getFleetPhotoDataUrl(token, id) {
  requireRole_(token, ['owner', 'dispatcher']);
  const fleet = readRows_('Armada').filter(function (row) {
    return String(row.id) === String(id);
  })[0];
  if (!fleet) throw new Error('Armada tidak ditemukan.');
  if (!fleet.fotoId) throw new Error('Armada ini belum memiliki foto tersimpan.');
  const blob = DriveApp.getFileById(String(fleet.fotoId)).getBlob();
  const contentType = blob.getContentType();
  if (contentType !== 'image/jpeg' && contentType !== 'image/png') {
    throw new Error('Foto armada tersimpan bukan berformat JPG atau PNG.');
  }
  return 'data:' + contentType + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

function saveFleet(token, data) {
  requireRole_(token, ['owner', 'dispatcher']);
  const id = String(data && data.id || Utilities.getUuid());
  const previous = readRows_('Armada').filter(function (row) { return String(row.id) === id; })[0];
  const previousPhotoId = previous ? String(previous.fotoId || '') : '';
  let photoId = previousPhotoId;
  let newPhotoFile = null;
  const fleet = {
    id: id,
    nama: requiredText_(data && data.nama, 'Nama armada'),
    plat: requiredText_(data && data.plat, 'Nomor polisi').toUpperCase(),
    model: String(data && data.model || '').trim(),
    kapasitas: numberValue_(data && data.kapasitas, 'Kapasitas'),
    status: normalizeChoice_(data && data.status, ['Tersedia', 'Servis'], 'Status'),
    warna: String(data && data.warna || '').trim(),
    catatan: String(data && data.catatan || '').trim(),
    fotoId: data && data.hapusFoto ? '' : photoId,
    fasilitas: normalizeFacilityList_(data && data.fasilitas).join(', '),
    jenisArmada: normalizeChoice_(data && data.jenisArmada, ['BUS', 'ELF', 'HIACE', 'MOBIL'], 'Jenis armada')
  };
  if (data && data.foto) {
    newPhotoFile = createFleetPhoto_(data.foto, fleet.nama);
    fleet.fotoId = newPhotoFile.getId();
  }
  try {
    upsertRow_('Armada', fleet);
  } catch (error) {
    if (newPhotoFile) {
      try {
        newPhotoFile.setTrashed(true);
      } catch (cleanupError) {
        console.error('Foto armada baru gagal dibersihkan setelah penyimpanan gagal: ' + cleanupError.message);
      }
    }
    throw error;
  }
  if (previousPhotoId && previousPhotoId !== fleet.fotoId) {
    try {
      DriveApp.getFileById(previousPhotoId).setTrashed(true);
    } catch (error) {
      console.warn('Foto armada lama tidak dapat dibersihkan: ' + error.message);
    }
  }
  return fleet;
}

function deleteFleet(token, id) {
  requireRole_(token, ['owner', 'dispatcher']);
  const bookings = readRows_('Booking');
  if (bookings.some(function (booking) { return String(booking.armadaId) === String(id); })) {
    throw new Error('Armada ini masih tercatat pada booking dan tidak dapat dihapus.');
  }
  return deleteRow_('Armada', id);
}

function getBookings(token) {
  const user = requireSession_(token);
  return getAccessibleBookings_(user).sort(sortByDateDescending_);
}

function getBookingsPageData(token) {
  const user = requireRole_(token, ['owner', 'dispatcher']);
  return {
    bookings: getAccessibleBookings_(user).sort(sortByDateDescending_),
    fleets: fleetsWithPhotoUrls_(getAccessibleFleets_(user)),
    webAppUrl: getWebAppUrl()
  };
}

function getFleetDetailPageData(token, id) {
  const user = requireSession_(token);
  const fleet = getAccessibleFleets_(user).filter(function (item) {
    return String(item.id) === String(id);
  })[0] || null;
  const bookings = fleet
    ? getAccessibleBookings_(user).filter(function (booking) {
      return String(booking.armadaId) === String(fleet.id);
    }).sort(sortByDateDescending_)
    : [];
  return {
    fleet: fleet ? fleetsWithPhotoUrls_([fleet])[0] : null,
    bookings: bookings,
    webAppUrl: getWebAppUrl()
  };
}

function getAccessibleFleets_(user) {
  const fleets = readCachedRows_('Armada', 600);
  if (user.role === 'owner' || user.role === 'dispatcher') return fleets;
  const allowedIds = Array.isArray(user.fleetIds) ? user.fleetIds.map(String) : [];
  return fleets.filter(function (fleet) {
    return allowedIds.indexOf(String(fleet.id)) !== -1;
  });
}

function getAccessibleBookings_(user) {
  const bookings = readCachedRows_('Booking', 300);
  if (user.role === 'owner' || user.role === 'dispatcher') return bookings;
  const allowedIds = Array.isArray(user.fleetIds) ? user.fleetIds.map(String) : [];
  return bookings.filter(function (booking) {
    return allowedIds.indexOf(String(booking.armadaId || '')) !== -1;
  });
}

function normalizeFleetIds_(value, fleets) {
  const selected = Array.isArray(value) ? value : String(value || '').split(',');
  const allowedIds = fleets.map(function (fleet) { return String(fleet.id); });
  const result = [];
  selected.forEach(function (item) {
    const id = String(item || '').trim();
    if (!id) return;
    if (allowedIds.indexOf(id) === -1) throw new Error('Armada yang dipilih tidak ditemukan.');
    if (result.indexOf(id) === -1) result.push(id);
  });
  return result;
}

function saveBooking(token, data) {
  const user = requireRole_(token, ['owner', 'dispatcher', 'driver']);
  const isDriver = user.role === 'driver';
  if (isDriver && data && data.id) {
    throw new Error('Driver hanya dapat menambahkan pesanan baru.');
  }
  const booking = {
    id: String(data && data.id || Utilities.getUuid()),
    namaPelanggan: requiredText_(data && data.namaPelanggan, 'Nama pelanggan'),
    telepon: String(data && data.telepon || '').trim(),
    tujuan: requiredText_(data && data.tujuan, 'Tujuan'),
    tanggalMulai: validDate_(data && data.tanggalMulai, 'Tanggal mulai'),
    tanggalSelesai: data && data.tanggalSelesai ? validDate_(data.tanggalSelesai, 'Tanggal selesai') : '',
    armadaId: String(data && data.armadaId || '').trim(),
    total: numberValue_(data && data.total, 'Total booking'),
    dp: numberValue_(data && data.dp, 'DP'),
    status: normalizeChoice_(data && data.status, ['Menunggu', 'DP Masuk', 'Lunas', 'Dibatalkan'], 'Status'),
    catatan: String(data && data.catatan || '').trim(),
    jamBerangkat: timeValue_(data && data.jamBerangkat),
    periodeBerangkat: data && data.periodeBerangkat
      ? normalizeChoice_(data.periodeBerangkat, ['Pagi', 'Siang', 'Sore', 'Malam'], 'Periode berangkat')
      : ''
  };
  if (booking.tanggalSelesai && booking.tanggalSelesai < booking.tanggalMulai) {
    throw new Error('Tanggal selesai tidak boleh sebelum tanggal mulai.');
  }
  if (booking.armadaId && !readRows_('Armada').some(function (fleet) {
    return String(fleet.id) === booking.armadaId;
  })) throw new Error('Armada yang dipilih tidak ditemukan.');
  if (isDriver && (!booking.armadaId || user.fleetIds.map(String).indexOf(booking.armadaId) === -1)) {
    throw new Error('Driver hanya dapat mencatat pesanan untuk armada yang ditugaskan.');
  }
  if (booking.dp > booking.total) throw new Error('DP tidak boleh melebihi total booking.');
  upsertRow_('Booking', booking);
  return booking;
}

function updateBookingStatus(token, id, status) {
  requireRole_(token, ['owner', 'dispatcher']);
  const allowed = ['Menunggu', 'DP Masuk', 'Lunas', 'Dibatalkan'];
  const cleanStatus = normalizeChoice_(status, allowed, 'Status');
  const booking = readRows_('Booking').filter(function (row) { return String(row.id) === String(id); })[0];
  if (!booking) throw new Error('Booking tidak ditemukan.');
  booking.status = cleanStatus;
  upsertRow_('Booking', booking);
  return booking;
}

function deleteBooking(token, id) {
  requireRole_(token, ['owner', 'dispatcher']);
  return deleteRow_('Booking', id);
}

function getUsers(token) {
  requireRole_(token, ['owner']);
  return readRows_('Pengguna').map(function (user) {
    return {
      id: user.id,
      nama: user.nama,
      username: user.username,
      role: user.role,
      aktif: toBoolean_(user.aktif),
      fleetIds: Array.isArray(user.fleetIds) ? user.fleetIds : []
    };
  });
}

function getUsersPageData(token) {
  requireRole_(token, ['owner']);
  return {
    users: readRows_('Pengguna').map(function (user) {
      return {
        id: user.id,
        nama: user.nama,
        username: user.username,
        role: user.role,
        aktif: toBoolean_(user.aktif),
        fleetIds: Array.isArray(user.fleetIds) ? user.fleetIds : []
      };
    }),
    fleets: fleetsWithPhotoUrls_(readRows_('Armada')),
    webAppUrl: getWebAppUrl()
  };
}

function saveUser(token, data) {
  requireRole_(token, ['owner']);
  const id = String(data && data.id || '').trim();
  const existing = id
    ? readRows_('Pengguna').filter(function (user) { return String(user.id) === id; })[0]
    : null;
  if (id && !existing) throw new Error('Pengguna yang akan diubah tidak ditemukan.');
  if (existing && existing.role === 'owner') throw new Error('Akun owner tidak dapat diubah dari halaman ini.');
  const name = requiredText_(data && data.nama, 'Nama');
  const username = requiredText_(data && data.username, 'Username').toLowerCase();
  const role = normalizeChoice_(data && data.role, ['dispatcher', 'driver', 'kernet'], 'Peran');
  const password = String(data && data.password || '').trim();
  if (!existing && !password) throw new Error('Password wajib diisi.');
  const users = readRows_('Pengguna');
  if (users.some(function (user) {
    return String(user.id) !== id && String(user.username).toLowerCase() === username;
  })) throw new Error('Username tersebut sudah digunakan.');
  const fleets = readRows_('Armada');
  const fleetIds = role === 'driver' || role === 'kernet'
    ? normalizeFleetIds_(data && data.fleetIds, fleets)
    : [];
  if ((role === 'driver' || role === 'kernet') && !fleetIds.length) {
    throw new Error('Pilih minimal satu armada untuk akun ' + (role === 'kernet' ? 'Kernet' : 'driver') + '.');
  }
  const salt = password ? Utilities.getUuid() : existing.salt;
  const user = {
    id: existing ? existing.id : Utilities.getUuid(),
    nama: name,
    username: username,
    role: role,
    passwordHash: password ? hashPassword_(password, salt) : existing.passwordHash,
    salt: salt,
    aktif: existing ? existing.aktif : true,
    fleetIds: fleetIds.join(',')
  };
  if (existing) upsertRow_('Pengguna', user);
  else appendRow_('Pengguna', user);
  return {
    id: user.id,
    nama: user.nama,
    username: user.username,
    role: user.role,
    aktif: toBoolean_(user.aktif),
    fleetIds: fleetIds
  };
}

function deleteUser(token, id) {
  const session = requireRole_(token, ['owner']);
  const target = readRows_('Pengguna').filter(function (user) { return String(user.id) === String(id); })[0];
  if (!target) throw new Error('Pengguna tidak ditemukan.');
  if (String(target.username).toLowerCase() === String(session.username).toLowerCase()) {
    throw new Error('Anda tidak dapat menghapus akun yang sedang digunakan.');
  }
  if (target.role === 'owner') throw new Error('Akun owner tidak dapat dihapus dari halaman ini.');
  return deleteRow_('Pengguna', id);
}

function getSpreadsheet_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  const spreadsheetId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (spreadsheetId) return SpreadsheetApp.openById(spreadsheetId);
  throw new Error('Spreadsheet belum terhubung. Jalankan proyek sebagai Apps Script yang terikat ke spreadsheet, atau isi Script Property SPREADSHEET_ID.');
}

function getSheet_(name) {
  const spreadsheet = getSpreadsheet_();
  const headers = SHEETS[name];
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  } else {
    const existingWidth = sheet.getLastColumn();
    const existing = existingWidth
      ? sheet.getRange(1, 1, 1, existingWidth).getDisplayValues()[0]
      : [];
    const matchesPrefix = existing.every(function (header, index) { return headers[index] === header; });
    if (!matchesPrefix || existing.length > headers.length) {
      throw new Error('Header tab "' + name + '" tidak sesuai. Diharapkan: ' + headers.join(', '));
    }
    if (existing.length < headers.length) {
      sheet.getRange(1, existing.length + 1, 1, headers.length - existing.length)
        .setValues([headers.slice(existing.length)]);
      sheet.setFrozenRows(1);
    }
  }
  return sheet;
}

function readCachedRows_(name, ttl) {
  if (name === 'Booking') migrateBookingTimesTo12Hour_();
  const cache = CacheService.getScriptCache();
  const cacheKey = 'anggoro_rows_' + name.toLowerCase();
  const cached = cache.get(cacheKey);
  if (cached) {
    try { return JSON.parse(cached); } catch (error) {}
  }
  const rows = readRows_(name);
  try { cache.put(cacheKey, JSON.stringify(rows), ttl || 300); } catch (error) {}
  return rows;
}

function invalidateDataCaches_(sheetName) {
  const cache = CacheService.getScriptCache();
  if (sheetName) cache.remove('anggoro_rows_' + sheetName.toLowerCase());
  else ['Armada', 'Booking', 'Pengguna'].forEach(function (name) {
    cache.remove('anggoro_rows_' + name.toLowerCase());
  });
}

function migrateBookingTimesTo12Hour_() {
  const properties = PropertiesService.getScriptProperties();
  const migrationKey = 'BOOKING_TIME_12H_MIGRATED_V1';
  if (properties.getProperty(migrationKey)) return;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (properties.getProperty(migrationKey)) return;
    const sheet = getSheet_('Booking');
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) {
      properties.setProperty(migrationKey, 'true');
      return;
    }

    const headers = SHEETS.Booking;
    const timeIndex = headers.indexOf('jamBerangkat');
    const periodIndex = headers.indexOf('periodeBerangkat');
    if (timeIndex < 0 || periodIndex < 0) throw new Error('Kolom jam atau periode berangkat tidak ditemukan.');

    const rowCount = lastRow - 1;
    const rows = sheet.getRange(2, 1, rowCount, headers.length).getValues();
    const times = [];
    const periods = [];
    let changed = false;
    rows.forEach(function (row, index) {
      const originalTime = row[timeIndex];
      let rawTime = originalTime instanceof Date
        ? Utilities.formatDate(originalTime, Session.getScriptTimeZone(), 'HH:mm')
        : String(originalTime || '').trim();
      const period = row[periodIndex];
      if (!rawTime) {
        times.push(['']);
        periods.push([period]);
        return;
      }

      const match = /^((?:[01]\d|2[0-3])):([0-5]\d)$/.exec(rawTime);
      if (!match) throw new Error('Format jam pesanan pada baris ' + (index + 2) + ' tidak valid.');
      const hour24 = Number(match[1]);
      const normalizedTime = timeValue_(rawTime);
      let normalizedPeriod = String(period || '').trim();
      if (!normalizedPeriod) normalizedPeriod = periodFrom24Hour_(hour24);

      if (originalTime instanceof Date || String(originalTime) !== normalizedTime || normalizedPeriod !== period) {
        changed = true;
      }
      times.push([normalizedTime]);
      periods.push([normalizedPeriod]);
    });

    if (changed) {
      sheet.getRange(2, periodIndex + 1, rowCount, 1).setValues(periods);
      sheet.getRange(2, timeIndex + 1, rowCount, 1).setNumberFormat('@');
      sheet.getRange(2, timeIndex + 1, rowCount, 1).setValues(times);
      invalidateDataCaches_('Booking');
    }
    properties.setProperty(migrationKey, 'true');
  } finally {
    lock.releaseLock();
  }
}

function periodFrom24Hour_(hour) {
  if (hour < 11) return 'Pagi';
  if (hour < 15) return 'Siang';
  if (hour < 18) return 'Sore';
  return 'Malam';
}

function readRows_(name) {
  if (name === 'Booking') migrateBookingTimesTo12Hour_();
  const sheet = getSheet_(name);
  const headers = SHEETS[name];
  if (sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues()
    .filter(function (values) { return values.some(function (value) { return value !== ''; }); })
    .map(function (values) {
      const row = {};
      headers.forEach(function (header, index) {
        if (header === 'fasilitas' || header === 'fleetIds') {
          row[header] = String(values[index] || '').split(',').map(function (value) {
            return value.trim();
          }).filter(Boolean);
        } else if (values[index] instanceof Date) {
          const formattedValue = Utilities.formatDate(
            values[index],
            Session.getScriptTimeZone(),
            header === 'jamBerangkat' ? 'HH:mm' : 'yyyy-MM-dd'
          );
          row[header] = header === 'jamBerangkat' ? timeValue_(formattedValue) : formattedValue;
        } else if (header === 'telepon' && typeof values[index] === 'number') {
          row[header] = phoneFromNumericCell_(values[index]);
        } else {
          row[header] = values[index];
        }
      });
      return row;
    });
}

function appendRow_(name, item) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const headers = SHEETS[name];
    getSheet_(name).appendRow(headers.map(function (header) {
      return safeCellValue_(item[header] === undefined ? '' : item[header]);
    }));
    invalidateDataCaches_(name);
  } finally {
    lock.releaseLock();
  }
}

function upsertRow_(name, item) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_(name);
    const headers = SHEETS[name];
    const ids = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues()
      .map(function (row) { return row[0]; });
    const index = ids.findIndex(function (id) { return String(id) === String(item.id); });
    const values = headers.map(function (header) {
      const value = item[header] === undefined ? '' : item[header];
      return safeCellValue_(name === 'Armada' && header === 'fasilitas' && Array.isArray(value)
        ? value.join(', ')
        : value);
    });
    const row = index < 0 ? sheet.getLastRow() + 1 : index + 2;
    if (name === 'Booking') {
      sheet.getRange(row, headers.indexOf('telepon') + 1).setNumberFormat('@');
      sheet.getRange(row, headers.indexOf('jamBerangkat') + 1).setNumberFormat('@');
    }
    sheet.getRange(row, 1, 1, headers.length).setValues([values]);
    invalidateDataCaches_(name);
  } finally {
    lock.releaseLock();
  }
}

function deleteRow_(name, id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_(name);
    const ids = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getDisplayValues()
      .map(function (row) { return row[0]; });
    const index = ids.findIndex(function (rowId) { return String(rowId) === String(id); });
    if (index < 0) throw new Error('Data tidak ditemukan.');
    sheet.deleteRow(index + 2);
    invalidateDataCaches_(name);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function createSession_(user) {
  const token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  const session = JSON.stringify({
    id: user.id || '',
    username: user.username,
    nama: user.nama,
    role: user.role
  });
  CacheService.getScriptCache().put(sessionKey_(token), session, 21600);
  return { token: token, user: JSON.parse(session) };
}

function requireSession_(token) {
  if (!token) throw new Error('Sesi berakhir. Silakan masuk kembali.');
  const cache = CacheService.getScriptCache();
  const key = sessionKey_(token);
  const cached = cache.get(key);
  if (!cached) throw new Error('Sesi berakhir. Silakan masuk kembali.');
  const session = JSON.parse(cached);
  if (session.guest === true && session.role === 'kernet') {
    session.fleetIds = readRows_('Armada').map(function (fleet) { return String(fleet.id); });
    return session;
  }
  const user = readRows_('Pengguna').filter(function (row) {
    return String(row.id) === String(session.id);
  })[0];
  if (!user || !toBoolean_(user.aktif)) {
    cache.remove(key);
    throw new Error('Akun tidak ditemukan atau sudah tidak aktif. Silakan masuk kembali.');
  }
  session.nama = user.nama;
  session.username = user.username;
  session.role = user.role;
  session.fleetIds = Array.isArray(user.fleetIds) ? user.fleetIds : [];
  return session;
}

function requireRole_(token, roles) {
  const user = requireSession_(token);
  if (roles.indexOf(user.role) < 0) throw new Error('Akses tidak diizinkan untuk peran akun ini.');
  return user;
}

function sessionKey_(token) {
  return 'session:' + String(token || '');
}

function hashPassword_(password, salt) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(salt) + String(password),
    Utilities.Charset.UTF_8
  );
  return digest.map(function (byte) {
    const value = (byte + 256) % 256;
    return ('0' + value.toString(16)).slice(-2);
  }).join('');
}

function requiredText_(value, label) {
  const text = String(value === undefined || value === null ? '' : value).trim();
  if (!text) throw new Error(label + ' wajib diisi.');
  return text;
}

function safeCellValue_(value) {
  if (typeof value === 'string' && /^\s*[=+\-@\t\r]/.test(value)) return "'" + value;
  return value;
}

function validDate_(value, label) {
  const date = requiredText_(value, label);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(label + ' tidak valid.');
  const parts = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (parsed.toISOString().slice(0, 10) !== date) throw new Error(label + ' tidak valid.');
  return date;
}

function timeValue_(value) {
  const time = String(value || '').trim();
  if (!time) return '';
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error('Jam berangkat tidak valid.');
  }
  const hour = Number(time.slice(0, 2));
  return String(hour % 12 || 12).padStart(2, '0') + time.slice(2);
}

function phoneFromNumericCell_(value) {
  const phone = String(value);
  return phone.length >= 7 && phone.indexOf('62') !== 0 ? '0' + phone : phone;
}

function fleetsWithPhotoUrls_(fleets) {
  return fleets.map(function (fleet) {
    const result = Object.assign({}, fleet);
    result.jenisArmada = fleetTypeValue_(result);
    result.fotoUrl = result.fotoId
      ? 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(result.fotoId) + '&sz=w1200'
      : '';
    result.fotoThumbnailUrl = result.fotoId
      ? 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(result.fotoId) + '&sz=w320'
      : '';
    return result;
  });
}

function fleetTypeValue_(fleet) {
  const allowed = ['BUS', 'ELF', 'HIACE', 'MOBIL'];
  const savedType = String(fleet.jenisArmada || '').trim().toUpperCase();
  if (allowed.indexOf(savedType) !== -1) return savedType;
  const legacyDescription = (String(fleet.model || '') + ' ' + String(fleet.nama || '')).toUpperCase();
  return allowed.filter(function (type) {
    return legacyDescription.indexOf(type) !== -1;
  })[0] || 'BUS';
}

function normalizeFacilityList_(value) {
  const allowed = ['AC', 'Reclining Seat', 'Karaoke', 'Toilet', 'USB Charger', 'Smoking Area', 'Dispenser'];
  const selected = Array.isArray(value) ? value : [];
  return allowed.filter(function (facility) {
    return selected.some(function (item) { return String(item) === facility; });
  });
}

function createFleetPhoto_(dataUrl, fleetName) {
  const match = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(dataUrl || ''));
  if (!match) throw new Error('Foto harus berupa gambar JPG atau PNG yang valid.');
  if (match[2].length > 1400000) throw new Error('Ukuran foto terlalu besar. Pilih foto yang lebih kecil.');
  const bytes = Utilities.base64Decode(match[2]);
  if (bytes.length > 1000000) throw new Error('Ukuran foto maksimal 1 MB setelah diproses.');
  const first = (bytes[0] + 256) % 256;
  const second = (bytes[1] + 256) % 256;
  const third = (bytes[2] + 256) % 256;
  const isJpeg = match[1] === 'image/jpeg' && first === 255 && second === 216 && third === 255;
  const isPng = match[1] === 'image/png' && first === 137 && second === 80 && third === 78;
  if (!isJpeg && !isPng) throw new Error('Isi foto tidak sesuai dengan format gambar JPG atau PNG.');

  const properties = PropertiesService.getScriptProperties();
  let folderId = properties.getProperty('FLEET_PHOTO_FOLDER_ID');
  let folder;
  if (folderId) {
    folder = DriveApp.getFolderById(folderId);
  } else {
    folder = DriveApp.createFolder('Anggoro Trans - Foto Armada');
    properties.setProperty('FLEET_PHOTO_FOLDER_ID', folder.getId());
  }
  const safeName = String(fleetName || 'Armada').replace(/[^\w -]/g, '').trim() || 'Armada';
  const extension = match[1] === 'image/png' ? '.png' : '.jpg';
  const file = folder.createFile(Utilities.newBlob(bytes, match[1], safeName + extension));
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (error) {
    try {
      file.setTrashed(true);
    } catch (cleanupError) {
      console.error('Foto gagal dibagikan dan tidak dapat dibersihkan: ' + cleanupError.message);
    }
    throw error;
  }
  return file;
}

function numberValue_(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw new Error(label + ' wajib diisi.');
  }
  const number = Number(value);
  if (!isFinite(number) || number < 0) throw new Error(label + ' harus berupa angka nol atau lebih.');
  return number;
}

function normalizeChoice_(value, choices, label) {
  const text = requiredText_(value, label);
  const match = choices.filter(function (choice) { return choice.toLowerCase() === text.toLowerCase(); })[0];
  if (!match) throw new Error(label + ' tidak valid.');
  return match;
}

function toBoolean_(value) {
  return value === true || String(value).toLowerCase() === 'true' || String(value) === '1';
}

function dateValue_(value) {
  if (value instanceof Date) return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(value || '').slice(0, 10);
}

function sortByDateDescending_(a, b) {
  return dateValue_(b.tanggalMulai).localeCompare(dateValue_(a.tanggalMulai));
}
