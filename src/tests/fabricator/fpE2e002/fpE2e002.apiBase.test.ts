import { afterEach, describe, expect, it, vi } from 'vitest';

describe('FP-E2E-002 canonical API base', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('INT-T05 uses empty same-origin base in development when unset', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_API_URL', '');
    vi.stubEnv('VITE_API_BASE_URL', '');
    const { getApiBase, CANONICAL_LOCAL_BACKEND_ORIGIN } = await import('@/lib/apiBase');
    expect(getApiBase()).toBe('');
    expect(CANONICAL_LOCAL_BACKEND_ORIGIN).toBe('http://localhost:8000');
  });

  it('INT-T05 prefers VITE_API_URL and accepts matching legacy base', async () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_API_URL', 'https://api.example.test/');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.test');
    const { getApiBase } = await import('@/lib/apiBase');
    expect(getApiBase()).toBe('https://api.example.test');
  });

  it('INT-T05 rejects contradictory VITE_API_URL vs VITE_API_BASE_URL', async () => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_API_URL', 'http://localhost:8000');
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8003');
    const { getApiBase } = await import('@/lib/apiBase');
    expect(() => getApiBase()).toThrow(/Contradictory configuration/);
  });
});
