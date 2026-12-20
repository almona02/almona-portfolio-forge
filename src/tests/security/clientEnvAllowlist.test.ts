import { describe, expect, it } from 'vitest';
import { sanitizeClientEnv } from '../../../vite.clientEnv';

describe('browser environment allowlist (AS-001R-FIX G-7)', () => {
  it('removes innocuous-named VITE_ values that the heuristic would pass', () => {
    const env = {
      VITE_INNOCUOUS_LOOKING_KEY: 'SENTINEL_INNOCUOUS_VALUE_xyz789',
      VITE_ENABLE_ANALYTICS: 'true',
      VITE_SUPABASE_URL: 'https://example.supabase.co',
    };
    expect(sanitizeClientEnv(env)).toEqual(['VITE_INNOCUOUS_LOOKING_KEY']);
    expect(env).not.toHaveProperty('VITE_INNOCUOUS_LOOKING_KEY');
    expect(env).toHaveProperty('VITE_ENABLE_ANALYTICS', 'true');
    expect(env).toHaveProperty('VITE_SUPABASE_URL');
  });

  it('keeps public feature flags and publishable keys', () => {
    const env = {
      VITE_ENABLE_DUAL_OUTPUT: 'true',
      VITE_GOLD_TIER_ENABLED: 'false',
      VITE_STRIPE_PUBLISHABLE_KEY: 'pk_test_x',
      VITE_FACEBOOK_APP_ID: 'app-id',
      VITE_RELEASE_ID: 'abc123',
    };
    expect(sanitizeClientEnv(env)).toEqual([]);
    expect(Object.keys(env).sort()).toEqual([
      'VITE_ENABLE_DUAL_OUTPUT',
      'VITE_FACEBOOK_APP_ID',
      'VITE_GOLD_TIER_ENABLED',
      'VITE_RELEASE_ID',
      'VITE_STRIPE_PUBLISHABLE_KEY',
    ]);
  });

  it('excludes every known secret-named variable and still drops service-role JWTs', () => {
    const payload = btoa(JSON.stringify({ role: 'service_role' }));
    const env = {
      VITE_API_TOKEN: 'token',
      VITE_GEMINI_KEY: 'gemini',
      VITE_SMS_API_KEY: 'sms',
      VITE_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x',
      VITE_OTHER_KEY: 'x',
      VITE_AR_API_KEY: 'ar',
      VITE_SUPABASE_ANON_KEY: `header.${payload}.signature`,
    };
    expect(sanitizeClientEnv(env).sort()).toEqual([
      'VITE_API_TOKEN',
      'VITE_AR_API_KEY',
      'VITE_GEMINI_KEY',
      'VITE_OTHER_KEY',
      'VITE_SMS_API_KEY',
      'VITE_SUPABASE_ANON_KEY',
      'VITE_SUPABASE_SERVICE_ROLE_KEY',
    ]);
    expect(Object.keys(env)).toHaveLength(0);
  });
});
