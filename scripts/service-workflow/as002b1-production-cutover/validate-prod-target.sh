#!/usr/bin/env bash
# Fail-closed Supabase PRODUCTION DB target validator for AS-002B1 cutover.
# Reads PROD_DB_URL, PROD_PROJECT_REF, STAGING_PROJECT_REF from the environment.
#
# Accepts ONLY the production target (db.<prod>.supabase.co direct, or
# *.pooler.supabase.com with postgres.<prod> username). Rejects the staging
# reference, suffix-spoofed hostnames, multiple hosts (including after an
# explicit port), connection-target overrides (host/hostaddr/options/port/
# dbname/user/password — including URL-encoded variants), any non-allowlisted
# query parameter, and malformed URLs.
set -euo pipefail

DB_URL="${PROD_DB_URL:-}"
TARGET="${PROD_PROJECT_REF:-}"
REJECT="${STAGING_PROJECT_REF:-}"

fail() { echo "::error::prod-target: $1"; exit 1; }

[ -n "$DB_URL" ] || fail "PROD_DB_URL is empty"
[ -n "$TARGET" ] || fail "PROD_PROJECT_REF is empty"
[ -n "$REJECT" ] || fail "STAGING_PROJECT_REF is empty"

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

# 4) Authority = host[:port]; reject multiple hosts.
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

# 6) Project identity: production direct host, or production pooler username.
resolved=""
case "$host" in
  "db.$TARGET.supabase.co")
    resolved="$TARGET" ;;
  *.pooler.supabase.com)
    case "$username" in
      "postgres.$TARGET") resolved="$TARGET" ;;
      "postgres.$REJECT") fail "staging pooler reference present" ;;
      *) fail "pooler username does not carry the production project reference (got '$username')" ;;
    esac ;;
  *.supabase.co)
    fail "unexpected .supabase.co host (not the production target): $host" ;;
  *)
    fail "unrecognized DB host: $host" ;;
esac

# Negative check: any staging reference in host or username.
case "$host$username" in
  *"$REJECT"*) fail "staging project reference present" ;;
esac

echo "target confirmed: $resolved (host=$host user=$username)"
