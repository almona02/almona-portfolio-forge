// Pure anonymous-auth qualification + identity mapping (offline-testable).
// The managed runner imports these functions and applies the returned verdict to
// the `rpc.anon-auth denied (42501)` assertion; the packet then cross-checks the
// persisted `/auth/v1/settings` evidence for CONDITIONAL_GO.
//
// extractAnonIdentities(result) — every identity the anonymous sign-in returned,
//   independent of session-token availability or authentication success.
//   Considers both `data.user.id` and `data.session.user.id`, deduplicated.
// mapAnonymousSignIn(result)     — the runner's mapping: token + userIds + ok.
//   Successful authentication requires a session token AND at least one identity;
//   partial authentication (token without identity, identity without token,
//   error with identity) never qualifies as success.
// classifyAnonymousAuth(settings, signIn) — verdict: 'unverified'|'fail'|'enabled'.
//   A returned identity that contradicts a provider-disabled response is FAIL
//   (never unverified/CONDITIONAL_GO).

export function extractAnonIdentities(result) {
  const ids = new Set();
  if (result?.data?.user?.id) ids.add(result.data.user.id);
  if (result?.data?.session?.user?.id) ids.add(result.data.session.user.id);
  return [...ids];
}

export function mapAnonymousSignIn(result) {
  const userIds = extractAnonIdentities(result);
  const token = result?.data?.session?.access_token ?? null;
  const error = result?.error ?? null;
  // Successful authentication requires a session token, EXACTLY ONE unambiguous
  // deduplicated identity, and no authentication error.
  const ok = !!token && userIds.length === 1 && !error;
  return { ok, token, userIds, error };
}

export function isExplicitlyDisabled(error) {
  const msg = String(error?.message ?? '').toLowerCase();
  const code = String(error?.code ?? error?.error_code ?? '').toLowerCase();
  return (msg.includes('anonymous') && (msg.includes('disabled') || msg.includes('not enabled'))) ||
    (code.includes('anonymous') && code.includes('disabled'));
}

export function classifyAnonymousAuth(settings, signIn) {
  const userIds = signIn?.userIds ?? [];
  if (!settings.ok) {
    return { verdict: 'fail', detail: 'settings fetch failed: ' + String(settings.error ?? 'unknown'), userIds };
  }
  if (typeof settings.anonymousUsers !== 'boolean') {
    return { verdict: 'fail', detail: 'malformed settings (anonymous_users not boolean)', userIds };
  }
  if (settings.anonymousUsers === false) {
    // Provider disabled: any returned identity OR session token is contradictory
    // evidence -> FAIL (never unverified/CONDITIONAL_GO), regardless of error.
    if (userIds.length > 0) {
      return { verdict: 'fail', detail: 'identity returned despite disabled provider', userIds };
    }
    if (signIn.token) {
      return { verdict: 'fail', detail: 'session token returned despite disabled provider', userIds };
    }
    if (isExplicitlyDisabled(signIn.error)) {
      return { verdict: 'unverified', detail: 'anonymous sign-ins are disabled (explicit)', userIds };
    }
    return { verdict: 'fail', detail: 'sign-in failed without explicit disabled indication: ' + String(signIn.error?.message ?? 'unknown'), userIds };
  }
  // Provider enabled: successful sign-in requires an unambiguous identity.
  if (signIn.ok) {
    return { verdict: 'enabled', detail: '', userIds };
  }
  return { verdict: 'fail', detail: 'anonymous sign-in was not a valid unambiguous authentication (token+exactly-one-identity+no-error)', userIds };
}
