/**
 * CashVibe — Production API Base URL Resolver
 * Supports both unified Cloud Run deployment (same-origin `/api/v1/...`)
 * and separated deployment where the Google AI Studio / Cloud Run frontend
 * communicates with the Cloudflare Workers API via `VITE_API_BASE_URL`.
 */

const rawBaseUrl = (import.meta as any).env?.VITE_API_BASE_URL || '';
export const API_BASE_URL = String(rawBaseUrl).trim().replace(/\/+$/, '');

export function resolveApiUrl(path: string): string {
  if (!path.startsWith('/')) {
    return `${API_BASE_URL}/${path}`;
  }
  return `${API_BASE_URL}${path}`;
}

export function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(resolveApiUrl(input), init);
}
