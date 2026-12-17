/**
 * Canonical API base URL resolution (FP-E2E-002).
 *
 * Contract:
 * - Prefer `VITE_API_URL` (documented production / explicit override).
 * - Accept legacy `VITE_API_BASE_URL` only when it agrees with `VITE_API_URL`,
 *   or when `VITE_API_URL` is unset.
 * - Reject contradictory values explicitly (do not silently pick one).
 * - Development default: same-origin empty base → requests use `/api/...`
 *   and Vite proxies to `http://localhost:8000` without stripping `/api`.
 * - Never expose service-role or other server secrets to the browser.
 *
 * RULE: Do not hard-code `:8003` as a competing backend. Canonical local
 * backend port is **8000** (AGENTS.md / uvicorn).
 */

function normalizeBase(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/$/, '');
}

export function getApiBase(): string {
  const primary = normalizeBase(import.meta.env.VITE_API_URL);
  const legacy = normalizeBase(import.meta.env.VITE_API_BASE_URL);

  if (primary && legacy && primary !== legacy) {
    const message =
      '[apiBase] Contradictory configuration: VITE_API_URL and VITE_API_BASE_URL disagree. ' +
      `VITE_API_URL=${primary} VITE_API_BASE_URL=${legacy}`;
    console.error(message);
    throw new Error(message);
  }

  if (primary || legacy) {
    return primary || legacy;
  }

  if (import.meta.env.DEV) {
    // Same-origin relative base: browser hits Vite `/api` proxy → localhost:8000.
    return '';
  }

  if (typeof window !== 'undefined') {
    console.warn(
      '[apiBase] VITE_API_URL not set in production. API calls will fail. ' +
        'Set VITE_API_URL in Vercel environment variables.',
    );
  }
  return typeof window !== 'undefined' ? window.location.origin : '';
}

/**
 * Whether backend API is available (VITE_API_URL set in production).
 * In development the Vite proxy path is always considered available.
 */
export function isApiAvailable(): boolean {
  if (import.meta.env.DEV) return true;
  return Boolean(normalizeBase(import.meta.env.VITE_API_URL) || normalizeBase(import.meta.env.VITE_API_BASE_URL));
}

/** Canonical local backend origin for docs/probes (not for browser relative calls). */
export const CANONICAL_LOCAL_BACKEND_ORIGIN = 'http://localhost:8000';
