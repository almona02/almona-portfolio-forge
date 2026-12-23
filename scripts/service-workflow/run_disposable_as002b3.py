#!/usr/bin/env python3
"""B3 TEST-ONLY. Creates a fresh PG17 cluster, loopback only, never accepts a DB URL.
Uses real pinned machine identity + B2 migrations and the existing B2 role/shape fixtures.
The legacy ticket/quote/coverage FK consumers here are intentionally minimal fixtures;
run the existing full B1/B2/coverage suites separately. No connected DB operations.
"""
from __future__ import annotations
import concurrent.futures as futures
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import sys

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts/service-workflow"
SQL = ROOT / "supabase/migrations"
PGBIN = Path(r"C:\Program Files\PostgreSQL\17\bin")
ENV = {k:v for k,v in os.environ.items() if not k.startswith("PG")}
ENV.update(PGCLIENTENCODING="UTF8", LC_ALL="C")
C1 = "c0000000-0000-0000-0000-000000000001"
C2 = "c0000000-0000-0000-0000-000000000002"
C3 = "c0000000-0000-0000-0000-000000000003"
P1 = "c1110000-0000-0000-0000-000000000001"
P2 = "c1110000-0000-0000-0000-000000000002"
P3 = "c1110000-0000-0000-0000-000000000003"
U = [f"5a1e0000-0000-0000-0000-{i:012d}" for i in range(1,11)]
SALES, SALES2, SUPPORT, ADMIN, TECH, CUSTOMER, NOMEM, REVOKED, SUPPORT2, ROLECHG = U
MIG = SQL / "20261223000000_as002b3_asset_party_relationship.sql"
PASS = 0
LEGACY_PINS = (
    ("public.register_machine_identity(text,text,text,text,text,boolean,date,boolean,text[],text,text,text,text,text)",
     "befbdc709f3e8b09121929df2d56e90a"),
    ("public.machine_duplicate_detect(text,text)", "641dff79adef65f9b071cb5fa7b9deff"),
)

def binary(name):
    found = shutil.which(name)
    if not found and (PGBIN / f"{name}.exe").exists():
        found = str(PGBIN / f"{name}.exe")
    if not found:
        raise RuntimeError(f"BLOCKED: PG17 executable missing: {name}")
    return found

def run(args, check=True):
    r = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", errors="replace", env=ENV, timeout=90)
    if check and r.returncode:
        raise RuntimeError(f"{Path(args[0]).name} rc={r.returncode}: {r.stderr[-1500:]}")
    return r

def run_pg_ctl(args, control_log):
    # On Windows the postmaster may inherit pg_ctl's pipe handles. Never
    # capture_output/PIPE for lifecycle commands; redirect to a real file.
    # -l separately captures the server log, even after pg_ctl exits.
    with control_log.open("ab") as output:
        subprocess.run(args, stdin=subprocess.DEVNULL, stdout=output,
                       stderr=subprocess.STDOUT, env=ENV, timeout=60, check=True)


def quote(s):
    return "'" + s.replace("'", "''") + "'"

def actor(uid, sql, role="authenticated", jwt="{}"):
    return f"SET ROLE {role}; SET app.as002b2_uid={quote(uid)}; SET app.as002b2_jwt={quote(jwt)}; {sql}"

def register(uid, key, serial, center=C1, party=P1, brand="YILMAZ", model="DC 550", expected=None):
    args = [center,party,brand,model,serial,"owner",key,expected or uid]
    return "SELECT public.register_service_customer_asset(" + ",".join(map(quote,args)) + ",'2026-12-01','2026-12-02','2027-12-01')"

def old_register(serial):
    return f"SELECT public.register_machine_identity('Legacy machine','DC 550',{quote(serial)},p_brand=>'YILMAZ')"

def ok(name, condition):
    global PASS
    if not condition: raise AssertionError(name)
    PASS += 1
    print("PASS",name,flush=True)

def battery(port, name, prod=False, ext=False):
    prefix = [binary("psql"),"-X","-qAt","-h","127.0.0.1","-p",str(port),"-U","postgres",
              "-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose"]
    def p(sql, check=True, db=name):
        return run(prefix+["-d",db,"-c",sql],check)
    def file(path):
        return run(prefix+["-d",name,"-f",str(path)])
    def value(sql):
        return p(sql).stdout.strip()
    def deny(label, sql, code):
        r=p(sql,False)
        ok(label,r.returncode!=0 and f"ERROR:  {code}:" in r.stderr)
    def counts():
        return value("SELECT jsonb_build_array((SELECT count(*) FROM machines),(SELECT count(*) FROM asset_party_relationship),(SELECT count(*) FROM asset_party_relationship_audit),(SELECT count(*) FROM auth.users),(SELECT count(*) FROM admin_private.as002b3_serial_reservation))")
    p(f"CREATE DATABASE {name}",db="postgres")
    file(SCRIPTS/"disposable_as002b2_base.sql")
    p("ALTER ROLE service_role BYPASSRLS; GRANT USAGE ON SCHEMA auth TO anon,service_role")
    if prod: file(SCRIPTS/"disposable_as002b2_shape_production_enum.sql")
    if ext: file(SCRIPTS/"disposable_as002b2_shape_extensions.sql")
    else: p("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    p("""CREATE TABLE public.service_tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
       user_id uuid REFERENCES auth.users(id), machine_serial_number text,machine_model text,updated_at timestamptz);
       """)
    if prod:
        p("""CREATE TABLE public.machines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,model text NOT NULL,
        serial_number text NOT NULL UNIQUE,owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
        purchase_date date,warranty_expiry date,created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),
        installation_date date,warranty_valid boolean DEFAULT false,photo_urls text[])""")
    file(SQL/"20261111180000_machine_identity_pr1.sql")
    file(SQL/"20261111190000_machine_identity_missing_serial_plate_evidence.sql")
    p("""CREATE TABLE public.quotes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),machine_id uuid REFERENCES public.machines(id));
      CREATE TABLE public.service_machine_coverages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),machine_id uuid REFERENCES public.machines(id));""")
    file(SQL/"20261222000000_as002b2_service_customer_party.sql")
    file(SQL/"20261222010000_as002b2_stale_revision_pt409.sql")
    file(SCRIPTS/"disposable_as002b2_seed.sql")
    p(f"""INSERT INTO public.service_customer_parties(id,service_center_id,customer_type,display_name,created_by_employee_id)
       VALUES ('{P1}','{C1}','company','Synthetic A','{ADMIN}'),('{P2}','{C2}','company','Synthetic B','{ADMIN}'),
       ('{P3}','{C3}','company','Synthetic inactive','{ADMIN}');
       INSERT INTO public.machines(id,name,model,serial_number,owner_id) VALUES
       ('10000000-0000-4000-8000-000000000001','Legacy','DC','LEGACY-SERIAL','{CUSTOMER}');
       INSERT INTO public.service_tickets(id,user_id) VALUES ('20000000-0000-4000-8000-000000000001','{CUSTOMER}');
       """)
    before_legacy=value("SELECT row_to_json(m)::text FROM machines m WHERE id='10000000-0000-4000-8000-000000000001'")
    # Exercise actual stored LF and CRLF function bodies, independent of checkout
    # settings. Only CRLF is normalized by the migration, not arbitrary whitespace.
    for signature, digest in LEGACY_PINS:
        line_end = r"E'\r\n'" if prod else r"E'\n'"
        p(f"""DO $fixture$ DECLARE f record; BEGIN
          SELECT oid, prosrc INTO STRICT f FROM pg_proc WHERE oid=to_regprocedure({quote(signature)});
          EXECUTE replace(pg_get_functiondef(f.oid), f.prosrc,
            replace(replace(f.prosrc, E'\\r\\n', E'\\n'), E'\\n', {line_end}));
        END $fixture$""")
        ok(name+": normalized legacy pin "+signature,
           value(f"""SELECT md5(replace(prosrc,E'\\r\\n',E'\\n'))={quote(digest)}
             AND (position(E'\\r\\n' in prosrc)>0)={str(prod).lower()}
           FROM pg_proc WHERE oid=to_regprocedure({quote(signature)})""")=="t")

    # A body edit other than CRLF must still fail closed, before any effects.
    signature, digest = LEGACY_PINS[0]
    marker = "\n-- B3 verifier intentionally changed body\n"
    p(f"""DO $fixture$ DECLARE f record; BEGIN
      SELECT oid, prosrc INTO STRICT f FROM pg_proc WHERE oid=to_regprocedure({quote(signature)});
      EXECUTE replace(pg_get_functiondef(f.oid), f.prosrc, f.prosrc || {quote(marker)});
    END $fixture$""")
    drift=run(prefix+["-d",name,"-f",str(MIG)],False)
    ok(name+": changed legacy body still rejected",drift.returncode!=0 and "legacy definition drift" in drift.stderr)
    ok(name+": body drift leaves no relationship table",value("SELECT to_regclass('public.asset_party_relationship') IS NULL")=="t")
    p(f"""DO $fixture$ DECLARE f record; BEGIN
      SELECT oid, prosrc INTO STRICT f FROM pg_proc WHERE oid=to_regprocedure({quote(signature)});
      EXECUTE replace(pg_get_functiondef(f.oid), f.prosrc, replace(f.prosrc,{quote(marker)},''));
    END $fixture$""")
    ok(name+": exact body restored",
       value(f"""SELECT md5(replace(prosrc,E'\\r\\n',E'\\n'))={quote(digest)}
           FROM pg_proc WHERE oid=to_regprocedure({quote(signature)})""")=="t")
    # A novel FK must cause the entire transaction to roll back, not silently enable it.
    p("CREATE TABLE public.unreviewed_asset_consumer(id uuid REFERENCES public.machines(id))")
    probe=run(prefix+["-d",name,"-f",str(MIG)],False)
    ok(name+": unknown legacy FK stops migration",probe.returncode!=0 and "unreviewed machine FK consumer" in probe.stderr)
    ok(name+": failed migration rolled back",value("SELECT to_regclass('public.asset_party_relationship') IS NULL")=="t")
    p("DROP TABLE public.unreviewed_asset_consumer")
    file(MIG)
    ok(name+": legacy row untouched", before_legacy == value("SELECT (to_jsonb(m)-'as002b3_center_id')::text FROM machines m WHERE id='10000000-0000-4000-8000-000000000001'") or json.loads(before_legacy)==json.loads(value("SELECT (to_jsonb(m)-'as002b3_center_id')::text FROM machines m WHERE id='10000000-0000-4000-8000-000000000001'")))
    baseline=json.loads(counts())
    a=json.loads(value(actor(SALES,register(SALES,"first","B3-SERIAL-1"))))
    mid=a["machine_id"]
    after=json.loads(counts())
    ok(name+": one machine relationship audit; no account",after[:4]==[baseline[0]+1,baseline[1]+1,baseline[2]+1,baseline[3]])
    ok(name+": authoritative customer center actor and inactive warranty",
       value(f"""SELECT (m.owner_id IS NULL AND m.warranty_valid=false AND m.as002b3_center_id='{C1}'
       AND r.party_id='{P1}' AND r.created_by_employee_id='{SALES}' AND h.actor_id='{SALES}' AND h.actor_role='sales_rep')
       FROM machines m JOIN asset_party_relationship r ON r.machine_id=m.id
       JOIN asset_party_relationship_audit h ON h.relationship_id=r.id WHERE m.id='{mid}'""")=="t")
    snapshot=counts()
    ok(name+": identical lost-response retry",json.loads(value(actor(SALES,register(SALES,"first","B3-SERIAL-1"))))==a and counts()==snapshot)
    ok(name+": durable receipt recovery",json.loads(value(actor(SALES,"SELECT public.get_service_asset_registration('first')")))==a)
    ok(name+": no other employee receipt",value(actor(SUPPORT,"SELECT public.get_service_asset_registration('first') IS NULL"))=="t")
    deny(name+": changed key payload rejected",actor(SALES,register(SALES,"first","B3-SERIAL-1",model="different")),"PT409")
    deny(name+": known serial collision rejected",actor(SUPPORT,register(SUPPORT,"collision","B3-SERIAL-1")),"PT409")
    deny(name+": legacy exact unknown-brand collision rejected",actor(SALES,register(SALES,"legacy","LEGACY-SERIAL")),"PT409")
    deny(name+": role spoof expected employee mismatch",actor(SALES,register(SALES,"spoof","NEW",expected=SUPPORT)),"42501")
    for uid in [CUSTOMER,TECH,NOMEM,REVOKED,SALES2,SUPPORT2]:
        deny(name+": denied actor "+uid[-2:],actor(uid,register(uid,"denied","NEW")),"42501")
    deny(name+": inactive center",actor(SALES,register(SALES,"inactive","NEW",C3,P3)),"42501")
    deny(name+": foreign party under own center",actor(SALES,register(SALES,"foreign","NEW",C1,P2)),"P0002")
    deny(name+": anonymous auth",actor(SALES,register(SALES,"anonymous","NEW"),jwt='{"is_anonymous":true}'),"42501")
    deny(name+": anonymous role",actor(SALES,register(SALES,"anonymous","NEW"),role="anon"),"42501")
    deny(name+": service_role RPC",actor(SALES,register(SALES,"service","NEW"),role="service_role"),"42501")
    ok(name+": failed attempts leave all counts unchanged",counts()==snapshot)
    ok(name+": authorized list",json.loads(value(actor(SUPPORT,f"SELECT public.list_service_customer_assets('{C1}','{P1}')")))==[a])
    deny(name+": cross-center list",actor(SALES2,f"SELECT public.list_service_customer_assets('{C1}','{P1}')"),"42501")
    ok(name+": even support in another center cannot raw read asset",value(actor(SUPPORT2,f"SELECT count(*) FROM machines WHERE id='{mid}'"))=="0")
    ok(name+": owner legacy visibility preserved",value(actor(CUSTOMER,"SELECT count(*) FROM machines WHERE owner_id=auth.uid()"))=="1")
    ok(name+": global legacy duplicate search omits B3",len(json.loads(value(actor(SUPPORT2,"SELECT public.machine_duplicate_detect('B3-SERIAL-1','YILMAZ')")))["staff_matches"])==0)
    ok(name+": own party check returns canonical UUID",json.loads(value(actor(SUPPORT,f"SELECT public.check_service_asset_serial('{C1}','{P1}','B3-SERIAL-1')")))["asset"]["machine_id"]==mid)
    foreign=json.loads(value(actor(SALES2,f"SELECT public.check_service_asset_serial('{C2}','{P2}','B3-SERIAL-1')")))
    ok(name+": foreign match generic only",foreign.get("state")=="review_required" and set(foreign)=={"state","advisory"})
    for role in ["anon","authenticated","service_role"]:
        for table in ["asset_party_relationship","asset_party_relationship_audit"]:
            ok(name+": effective privileges absent "+role+" "+table,value(f"""SELECT NOT EXISTS(
            SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS x(p)
            WHERE has_table_privilege('{role}','public.{table}',p))
            AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS x(p)
            WHERE has_any_column_privilege('{role}','public.{table}',p))""")=="t")
    for signature in [
        "public.list_service_customer_assets(uuid,uuid,integer,integer)",
        "public.check_service_asset_serial(uuid,uuid,text)",
        "public.get_service_asset_registration(text)",
        "public.register_service_customer_asset(uuid,uuid,text,text,text,text,text,uuid,date,date,date)"
    ]:
        ok(name+": authenticated-only EXECUTE "+signature,value(f"""SELECT
        has_function_privilege('authenticated','{signature}','EXECUTE')
        AND NOT has_function_privilege('anon','{signature}','EXECUTE')
        AND NOT has_function_privilege('service_role','{signature}','EXECUTE')
        AND NOT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
        WHERE p.oid=to_regprocedure('{signature}') AND a.grantee=0 AND a.privilege_type='EXECUTE')""")=="t")
    deny(name+": legacy direct insertion cannot duplicate B3",actor(CUSTOMER,f"INSERT INTO machines(name,model,serial_number,owner_id) VALUES('Legacy','DC','B3-SERIAL-1','{CUSTOMER}')"),"PT409")
    deny(name+": legacy RPC cannot duplicate B3",actor(CUSTOMER,old_register("B3-SERIAL-1")),"PT409")
    deny(name+": known UUID cannot link via legacy ticket RPC",actor(SUPPORT,f"SELECT public.link_ticket_machine('20000000-0000-4000-8000-000000000001','{mid}')"),"42501")
    deny(name+": service role cannot mint B3 marker",actor(SALES,f"INSERT INTO machines(name,model,serial_number,as002b3_center_id) VALUES('Illegal','DC','ILLEGAL','{C1}')",role="service_role"),"42501")
    for table in ["quotes","service_machine_coverages"]:
        deny(name+": legacy "+table+" denied",f"INSERT INTO {table}(machine_id) VALUES('{mid}')","42501")
    deny(name+": privileged update cannot alter B3",f"UPDATE machines SET name='bad' WHERE id='{mid}'","42501")
    deny(name+": immutable history",f"DELETE FROM asset_party_relationship WHERE machine_id='{mid}'","42501")
    # Forced audit error proves transaction atomicity, including serial reservation.
    p("CREATE FUNCTION public.b3_test_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture fault'; END $$; CREATE TRIGGER b3_fault BEFORE INSERT ON asset_party_relationship_audit FOR EACH ROW EXECUTE FUNCTION public.b3_test_fault()")
    b=counts();deny(name+": forced audit failure",actor(SALES,register(SALES,"fault","FAULT-SERIAL")),"P0001")
    ok(name+": fault leaves no partial record",counts()==b)
    p("DROP TRIGGER b3_fault ON asset_party_relationship_audit; DROP FUNCTION public.b3_test_fault()")
    # Genuine concurrent sessions, same actor + key.
    with futures.ThreadPoolExecutor(max_workers=2) as pool:
        both=list(pool.map(lambda _: p(actor(SALES,register(SALES,"parallel","B3-PARALLEL"))),range(2)))
    ok(name+": concurrent same key returns same machine",json.loads(both[0].stdout)==json.loads(both[1].stdout))
    ok(name+": parallel persisted one",value("SELECT count(*) FROM machines WHERE serial_canonical='B3-PARALLEL'")=="1")
    # Competing legacy writer and B3 writer. Exactly one winner regardless of lock order.
    with futures.ThreadPoolExecutor(max_workers=2) as pool:
        competing=list(pool.map(lambda sql:p(sql,False),[
           actor(SALES,register(SALES,"race","B3-RACE")),
           actor(CUSTOMER,old_register("B3-RACE"))]))
    ok(name+": legacy/B3 race one success",sum(r.returncode==0 for r in competing)==1 and all(r.returncode==0 or "ERROR:  PT409:" in r.stderr for r in competing))
    ok(name+": no duplicate race row",value("SELECT count(*) FROM machines WHERE serial_canonical='B3-RACE'")=="1")
    p(actor(SUPPORT,register(SUPPORT,"support","SUPPORT-SERIAL")))
    p(actor(ADMIN,register(ADMIN,"admin","ADMIN-SERIAL")))
    sep=json.loads(value(actor(SALES,register(SALES,"similar","B3SERIAL1"))))
    ok(name+": separator-only distinct advisory",sep["identity_review_status"]=="duplicate_review" and sep["machine_id"]!=mid)
    ok(name+": legacy owner still uses existing registration",json.loads(value(actor(CUSTOMER,old_register("LEGACY-NEW"))))["machine_id"]!="")
    p(f"UPDATE service_center_memberships SET status='revoked' WHERE profile_id='{SALES}' AND service_center_id='{C1}'")
    deny(name+": revoked employee cannot obtain receipt",actor(SALES,"SELECT public.get_service_asset_registration('first')"),"42501")

def main():
    for name in ("initdb","pg_ctl","psql","postgres"): binary(name)
    if " 17." not in run([binary("postgres"),"--version"]).stdout:
        raise RuntimeError("BLOCKED: PG17 required")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
    with tempfile.TemporaryDirectory(prefix="as002b3-disposable-") as tmp:
        data=Path(tmp)/"data"; log=Path(tmp)/"postgres.log"
        run([binary("initdb"),"-D",str(data),"-U","postgres","-A","trust","--no-locale","-E","UTF8"])
        options=f"-h 127.0.0.1 -p {port} -c fsync=off" + (" -c unix_socket_directories=''" if os.name != "nt" else "")
        control_log=Path(tmp)/"pg_ctl.log"
        ctl=[binary("pg_ctl"),"-D",str(data)]
        try:
            print("Starting disposable PG17 (loopback)",flush=True)
            run_pg_ctl(ctl+["-l",str(log),"-o",options,"-t","40","-w","start"],control_log)
            for shape,prod,ext in [("b3_staging",False,False),("b3_production",True,False),("b3_extensions",False,True)]:
                battery(port,shape,prod,ext)
        except Exception:
            for path in (control_log,log):
                if path.exists():
                    print(f"{path.name}: {path.read_text(encoding='utf-8',errors='replace')[-2000:]}",file=sys.stderr)
            raise
        finally:
            # Includes partial startup failures. Never treat a failed stop as
            # a successful rehearsal, or leave a started disposable cluster idle.
            status=run(ctl+["status"],False)
            if status.returncode==0:
                run_pg_ctl(ctl+["-m","immediate","-t","40","-w","stop"],control_log)
                status=run(ctl+["status"],False)
            if status.returncode!=3:
                raise RuntimeError(f"Disposable shutdown not confirmed (pg_ctl status rc={status.returncode})")
    print(f"AS002B3_DISPOSABLE pass={PASS} fail=0")

if __name__=="__main__":
    try: main()
    except Exception as e:
        print(f"AS002B3_DISPOSABLE BLOCKED/FAIL: {e}",file=sys.stderr)
        sys.exit(1)
