#!/usr/bin/env bash
# Fail-closed Supabase DB target validator. Reads STAGING_DB_URL,
# STAGING_PROJECT_REF, PROD_PROJECT_REF from the environment.
#
# Structured URI parsing (not string splitting). Accepts only:
#   - PostgreSQL scheme (postgresql:// or postgres://)
#   - Exact direct hostname: db.<ref>.supabase.co
#   - Legitimate pooler hostname: *.pooler.supabase.com with the exact project
#     reference in the username (postgres.<ref>)
# Rejects: production references, suffix-spoofed hostnames, multiple hosts
# (including after an explicit port), connection-target overrides (host,
# hostaddr, options, port, dbname, user, password — including URL-encoded
# variants), any non-allowlisted query parameter, and malformed URLs.
set -euo pipefail

DB_URL="${STAGING_DB_URL:-}"
REF="${STAGING_PROJECT_REF:-}"
PROD="${PROD_PROJECT_REF:-}"

fail() { echo "::error::db-target: $1"; exit 1; }

[ -n "$DB_URL" ] || fail "STAGING_DB_URL is empty"
[ -n "$REF" ] || fail "STAGING_PROJECT_REF is empty"
[ -n "$PROD" ] || fail "PROD_PROJECT_REF is empty"

# Test-only loopback mode: SKIP_DB_TARGET_VALIDATION=1 restricts the target to an
# exact disposable loopback connection — no query parameters, no encoded values,
# no multiple hosts, no ambiguous authority — and rejects staging/production
# URLs before any connection attempt.
if [ "${SKIP_DB_TARGET_VALIDATION:-0}" = "1" ]; then
  case "$DB_URL" in
    *\?*|*%*) fail "loopback mode rejects query parameters/encoded values" ;;
  esac
  lscheme="${DB_URL%%://*}"
  case "$lscheme" in postgresql|postgres) : ;; *) fail "unsupported scheme: $lscheme" ;; esac
  lrest="${DB_URL#*://}"
  case "$lrest" in
    *@*) luserinfo="${lrest%%@*}"; lhostport="${lrest#*@}" ;;
    *) fail "malformed URL (missing @)" ;;
  esac
  [ -n "$luserinfo" ] || fail "malformed URL (empty userinfo)"
  [ -n "$lhostport" ] || fail "malformed URL (empty host)"
  lauthority="${lhostport%%/*}"
  case "$lauthority" in *,*) fail "multiple hosts not allowed" ;; esac
  lhost="${lauthority%%:*}"
  case "$lhost" in
    127.0.0.1|localhost) : ;;
    *.supabase.co|*.supabase.com|*.pooler.supabase.com) fail "loopback mode rejects staging/production host: $lhost" ;;
    *) fail "loopback mode requires 127.0.0.1 (got $lhost)" ;;
  esac
  echo "target confirmed: loopback (host=$lhost)"
  exit 0
fi

# 1) Scheme must be PostgreSQL.
scheme="${DB_URL%%://*}"
case "$scheme" in
  postgresql|postgres) : ;;
  *) fail "unsupported scheme: $scheme" ;;
esac
rest="${DB_URL#*://}"
[ "$rest" != "$DB_URL" ] || fail "malformed URL (missing ://)"

# 2) Split query string.
query=""
case "$rest" in
  *\?*) query="${rest#*\?}"; rest="${rest%%\?*}" ;;
esac

# 3) Split userinfo@hostport.
case "$rest" in
  *@*) userinfo="${rest%%@*}"; hostport="${rest#*@}" ;;
  *) fail "malformed URL (missing @)" ;;
esac
[ -n "$userinfo" ] || fail "malformed URL (empty userinfo)"
[ -n "$hostport" ] || fail "malformed URL (empty host)"

username="${userinfo%%:*}"

# 4) Authority = host[:port]; reject multiple hosts (comma anywhere in authority,
#    including after an explicit port).
authority="${hostport%%/*}"
case "$authority" in
  *,*) fail "multiple hosts not allowed" ;;
esac
host="${authority%%:*}"
port="${authority#*:}"
[ "$port" = "$authority" ] && port=""
[ -n "$host" ] || fail "malformed URL (empty host)"
if [ -n "$port" ]; then
  case "$port" in ''|*[!0-9]*) fail "invalid port: $port" ;; esac
fi

# 5) Strict query-parameter allowlist over DECODED parameter names.
if [ -n "$query" ]; then
  IFS='&' read -ra SEGS <<< "$query"
  for seg in "${SEGS[@]}"; do
    [ -n "$seg" ] || continue
    dec="$(printf '%b' "${seg//%/\\x}")"
    key="${dec%%=*}"
    case "$key" in
      sslmode|application_name|connect_timeout) : ;;
      *) fail "rejected connection query parameter: $key" ;;
    esac
  done
fi

# 6) Project identity: exact direct host, or pooler host with ref in username.
resolved=""
case "$host" in
  "db.$REF.supabase.co")
    resolved="$REF" ;;
  *.pooler.supabase.com)
    case "$username" in
      "postgres.$REF") resolved="$REF" ;;
      "postgres.$PROD") fail "production pooler reference present" ;;
      *) fail "pooler username does not carry the staging project reference (got '$username')" ;;
    esac ;;
  *.supabase.co)
    fail "unexpected .supabase.co host (wrong project/subdomain): $host" ;;
  *)
    fail "unrecognized DB host: $host" ;;
esac

# Negative check: any production reference in host or username.
case "$host$username" in
  *"$PROD"*) fail "production project reference present" ;;
esac

echo "target confirmed: $resolved (host=$host user=$username)"
