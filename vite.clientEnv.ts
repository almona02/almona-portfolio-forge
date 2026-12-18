import { Buffer } from 'node:buffer';

/**
 * Explicit allowlist of VITE_ variables permitted in the browser bundle.
 *
 * Deny-by-default: any VITE_ name NOT listed here is removed, so protection
 * does not depend on a secret's name pattern or value shape. Every listed
 * name is public configuration, a publishable key, or a boolean feature
 * flag — never a server credential.
 */
const ALLOWED_VITE_NAMES = new Set([
  // Core API / app config
  'VITE_API_URL',
  'VITE_API_BASE',
  'VITE_API_BASE_URL',
  'VITE_APP_URL',
  'VITE_APP_VERSION',
  'VITE_WS_URL',
  'VITE_IOT_WEBSOCKET_URL',
  'VITE_SENTRY_DSN',
  'VITE_RELEASE_ID',
  'VITE_VERCEL',
  'VITE_CONTACT_EMAIL',
  // Public service endpoints
  'VITE_AI_API_ENDPOINT',
  'VITE_ANALYTICS_ENDPOINT',
  'VITE_ERROR_REPORTING_ENDPOINT',
  'VITE_PERFORMANCE_ENDPOINT',
  'VITE_YDT_API_URL',
  'VITE_TFJS_MODEL_URL',
  'VITE_SMS_API_URL',
  // Supabase public identifiers
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_SUPABASE_PUBLISHABLE_KEY',
  // Publishable browser keys (safe by design)
  'VITE_STRIPE_PUBLISHABLE_KEY',
  'VITE_MAPS_API_KEY',
  'VITE_GOOGLE_MAPS_API_KEY',
  'VITE_MAPBOX_ACCESS_TOKEN',
  'VITE_FACEBOOK_APP_ID',
  // Public social links
  'VITE_FACEBOOK_URL',
  'VITE_LINKEDIN_URL',
  'VITE_INSTAGRAM_URL',
  // Feature flags (public booleans)
  'VITE_ENABLE_ANALYTICS',
  'VITE_ENABLE_DUAL_OUTPUT',
  'VITE_ENABLE_OPENING_MECHANISMS',
  'VITE_ENABLE_PATTERN_SUGGESTIONS',
  'VITE_ENABLE_WEB_WORKERS',
  'VITE_GOLD_TIER_ENABLED',
  'VITE_FABRICATOR_READ_V2',
  'VITE_DISABLE_AUDIT_LOGGING',
  'VITE_TRACK_ERROR_BOUNDARY_PERFORMANCE',
  'VITE_CONFIG_ANALYSIS',
  'VITE_DUAL_OUTPUT_BETA_ENABLED',
  'VITE_PATTERN_SUGGESTIONS_ENABLED',
  'VITE_PERFORMANCE_WEB_WORKERS',
  'VITE_PERFORMANCE_CACHING',
  'VITE_PERFORMANCE_DEBOUNCING',
  'VITE_WORKSHOP_BETA_ACCESS',
  'VITE_ENABLE_PROPORTIONAL_GRID',
  'VITE_GOOGLE_ANALYTICS_ID',
]);

function isServiceRoleJwt(value: string): boolean {
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { role?: unknown };
    return claims.role === 'service_role';
  } catch {
    return false;
  }
}

/** Remove non-allowlisted and secret-shaped values from Vite's resolved browser environment. Never log values. */
export function sanitizeClientEnv(env: Record<string, unknown>): string[] {
  const removed: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (!name.startsWith('VITE_')) continue;
    if (!ALLOWED_VITE_NAMES.has(name)) {
      delete env[name];
      removed.push(name);
      continue;
    }
    if (typeof value === 'string' && (value.startsWith('sb_secret_') || isServiceRoleJwt(value))) {
      delete env[name];
      removed.push(name);
    }
  }
  return removed;
}
