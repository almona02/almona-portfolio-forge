#!/usr/bin/env python3
"""AS-002B2-R1 disposable acceptance rehearsal (PostgreSQL 17).

Self-managed disposable cluster (Windows + Linux). For each shape — staging
(text role), production (user_role enum), and extensions-schema (pgcrypto in
`extensions`) — applies the base stubs, the REAL 20261222000000 migration and
the pilot-center seed, then runs the full acceptance battery (original 01-25
plus the R1 findings F1-F7).

Does NOT touch staging/production remotes. No connected database writes.
"""
from __future__ import annotations

import concurrent.futures
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

os.environ.setdefault("PGCLIENTENCODING", "UTF8")

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "scripts/service-workflow/disposable_as002b2_base.sql"
SHAPE_PRODUCTION = ROOT / "scripts/service-workflow/disposable_as002b2_shape_production_enum.sql"
SHAPE_EXTENSIONS = ROOT / "scripts/service-workflow/disposable_as002b2_shape_extensions.sql"
MIGRATION = ROOT / "supabase/migrations/20261222000000_as002b2_service_customer_party.sql"
SEED = ROOT / "scripts/service-workflow/disposable_as002b2_seed.sql"
OUT_DIR = ROOT / ".artifacts/as002b2-r1"
OUT = OUT_DIR / "rehearsal_results.json"
DATADIR = OUT_DIR / "_cluster"
LOG = OUT_DIR / "_cluster.log"
DB = "as002b2r1"
PORT = "55467"

CENTER1 = "c0000000-0000-0000-0000-000000000001"
CENTER2 = "c0000000-0000-0000-0000-000000000002"
CENTER3 = "c0000000-0000-0000-0000-000000000003"
SALES1 = "5a1e0000-0000-0000-0000-000000000001"
SALES2 = "5a1e0000-0000-0000-0000-000000000002"
SUPPORT1 = "5a1e0000-0000-0000-0000-000000000003"
ADMIN1 = "5a1e0000-0000-0000-0000-000000000004"
TECH1 = "5a1e0000-0000-0000-0000-000000000005"
CUST1 = "5a1e0000-0000-0000-0000-000000000006"
NOMEM = "5a1e0000-0000-0000-0000-000000000007"
REVOKED = "5a1e0000-0000-0000-0000-000000000008"
SUPPORT2 = "5a1e0000-0000-0000-0000-000000000009"
ROLECHG = "5a1e0000-0000-0000-0000-000000000010"

SHAPES = [
    ("staging_shaped", []),
    ("production_shaped", [SHAPE_PRODUCTION]),
    ("extensions_schema", [SHAPE_EXTENSIONS]),
]

WIN_PGBIN = Path(r"C:\Program Files\PostgreSQL\17\bin")


def _bin(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    exe = WIN_PGBIN / f"{name}.exe"
    if exe.exists():
        return str(exe)
    return str(WIN_PGBIN / name)


def run(args, check=False):
    r = subprocess.run(args, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"cmd failed ({r.returncode}): {r.stderr[-1500:]}")
    return r


def psql(sql: str, user: str = "postgres", stop: bool = True):
    args = [_bin("psql"), "-h", "127.0.0.1", "-p", PORT, "-U", user, "-d", DB, "-X", "-qAt", "-v", "VERBOSITY=verbose"]
    if stop:
        args += ["-v", "ON_ERROR_STOP=1"]
    return run(args + ["-c", sql])


def psql_file(path: Path):
    return run([_bin("psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres", "-d", DB,
                "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", str(path)])


def as_auth(uid: str, sql: str, jwt: str = "{}"):
    return psql(f"SET app.as002b2_uid = '{uid}'; SET app.as002b2_jwt = '{jwt}'; {sql}", user="as002b2_auth")


def as_anon(sql: str):
    return psql(f"SET ROLE anon; {sql}")


def as_service_role(sql: str):
    return psql(f"SET ROLE service_role; {sql}")


def scalar(sql: str, user: str = "postgres") -> str:
    return (psql(sql, user=user).stdout or "").strip()


def sqlstate(r) -> str | None:
    m = re.search(r'ERROR:\s*([0-9A-Z]{5})', r.stderr or "")
    return m.group(1) if m else None


def _priv_query(sql: str) -> bool:
    """Run a has_*_privilege catalog query. A NULL result (missing object/role) or a
    catalog query error raises — it must never be read as "absent privilege"."""
    r = psql(sql)
    if r.returncode != 0:
        raise SystemExit(f"catalog privilege query failed: {r.stderr.strip()[:300]}")
    val = (r.stdout or "").strip()
    if val == "true":
        return True
    if val == "false":
        return False
    raise SystemExit(f"catalog privilege query returned NULL (object/role missing): {sql[:140]}")


def has_fn(role: str, sig: str, priv: str = "EXECUTE") -> bool:
    return _priv_query(f"SELECT has_function_privilege('{role}', '{sig}', '{priv}')::text")


def has_tbl(role: str, table: str, priv: str) -> bool:
    return _priv_query(f"SELECT has_table_privilege('{role}', 'public.{table}', '{priv}')::text")


def has_col(role: str, table: str, col: str, priv: str) -> bool:
    return _priv_query(f"SELECT has_column_privilege('{role}', 'public.{table}', '{col}', '{priv}')::text")


def acl_grantees(schema: str, routine: str) -> set[str]:
    """Exact (direct) EXECUTE grantees of a routine via information_schema."""
    r = psql(
        f"SELECT string_agg(DISTINCT grantee, ',' ORDER BY grantee) "
        f"FROM information_schema.role_routine_grants "
        f"WHERE routine_schema = '{schema}' AND routine_name = '{routine}' AND privilege_type = 'EXECUTE'"
    )
    if r.returncode != 0:
        raise SystemExit(f"ACL catalog query failed for {schema}.{routine}: {r.stderr.strip()[:300]}")
    return {g for g in (r.stdout or "").strip().split(",") if g}


def _ids_expr(confirm_ids) -> str:
    if confirm_ids is None:
        return "NULL"
    return "ARRAY[" + ",".join("'" + x + "'" for x in confirm_ids) + "]::uuid[]"


def register(center: str, ctype: str, name: str, phone: str | None, key: str,
             confirm_ids=None, reason: str | None = None,
             email: str | None = None, gov: str | None = None, consent: str = "unknown"):
    def q(v: str | None) -> str:
        return "NULL" if v is None else "'" + v.replace("'", "''") + "'"
    return (f"SELECT (public.register_service_customer_party("
            f"'{center}','{ctype}',{q(name)},{q(phone)},{q(email)},{q(gov)},'{consent}',"
            f"{q(key)},{_ids_expr(confirm_ids)},{q(reason)}))->>'id'")


def correct(party: str, rev: int, name: str | None = None, phone: str | None = None,
            confirm_ids=None, reason: str | None = None):
    def q(v: str | None) -> str:
        return "NULL" if v is None else "'" + v.replace("'", "''") + "'"
    return (f"SELECT (public.correct_service_customer_party("
            f"'{party}',{rev},NULL,{q(name)},{q(phone)},NULL,NULL,NULL,NULL,"
            f"{_ids_expr(confirm_ids)},{q(reason)}))->>'id'")


def hint_ids(r) -> list[str]:
    """Parse the duplicate HINT (comma-separated UUIDs) from psql stderr."""
    m = re.search(r'HINT:\s*(.+?)(?:\r?\n|$)', r.stderr or "")
    if not m:
        return []
    return sorted({x.strip() for x in m.group(1).split(",") if x.strip()})


def u_ar_phone(ascii_digits: str) -> str:
    """PostgreSQL U& literal for Arabic-Indic (U+0660..U+0669) digits."""
    return "U&'" + "".join(f"\\066{int(ch)}" for ch in ascii_digits) + "'"


def u_ea_phone(ascii_digits: str) -> str:
    """PostgreSQL U& literal for Eastern Arabic-Indic (U+06F0..U+06F9) digits."""
    return "U&'" + "".join(f"\\06F{int(ch)}" for ch in ascii_digits) + "'"


def setup(shape_files) -> None:
    subprocess.run([_bin("pg_ctl"), "-D", str(DATADIR), "stop", "-m", "immediate"], capture_output=True)
    shutil.rmtree(DATADIR, ignore_errors=True)
    DATADIR.mkdir(parents=True, exist_ok=True)
    init = run([_bin("initdb"), "-D", str(DATADIR), "-E", "UTF8", "-U", "postgres", "-A", "trust"])
    if init.returncode != 0:
        raise SystemExit(f"initdb failed: {init.stderr[-2000:]}")
    subprocess.run([_bin("pg_ctl"), "-D", str(DATADIR),
                    "-o", f"-p {PORT} -c listen_addresses=127.0.0.1", "-l", str(LOG), "start"],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    for _ in range(40):
        if run([_bin("pg_isready"), "-h", "127.0.0.1", "-p", PORT]).returncode == 0:
            break
        time.sleep(0.5)
    run([_bin("psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres", "-d", "postgres",
         "-c", f"CREATE DATABASE {DB}"], check=True)
    steps = [("base", BASE)]
    for sf in shape_files:
        steps.append(("shape", sf))
    steps += [("migration", MIGRATION), ("seed", SEED)]
    for label, f in steps:
        r = psql_file(f)
        if r.returncode != 0:
            raise SystemExit(f"APPLY FAILED at {label}: {r.stderr[-4000:]}")


RPCS = [
    ("list_employee_service_centers", "public.list_employee_service_centers()"),
    ("search_service_customer_parties", "public.search_service_customer_parties(uuid,text,text,text,integer)"),
    ("register_service_customer_party", "public.register_service_customer_party(uuid,text,text,text,text,text,text,text,uuid[],text)"),
    ("get_service_customer_party", "public.get_service_customer_party(uuid)"),
    ("correct_service_customer_party", "public.correct_service_customer_party(uuid,integer,text,text,text,text,text,text,text,uuid[],text)"),
    ("admin_create_service_center", "public.admin_create_service_center(text,text,text)"),
    ("admin_provision_service_center_membership", "public.admin_provision_service_center_membership(uuid,uuid)"),
    ("admin_revoke_service_center_membership", "public.admin_revoke_service_center_membership(uuid,uuid)"),
]

PRIVATE_HELPERS = [
    "admin_private.as002b2_actor_role()",
    "admin_private.as002b2_has_center_access(uuid)",
    "admin_private.as002b2_assert_center_access(uuid)",
    "admin_private.as002b2_acquire_duplicate_locks(uuid,text,text)",
    "admin_private.as002b2_sha256(text)",
    "admin_private.as002b2_normalize_phone(text)",
    "admin_private.as002b2_translate_arabic_digits(text)",
    "admin_private.as002b2_normalize_name(text)",
    "admin_private.as002b2_like_escape(text)",
]

TABLES = ["service_centers", "service_center_memberships", "service_center_membership_events",
          "service_customer_parties", "service_customer_party_audit"]


def run_battery(shape: str) -> list[dict]:
    results: list[dict] = []

    def rec(name: str, ok: bool, detail: str = ""):
        results.append({"check_id": f"{shape}:{name}", "status": "PASS" if ok else "FAIL", "detail": detail[:400]})
        print(f"{'PASS' if ok else 'FAIL'} [{shape}] {name}" + (f" :: {detail[:130]}" if detail else ""))

    # ============================ F1 privileges ============================
    missing = [n for n, sig in RPCS if not has_fn("authenticated", sig)]
    rec("F1-01 authenticated has EXECUTE on all RPCs", not missing, f"missing={missing}")
    sr_missing = [n for n, sig in RPCS if has_fn("service_role", sig)]
    rec("F1-02 service_role has no EXECUTE on any RPC", not sr_missing, f"leaked={sr_missing}")
    anon_missing = [n for n, sig in RPCS if has_fn("anon", sig)]
    rec("F1-03 anon has no EXECUTE on any RPC", not anon_missing, f"leaked={anon_missing}")
    ph_auth = [s for s in PRIVATE_HELPERS if has_fn("authenticated", s)]
    rec("F1-04 authenticated has no EXECUTE on private helpers", not ph_auth, f"leaked={ph_auth}")
    ph_sr = [s for s in PRIVATE_HELPERS if has_fn("service_role", s)]
    rec("F1-05 service_role has no EXECUTE on private helpers", not ph_sr, f"leaked={ph_sr}")

    table_privs_ok = True
    for t in TABLES:
        for p in ("SELECT", "INSERT", "UPDATE", "DELETE"):
            if has_tbl("authenticated", t, p):
                table_privs_ok = False
            if has_tbl("service_role", t, p):
                table_privs_ok = False
    rec("F1-06 authenticated/service_role have no table privileges", table_privs_ok)

    col_ok = (not has_col("authenticated", "service_customer_parties", "display_name", "UPDATE")
              and not has_col("service_role", "service_customer_parties", "phone", "UPDATE"))
    rec("F1-07 no column UPDATE privileges on parties", col_ok)

    # Private helper execution denials at runtime.
    r = as_auth(SALES1, "SELECT admin_private.as002b2_has_center_access('" + CENTER1 + "')")
    rec("F1-08 authenticated private helper EXECUTE denied", r.returncode != 0 and "permission denied" in (r.stderr or "").lower(), (r.stderr or "").strip()[:120])
    r = as_service_role("SELECT admin_private.as002b2_has_center_access('" + CENTER1 + "')")
    rec("F1-09 service_role private helper EXECUTE denied", r.returncode != 0, (r.stderr or "").strip()[:120])

    # Exact (direct) ACL grantees, not just effective privilege. After removing the
    # owner (which materializes under explicit default privileges), each public RPC
    # must have exactly {authenticated} as its EXECUTE grantee, and each private
    # helper must have NO EXECUTE grantee.
    rpc_acl_bad = [n for n, _sig in RPCS if acl_grantees("public", n) - {"postgres"} != {"authenticated"}]
    rec("F1-10 exact public RPC ACL = {authenticated}", not rpc_acl_bad, f"bad={rpc_acl_bad}")
    priv_routines = [s.split(".")[1].split("(")[0] for s in PRIVATE_HELPERS]
    priv_acl_bad = [n for n in priv_routines if acl_grantees("admin_private", n) - {"postgres"}]
    rec("F1-11 exact private helper ACL = no direct grantees", not priv_acl_bad, f"bad={priv_acl_bad}")

    # ============================ 01/02/03 ============================
    for cid, actor, label in [("01", SALES1, "sales"), ("02", SUPPORT1, "support"), ("03", ADMIN1, "admin")]:
        r = as_auth(actor, register(CENTER1, "individual", f"Party {label}", None, f"k-{cid}"))
        pid = (r.stdout or "").strip()
        rec(f"AS-02B2-{cid} {label} creates party", r.returncode == 0 and len(pid) == 36, (r.stderr or r.stdout or "").strip()[:120])

    # ============================ 04/05 role denials (42501) ============================
    r = as_auth(CUST1, register(CENTER1, "individual", "Forbidden", None, "k-04"))
    rec("AS-02B2-04 customer denied (42501)", r.returncode != 0 and sqlstate(r) == "42501", f"state={sqlstate(r)}")
    r = as_auth(TECH1, register(CENTER1, "individual", "Forbidden", None, "k-05"))
    rec("AS-02B2-05 technician denied (42501)", r.returncode != 0 and sqlstate(r) == "42501", f"state={sqlstate(r)}")

    # ============================ 06/07 anonymous / anonymous-auth ============================
    r = as_anon(register(CENTER1, "individual", "Anon", None, "k-06"))
    rec("AS-02B2-06 anonymous denied (42501)", r.returncode != 0 and "permission denied" in (r.stderr or "").lower() and sqlstate(r) == "42501", f"state={sqlstate(r)}")
    # An otherwise-authorized employee profile is denied when the session is anonymous.
    r = as_auth(SALES1, register(CENTER1, "individual", "AnonAuth", None, "k-07"), jwt='{"is_anonymous":true}')
    rec("AS-02B2-07 anonymous-auth denied (42501, authorized profile)", r.returncode != 0 and sqlstate(r) == "42501", f"state={sqlstate(r)}")

    # ============================ 08/09 membership denials (42501, no record) ============================
    before = scalar("SELECT count(*)::text FROM public.service_customer_parties")
    r = as_auth(NOMEM, register(CENTER1, "individual", "NoMem", None, "k-08"))
    rec("AS-02B2-08 no membership denied (42501, unchanged)", r.returncode != 0 and sqlstate(r) == "42501" and before == scalar("SELECT count(*)::text FROM public.service_customer_parties"), f"state={sqlstate(r)}")
    r = as_auth(REVOKED, register(CENTER1, "individual", "Revoked", None, "k-09"))
    rec("AS-02B2-09 revoked membership denied (42501)", r.returncode != 0 and sqlstate(r) == "42501", f"state={sqlstate(r)}")

    # ============================ 10/11 cross-center (no disclosure: P0002) ============================
    r = as_auth(SALES2, register(CENTER2, "company", "Alex Co", None, "k-10"))
    alex_pid = (r.stdout or "").strip()
    r = as_auth(SALES1, f"SELECT public.get_service_customer_party('{alex_pid}')")
    rec("AS-02B2-10 cross-center lookup no disclosure (P0002)", r.returncode != 0 and sqlstate(r) == "P0002", f"state={sqlstate(r)}")
    r = as_auth(SALES1, f"SELECT public.correct_service_customer_party('{alex_pid}', 1, NULL, 'Hacked', NULL, NULL, NULL, NULL, NULL, NULL, NULL)")
    rec("AS-02B2-11 cross-center update no disclosure (P0002)", r.returncode != 0 and sqlstate(r) == "P0002", f"state={sqlstate(r)}")

    # ============================ 12/13 direct writes/reads ============================
    before = scalar("SELECT count(*)::text FROM public.service_customer_parties")
    r = as_auth(SALES1, f"INSERT INTO public.service_customer_parties (service_center_id, customer_type, display_name, created_by_employee_id) VALUES ('{CENTER1}','individual','Direct','{SALES1}')")
    after = scalar("SELECT count(*)::text FROM public.service_customer_parties")
    rec("AS-02B2-12 direct table write denied", r.returncode != 0 and before == after, f"{before}->{after}")
    r = as_service_role(f"INSERT INTO public.service_customer_parties (service_center_id, customer_type, display_name, created_by_employee_id) VALUES ('{CENTER1}','individual','SR','{SALES1}')")
    rec("AS-02B2-12b service_role write denied", r.returncode != 0, (r.stderr or "").strip()[:120])
    r = as_auth(SALES1, "SELECT count(*) FROM public.service_customer_parties")
    rec("AS-02B2-13 direct directory read denied", r.returncode != 0, (r.stderr or "").strip()[:120])

    # ============================ 14 spoofing ============================
    r = as_auth(SALES1, register(CENTER1, "individual", "Spoofed", None, "k-14"))
    pid14 = (r.stdout or "").strip()
    owner = scalar(f"SELECT created_by_employee_id::text FROM public.service_customer_parties WHERE id='{pid14}'")
    rec("AS-02B2-14 identity not spoofable", owner == SALES1, f"owner={owner}")

    # ============================ 15 no auth account ============================
    before_auth = scalar("SELECT count(*)::text FROM auth.users")
    as_auth(SALES1, register(CENTER1, "individual", "NoAuth", None, "k-15"))
    after_auth = scalar("SELECT count(*)::text FROM auth.users")
    rec("AS-02B2-15 no Auth account created", before_auth == after_auth, f"{before_auth}->{after_auth}")

    # ============================ 16/17 idempotency ============================
    r1 = as_auth(SALES1, register(CENTER1, "individual", "Idem", "01100000001", "k-16"))
    r2 = as_auth(SALES1, register(CENTER1, "individual", "Idem", "01100000001", "k-16"))
    i1, i2 = (r1.stdout or "").strip(), (r2.stdout or "").strip()
    rec("AS-02B2-16 identical retry returns original", r1.returncode == 0 and r2.returncode == 0 and i1 == i2, f"{i1[:8]} vs {i2[:8]}")
    as_auth(SALES1, register(CENTER1, "individual", "PayloadA", None, "k-17"))
    r2 = as_auth(SALES1, register(CENTER1, "individual", "PayloadB", None, "k-17"))
    rec("AS-02B2-17 modified payload rejected", r2.returncode != 0, (r2.stderr or "").strip()[:120])

    # ============================ 18 concurrency ============================
    def _race():
        return as_auth(SALES1, register(CENTER1, "individual", "Concurrent", None, "k-18"))
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        ra, rb = [f.result() for f in [ex.submit(_race), ex.submit(_race)]]
    ia, ib = (ra.stdout or "").strip(), (rb.stdout or "").strip()
    cnt = scalar("SELECT count(*)::text FROM public.service_customer_parties WHERE creation_idempotency_key='k-18'")
    rec("AS-02B2-18 concurrent creates one record", ra.returncode == 0 and rb.returncode == 0 and ia == ib and cnt == "1", f"rows={cnt}")

    # ============================ 19 normalization ============================
    # ASCII inputs (quoted) plus Arabic-Indic / Eastern Arabic-Indic inputs built
    # server-side with U& Unicode escapes (ASCII-only SQL, avoids Windows
    # command-line encoding).
    norm_cases = [
        ("'01012345678'", "+201012345678"),
        ("'+20 10 1234 5678'", "+201012345678"),
        ("'00201012345678'", "+201012345678"),
        ("'201012345678'", "+201012345678"),
        ("'+1 (415) 555-2671'", "+14155552671"),
        (r"U&'\0660\0661\0660\0661\0662\0663\0664\0665\0666\0667\0668'", "+201012345678"),  # Arabic-Indic ٠١٠١٢٣٤٥٦٧٨
        (r"U&'\06F0\06F1\06F0\06F1\06F2\06F3\06F4\06F5\06F6\06F7\06F8'", "+201012345678"),  # Eastern Arabic-Indic ۰۱۰۱۲۳۴۵۶۷۸
    ]
    ok_norm = True
    for expr, v in norm_cases:
        got = scalar(f"SELECT admin_private.as002b2_normalize_phone({expr})")
        if got != v:
            ok_norm = False
            print(f"  normalize {ascii(expr)} -> {ascii(got)} (expected {ascii(v)})")
    empty_norm = scalar("SELECT COALESCE(admin_private.as002b2_normalize_phone('   '), '<null>')")
    rec("AS-02B2-19 phone normalization (incl. Arabic digits)", ok_norm and empty_norm == "<null>", f"empty={empty_norm}")
    r = as_auth(SALES1, register(CENTER1, "individual", "Phone", "+20 10 1234 5678", "k-19"))
    pid19 = (r.stdout or "").strip()
    raw = scalar(f"SELECT phone FROM public.service_customer_parties WHERE id='{pid19}'")
    nrm = scalar(f"SELECT phone_normalized FROM public.service_customer_parties WHERE id='{pid19}'")
    rec("AS-02B2-19b original preserved + normalized", raw == "+20 10 1234 5678" and nrm == "+201012345678", f"raw={raw!r} norm={nrm!r}")

    # ============================ 20/21 duplicate ============================
    as_auth(SALES1, register(CENTER1, "individual", "Shared A", "01200000001", "k-20a"))
    r = as_auth(SALES1, register(CENTER1, "individual", "Shared B", "01200000001", "k-20b"))
    rec("AS-02B2-20 duplicate requires confirmation", r.returncode != 0 and "duplicate_match_requires_confirmation" in (r.stderr or ""), (r.stderr or "").strip()[:160])
    shared_ids = hint_ids(r)
    r = as_auth(SALES1, register(CENTER1, "individual", "Shared B", "01200000001", "k-20b", confirm_ids=shared_ids, reason="family members share a phone"))
    cnt_shared = scalar("SELECT count(*)::text FROM public.service_customer_parties WHERE phone_normalized='+201200000001'")
    aud = scalar("SELECT count(*)::text FROM public.service_customer_party_audit WHERE action='duplicate_confirmed'")
    rec("AS-02B2-21 shared-phone supported", r.returncode == 0 and cnt_shared == "2" and aud == "1", f"rows={cnt_shared} dup_audit={aud}")

    # ============================ 22/23 correction + revision ============================
    r = as_auth(SALES1, register(CENTER1, "individual", "Corr Me", "01300000001", "k-22"))
    pid22 = (r.stdout or "").strip()
    r = as_auth(SALES1, correct(pid22, 1, name="Corr Me Fixed"))
    rev = scalar(f"SELECT revision::text FROM public.service_customer_parties WHERE id='{pid22}'")
    caud = scalar(f"SELECT count(*)::text FROM public.service_customer_party_audit WHERE party_id='{pid22}' AND action='party_corrected' AND actor_id='{SALES1}'")
    rec("AS-02B2-22 correction audited", r.returncode == 0 and rev == "2" and caud == "1", f"rev={rev} audit={caud}")
    r = as_auth(SALES1, correct(pid22, 1, name="Stale"))
    rec("AS-02B2-23 stale revision rejected", r.returncode != 0 and "stale_revision" in (r.stderr or ""), (r.stderr or "").strip()[:120])

    # ============================ 24 no contact leak ============================
    r = as_auth(SALES1, register(CENTER1, "individual", "Leak B", "01200000001", "k-24"))
    combined = (r.stderr or "") + (r.stdout or "")
    h = scalar("SELECT creation_payload_hash FROM public.service_customer_parties WHERE creation_idempotency_key='k-20a'")
    rec("AS-02B2-24 no contact leak", "01200000001" not in combined and "01200000001" not in h, f"hash={h[:16]}")

    # ============================ 25 account-based unaffected ============================
    prof_before = scalar("SELECT count(*)::text FROM public.profiles")
    role_before = scalar(f"SELECT role::text FROM public.profiles WHERE id='{CUST1}'")
    rec("AS-02B2-25 account-based unaffected", prof_before == "10" and role_before == "customer", f"profiles={prof_before} role={role_before}")

    # ============================ F2 duplicate concurrency ============================
    # Two employees, two keys, same phone, concurrently -> exactly one record.
    def _race2(actor, key):
        return as_auth(actor, register(CENTER1, "individual", "Race Shared", "01400000002", key))
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
        f1, f2 = ex.submit(_race2, SALES1, "f2-a"), ex.submit(_race2, SUPPORT1, "f2-b")
        ra, rb = f1.result(), f2.result()
    succ = [x for x in (ra, rb) if x.returncode == 0]
    dup = [x for x in (ra, rb) if x.returncode != 0 and "duplicate_match_requires_confirmation" in (x.stderr or "")]
    cnt = scalar("SELECT count(*)::text FROM public.service_customer_parties WHERE phone_normalized='+201400000002'")
    rec("F2-01 two-employee two-key duplicate atomic", len(succ) == 1 and len(dup) == 1 and cnt == "1", f"succ={len(succ)} dup={len(dup)} rows={cnt}")

    # Correction must not silently introduce a match.
    r = as_auth(SALES1, register(CENTER1, "individual", "Corr Dup A", "01500000001", "f2-ca"))
    pid_a = (r.stdout or "").strip()
    r = as_auth(SALES1, register(CENTER1, "individual", "Corr Dup B", "01500000002", "f2-cb"))
    pid_b = (r.stdout or "").strip()
    r = as_auth(SALES1, correct(pid_b, 1, phone="01500000001"))
    rec("F2-02 correction duplicate requires confirmation", r.returncode != 0 and "duplicate_match_requires_confirmation" in (r.stderr or ""), (r.stderr or "").strip()[:140])
    corr_ids = hint_ids(r)
    r = as_auth(SALES1, correct(pid_b, 1, phone="01500000001", confirm_ids=corr_ids, reason="shared phone correction"))
    cdup = scalar(f"SELECT count(*)::text FROM public.service_customer_party_audit WHERE action='duplicate_confirmed' AND details->>'source'='correction' AND party_id='{pid_b}'")
    rec("F2-03 correction duplicate confirmed + audited", r.returncode == 0 and cdup == "1", f"audit={cdup}")

    # ============================ B1 match-set binding ============================
    # Unchanged set: confirmation succeeds; grown/changed set: stale confirmation
    # fails with no record/audit mutation; committed retry returns original.
    r_msa = as_auth(SALES1, register(CENTER1, "individual", "MS A", "01110000001", "b1-a"))
    pid_msa = (r_msa.stdout or "").strip()
    r = as_auth(SALES1, register(CENTER1, "individual", "MS B", "01110000001", "b1-b"))
    ms_ids = hint_ids(r)
    # Grow the matching set by adding MS C (confirmed against {MS A, MS B}).
    r2 = as_auth(SALES1, register(CENTER1, "individual", "MS C", "01110000001", "b1-c", confirm_ids=ms_ids, reason="shared"))
    rec("B1-01 unchanged set confirm succeeds (grows set)", r2.returncode == 0, (r2.stderr or "").strip()[:120])
    # Now the live set is {MS A, MS B, MS C}; confirming with the stale {MS A, MS B} must fail.
    before = scalar("SELECT count(*)::text FROM public.service_customer_parties WHERE phone_normalized='+201110000001'")
    audit_before = scalar("SELECT count(*)::text FROM public.service_customer_party_audit")
    r3 = as_auth(SALES1, register(CENTER1, "individual", "MS D", "01110000001", "b1-d", confirm_ids=ms_ids, reason="stale"))
    after = scalar("SELECT count(*)::text FROM public.service_customer_parties WHERE phone_normalized='+201110000001'")
    audit_after = scalar("SELECT count(*)::text FROM public.service_customer_party_audit")
    rec("B1-02 stale confirmation rejected, no mutation", r3.returncode != 0 and "duplicate_match_requires_confirmation" in (r3.stderr or "") and before == after and audit_before == audit_after, f"rows {before}->{after} audit {audit_before}->{audit_after}")
    # Partial/reordered confirmed set is also stale.
    r4 = as_auth(SALES1, register(CENTER1, "individual", "MS E", "01110000001", "b1-e", confirm_ids=[ms_ids[0]], reason="partial"))
    rec("B1-03 partial confirmation rejected", r4.returncode != 0 and "duplicate_match_requires_confirmation" in (r4.stderr or ""), (r4.stderr or "").strip()[:120])
    # Committed retry with the original key + identical payload returns the original
    # record even though the match set has since changed.
    retry = as_auth(SALES1, register(CENTER1, "individual", "MS A", "01110000001", "b1-a"))
    rec("B1-04 committed retry returns original after match-set change", retry.returncode == 0 and (retry.stdout or "").strip() == pid_msa, (retry.stderr or "").strip()[:120])
    # A previously nonempty confirmed set that has since become empty is stale.
    r5 = as_auth(SALES1, register(CENTER1, "individual", "No Match", "01900000001", "b1-empty", confirm_ids=["00000000-0000-0000-0000-000000000099"], reason="stale"))
    rec("B1-05 nonempty confirmed set vs empty current set rejected", r5.returncode != 0 and "duplicate_match_requires_confirmation" in (r5.stderr or ""), (r5.stderr or "").strip()[:120])

    # ============================ F4 center authorization ============================
    # Inactive center (sales1 has an ACTIVE membership in the inactive center3).
    r = as_auth(SALES1, register(CENTER3, "individual", "Inactive", None, "f4-inactive"))
    rec("F4-01 inactive center denied", r.returncode != 0, (r.stderr or "").strip()[:120])
    centers = as_auth(SALES1, f"SELECT count(*)::text FROM jsonb_array_elements((public.list_employee_service_centers())->'centers') x WHERE x->>'id'='{CENTER3}'")
    rec("F4-02 inactive center not listed", centers.returncode == 0 and (centers.stdout or "").strip() == "0", f"listed={(centers.stdout or '').strip()}")

    # Membership revocation via admin RPC.
    r = as_auth(ADMIN1, f"SELECT public.admin_revoke_service_center_membership('{CENTER1}', '{SUPPORT1}')")
    rev_ok = r.returncode == 0
    r2 = as_auth(SUPPORT1, register(CENTER1, "individual", "RevokedByAdmin", None, "f4-revoked"))
    rec("F4-03 admin revoke + revoked member denied", rev_ok and r2.returncode != 0, (r2.stderr or "").strip()[:120])
    # Re-provision restores access.
    r = as_auth(ADMIN1, f"SELECT public.admin_provision_service_center_membership('{CENTER1}', '{SUPPORT1}')")
    r2 = as_auth(SUPPORT1, register(CENTER1, "individual", "Reprovisioned", None, "f4-repro"))
    rec("F4-04 re-provision restores access", r.returncode == 0 and r2.returncode == 0, (r2.stderr or "").strip()[:120])

    # Role change (rolechg: sales_rep -> customer, keeps active membership).
    scalar(f"UPDATE public.profiles SET role='customer' WHERE id='{ROLECHG}'")
    r = as_auth(ROLECHG, register(CENTER1, "individual", "RoleChanged", None, "f4-role"))
    rec("F4-05 role change denied", r.returncode != 0, (r.stderr or "").strip()[:120])

    # Cross-center list/search/register/retrieve/correct.
    r = as_auth(SALES1, f"SELECT public.search_service_customer_parties('{CENTER2}', NULL, NULL, NULL, 20)")
    rec("F4-06 cross-center search denied", r.returncode != 0, (r.stderr or "").strip()[:120])
    r = as_auth(SALES1, register(CENTER2, "individual", "CrossReg", None, "f4-crossreg"))
    rec("F4-07 cross-center register denied", r.returncode != 0, (r.stderr or "").strip()[:120])
    r = as_auth(SALES1, f"SELECT public.get_service_customer_party('{alex_pid}')")
    combined = (r.stderr or "") + (r.stdout or "")
    rec("F4-08 cross-center retrieve no disclosure", r.returncode != 0 and "not found" in combined and "membership" not in combined, combined.strip()[:120])
    r = as_auth(SALES1, f"SELECT public.correct_service_customer_party('{alex_pid}', 1, NULL, 'X', NULL, NULL, NULL, NULL, NULL, NULL, NULL)")
    combined = (r.stderr or "") + (r.stdout or "")
    rec("F4-09 cross-center correct no disclosure", r.returncode != 0 and "not found" in combined and "membership" not in combined, combined.strip()[:120])

    # ============================ F5 search & normalization ============================
    r = as_auth(SALES1, register(CENTER1, "individual", "Searchable One", "01600000001", "f5-1"))
    r = as_auth(SALES1, register(CENTER1, "individual", "Searchable Two", "01600000002", "f5-2"))
    r = as_auth(SALES1, register(CENTER1, "individual", "Searchable Three", "01600000003", "f5-3"))
    # Result limit + deterministic ordering.
    r = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', 'Searchable', NULL, NULL, 2))->'parties')::text")
    rec("F5-01 result limit respected", r.returncode == 0 and (r.stdout or "").strip() == "2", f"n={(r.stdout or '').strip()}")
    # Hard cap: huge limit clamped.
    r = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', 'Searchable', NULL, NULL, 9999))->'parties')::text")
    rec("F5-02 hard cap applied", r.returncode == 0 and (r.stdout or "").strip() == "3", f"n={(r.stdout or '').strip()}")
    # Phone via search query normalized.
    r = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', '+20 16 0000 0001', NULL, NULL, 20))->'parties')::text")
    rec("F5-03 phone query normalized", r.returncode == 0 and (r.stdout or "").strip() == "1", f"n={(r.stdout or '').strip()}")
    # Wildcard literal: '%' in query is not a wildcard.
    r = as_auth(SALES1, register(CENTER1, "individual", "Ahmed_100", "01700000001", "f5-4"))
    r4 = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', 'Ahmed_100', NULL, NULL, 20))->'parties')::text")
    r5 = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', 'Ahmed%', NULL, NULL, 20))->'parties')::text")
    rec("F5-04 wildcard literal search", r4.returncode == 0 and r5.returncode == 0 and (r4.stdout or "").strip() == "1" and (r5.stdout or "").strip() == "0",
        f"literal={(r4.stdout or '').strip()} wildcard={(r5.stdout or '').strip()}")
    # Hard cap proven with >100 matching records (not just 3).
    psql(f"INSERT INTO public.service_customer_parties (service_center_id, customer_type, display_name, created_by_employee_id) "
         f"SELECT '{CENTER1}', 'individual', 'Bulk ' || g, '{SALES1}' FROM generate_series(1, 120) g")
    r = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', 'Bulk', NULL, NULL, 9999))->'parties')::text")
    rec("F5-05 hard cap at 100 with >100 matches", r.returncode == 0 and (r.stdout or "").strip() == "100", f"n={(r.stdout or '').strip()}")
    # Arabic-Indic and Eastern Arabic-Indic digits flow through the ordinary
    # employee search field (translated before the phone-like guard).
    ar_phone = u_ar_phone("01800000001")
    ea_phone = u_ea_phone("01800000001")
    r = as_auth(SALES1, f"SELECT (public.register_service_customer_party('{CENTER1}','individual','Arabic Phone', {ar_phone}, NULL, NULL, 'unknown', 'f5-ar', NULL, NULL))->>'id'")
    r2 = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', {ar_phone}, NULL, NULL, 20))->'parties')::text")
    r3 = as_auth(SALES1, f"SELECT jsonb_array_length((public.search_service_customer_parties('{CENTER1}', {ea_phone}, NULL, NULL, 20))->'parties')::text")
    rec("F5-06 Arabic-Indic/Eastern digits via search field", r.returncode == 0 and r2.returncode == 0 and r3.returncode == 0 and (r2.stdout or "").strip() == "1" and (r3.stdout or "").strip() == "1",
        f"ar={(r2.stdout or '').strip()} ea={(r3.stdout or '').strip()}")

    # ============================ F7 evidence & membership history ============================
    r = as_auth(ADMIN1, "SELECT (public.admin_create_service_center('Bootstrap Center', 'bootstrap'))->>'id'")
    boot_id = (r.stdout or "").strip()
    rec("F7-01 admin bootstrap center", r.returncode == 0 and len(boot_id) == 36, (r.stderr or r.stdout or "").strip()[:120])
    r = as_auth(ADMIN1, f"SELECT public.admin_provision_service_center_membership('{boot_id}', '{SALES1}')")
    grant_ev = scalar(f"SELECT count(*)::text FROM public.service_center_membership_events WHERE service_center_id='{boot_id}' AND profile_id='{SALES1}' AND actor_id='{ADMIN1}' AND action='granted'")
    rec("F7-02 grant event persisted (actor/center/target)", r.returncode == 0 and grant_ev == "1", f"events={grant_ev}")
    r = as_auth(ADMIN1, f"SELECT public.admin_revoke_service_center_membership('{boot_id}', '{SALES1}')")
    rev_ev = scalar(f"SELECT count(*)::text FROM public.service_center_membership_events WHERE service_center_id='{boot_id}' AND profile_id='{SALES1}' AND action='revoked'")
    rec("F7-03 revoke event persisted", r.returncode == 0 and rev_ev == "1", f"events={rev_ev}")
    r = as_auth(SALES1, f"SELECT public.admin_provision_service_center_membership('{boot_id}', '{SALES1}')")
    rec("F7-04 non-admin provision denied", r.returncode != 0, (r.stderr or "").strip()[:120])
    r = as_auth(ADMIN1, "INSERT INTO public.service_center_membership_events (service_center_id, profile_id, actor_id, action) VALUES ('" + CENTER1 + "','" + SALES1 + "','" + ADMIN1 + "','granted')")
    rec("F7-05 membership events append-only (direct write denied)", r.returncode != 0, (r.stderr or "").strip()[:120])

    return results


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    all_results: list[dict] = []
    try:
        for shape, shape_files in SHAPES:
            print(f"=== shape {shape} ===")
            setup(shape_files)
            all_results.extend(run_battery(shape))
    finally:
        subprocess.run([_bin("pg_ctl"), "-D", str(DATADIR), "-m", "fast", "stop"], capture_output=True)

    pass_n = sum(1 for x in all_results if x["status"] == "PASS")
    fail_n = sum(1 for x in all_results if x["status"] == "FAIL")
    payload = {
        "label": "AS-002B2-R1 disposable acceptance (3 shapes, F1-F7)",
        "not_spark": True,
        "not_staging_apply": True,
        "migration": str(MIGRATION.relative_to(ROOT)),
        "shapes": [s for s, _ in SHAPES],
        "pass": pass_n,
        "fail": fail_n,
        "total": len(all_results),
        "rows": all_results,
    }
    OUT.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"AS002B2R1_BATTERY pass={pass_n} fail={fail_n} total={len(all_results)}")
    return 0 if fail_n == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
