/**
 * CashVibe — Production API Base URL Resolver, Telegram WebApp Auth Header & Session Manager
 * Supports both unified deployment (same-origin `/api/v1/...`)
 * and separated deployment where the frontend communicates with the
 * Cloudflare Workers API via `VITE_API_BASE_URL`.
 */

const rawBaseUrl = (import.meta as any).env?.VITE_API_BASE_URL || '';
export const API_BASE_URL = String(rawBaseUrl).trim().replace(/\/+$/, '');

const INIT_DATA_STORAGE_KEY = 'cashvibe_tg_init_data';
const SESSION_TOKEN_STORAGE_KEY = 'cashvibe_miniapp_session_token';
const DEVICE_TOKEN_STORAGE_KEY = 'cashvibe_device_token_v1';

export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/')) {
    return `${API_BASE_URL}/${path}`;
  }
  return `${API_BASE_URL}${path}`;
}

/**
 * Extracts Telegram WebApp initData reliably from `window.Telegram.WebApp.initData`
 * with fallback extraction from `tgWebAppData` in URL hash/search parameters,
 * and caches it in sessionStorage so subsequent task/reward requests never lose auth.
 */
export function getTelegramInitData(): string {
  if (typeof window === 'undefined') return '';
  try {
    const webApp = (window as any)?.Telegram?.WebApp;
    if (webApp?.initData && typeof webApp.initData === 'string' && webApp.initData.trim().length > 0) {
      const clean = webApp.initData.trim();
      try {
        window.sessionStorage.setItem(INIT_DATA_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
      return clean;
    }

    const hashRaw = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
    if (hashRaw) {
      const hashParams = new URLSearchParams(hashRaw);
      const tgWebAppData = hashParams.get('tgWebAppData');
      if (tgWebAppData && tgWebAppData.trim().length > 0) {
        const clean = tgWebAppData.trim();
        try {
          window.sessionStorage.setItem(INIT_DATA_STORAGE_KEY, clean);
        } catch {
          // Ignore storage errors
        }
        return clean;
      }
    }

    const searchParams = new URLSearchParams(window.location.search || '');
    const searchTgData = searchParams.get('tgWebAppData');
    if (searchTgData && searchTgData.trim().length > 0) {
      const clean = searchTgData.trim();
      try {
        window.sessionStorage.setItem(INIT_DATA_STORAGE_KEY, clean);
      } catch {
        // Ignore storage errors
      }
      return clean;
    }

    const cached = window.sessionStorage.getItem(INIT_DATA_STORAGE_KEY);
    if (cached && cached.trim().length > 0) {
      return cached.trim();
    }
  } catch {
    // Ignore URL parsing errors
  }
  return '';
}

export function getMiniAppSessionToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }

    const webAppStartParam = (window as any)?.Telegram?.WebApp?.initDataUnsafe?.start_param;
    if (typeof webAppStartParam === 'string' && webAppStartParam.startsWith('cv_')) {
      window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, webAppStartParam.trim());
      return webAppStartParam.trim();
    }

    const searchParams = new URLSearchParams(window.location.search || '');
    const paramToken =
      searchParams.get('cv_token') ||
      searchParams.get('tgWebAppStartParam') ||
      searchParams.get('startapp') ||
      '';
    if (paramToken && (paramToken.startsWith('cv_') || paramToken.includes('.'))) {
      window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, paramToken.trim());
      return paramToken.trim();
    }
  } catch {
    // Ignore storage errors
  }
  return '';
}

export function setMiniAppSessionToken(token: string): void {
  if (typeof window === 'undefined' || !token) return;
  try {
    window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Generates and persists a deterministic device profile payload for the current physical device
 * so the strict 1-Account-Per-Device policy binds accurately to this hardware/browser profile.
 */
export function getClientDeviceFingerprintPayload(): {
  deviceToken: string;
  hardwareSignature: string;
  platformOs: string;
  screenGeometry: string;
  webglRenderer: string;
  timezone: string;
} {
  if (typeof window === 'undefined') {
    return {
      deviceToken: 'srv_device_token',
      hardwareSignature: 'srv_hw_sig',
      platformOs: 'Unknown',
      screenGeometry: '0x0',
      webglRenderer: 'Unknown',
      timezone: 'Asia/Kolkata'
    };
  }

  const webAppPlatform = (window as any)?.Telegram?.WebApp?.platform || '';
  const ua = navigator.userAgent || '';
  const platformOs = webAppPlatform
    ? `${webAppPlatform} (${navigator.platform || 'Web'})`
    : navigator.platform || 'Mobile Web';
  const screenGeometry = `${window.screen?.width || 390}x${window.screen?.height || 844}@${window.devicePixelRatio || 2}x`;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  const cores = (navigator as any).hardwareConcurrency || 4;
  const mem = (navigator as any).deviceMemory || 4;

  // Compute a deterministic hash from stable hardware traits + persistent localStorage device token
  let deviceToken = '';
  try {
    deviceToken = window.localStorage.getItem(DEVICE_TOKEN_STORAGE_KEY) || '';
    if (!deviceToken) {
      const randomPart = Array.from(crypto.getRandomValues(new Uint8Array(12)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      deviceToken = `dtok_${randomPart}`;
      window.localStorage.setItem(DEVICE_TOKEN_STORAGE_KEY, deviceToken);
    }
  } catch {
    deviceToken = `dtok_fallback_${screenGeometry}_${cores}`;
  }

  const rawTraits = `${deviceToken}|${ua}|${screenGeometry}|${timezone}|c${cores}|m${mem}`;
  let h1 = 0xdeadbeef ^ rawTraits.length;
  let h2 = 0x41c6ce57 ^ rawTraits.length;
  for (let i = 0; i < rawTraits.length; i++) {
    const ch = rawTraits.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hardwareSignature = `hwsig_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}_${deviceToken.slice(-10)}`;

  return {
    deviceToken,
    hardwareSignature,
    platformOs,
    screenGeometry,
    webglRenderer: `Cores:${cores}/Mem:${mem}GB`,
    timezone
  };
}

export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const telegramInitData = getTelegramInitData();
  const sessionToken = getMiniAppSessionToken();
  const mergedHeaders = new Headers(init?.headers || {});

  if (telegramInitData && !mergedHeaders.has('x-telegram-init-data')) {
    mergedHeaders.set('x-telegram-init-data', telegramInitData);
  }

  if (sessionToken && !mergedHeaders.has('x-cashvibe-session-token')) {
    mergedHeaders.set('x-cashvibe-session-token', sessionToken);
  }

  // Strip empty or demo placeholder dev-user headers when real Telegram initData or sessionToken is present
  if ((telegramInitData || sessionToken) && mergedHeaders.has('x-cashvibe-dev-user-id')) {
    mergedHeaders.delete('x-cashvibe-dev-user-id');
  } else if (mergedHeaders.get('x-cashvibe-dev-user-id') === '') {
    mergedHeaders.delete('x-cashvibe-dev-user-id');
  }

  const response = await fetch(resolveApiUrl(input), {
    ...init,
    headers: mergedHeaders,
  });

  const returnedSessionToken = response.headers.get('x-cashvibe-session-token');
  if (returnedSessionToken) {
    setMiniAppSessionToken(returnedSessionToken);
  }

  return response;
}
