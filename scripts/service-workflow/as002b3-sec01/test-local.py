#!/usr/bin/env python3
"""Disposable native PostgreSQL 16/17 containment regression; no remote DSN.

Run on Linux/macOS as non-root with initdb/pg_ctl/psql installed. The only
database endpoint is a private Unix-domain socket with TCP disabled. With
--single-user no server listener or client socket is used. The two function definitions and the backup table DDL are extracted from hashed,
unchanged repository sources, not replaced by stubs.
"""
import argparse
from types import SimpleNamespace
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
MIG = ROOT / "supabase/migrations/20261230010000_as002b3_legacy_backup_rpc_containment.sql"
SOURCES = {
    "007_supabase_fabricator_schema.sql": "c78ddeb566d4e8e45846db205a91bf1a67f00336decf81e5aa38cdd3ea4413f8",
    "011_fix_security_warnings.sql": "337fa59a6c2b1bc2d517bb4bb4423047d977b4452fa19538703000e08708e519",
}
NAMES = ("create_fabricator_backup", "restore_fabricator_backup")
SIGS = ("public.create_fabricator_backup(uuid,text,text,text,text[])",
        "public.restore_fabricator_backup(uuid,uuid,text)")
BODY_SHA256 = ('4c80f00b5ad3a7493b84cb92b430162fe257a3a227098d98834f4713b2c9c522',
               '61d57e40ca619a99f70e992a50f54b350e54c20f77c95531c88f9b96b4d9d465')
# Legacy database compatibility pins: retained to match the applied migration.
BODY_MD5 = ("06945afa41b1e7a55b0dd4c0500a0011", "6f0e21991690927052e89d49aee0cf01")
API = ("anon", "authenticated", "service_role", "authenticator")
ACTOR = "10000000-0000-4000-8000-000000000001"
SNAP = "20000000-0000-4000-8000-000000000001"
ASSET = "30000000-0000-4000-8000-000000000001"
CREATE = f"SELECT public.create_fabricator_backup('{ACTOR}'::uuid,'sec01');"
RESTORE = f"SELECT public.restore_fabricator_backup('{ACTOR}'::uuid,'{SNAP}'::uuid);"
CREATE_FULL = f"SELECT public.create_fabricator_backup('{ACTOR}'::uuid,'sec01','manual',NULL,ARRAY['fabricator_profiles']);"
RESTORE_FULL = f"SELECT public.restore_fabricator_backup('{ACTOR}'::uuid,'{SNAP}'::uuid,'append');"
PASSED = 0


def check(name, condition):
    global PASSED
    if not condition:
        raise AssertionError(name)
    PASSED += 1
    print("PASS", name, flush=True)


def source(root, name):
    raw = (root / "migrations" / name).read_bytes().replace(b"\r\n", b"\n")
    if hashlib.sha256(raw).hexdigest() != SOURCES[name]:
        raise AssertionError("pinned source mismatch: " + name)
    return raw.decode("utf-8")


def definitions(root):
    old = source(root, "007_supabase_fabricator_schema.sql")
    fixed = source(root, "011_fix_security_warnings.sql")
    table_sql = []
    for name in ("fabricator_backup_snapshots", "fabricator_backup_operations"):
        m = re.search(r"CREATE TABLE IF NOT EXISTS public\." + name + r" \(.*?\n\);", old, re.S)
        if not m:
            raise AssertionError("missing pinned table DDL")
        table_sql.append(m[0])
    function_sql = []
    for name, pinned in zip(NAMES, BODY_SHA256):
        m = re.search(r"CREATE OR REPLACE FUNCTION public\." + name + r"\(.*?\bAS \$\$(.*?)\$\$;", fixed, re.S)
        if not m or hashlib.sha256(m[1].encode()).hexdigest() != pinned:
            raise AssertionError("missing pinned function body")
        function_sql.append(m[0])
    return "\n".join(table_sql), "\n".join(function_sql)


def run(args, env, *, input=None, required=True, timeout=60):
    p = subprocess.run([str(x) for x in args], env=env, input=input, text=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    if required and p.returncode:
        raise RuntimeError(f"{Path(str(args[0])).name} rc={p.returncode}: {p.stderr[-2500:]}")
    return p


class Cluster:
    def __init__(self, td, server_bin, client, libdir, single_user=False, bootstrap="postgres"):
        self.td = Path(td)
        self.server_bin = server_bin
        self.client = client
        self.single_user = single_user
        self.bootstrap = bootstrap
        self.env = {"PATH": str(server_bin) + os.pathsep + os.defpath, "HOME": td, "LC_ALL": "C",
                    "TMPDIR": td}
        if libdir:
            self.env["LD_LIBRARY_PATH"] = str(libdir)
        self.data = self.td / "data"
        self.sock = self.td / "sock"
        self.sock.mkdir(mode=0o700)
        self.db = "postgres"

    def server(self, args, **kwargs):
        return run([self.server_bin / args[0], *args[1:]], self.env, **kwargs)

    def start(self):
        self.server(["initdb", "-D", self.data, "-U", self.bootstrap, "--auth=trust",
                     "--no-locale", "--encoding=UTF8"], timeout=90)
        if self.single_user:
            # Standalone native backend has no listener and no client socket.
            print("MODE native single-user backend (no network or psql transport)", flush=True)
            check("isolated.no-server-listener", not (self.data / "postmaster.pid").exists())
        else:
            self.server(["pg_ctl", "-D", self.data, "-l", self.td / "postmaster.log", "-w", "start",
                         "-o", f"-c listen_addresses='' -c unix_socket_directories={self.sock} -c unix_socket_permissions=0700"])
            check("isolated.server-tcp-disabled", self.sql("SELECT current_setting('listen_addresses')='';") == "t")
        print(self.sql("SHOW server_version;"), flush=True)
        check("isolated.owner-and-version", self.sql(
            f"SELECT current_user='{self.bootstrap}' AND current_setting('server_version_num')::int BETWEEN 160000 AND 179999;") == "t")
        self.sql("""
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator NOLOGIN NOINHERIT;
CREATE ROLE sec01_other NOLOGIN;
GRANT anon, authenticated, service_role TO authenticator WITH INHERIT FALSE;
""")
        if self.bootstrap != "postgres":
            self.sql("CREATE ROLE postgres LOGIN NOSUPERUSER BYPASSRLS CREATEDB CREATEROLE; GRANT anon, authenticated, service_role, authenticator TO postgres;")

    def stop(self):
        if (self.data / "postmaster.pid").exists():
            self.server(["pg_ctl", "-D", self.data, "-w", "stop", "-m", "fast"], required=False)

    def psql(self, sql, required=True):
        if self.single_user:
            # -j reads SQL through EOF; the backend reports SQL errors in stderr
            # but may exit 0. Derive the test status from the actual server log.
            # Every fixture command returns at most one scalar/text result.
            # The standalone frontend splits input on blank lines, even inside
            # dollar quotes. Encode the literal content losslessly as an E-string;
            # this preserves exact SQL function bodies (asserted by MD5 below).
            def encode_literal(match):
                body = match[2].replace("\\", "\\\\").replace("'", "''").replace("\n", "\\n")
                return "E'" + body + "'"
            transport = re.sub(r"(\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$)(.*?)\1",
                               encode_literal, sql, flags=re.S)
            p = self.server(["postgres", "--single", "-j", "-D", self.data,
                             "-c", "log_error_verbosity=verbose", self.db],
                            input=transport.rstrip() + "\n", required=False)
            rc = p.returncode or int(bool(re.search(r"\b(?:ERROR|FATAL|PANIC):\s+[0-9A-Z]{5}:", p.stderr)))
            values = re.findall(r'^\t 1: [^\n]*? = "(.*)"\t\(typeid = ', p.stdout, re.M)
            if required and rc:
                raise RuntimeError("native single-user SQL failed: " + p.stderr[-2500:])
            return SimpleNamespace(returncode=rc, stdout="\n".join(values), stderr=p.stderr)
        return run([self.client, "-X", "--no-password", "-h", self.sock, "-p", "5432",
                    "-U", self.bootstrap, "-d", self.db, "-v", "ON_ERROR_STOP=1",
                    "-v", "VERBOSITY=verbose", "-qAt"], self.env, input=sql, required=required)

    def sql(self, sql):
        return self.psql(sql).stdout.strip()

    def database(self, name):
        assert re.fullmatch(r"[a-z0-9_]+", name)
        self.db = "postgres"
        self.sql("CREATE DATABASE " + name + ";")
        self.db = name
        self.sql("""
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role, authenticator;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
 GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE FUNCTION public.sec01_unrelated() RETURNS integer LANGUAGE sql AS 'SELECT 7';
CREATE TABLE public.sec01_unrelated_data(id integer PRIMARY KEY);
INSERT INTO public.sec01_unrelated_data VALUES (1);
GRANT SELECT ON public.sec01_unrelated_data TO authenticated;
""")

    def apply(self, required=True):
        return self.psql(MIG.read_text(encoding="utf-8"), required=required)

    def catalog(self):
        return self.sql("""
SELECT coalesce(jsonb_agg(jsonb_build_array(p.proname,
 pg_get_function_identity_arguments(p.oid),pg_get_functiondef(p.oid),p.proacl::text,
 pg_get_userbyid(p.proowner)) ORDER BY p.proname,pg_get_function_identity_arguments(p.oid)),'[]'::jsonb)
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN
 ('create_fabricator_backup','restore_fabricator_backup','sec01_unrelated');
""")

    def bodies(self):
        return self.sql("""
SELECT jsonb_agg(jsonb_build_array(pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner))
 ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid
WHERE n.nspname='public' AND p.proname IN ('create_fabricator_backup','restore_fabricator_backup');
""")

    def data_state(self):
        return self.sql("""
SELECT jsonb_build_array(
 (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.fabricator_backup_snapshots t),
 (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.fabricator_backup_operations t),
 (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.fabricator_profiles t),
 (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.sec01_unrelated_data t));
""")

    def setup(self, name, tables, funcs, compatible_default=False):
        self.database(name)
        self.sql(f"""
CREATE TABLE public.profiles(id uuid PRIMARY KEY);
CREATE TABLE public.fabricator_profiles(id uuid PRIMARY KEY,user_id uuid NOT NULL,label text NOT NULL);
INSERT INTO public.profiles VALUES ('{ACTOR}');
{tables}
{funcs}
ALTER TABLE public.fabricator_backup_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fabricator_backup_operations ENABLE ROW LEVEL SECURITY;
GRANT EXECUTE ON FUNCTION {SIGS[0]},{SIGS[1]} TO PUBLIC, anon, authenticated, service_role;
""")
        if compatible_default:
            self.sql("ALTER TABLE public.fabricator_backup_snapshots ALTER COLUMN snapshot_data SET DEFAULT '{}'::jsonb;")
        self.sql(f"""
INSERT INTO public.fabricator_backup_snapshots
 (id,user_id,snapshot_name,snapshot_type,tables_included,snapshot_data,status,completed_at)
 VALUES ('{SNAP}','{ACTOR}','sec01-trusted-fixture','manual',ARRAY['fabricator_profiles'],
 jsonb_build_object('fabricator_profiles',jsonb_build_array(jsonb_build_object(
 'id','{ASSET}','user_id','{ACTOR}','label','synthetic'))),'completed',now());
""")

    def unchanged_on_rejection(self, name, sql, expected):
        self.sql(sql)
        before = self.catalog()
        p = self.apply(required=False)
        check(name + ".stop", p.returncode != 0 and expected in p.stderr)
        check(name + ".atomic", self.catalog() == before)


def effective(c, role, sig):
    return c.sql(f"SELECT has_function_privilege('{role}','{sig}','EXECUTE');")


def negative_call(c, role, sql, name):
    p = c.psql(f"SET ROLE {role};\n{sql}", required=False)
    check(f"denied.{role}.{name}", p.returncode != 0 and "42501" in p.stderr
          and "permission denied for function " in p.stderr)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source-root", type=Path, default=ROOT)
    parser.add_argument("--pg-bin", type=Path, required=True, help="native server bin directory")
    parser.add_argument("--single-user", action="store_true", help="offline standalone native backend; no socket or psql transport")
    parser.add_argument("--psql", type=Path, help="native psql binary (may be separate)")
    parser.add_argument("--server-lib-dir", type=Path, help="explicit bundled shared library directory, if needed")
    args = parser.parse_args()
    if os.name != "posix" or os.getuid() == 0:
        raise SystemExit("Use an unprivileged POSIX host or WSL; private Unix sockets required.")
    server_bin = args.pg_bin.resolve()
    client = (args.psql or server_bin / "psql").resolve()
    libdir = args.server_lib_dir.resolve() if args.server_lib_dir else None
    tables, funcs = definitions(args.source_root.resolve())
    check("pinned.historical-source-and-function-hashes", True)
    with tempfile.TemporaryDirectory(prefix="sec01-") as td:
        c = Cluster(td, server_bin, client, libdir, args.single_user)
        try:
            c.start()
            c.database("absent")
            before = c.catalog()
            c.apply()
            check("staging.absent-no-creation", c.catalog() == before)
            c.apply()
            check("staging.absent-rerun", c.catalog() == before)

            c.setup("production", tables, funcs)
            check("fixture.real-body-hashes", c.sql("""
SELECT string_agg(md5(prosrc),',' ORDER BY proname) FROM pg_proc
WHERE oid IN ('public.create_fabricator_backup(uuid,text,text,text,text[])'::regprocedure,
 'public.restore_fabricator_backup(uuid,uuid,text)'::regprocedure);
""") == ",".join(BODY_MD5))
            check("fixture.api-execute-precondition", all(effective(c, r, sig) == "t" for r in API for sig in SIGS))
            check("fixture.production-nonnull-no-default", c.sql("""
SELECT attnotnull AND NOT atthasdef FROM pg_attribute
WHERE attrelid='public.fabricator_backup_snapshots'::regclass AND attname='snapshot_data';
""") == "t")
            before = c.data_state()
            # Known historical create defect: the actual source omits a required field.
            p = c.psql(CREATE_FULL, required=False)
            check("owner.create-existing-23502-before", p.returncode != 0 and "23502" in p.stderr)
            check("owner.create-existing-no-residue-before", c.data_state() == before)
            body_before = c.bodies()
            c.apply()
            check("production.no-data-change", c.data_state() == before)
            check("production.literal-definitions-owner-preserved", c.bodies() == body_before)
            check("production.owner-only-explicit-acl", c.sql("""
SELECT NOT EXISTS(SELECT 1 FROM pg_proc p
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 WHERE p.oid IN ('public.create_fabricator_backup(uuid,text,text,text,text[])'::regprocedure,
 'public.restore_fabricator_backup(uuid,uuid,text)'::regprocedure) AND a.grantee<>p.proowner);
""") == "t")
            for r in API:
                for sig, short in zip(SIGS, ("create", "restore")):
                    check(f"effective.{r}.{short}", effective(c, r, sig) == "f")
                for sql, name in ((CREATE, "create.default"), (CREATE_FULL, "create.full"),
                                  (RESTORE, "restore.default"), (RESTORE_FULL, "restore.full")):
                    negative_call(c, r, sql, name)
            check("production.denials-no-residue", c.data_state() == before)
            check("production.owner-execute-retained", all(effective(c, "postgres", sig) == "t" for sig in SIGS))
            check("production.unrelated-acl-retained", effective(c, "authenticated", "public.sec01_unrelated()") == "t"
                  and c.sql("SELECT has_table_privilege('authenticated','public.sec01_unrelated_data','SELECT');") == "t")
            p = c.psql(CREATE_FULL, required=False)
            check("owner.create-existing-23502-after", p.returncode != 0 and "23502" in p.stderr)
            check("owner.create-existing-no-residue-after", c.data_state() == before)
            check("owner.trusted-fixture-restore", c.sql(RESTORE_FULL) == "1")
            check("owner.trusted-fixture-restored-row", c.sql("SELECT count(*) FROM public.fabricator_profiles;") == "1")
            after = c.catalog()
            data = c.data_state()
            c.apply()
            check("production.rerun-catalog-identical", c.catalog() == after)
            check("production.rerun-data-identical", c.data_state() == data)

            # A hypothetical compatibility fixture isolates the ACL change from
            # the original missing default; this is NOT the observed live shape.
            c.setup("compatible", tables, funcs, compatible_default=True)
            c.sql(f"INSERT INTO public.fabricator_profiles VALUES ('{ASSET}','{ACTOR}','synthetic');")
            check("compat.owner-create-before", bool(re.fullmatch(r"[0-9a-f-]{36}", c.sql(CREATE_FULL))))
            c.apply()
            check("compat.owner-create-after", bool(re.fullmatch(r"[0-9a-f-]{36}", c.sql(CREATE_FULL))))
            check("compat.owner-restore-after", c.sql(f"SELECT public.restore_fabricator_backup('{ACTOR}','{SNAP}','replace');") == "1")

            cases = [
                ("partial", f"DROP FUNCTION {SIGS[1]};", "unexpected legacy RPC signature"),
                ("overload", "CREATE FUNCTION public.create_fabricator_backup() RETURNS integer LANGUAGE sql AS 'SELECT 1';",
                 "unexpected legacy RPC signature"),
                ("body", f"""CREATE OR REPLACE FUNCTION public.restore_fabricator_backup(
 p_user_id uuid,p_snapshot_id uuid,p_restore_mode text DEFAULT 'merge')
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
 AS $$ BEGIN RETURN 0; END; $$;""", "definition or metadata drift"),
                ("default_drift", f"CREATE OR REPLACE FUNCTION public.restore_fabricator_backup(p_user_id uuid, p_snapshot_id uuid, p_restore_mode text DEFAULT 'append') RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$" + re.search(r"CREATE OR REPLACE FUNCTION public\.restore_fabricator_backup\(.*?\bAS \$\$(.*?)\$\$;", funcs, re.S)[1] + "$$;", "definition or metadata drift"),
                ("config", f"ALTER FUNCTION {SIGS[0]} SET search_path=pg_catalog;", "definition or metadata drift"),
                ("owner", f"ALTER FUNCTION {SIGS[1]} OWNER TO sec01_other;", "definition or metadata drift"),
                ("unknownacl", f"GRANT EXECUTE ON FUNCTION {SIGS[1]} TO sec01_other;", "unexpected legacy RPC ACL"),
                ("grantoption", f"GRANT EXECUTE ON FUNCTION {SIGS[0]} TO authenticated WITH GRANT OPTION;",
                 "unexpected legacy RPC ACL"),
                ("ownerlost", f"REVOKE EXECUTE ON FUNCTION {SIGS[1]} FROM postgres;", "owner ACL missing"),
            ]
            for name, sql, expected in cases:
                c.setup(name, tables, funcs)
                c.unchanged_on_rejection("drift." + name, sql, expected)
            c.setup("owner_membership", tables, funcs)
            try:
                c.unchanged_on_rejection("drift.owner-membership", "GRANT postgres TO authenticated;",
                                         "unexpected API role membership")
            finally:
                c.sql("REVOKE postgres FROM authenticated;")
            c.setup("wrongactor", tables, funcs)
            before = c.catalog()
            p = c.psql("SET ROLE sec01_other;\n" + MIG.read_text(encoding="utf-8"), required=False)
            check("drift.wrong-actor.stop", p.returncode != 0 and "requires the reviewed postgres owner" in p.stderr)
            check("drift.wrong-actor.atomic", c.catalog() == before)
        finally:
            c.stop()
    # Separate cluster: the hosted postgres owner is NOT a superuser.
    # Bootstrap creates the local fixture and then selects that actual owner
    # for execution of the migration; the API denials are still real SET ROLE.
    with tempfile.TemporaryDirectory(prefix="sec01-nonsuper-") as td:
        c = Cluster(td, server_bin, client, libdir, args.single_user, bootstrap="sec01_bootstrap")
        try:
            c.start()
            c.setup("nonsuper", tables, funcs)
            c.sql(f"ALTER FUNCTION {SIGS[0]} OWNER TO postgres; ALTER FUNCTION {SIGS[1]} OWNER TO postgres;")
            for table in ("profiles", "fabricator_profiles", "fabricator_backup_snapshots", "fabricator_backup_operations"):
                c.sql(f"ALTER TABLE public.{table} OWNER TO postgres;")
            check("nonsuper.owner-shape", c.sql("SET ROLE postgres; SELECT current_user='postgres' AND NOT rolsuper AND rolbypassrls FROM pg_roles WHERE rolname=current_user;") == "t")
            check("nonsuper.api-execute-before", all(effective(c, r, sig) == "t" for r in API for sig in SIGS))
            before = c.data_state()
            body = c.bodies()
            c.psql("SET ROLE postgres;\n" + MIG.read_text(encoding="utf-8"))
            check("nonsuper.owner-definition-unchanged", c.bodies() == body)
            check("nonsuper.api-execute-absent", all(effective(c, r, sig) == "f" for r in API for sig in SIGS))
            check("nonsuper.owner-execute-retained", all(effective(c, "postgres", sig) == "t" for sig in SIGS))
            for role in API:
                negative_call(c, role, CREATE_FULL, "nonsuper.create")
                negative_call(c, role, RESTORE_FULL, "nonsuper.restore")
            check("nonsuper.denials-no-residue", c.data_state() == before)
            check("nonsuper.owner-trusted-restore", c.sql("SET ROLE postgres; " + RESTORE_FULL) == "1")
            catalog = c.catalog()
            c.psql("SET ROLE postgres;\n" + MIG.read_text(encoding="utf-8"))
            check("nonsuper.rerun", c.catalog() == catalog)
        finally:
            c.stop()
    print(f"AS002B3_SEC01 pass={PASSED} fail=0", flush=True)


if __name__ == "__main__":
    main()
