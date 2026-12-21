#!/usr/bin/env python3
"""AS-002B1 closure disposable acceptance harness."""
import subprocess, pathlib, shutil, sys, time

PGBIN = pathlib.Path(r"C:\Program Files\PostgreSQL\17\bin")
ROOT = pathlib.Path(__file__).resolve().parents[3]
ART = ROOT / ".artifacts" / "as002b1" / "_closure_cluster"
LOG = ROOT / ".artifacts" / "as002b1" / "_closure_cluster.log"
DB = "as002b1_closure"
PORT = "55455"

BASE = ROOT / "scripts/service-workflow/as002b1_rehearsal_base.sql"
INTAKE = ROOT / "supabase/migrations/20261220010000_as002b1_create_service_ticket_rpc.sql"
RPC_REMED = ROOT / "supabase/migrations/20261221000000_as002b1_create_service_ticket_rpc_privilege_remediation.sql"
PREREQS = ROOT / "scripts/service-workflow/as002b1-closure/closure_prereqs.sql"
CLOSURE = ROOT / "supabase/migrations/20261221010000_as002b1_enforce_canonical_intake.sql"
REMED = ROOT / "supabase/migrations/20261221020000_as002b1_closure_privilege_remediation.sql"

# REAL eight-argument admin_private.create_coverage_preventive_ticket.
COV_TICKET_ARGS = (
    "'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1',"      # p_machine_id
    "'11111111-1111-1111-1111-111111111111',"      # p_owner_id
    "'PM',"                                         # p_title
    "'66666666-6666-6666-6666-666666666666',"      # p_actor_id (admin)
    "'admin',"                                      # p_actor_role
    "'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',"      # p_coverage_id
    "1,"                                            # p_sequence
    "'2026-12-25'"                                  # p_planned_due
)

PASS = 0
FAIL = 0


def run(args, check=False):
    r = subprocess.run(args, capture_output=True, text=True)
    if check and r.returncode != 0:
        raise RuntimeError(f"cmd failed ({r.returncode}): {r.stderr[-1500:]}")
    return r


def psql(sql, user="postgres", db=DB, stop=True):
    args = [str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", user, "-d", db, "-X", "-qAt"]
    if stop:
        args += ["-v", "ON_ERROR_STOP=1"]
    return run(args + ["-c", sql])


def psql_file(f):
    return run([str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres", "-d", DB, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", str(f)])


def rec(name, ok, detail=""):
    global PASS, FAIL
    if ok:
        PASS += 1
        print(f"PASS {name}" + (f" :: {detail}" if detail else ""))
    else:
        FAIL += 1
        print(f"FAIL {name}" + (f" :: {detail}" if detail else ""))


def as_auth(uid, sql):
    return psql(f"SET app.as002b1_uid = '{uid}'; {sql}", user="as002b1_auth")


def as_service_role(sql):
    return psql(f"SET ROLE service_role; {sql}")


def expect_denied(name, uid, sql, errcode):
    r = as_auth(uid, sql)
    if r.returncode == 0:
        rec(name, False, "unexpectedly succeeded")
        return
    combined = (r.stderr or "") + (r.stdout or "")
    ok = errcode in combined or "new row violates" in combined or "permission denied" in combined.lower()
    rec(name, ok, f"rc={r.returncode} errcode={errcode} present={errcode in combined}")


def main():
    shutil.rmtree(ART, ignore_errors=True)
    ART.mkdir(parents=True, exist_ok=True)
    try:
        init = run([str(PGBIN / "initdb"), "-D", str(ART), "-E", "UTF8", "-U", "postgres", "-A", "trust"])
        if init.returncode != 0:
            print("initdb failed:", init.stderr[-2000:]); return 1
        # pg_ctl spawns a long-lived postgres child; do NOT capture stdout (pipe
        # would stay open and deadlock). Redirect to DEVNULL, server logs go to LOG.
        subprocess.run(
            [str(PGBIN / "pg_ctl"), "-D", str(ART), "-o", f"-p {PORT} -c listen_addresses=127.0.0.1", "-l", str(LOG), "start"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
        for _ in range(30):
            ping = subprocess.run([str(PGBIN / "pg_isready"), "-h", "127.0.0.1", "-p", PORT], capture_output=True, text=True)
            if ping.returncode == 0:
                break
            time.sleep(0.5)
        run([str(PGBIN / "psql"), "-h", "127.0.0.1", "-p", PORT, "-U", "postgres", "-d", "postgres", "-c", f"CREATE DATABASE {DB}"], check=True)

        for label, f in [("base", BASE), ("intake", INTAKE), ("rpc_remediation", RPC_REMED),
                         ("prereqs", PREREQS), ("closure", CLOSURE), ("privilege_remediation", REMED)]:
            r = psql_file(f)
            if r.returncode != 0:
                print(f"APPLY FAILED at {label}: {r.stderr[-2000:]}"); return 1
            print(f"applied {label}")

        expect_denied("direct customer INSERT denied", "11111111-1111-1111-1111-111111111111",
                      "INSERT INTO public.service_tickets (user_id, title) VALUES ('11111111-1111-1111-1111-111111111111', 'direct')", "42501")
        expect_denied("direct staff INSERT denied", "55555555-5555-5555-5555-555555555555",
                      "INSERT INTO public.service_tickets (user_id, title) VALUES ('11111111-1111-1111-1111-111111111111', 'direct-staff')", "42501")

        # Item 2: service_role direct INSERT closed by 20261221020000.
        sr = as_service_role("INSERT INTO public.service_tickets (user_id, title) VALUES ('11111111-1111-1111-1111-111111111111', 'direct-sr')")
        rec("service_role direct INSERT denied", sr.returncode != 0 and "permission denied" in (sr.stderr or "").lower(),
            (sr.stderr or sr.stdout or "").strip()[:120])

        # Item 4: the private scheduler helper is no longer directly executable by authenticated.
        expect_denied("scheduler helper direct EXECUTE denied", "11111111-1111-1111-1111-111111111111",
                      f"SELECT admin_private.create_coverage_preventive_ticket({COV_TICKET_ARGS})", "42501")

        r = as_auth("11111111-1111-1111-1111-111111111111",
                    "SELECT user_id FROM public.create_service_ticket('Customer ticket','desc','general','medium',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'closure',NULL,NULL,NULL,NULL,NULL,NULL,'key-cust-1')")
        rec("canonical customer intake succeeds", r.returncode == 0 and "11111111-1111-1111-1111-111111111111" in (r.stdout or ""), (r.stderr or r.stdout or "").strip()[:120])

        r = as_auth("55555555-5555-5555-5555-555555555555",
                    "SELECT user_id FROM public.create_service_ticket('On-behalf','desc','general','medium',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'closure',NULL,NULL,NULL,NULL,NULL,'11111111-1111-1111-1111-111111111111','key-ob-1')")
        rec("canonical on-behalf ownership preserved", r.returncode == 0 and "11111111-1111-1111-1111-111111111111" in (r.stdout or ""), (r.stderr or "").strip()[:120])
        a = psql("SELECT count(*) FROM public.ticket_governance_audit WHERE action='ticket_created' AND actor_id='55555555-5555-5555-5555-555555555555'")
        rec("on-behalf actor audit preserved", a.returncode == 0 and (a.stdout or "").strip() == "1")

        r1 = as_auth("11111111-1111-1111-1111-111111111111",
                     "SELECT id FROM public.create_service_ticket('Idem','desc','general','medium',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'closure',NULL,NULL,NULL,NULL,NULL,NULL,'key-idem-1')")
        r2 = as_auth("11111111-1111-1111-1111-111111111111",
                     "SELECT id FROM public.create_service_ticket('Idem','desc','general','medium',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'closure',NULL,NULL,NULL,NULL,NULL,NULL,'key-idem-1')")
        idem = (r1.stdout or "").strip() and (r1.stdout or "").strip() == (r2.stdout or "").strip()
        rec("idempotency preserved", idem)

        before = psql("SELECT count(*) FROM public.service_tickets WHERE source='closure'")
        r = as_auth("11111111-1111-1111-1111-111111111111",
                    "SELECT public.create_service_ticket('Foreign','desc','general','medium',NULL,NULL,NULL,NULL,NULL,'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2',NULL,NULL,'closure',NULL,NULL,NULL,NULL,NULL,NULL,'key-bad-1')")
        rec("cross-customer machine denied", r.returncode != 0, (r.stderr or "").strip()[:160])
        after = psql("SELECT count(*) FROM public.service_tickets WHERE source='closure'")
        rec("atomic rollback (no partial ticket)", (before.stdout or "").strip() == (after.stdout or "").strip(), f"before={before.stdout.strip()} after={after.stdout.strip()}")

        # Item 3: exercise the REAL eight-argument scheduler writer (SECURITY DEFINER).
        s = psql(f"SELECT id FROM admin_private.create_coverage_preventive_ticket({COV_TICKET_ARGS})")
        rec("scheduler preventive ticket created (8-arg)", s.returncode == 0 and bool((s.stdout or "").strip()), (s.stderr or "").strip()[:120])
        sa = psql("SELECT count(*) FROM public.service_workflow_audit WHERE action='coverage_preventive_ticket_created'")
        rec("scheduler workflow audit recorded", (sa.stdout or "").strip() == "1", (sa.stdout or sa.stderr or "").strip()[:120])

        # Item 5: lifecycle under the qualified column-level privilege model.
        cust_ticket = "SELECT id FROM public.service_tickets WHERE creation_idempotency_key='key-cust-1'"
        r = as_auth("11111111-1111-1111-1111-111111111111",
                    f"UPDATE public.service_tickets SET customer_feedback='ok' WHERE id=({cust_ticket})")
        rec("lifecycle feedback UPDATE allowed (column grant)", r.returncode == 0, (r.stderr or "").strip()[:120])
        expect_denied("direct status UPDATE denied (no column grant)", "11111111-1111-1111-1111-111111111111",
                      f"UPDATE public.service_tickets SET status='resolved' WHERE id=({cust_ticket})", "42501")

        # --- R2 F1: generate_one_coverage_occurrence direct EXECUTE reconciliation ---
        cov_sig = "admin_private.generate_one_coverage_occurrence(public.service_machine_coverages, integer, date, uuid, text)"
        cov_row = "(SELECT c FROM public.service_machine_coverages c WHERE c.id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')"

        r = psql(f"SELECT to_regprocedure('{cov_sig}') IS NOT NULL")
        rec("F1 composite signature resolves", (r.stdout or "").strip() == "t", (r.stderr or r.stdout or "").strip()[:80])

        t_before = psql("SELECT count(*) FROM public.service_tickets")
        o_before = psql("SELECT count(*) FROM public.service_maintenance_occurrences")
        probe = as_auth("55555555-5555-5555-5555-555555555555",
                        f"SELECT admin_private.generate_one_coverage_occurrence({cov_row}, 1, '2026-12-25', '55555555-5555-5555-5555-555555555555', 'admin')")
        rec("F1 support actor_role=admin spoof denied", probe.returncode != 0 and "permission denied" in (probe.stderr or "").lower(),
            (probe.stderr or probe.stdout or "").strip()[:120])
        t_after = psql("SELECT count(*) FROM public.service_tickets")
        o_after = psql("SELECT count(*) FROM public.service_maintenance_occurrences")
        rec("F1 spoof creates no records", (t_before.stdout or "").strip() == (t_after.stdout or "").strip()
            and (o_before.stdout or "").strip() == (o_after.stdout or "").strip(),
            f"tickets {t_before.stdout.strip()}->{t_after.stdout.strip()} occ {o_before.stdout.strip()}->{o_after.stdout.strip()}")

        # Governed chain (SECURITY DEFINER, as owner/scheduler) still runs.
        chain = psql(f"SELECT admin_private.generate_one_coverage_occurrence({cov_row}, 1, '2026-12-25', '66666666-6666-6666-6666-666666666666', 'admin')")
        rec("F1 governed chain creates occurrence", chain.returncode == 0 and bool((chain.stdout or "").strip()),
            (chain.stderr or chain.stdout or "").strip()[:120])
        o_made = psql("SELECT count(*) FROM public.service_maintenance_occurrences WHERE coverage_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' AND sequence=1")
        rec("F1 chain wrote occurrence row", (o_made.stdout or "").strip() == "1", (o_made.stdout or o_made.stderr or "").strip()[:80])
        t_made = psql("SELECT count(*) FROM public.service_tickets WHERE maintenance_type='preventive' AND title LIKE 'Preventive%'")
        rec("F1 chain wrote preventive ticket", (t_made.stdout or "").strip() == "1", (t_made.stdout or t_made.stderr or "").strip()[:80])
        aud = psql("SELECT count(*) FROM public.service_workflow_audit WHERE action='coverage_occurrence_generated' AND actor_role='admin'")
        rec("F1 chain preserved actor role", (aud.stdout or "").strip() == "1", (aud.stdout or aud.stderr or "").strip()[:80])

        chain2 = psql(f"SELECT admin_private.generate_one_coverage_occurrence({cov_row}, 1, '2026-12-25', '66666666-6666-6666-6666-666666666666', 'admin')")
        rec("F1 chain repeat idempotent", chain2.returncode == 0 and '"created": false' in (chain2.stdout or ""),
            (chain2.stdout or chain2.stderr or "").strip()[:120])

        print(f"CLOSURE_BATTERY pass={PASS} fail={FAIL}")
        return 0 if FAIL == 0 else 1
    finally:
        run([str(PGBIN / "pg_ctl"), "-D", str(ART), "stop", "-m", "fast"])
        shutil.rmtree(ART, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
