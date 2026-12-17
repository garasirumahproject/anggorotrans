const WEBAUTHN_RP_ID_ = 'garasirumahproject.github.io';
const WEBAUTHN_ORIGIN_ = 'https://garasirumahproject.github.io';

function generateChallenge(username) {
  const cleanUsername = requiredText_(username, 'Username').toLowerCase();
  const credentials = readRows_('DB_WEBAUTHN').filter(function (row) {
    return String(row.username).toLowerCase() === cleanUsername;
  });
  if (!credentials.length) return { registered: false };

  const challenge = webauthnRandomChallenge_();
  CacheService.getScriptCache().put(
    webauthnChallengeKey_(challenge),
    JSON.stringify({ purpose: 'login', username: cleanUsername }),
    180
  );
  return {
    registered: true,
    publicKey: {
      challenge: challenge,
      rpId: WEBAUTHN_RP_ID_,
      timeout: 60000,
      userVerification: 'required',
      allowCredentials: credentials.map(function (row) {
        return { id: row.credential_id, type: 'public-key' };
      })
    }
  };
}

function getWebAuthnCredential(username, token) {
  const session = requireSession_(token);
  const cleanUsername = requiredText_(username, 'Username').toLowerCase();
  if (session.guest || String(session.username).toLowerCase() !== cleanUsername) {
    throw new Error('Anda hanya dapat melihat keamanan akun yang sedang digunakan.');
  }
  return readRows_('DB_WEBAUTHN').filter(function (row) {
    return String(row.username).toLowerCase() === cleanUsername;
  }).map(function (row) {
    return {
      credentialId: row.credential_id,
      publicKey: row.public_key,
      deviceLabel: row.device_label || 'Perangkat',
      createdAt: row.created_at || ''
    };
  });
}

function generateWebAuthnRegistrationOptions(token) {
  const session = requireSession_(token);
  if (session.guest) throw new Error('Akun tamu tidak dapat mendaftarkan login biometrik.');
  const user = webauthnFindUser_(session.username);
  if (!user || !toBoolean_(user.aktif) || String(user.id) !== String(session.id)) {
    throw new Error('Akun tidak aktif atau tidak ditemukan. Silakan masuk kembali.');
  }

  const challenge = webauthnRandomChallenge_();
  CacheService.getScriptCache().put(
    webauthnChallengeKey_(challenge),
    JSON.stringify({ purpose: 'registration', userId: String(user.id), username: String(user.username).toLowerCase() }),
    180
  );
  const existingCredentials = readRows_('DB_WEBAUTHN').filter(function (row) {
    return String(row.username).toLowerCase() === String(user.username).toLowerCase();
  });
  return {
    challenge: challenge,
    rpId: WEBAUTHN_RP_ID_,
    publicKey: {
      challenge: challenge,
      rp: { id: WEBAUTHN_RP_ID_, name: 'Anggoro Trans' },
      user: {
        id: webauthnEncodeBase64Url_(webauthnUtf8Bytes_(String(user.id))),
        name: String(user.username),
        displayName: String(user.nama || user.username)
      },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      timeout: 60000,
      attestation: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required'
      },
      excludeCredentials: existingCredentials.map(function (row) {
        return { id: row.credential_id, type: 'public-key' };
      })
    }
  };
}

function saveWebAuthnCredential(payload, token) {
  const session = requireSession_(token);
  if (session.guest) throw new Error('Akun tamu tidak dapat mendaftarkan login biometrik.');
  const user = webauthnFindUser_(session.username);
  if (!user || !toBoolean_(user.aktif) || String(user.id) !== String(session.id)) {
    throw new Error('Akun tidak aktif atau tidak ditemukan. Silakan masuk kembali.');
  }

  const credential = payload && payload.credential;
  const clientData = webauthnClientData_(credential, 'webauthn.create');
  const pending = webauthnConsumeChallenge_(clientData.challenge, 'registration');
  if (pending.userId !== String(user.id) ||
      pending.username !== String(user.username).toLowerCase()) {
    throw new Error('Tantangan pendaftaran tidak cocok dengan sesi akun ini. Silakan coba lagi.');
  }
  const attestationObject = webauthnDecodeBase64Url_(credential.response.attestationObject);
  const attestation = webauthnReadCbor_(attestationObject);
  if (!(attestation instanceof Map) || attestation.get('fmt') !== 'none') {
    throw new Error('Format respons perangkat tidak didukung. Silakan coba lagi.');
  }
  const attestationStatement = attestation.get('attStmt');
  if (!(attestationStatement instanceof Map) || attestationStatement.size !== 0) {
    throw new Error('Pernyataan attestation perangkat tidak valid.');
  }
  const authData = attestation.get('authData');
  if (!Array.isArray(authData)) throw new Error('Data autentikator tidak valid.');
  webauthnValidateAuthenticatorData_(authData, true);

  const flags = authData[32] & 255;
  if (!(flags & 0x40) || authData.length < 55) {
    throw new Error('Perangkat tidak mengirimkan data kredensial yang diperlukan.');
  }
  const credentialLength = ((authData[53] & 255) << 8) | (authData[54] & 255);
  const credentialStart = 55;
  const credentialEnd = credentialStart + credentialLength;
  if (!credentialLength || credentialEnd >= authData.length) {
    throw new Error('ID kredensial pada respons perangkat tidak valid.');
  }
  const credentialId = webauthnEncodeBase64Url_(authData.slice(credentialStart, credentialEnd));
  const rawId = webauthnNormalizeBase64Url_(credential.rawId || credential.id);
  if (credentialId !== rawId) throw new Error('ID kredensial tidak cocok dengan data perangkat.');

  const coseState = { bytes: authData.slice(credentialEnd), offset: 0 };
  const coseKey = webauthnReadCborValue_(coseState);
  const x = coseKey instanceof Map ? coseKey.get(-2) : null;
  const y = coseKey instanceof Map ? coseKey.get(-3) : null;
  if (!(coseKey instanceof Map) || coseKey.get(1) !== 2 ||
      coseKey.get(3) !== -7 || coseKey.get(-1) !== 1 ||
      !Array.isArray(x) || !Array.isArray(y) || x.length !== 32 || y.length !== 32) {
    throw new Error('Kunci biometrik perangkat tidak menggunakan format ES256 yang didukung.');
  }
  const publicKey = JSON.stringify({
    kty: 'EC2',
    alg: -7,
    crv: 'P-256',
    x: webauthnEncodeBase64Url_(x),
    y: webauthnEncodeBase64Url_(y)
  });
  const deviceLabel = String(payload.deviceLabel || 'Perangkat')
    .replace(/[\r\n\t]/g, ' ')
    .slice(0, 120);

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_('DB_WEBAUTHN');
    const currentRows = readRows_('DB_WEBAUTHN');
    const duplicate = currentRows.filter(function (row) {
      return String(row.credential_id) === credentialId;
    })[0];
    if (duplicate && String(duplicate.username).toLowerCase() !== String(user.username).toLowerCase()) {
      throw new Error('Kredensial ini sudah terhubung ke akun lain.');
    }
    const values = [
      safeCellValue_(user.username),
      safeCellValue_(user.role),
      safeCellValue_(credentialId),
      safeCellValue_(publicKey),
      safeCellValue_(deviceLabel),
      new Date()
    ];
    if (duplicate) {
      const rowIndex = currentRows.findIndex(function (row) {
        return String(row.credential_id) === credentialId;
      });
      sheet.getRange(rowIndex + 2, 1, 1, values.length).setValues([values]);
    } else {
      sheet.getRange(sheet.getLastRow() + 1, 1, 1, values.length).setValues([values]);
    }
    invalidateDataCaches_('DB_WEBAUTHN');
  } finally {
    lock.releaseLock();
  }
  return { success: true };
}

function verifyWebAuthnLogin(payload) {
  const credential = payload && payload.credential;
  const username = requiredText_(payload && payload.username, 'Username').toLowerCase();
  const clientData = webauthnClientData_(credential, 'webauthn.get');
  const pending = webauthnConsumeChallenge_(clientData.challenge, 'login');
  if (pending.username !== username) throw new Error('Tantangan login tidak cocok dengan username.');

  const credentialId = webauthnNormalizeBase64Url_(credential.rawId || credential.id);
  const savedCredential = readRows_('DB_WEBAUTHN').filter(function (row) {
    return String(row.username).toLowerCase() === username &&
      String(row.credential_id) === credentialId;
  })[0];
  if (!savedCredential) throw new Error('Sidik jari belum terdaftar untuk akun ini di perangkat ini.');

  const authData = webauthnDecodeBase64Url_(credential.response.authenticatorData);
  webauthnValidateAuthenticatorData_(authData, false);
  const signature = webauthnDecodeBase64Url_(credential.response.signature);
  const clientDataHash = webauthnSha256_(clientData.raw);
  const signedData = authData.concat(clientDataHash);
  let publicKey;
  try {
    publicKey = JSON.parse(String(savedCredential.public_key));
  } catch (error) {
    throw new Error('Data kunci biometrik tidak valid. Silakan login dengan password.');
  }
  if (publicKey.kty !== 'EC2' || publicKey.alg !== -7 || publicKey.crv !== 'P-256' ||
      !webauthnVerifyEcdsa_(signedData, signature, publicKey.x, publicKey.y)) {
    throw new Error('Verifikasi biometrik gagal. Silakan coba lagi atau masuk dengan password.');
  }

  const user = webauthnFindUser_(username);
  if (!user || !toBoolean_(user.aktif)) {
    throw new Error('Akun tidak ditemukan atau sudah tidak aktif. Silakan masuk kembali.');
  }
  const session = createSession_(user);
  session.webAppUrl = getWebAppUrl();
  return session;
}

function revokeWebAuthnCredential(username, credentialId, token) {
  const session = requireSession_(token);
  const cleanUsername = requiredText_(username, 'Username').toLowerCase();
  if (session.guest || String(session.username).toLowerCase() !== cleanUsername) {
    throw new Error('Anda hanya dapat menghapus biometrik dari akun yang sedang digunakan.');
  }
  const cleanCredentialId = webauthnNormalizeBase64Url_(requiredText_(credentialId, 'Kredensial'));
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = getSheet_('DB_WEBAUTHN');
    const rows = readRows_('DB_WEBAUTHN');
    const matching = [];
    rows.forEach(function (row, index) {
      if (String(row.username).toLowerCase() === cleanUsername &&
          String(row.credential_id) === cleanCredentialId) matching.push(index + 2);
    });
    if (!matching.length) throw new Error('Kredensial biometrik tidak ditemukan.');
    matching.reverse().forEach(function (rowNumber) { sheet.deleteRow(rowNumber); });
    invalidateDataCaches_('DB_WEBAUTHN');
  } finally {
    lock.releaseLock();
  }
  return { success: true };
}

function webauthnFindUser_(username) {
  const cleanUsername = String(username || '').toLowerCase();
  return readRows_('Pengguna').filter(function (row) {
    return String(row.username).toLowerCase() === cleanUsername;
  })[0] || null;
}

function webauthnRandomChallenge_() {
  const hex = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const bytes = [];
  for (let index = 0; index < hex.length; index += 2) {
    bytes.push(parseInt(hex.slice(index, index + 2), 16));
  }
  return webauthnEncodeBase64Url_(bytes);
}

function webauthnChallengeKey_(challenge) {
  return 'webauthn_challenge_' + webauthnNormalizeBase64Url_(challenge);
}

function webauthnConsumeChallenge_(challenge, purpose) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cache = CacheService.getScriptCache();
    const key = webauthnChallengeKey_(challenge);
    const raw = cache.get(key);
    if (!raw) throw new Error('Tantangan keamanan sudah kedaluwarsa. Silakan mulai lagi.');
    cache.remove(key);
    const pending = JSON.parse(raw);
    if (pending.purpose !== purpose) throw new Error('Tujuan tantangan keamanan tidak sesuai.');
    return pending;
  } finally {
    lock.releaseLock();
  }
}

function webauthnClientData_(credential, expectedType) {
  if (!credential || credential.type !== 'public-key' || !credential.response ||
      !credential.response.clientDataJSON) {
    throw new Error('Respons WebAuthn tidak lengkap.');
  }
  const bytes = webauthnDecodeBase64Url_(credential.response.clientDataJSON);
  let data;
  try {
    data = JSON.parse(Utilities.newBlob(bytes).getDataAsString('UTF-8'));
  } catch (error) {
    throw new Error('Data klien WebAuthn tidak valid.');
  }
  const challenge = webauthnNormalizeBase64Url_(data.challenge);
  if (data.type !== expectedType || !/^[A-Za-z0-9_-]{20,128}$/.test(challenge) ||
      data.origin !== WEBAUTHN_ORIGIN_ || data.crossOrigin === true) {
    throw new Error('Origin atau tipe respons WebAuthn tidak cocok.');
  }
  return { challenge: challenge, raw: bytes };
}

function webauthnValidateAuthenticatorData_(authData, isRegistration) {
  if (!Array.isArray(authData) || authData.length < 37) {
    throw new Error('Data autentikator terlalu pendek.');
  }
  const expectedRpHash = webauthnSha256_(webauthnUtf8Bytes_(WEBAUTHN_RP_ID_));
  if (!webauthnBytesEqual_(authData.slice(0, 32), expectedRpHash)) {
    throw new Error('Kredensial dibuat untuk situs yang berbeda.');
  }
  const flags = authData[32] & 255;
  if (!(flags & 0x01) || !(flags & 0x04)) {
    throw new Error('Konfirmasi biometrik pada perangkat tidak berhasil.');
  }
  if (isRegistration && !(flags & 0x40)) {
    throw new Error('Respons pendaftaran tidak memuat kredensial autentikator.');
  }
}

function webauthnReadCbor_(bytes) {
  const state = { bytes: bytes, offset: 0 };
  const value = webauthnReadCborValue_(state);
  if (state.offset !== bytes.length) throw new Error('Data CBOR memiliki byte tambahan.');
  return value;
}

function webauthnReadCborValue_(state) {
  if (state.offset >= state.bytes.length) throw new Error('Data CBOR terpotong.');
  const initial = state.bytes[state.offset++] & 255;
  const major = initial >> 5;
  const additional = initial & 31;
  const length = webauthnCborLength_(state, additional);
  if (major === 0) return length;
  if (major === 1) return -1 - length;
  if (major === 2 || major === 3) {
    const end = state.offset + length;
    if (end > state.bytes.length) throw new Error('String CBOR terpotong.');
    const value = state.bytes.slice(state.offset, end);
    state.offset = end;
    return major === 2 ? value : Utilities.newBlob(value).getDataAsString('UTF-8');
  }
  if (major === 4) {
    const array = [];
    for (let index = 0; index < length; index++) array.push(webauthnReadCborValue_(state));
    return array;
  }
  if (major === 5) {
    const map = new Map();
    for (let index = 0; index < length; index++) {
      const key = webauthnReadCborValue_(state);
      map.set(key, webauthnReadCborValue_(state));
    }
    return map;
  }
  if (major === 7 && (additional === 20 || additional === 21 || additional === 22)) {
    return additional === 20 ? false : additional === 21 ? true : null;
  }
  throw new Error('Jenis nilai CBOR tidak didukung.');
}

function webauthnCborLength_(state, additional) {
  if (additional < 24) return additional;
  const count = additional === 24 ? 1 : additional === 25 ? 2 :
    additional === 26 ? 4 : additional === 27 ? 8 : 0;
  if (!count || state.offset + count > state.bytes.length) {
    throw new Error('Panjang CBOR tidak valid atau tidak didukung.');
  }
  let value = 0;
  for (let index = 0; index < count; index++) {
    value = value * 256 + (state.bytes[state.offset++] & 255);
    if (value > 1000000) throw new Error('Ukuran data CBOR melebihi batas.');
  }
  return value;
}

function webauthnVerifyEcdsa_(message, derSignature, encodedX, encodedY) {
  const curve = {
    p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
    n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    a: BigInt('0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc'),
    b: BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b'),
    gx: BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
    gy: BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')
  };
  const zero = BigInt(0);
  const signature = webauthnParseDerSignature_(derSignature);
  if (signature.r <= zero || signature.r >= curve.n ||
      signature.s <= zero || signature.s >= curve.n) return false;
  const xBytes = webauthnDecodeBase64Url_(encodedX);
  const yBytes = webauthnDecodeBase64Url_(encodedY);
  if (xBytes.length !== 32 || yBytes.length !== 32) return false;
  const publicKey = {
    x: webauthnBytesToBigInt_(xBytes),
    y: webauthnBytesToBigInt_(yBytes)
  };
  if (publicKey.x >= curve.p || publicKey.y >= curve.p ||
      webauthnMod_(publicKey.y * publicKey.y -
        (publicKey.x * publicKey.x * publicKey.x + curve.a * publicKey.x + curve.b),
      curve.p) !== zero) return false;

  const z = webauthnBytesToBigInt_(webauthnSha256_(message));
  const inverseS = webauthnModInverse_(signature.s, curve.n);
  const u1 = webauthnMod_(z * inverseS, curve.n);
  const u2 = webauthnMod_(signature.r * inverseS, curve.n);
  const point1 = webauthnScalarMultiply_(u1, { x: curve.gx, y: curve.gy }, curve);
  const point2 = webauthnScalarMultiply_(u2, publicKey, curve);
  const result = webauthnPointAdd_(point1, point2, curve);
  return result !== null && webauthnMod_(result.x, curve.n) === signature.r;
}

function webauthnParseDerSignature_(bytes) {
  if (bytes.length < 8 || (bytes[0] & 255) !== 0x30 ||
      (bytes[1] & 255) !== bytes.length - 2) throw new Error('Format tanda tangan ECDSA tidak valid.');
  let offset = 2;
  if ((bytes[offset++] & 255) !== 0x02) throw new Error('Komponen tanda tangan ECDSA tidak valid.');
  const rLength = bytes[offset++] & 255;
  const rBytes = bytes.slice(offset, offset + rLength);
  offset += rLength;
  if ((bytes[offset++] & 255) !== 0x02) throw new Error('Komponen tanda tangan ECDSA tidak valid.');
  const sLength = bytes[offset++] & 255;
  const sBytes = bytes.slice(offset, offset + sLength);
  offset += sLength;
  if (offset !== bytes.length || !rBytes.length || !sBytes.length ||
      (rBytes[0] & 0x80) || (sBytes[0] & 0x80) ||
      (rBytes.length > 1 && rBytes[0] === 0 && !(rBytes[1] & 0x80)) ||
      (sBytes.length > 1 && sBytes[0] === 0 && !(sBytes[1] & 0x80))) {
    throw new Error('Nilai tanda tangan ECDSA tidak valid.');
  }
  return { r: webauthnBytesToBigInt_(rBytes), s: webauthnBytesToBigInt_(sBytes) };
}

function webauthnScalarMultiply_(scalar, point, curve) {
  let result = null;
  let addend = point;
  let value = scalar;
  const zero = BigInt(0);
  const one = BigInt(1);
  while (value > zero) {
    if (value & one) result = webauthnPointAdd_(result, addend, curve);
    addend = webauthnPointAdd_(addend, addend, curve);
    value >>= one;
  }
  return result;
}

function webauthnPointAdd_(left, right, curve) {
  if (left === null) return right;
  if (right === null) return left;
  const zero = BigInt(0);
  const two = BigInt(2);
  const three = BigInt(3);
  if (left.x === right.x && webauthnMod_(left.y + right.y, curve.p) === zero) return null;
  const slope = left.x === right.x && left.y === right.y
    ? webauthnMod_((three * left.x * left.x + curve.a) *
      webauthnModInverse_(two * left.y, curve.p), curve.p)
    : webauthnMod_((right.y - left.y) *
      webauthnModInverse_(right.x - left.x, curve.p), curve.p);
  const x = webauthnMod_(slope * slope - left.x - right.x, curve.p);
  const y = webauthnMod_(slope * (left.x - x) - left.y, curve.p);
  return { x: x, y: y };
}

function webauthnModInverse_(value, modulus) {
  const zero = BigInt(0);
  const one = BigInt(1);
  let low = webauthnMod_(value, modulus);
  if (low === zero) throw new Error('Tidak dapat menghitung invers modular.');
  let high = modulus;
  let lowCoefficient = one;
  let highCoefficient = zero;
  while (low > one) {
    const ratio = high / low;
    const next = high - ratio * low;
    high = low;
    low = next;
    const nextCoefficient = highCoefficient - ratio * lowCoefficient;
    highCoefficient = lowCoefficient;
    lowCoefficient = nextCoefficient;
  }
  return webauthnMod_(lowCoefficient, modulus);
}

function webauthnMod_(value, modulus) {
  const zero = BigInt(0);
  const result = value % modulus;
  return result < zero ? result + modulus : result;
}

function webauthnBytesToBigInt_(bytes) {
  let value = BigInt(0);
  const eight = BigInt(8);
  bytes.forEach(function (byte) { value = (value << eight) | BigInt(byte & 255); });
  return value;
}

function webauthnSha256_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, webauthnSignedBytes_(bytes))
    .map(function (byte) { return (byte + 256) % 256; });
}

function webauthnUtf8Bytes_(text) {
  return Utilities.newBlob(String(text)).getBytes().map(function (byte) { return (byte + 256) % 256; });
}

function webauthnSignedBytes_(bytes) {
  return bytes.map(function (byte) {
    const unsigned = (byte + 256) % 256;
    return unsigned > 127 ? unsigned - 256 : unsigned;
  });
}

function webauthnDecodeBase64Url_(value) {
  const normalized = webauthnNormalizeBase64Url_(value);
  if (!normalized || normalized.length > 32768 || !/^[A-Za-z0-9_-]+$/.test(normalized)) {
    throw new Error('Data Base64URL WebAuthn tidak valid.');
  }
  return Utilities.base64DecodeWebSafe(normalized);
}

function webauthnEncodeBase64Url_(bytes) {
  return Utilities.base64EncodeWebSafe(webauthnSignedBytes_(bytes)).replace(/=+$/, '');
}

function webauthnNormalizeBase64Url_(value) {
  return String(value || '').replace(/=+$/, '');
}

function webauthnBytesEqual_(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) {
    difference |= (left[index] & 255) ^ (right[index] & 255);
  }
  return difference === 0;
}
