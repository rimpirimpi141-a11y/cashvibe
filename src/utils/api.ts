/**
 * CashVibe — Production API Base URL Resolver & Telegram WebApp Auth Header Injector
 * Supports both unified deployment (same-origin `/api/v1/...`)
 * and separated deployment where the frontend communicates with the
 * Cloudflare Workers API via `VITE_API_BASE_URL`.
 */

const rawBaseUrl = (import.meta as any).env?.VITE_API_BASE_URL || '';
export const API_BASE_URL = String(rawBaseUrl).trim().replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/')) {
    return `${API_BASE_URL}/${path}`;
  }
  return `${API_BASE_URL}${path}`;
}

/**
 * Extracts Telegram WebApp initData reliably from `window.Telegram.WebApp.initData`
 * with fallback extraction from `tgWebAppData` in URL hash/search parameters.
 */
export function getTelegramInitData(): string {
  if (typeof window === 'undefined') return '';
  try {
    const webApp = (window as any)?.Telegram?.WebApp;
    if (webApp?.initData && typeof webApp.initData === 'string' && webApp.initData.trim().length > 0) {
      return webApp.initData.trim();
    }
    const hashRaw = window.location.hash ? window.location.hash.replace(/^#/, '') : '';
    if (hashRaw) {
      const hashParams = new URLSearchParams(hashRaw);
      const tgWebAppData = hashParams.get('tgWebAppData');
      if (tgWebAppData && tgWebAppData.trim().length > 0) {
        return tgWebAppData.trim();
      }
    }
    const searchParams = new URLSearchParams(window.location.search || '');
    const searchTgData = searchParams.get('tgWebAppData');
    if (searchTgData && searchTgData.trim().length > 0) {
      return searchTgData.trim();
    }
  } catch {
    // Ignore URL parsing errors
  }
  return '';
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const telegramInitData = getTelegramInitData();
  const mergedHeaders = new Headers(init?.headers || {});

  if (telegramInitData && !mergedHeaders.has('x-telegram-init-data')) {
    mergedHeaders.set('x-telegram-init-data', telegramInitData);
  }

  // Strip empty or demo placeholder dev-user headers when real Telegram initData is present
  if (telegramInitData && mergedHeaders.has('x-cashvibe-dev-user-id')) {
    mergedHeaders.delete('x-cashvibe-dev-user-id');
  } else if (mergedHeaders.get('x-cashvibe-dev-user-id') === '') {
    mergedHeaders.delete('x-cashvibe-dev-user-id');
  }

  return fetch(resolveApiUrl(input), {
    ...init,
    headers: mergedHeaders,
  });
}
