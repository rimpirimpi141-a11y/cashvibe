import crypto from 'node:crypto';

export const SUPER_OWNER_TELEGRAM_ID = '8670903515';
export const SUPER_OWNER_LOGIN_ID = 'cashbibe@334356';

export const OFFICIAL_TELEGRAM_LINKS = {
  botUsername: '@CashVibeofficialbot',
  botLink: 'https://t.me/CashVibeofficialbot',
  channelUsername: '@cashvibeUpdates',
  channelLink: 'https://t.me/cashvibeUpdates',
  supportUsername: '@Cashvibehelp',
  supportLink: 'https://t.me/Cashvibehelp',
  privateProofChannelInviteLink: 'https://t.me/+X8UMeAAey_xjOTll'
};

export function hashPassword(password, saltHex = null) {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derivedKey = crypto.pbkdf2Sync(String(password), salt, 100000, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$100000$${salt}$${derivedKey}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || storedHash === 'SETUP_REQUIRED' || storedHash.startsWith('SETUP_REQUIRED')) {
    return false;
  }
  if (storedHash.startsWith('pbkdf2_sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = parseInt(parts[1], 10);
    const salt = parts[2];
    const expectedHex = parts[3];
    const derivedHex = crypto.pbkdf2Sync(String(password), salt, iterations, 32, 'sha256').toString('hex');
    try {
      return crypto.timingSafeEqual(Buffer.from(derivedHex, 'hex'), Buffer.from(expectedHex, 'hex'));
    } catch {
      return false;
    }
  }
  return false;
}

export function isSetupRequiredHash(storedHash) {
  return (
    !storedHash ||
    storedHash === 'SETUP_REQUIRED' ||
    storedHash.startsWith('SETUP_REQUIRED') ||
    storedHash.startsWith('PENDING_TOTP_CONFIRM:') ||
    storedHash.startsWith('$2b$12$CashVibe')
  );
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateRandomBase32Secret(byteLength = 20) {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32ToBuffer(base32) {
  const cleaned = String(base32 || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function buildTotpOtpAuthUri({ secret, accountName, loginId, issuer = 'CashVibe' }) {
  const encodedIssuer = encodeURIComponent(issuer);
  const encodedAccount = encodeURIComponent(accountName || loginId || SUPER_OWNER_LOGIN_ID);
  return `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${secret}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;
}

export const buildOtpAuthUri = buildTotpOtpAuthUri;

export function generateTotpCode(secretBase32, timestampMs = Date.now()) {
  const key = base32ToBuffer(secretBase32);
  if (key.length === 0) return '000000';
  const counter = Math.floor(timestampMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 1000000;
  return String(otp).padStart(6, '0');
}

export function verifyTotpWindow(secretBase32, code, timestampMs = Date.now()) {
  if (!secretBase32 || secretBase32 === 'SETUP_REQUIRED' || !code || !/^\d{6}$/.test(String(code))) {
    return false;
  }
  const cleanCode = String(code);
  for (const stepOffset of [-1, 0, 1]) {
    const candidate = generateTotpCode(secretBase32, timestampMs + stepOffset * 30000);
    if (candidate === cleanCode) return true;
  }
  return false;
}

export const verifyTotpCode = verifyTotpWindow;

export function getDb(env) {
  const d1 = env?.D1_DB || env?.DB || globalThis.__CASHVIBE_D1_DB__;
  if (!d1) {
    throw new Error('Cloudflare D1 binding (D1_DB) is not available in Worker environment.');
  }
  return d1;
}
