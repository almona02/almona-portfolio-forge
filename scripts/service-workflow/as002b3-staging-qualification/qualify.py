#!/usr/bin/env python3
"""AS-002B3 staging only. No live operation outside the pinned, protected workflow."""
from __future__ import annotations
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit, unquote, parse_qsl
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
OUT = ROOT / '.artifacts/as002b3-staging-qualification'
REPO = 'almona02/almona-portfolio-forge'
BASE = 'cfdd952c4106783db22ce44c1580d85e192b15d6'
PARENT = 'f6af844f3b73bc93e3f146b2b3a2c44f580d6399'
REF = 'apnmoevmvihfzcnttctx'
BRANCH = 'feat/as002b3-asset-party-relationship'
MIG = ROOT / 'supabase/migrations/20261223000000_as002b3_asset_party_relationship.sql'
MIG_HASH = '0837269001916c01cec966adb551a6e7e9edc9aa0a8ef2a864d4f4a82e552602'
VERSION = '20261223000000'
NAME = 'as002b3_asset_party_relationship'
FILES = {'.github/workflows/as002b3-staging-qualification.yml'} | {
    'scripts/service-workflow/as002b3-staging-qualification/' + f
    for f in ('qualify.py', 'inventory.sql', 'acceptance.py', 'test-local.py')
}
LEDGER = {
    '20261220003333':'as001r_ticket_number_full_width',
    '20261220010000':'as002b1_create_service_ticket_rpc',
    '20261221000000':'as002b1_create_service_ticket_rpc_privilege_remediation',
    '20261221010000':'as002b1_enforce_canonical_intake',
    '20261221020000':'as002b1_closure_privilege_remediation',
    '20261222000000':'as002b2_service_customer_party',
    '20261222010000':'as002b2_stale_revision_pt409',
}
LEGACY = {
    'public.register_machine_identity(text,text,text,text,text,boolean,date,boolean,text[],text,text,text,text,text)':'befbdc709f3e8b09121929df2d56e90a',
    'public.machine_duplicate_detect(text,text)':'641dff79adef65f9b071cb5fa7b9deff',
}
PUBLIC = (
    'public.list_service_customer_assets(uuid,uuid,integer,integer)',
    'public.check_service_asset_serial(uuid,uuid,text)',
    'public.get_service_asset_registration(text)',
    'public.register_service_customer_asset(uuid,uuid,text,text,text,text,text,uuid,date,date,date)',
)
HELPERS = (
    'admin_private.as002b3_machine_marker_guard()',
    'admin_private.as002b3_reserve_serial()',
    'admin_private.as002b3_legacy_reference_guard()',
    'admin_private.as002b3_immutable_history()',
    'admin_private.as002b3_assert_party(uuid,uuid)',
    'admin_private.as002b3_asset_json(uuid)',
)
TABLES = ('public.asset_party_relationship','public.asset_party_relationship_audit','admin_private.as002b3_serial_reservation')
INDEXES = ('public.as002b3_machine_center_key','public.as002b3_party_center_key','public.as002b3_one_initial_relationship',
           'public.as002b3_party_relationship_lookup','public.as002b3_one_registration_event','admin_private.as002b3_serial_advisory_idx')
FK_ALLOW = {'public.service_tickets.machine_id','public.quotes.machine_id','public.service_machine_coverages.machine_id',
            'public.machine_identity_events.machine_id','public.machine_duplicate_cases.candidate_machine_id'}

class Stop(Exception): pass

def require(condition, label):
    if not condition:
        raise Stop(label)

def q(s):
    return "'" + s.replace("'", "''") + "'"

def canonical(data):
    return json.dumps(data, sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode()

def digest(data):
    return hashlib.sha256(data).hexdigest()

def write(name, data):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT/name).write_text(json.dumps(data, indent=2, sort_keys=True)+'\n',encoding='utf-8')

def packet(verdict, stage, **details):
    write('packet.json',dict(verdict=verdict,stage=stage,repository=REPO,pr=197,
         candidate_sha=os.environ.get('CANDIDATE_SHA',''),migration_sha256=MIG_HASH,**details))
    print(f'{verdict}: {stage}',flush=True)

def connection_failure_category(stderr):
    # Classify known libpq messages without returning any part of the input.
    message = stderr.lower()
    if any(x in message for x in ('could not translate host name', 'name or service not known',
                                   'temporary failure in name resolution', 'nodename nor servname')):
        return 'dns'
    if any(x in message for x in ('does not match host name', 'hostname mismatch',
                                   'does not match the host name', 'certificate name mismatch')):
        return 'tls-hostname'
    if any(x in message for x in ('certificate verify failed', 'certificate verification failed',
                                   'root certificate file', 'self-signed certificate',
                                   'unable to get local issuer certificate', 'certificate has expired')):
        return 'tls-trust'
    if any(x in message for x in ('ssl error', 'tls error', 'ssl handshake', 'tls handshake',
                                   'server does not support ssl', 'ssl connection has been closed')):
        return 'tls-handshake'
    if any(x in message for x in ('password authentication failed', 'no password supplied',
                                   'authentication failed', 'tenant or user not found')):
        return 'authentication'
    if any(x in message for x in ('connection refused', 'network is unreachable', 'no route to host',
                                   'timeout expired', 'connection timed out', 'server closed the connection',
                                   'connection reset by peer')):
        return 'network'
    if any(x in message for x in ('no pg_hba.conf entry', 'database "postgres" does not exist',
                                   'too many connections', 'remaining connection slots')):
        return 'server-rejected'
    return 'connection-unknown'


def cmd(args, *, data=None, env=None, timeout=90):
    try:
        r = subprocess.run(args,input=data,text=True,encoding='utf-8',capture_output=True,
                           cwd=ROOT,env=env,timeout=timeout)
    except subprocess.TimeoutExpired:
        raise Stop('subprocess timeout') from None
    except OSError:
        raise Stop('subprocess unavailable') from None
    # Never print subprocess stderr (may contain DSNs, SQL context or hosted data).
    if r.returncode:
        code = re.search(r'ERROR:\s+([0-9A-Z]{5}):',r.stderr)
        category = (' category=' + connection_failure_category(r.stderr)
                    if Path(args[0]).name == 'psql' and r.returncode == 2 else '')
        raise Stop(f'{Path(args[0]).name} failed rc={r.returncode}' + category +
                   (f' SQLSTATE={code.group(1)}' if code else ''))
    return r.stdout.strip()

def event_identity(ev, sha):
    p=ev.get('pull_request',{})
    h,b=p.get('head',{}),p.get('base',{})
    return (ev.get('action')=='labeled' and p.get('number')==197 and
            h.get('sha')==sha and h.get('ref')==BRANCH and h.get('repo',{}).get('full_name')==REPO and
            b.get('sha')==BASE and b.get('ref')=='main' and b.get('repo',{}).get('full_name')==REPO and
            ev.get('label',{}).get('name') in ('as002b3-staging-preflight','as002b3-staging-qualification'))

def workflow_identity():
    sha=os.environ.get('CANDIDATE_SHA','')
    require(re.fullmatch('[0-9a-f]{40}',sha) and os.environ.get('GITHUB_ACTIONS')=='true'
            and os.environ.get('GITHUB_EVENT_NAME')=='pull_request' and os.environ.get('GITHUB_REPOSITORY')==REPO,
            'workflow identity mismatch')
    ev=json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
    require(event_identity(ev,sha),'PR event identity mismatch')
    require(cmd(['git','rev-parse','HEAD'])==sha,'checkout SHA mismatch')
    require(digest(MIG.read_bytes())==MIG_HASH,'migration hash mismatch')
    return sha,ev

def gate():
    sha,_=workflow_identity()
    cmd(['git','merge-base','--is-ancestor',PARENT,sha])
    delta=cmd(['git','diff','--name-status','--no-renames',PARENT,sha]).splitlines()
    require(set(delta)=={'A\t'+p for p in FILES} and len(delta)==len(FILES),'unexpected runner delta')
    live=json.loads(cmd(['gh','api',f'repos/{REPO}/pulls/197']))
    require(live.get('state')=='open' and not live.get('merged') and
            live['head']['sha']==sha and live['head']['ref']==BRANCH and live['head']['repo']['full_name']==REPO and
            live['base']['sha']==BASE and live['base']['ref']=='main','live PR identity changed')
    runs=json.loads(cmd(['gh','api',f'repos/{REPO}/actions/runs?head_sha={sha}&event=pull_request&per_page=100']))
    require(runs.get('total_count',101)<=100,'incomplete CI evidence')
    statuses=json.loads(cmd(['gh','api',f'repos/{REPO}/commits/{sha}/status?per_page=100']))
    require(statuses.get('sha')==sha and statuses.get('total_count',101)<=100,'incomplete status evidence')
    sys.path.insert(0,str(HERE.parent/'as002b2-production-qualification'))
    from ci_evidence import check
    write('ci-runs.json',{'workflow_runs':[{k:r.get(k) for k in ('id','name','head_sha','run_number','run_attempt','status','conclusion')} for r in runs['workflow_runs']]})
    write('ci-statuses.json',{'statuses':[{k:s.get(k) for k in ('context','state')} for s in statuses['statuses']]})
    require(check(OUT/'ci-runs.json',OUT/'ci-statuses.json',sha)=='GO','required CI not green')
    # Candidate code-reference inventory is a review aid, not proof that
    # dynamic or transitive readers are exhausted. Only paths, never content.
    paths=cmd(['git','grep','-l','-I','-i','-E',
               'machines|machine_identity|service_role|asset_party_relationship','--',
               'src','python_backend','api','ai_agents','supabase/functions','scripts']).splitlines()
    require(bool(paths),'empty source reference inventory')
    write('source-reference-paths.json',{'sha':sha,'paths':sorted(set(paths))})
    write('gate.json',{'sha':sha,'parent':PARENT,'base':BASE,'delta':sorted(FILES),'verdict':'GO'})
    packet('NO-GO','CI gate passed; connected qualification not yet executed')

def target_env(url,api):
    require(api==f'https://{REF}.supabase.co','API origin not staging')
    require(os.environ.get('SKIP_DB_TARGET_VALIDATION','0')=='0','test bypass forbidden')
    u=urlsplit(url)
    require(u.scheme in ('postgres','postgresql') and not u.fragment and u.username and u.password and
            u.path=='/postgres' and not any(ord(c)<32 or ord(c)==127 for c in url),'invalid DB URL')
    host=u.hostname or ''
    require(u.netloc.count('@')==1 and u.port in (None,5432),'session port 5432 required')
    user=unquote(u.username); password=unquote(u.password)
    require((host==f'db.{REF}.supabase.co' and user=='postgres') or
            (re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pooler\.supabase\.com',host) and
             user==f'postgres.{REF}'),'DB host/user not staging')
    require(not any(ord(c)<32 or ord(c)==127 for c in password),'invalid password encoding')
    params=parse_qsl(u.query,keep_blank_values=True,strict_parsing=True)
    require(len({k for k,v in params})==len(params) and
            all(k in ('sslmode','application_name','connect_timeout') for k,v in params)
            and all(v in ('require','verify-ca','verify-full') for k,v in params if k=='sslmode'),'unsafe DB options')
    # Strip ALL inherited libpq overrides. Do not pass password in command args.
    env={k:v for k,v in os.environ.items() if not k.startswith('PG') and k not in
         ('STAGING_DB_URL','STAGING_DB_ROOT_CA_PEM','PREFLIGHT_APPROVAL','GH_TOKEN','GITHUB_TOKEN')}
    env.update(PGHOST=host,PGPORT='5432',PGDATABASE='postgres',PGUSER=user,PGPASSWORD=password,
               PGSSLMODE='verify-full',PGGSSENCMODE='disable',
               PGCONNECT_TIMEOUT='10',PGAPPNAME='as002b3-staging',PGCLIENTENCODING='UTF8')
    return env

@contextmanager
def staging_root_ca():
    # Operator supplies the official staging project's CA PEM via the protected
    # environment. No system-store fallback, unverified TLS, or remote CA fetch.
    raw = os.environ.get('STAGING_DB_ROOT_CA_PEM', '')
    require(bool(raw.strip()), 'staging CA missing')
    pem = raw.replace('\r\n', '\n').strip() + '\n'
    require(pem.isascii() and len(pem) <= 65536 and re.fullmatch(
        r'(?:-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----\n\s*)+',
        pem) is not None, 'staging CA invalid PEM')
    # Validate certificate parsing before making any database connection.
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.load_verify_locations(cadata=pem)
        require(ctx.cert_store_stats()['x509_ca'] > 0, 'staging CA contains no CA certificate')
    except (ssl.SSLError, ValueError):
        raise Stop('staging CA invalid certificate') from None
    with tempfile.TemporaryDirectory(prefix='as002b3-stage-ca-') as directory:
        path = Path(directory) / 'root.pem'
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w', encoding='ascii', newline='\n') as handle:
            handle.write(pem)
        yield str(path)


class DB:
    def __init__(self,env): self.env=env
    def sql(self,source,timeout=180,read_only=False):
        prefix="SET statement_timeout='90s'; SET lock_timeout='5s'; SET idle_in_transaction_session_timeout='60s';\n"
        if read_only: prefix+="BEGIN READ ONLY;\n"
        suffix="\nROLLBACK;" if read_only else ""
        return cmd(['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-w'],
                   data=prefix+source+suffix,env=self.env,timeout=timeout)
    def read(self,s): return self.sql(s,read_only=True)
    def check(self,s,label):
        require(self.read('SELECT ('+s+');')=='t',label)
    def ledger(self):
        return json.loads(self.read("SELECT coalesce(jsonb_object_agg(version,name),'{}'::jsonb) FROM supabase_migrations.schema_migrations WHERE version IN ("+
                                    ','.join(q(x) for x in (*LEDGER,VERSION))+");"))
    def inventory(self):
        o=json.loads(self.read((HERE/'inventory.sql').read_text()))
        require(isinstance(o,list) and len(o)>0,'empty catalog inventory')
        return o

def verify_connection(db):
    # Successful libpq connection under verify-full proves client-side TLS
    # verification. pg_stat_ssl would report the pooler's backend hop, not
    # necessarily the client-to-pooler TLS session. Only probe DB identity here.
    db.check("current_database()='postgres' AND current_user='postgres' "
             "AND current_setting('server_version_num')::int BETWEEN 160000 AND 179999",
             'staging connection identity or version mismatch')


def function_pins():
    pattern=r'CREATE (?:OR REPLACE )?FUNCTION ([\w.]+)\(.*?\).*?\bAS \$\$(.*?)\$\$;'
    pairs=re.findall(pattern,MIG.read_text(encoding='utf-8'),re.S)
    pins={name:hashlib.sha256(body.encode('utf-8')).hexdigest() for name,body in pairs}
    require(len(pairs)==len(pins)==12,'migration function pin extraction mismatch')
    return pins

def legacy_acl(db):
    return json.loads(db.read("SELECT jsonb_object_agg(p.oid::regprocedure::text,jsonb_build_object('owner',pg_get_userbyid(p.proowner),'acl',p.proacl,'config',p.proconfig,'security_definer',p.prosecdef,'args',pg_get_function_arguments(p.oid),'result',pg_get_function_result(p.oid))) FROM pg_proc p WHERE p.oid IN ("+
                              ','.join('to_regprocedure('+q(s)+')' for s in LEGACY)+");"))

def preflight(db):
    ledger=db.ledger()
    require(all(ledger.get(k)==v for k,v in LEDGER.items()),'prior qualified ledger mismatch')
    db.check("current_database()='postgres' AND current_user='postgres' AND current_setting('server_version_num')::int BETWEEN 160000 AND 179999",'unexpected DB identity/version')
    db.check("EXISTS(SELECT 1 FROM pg_class c JOIN pg_attribute a ON a.attrelid=c.oid WHERE c.oid='public.machines'::regclass AND c.relrowsecurity AND NOT c.relforcerowsecurity AND c.relowner=(SELECT oid FROM pg_roles WHERE rolname=current_user) AND a.attname='owner_id' AND NOT a.attnotnull AND NOT a.attisdropped)",'legacy owner/RLS shape mismatch')
    for sig in ('admin_private.as002b2_actor_role()', 'admin_private.as002b2_assert_center_access(uuid)',
                'admin_private.as002b2_has_center_access(uuid)', 'admin_private.as002b2_sha256(text)',
                'public.machine_serial_canonical_v1(text)', 'public.machine_serial_separator_insensitive_v1(text)'):
        db.check(f"to_regprocedure({q(sig)}) IS NOT NULL",'missing prior function '+sig)
    for table in ('service_centers','service_center_memberships','service_center_membership_events',
                  'service_customer_parties','service_customer_party_audit'):
        db.check(f"EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass({q('public.'+table)}) AND relrowsecurity AND NOT relforcerowsecurity)",'B2 table or RLS drift '+table)
        for role in ('anon','authenticated','service_role'):
            db.check(f"NOT EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege({q(role)},{q('public.'+table)},p)) AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p WHERE has_any_column_privilege({q(role)},{q('public.'+table)},p))",'B2 privilege drift '+table)
    inv=db.inventory()
    objects=[f for f in inv if ('as002b3_' in f['identity'] or 'asset_party_relationship' in f['identity'] or
                f['identity'].split('(')[0] in {x.split('(')[0] for x in PUBLIC})]
    if VERSION in ledger:
        require(ledger[VERSION]==NAME and objects,'ledger/catalog disagreement')
    else:
        require(not objects,'partial/unrecorded B3 state: stop, no replay')
    for f in inv:
        if f['kind']=='constraint' and f['detail']['machine_fk']:
            rel=f['identity'].rsplit('.',1)[0]
            cols=f['detail']['columns']
            require((len(cols)==1 and rel+'.'+cols[0] in FK_ALLOW) or
                    (rel=='public.asset_party_relationship' and cols==['machine_id','service_center_id'] and ledger.get(VERSION)==NAME),
                    'unreviewed machine FK consumer')
    if VERSION in ledger:
        verify_catalog(db)
        state='recorded-verified-skip'
    else:
        for sig,md5 in LEGACY.items():
            db.check(f"EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure({q(sig)}) AND md5(replace(p.prosrc,E'\\r\\n',E'\\n'))={q(md5)} AND p.prosecdef AND pg_get_userbyid(p.proowner)=current_user AND 'search_path=pg_catalog, public'=ANY(p.proconfig))",'legacy definition drift')
        state='fresh'
    acl=legacy_acl(db)
    require(isinstance(acl,dict) and len(acl)==2,'legacy ACL inventory incomplete')
    snapshot={'ledger':ledger,'legacy_function_metadata':acl,'catalog':inv,'state':state}
    return snapshot

def verify_catalog(db):
    pins=function_pins()
    for sig in (*PUBLIC,*HELPERS,*LEGACY):
        name=sig.split('(')[0]
        legacy=sig in LEGACY
        definer=name not in ('admin_private.as002b3_machine_marker_guard','admin_private.as002b3_immutable_history')
        search='pg_catalog, public' if legacy else 'pg_catalog'
        db.check(f"EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure({q(sig)}) AND encode(pg_catalog.sha256(convert_to(replace(p.prosrc,E'\\r\\n',E'\\n'),'UTF8')),'hex')={q(pins[name])} AND p.prosecdef={str(definer).lower()} AND pg_get_userbyid(p.proowner)=current_user AND p.proconfig=ARRAY[{q('search_path='+search)}])",'function body/metadata mismatch '+name)
        if not legacy:
            db.check(f"(SELECT count(*)=1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname||'.'||p.proname={q(name)}) AND NOT EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=to_regprocedure({q(sig)}) AND a.grantee<>p.proowner AND (a.grantee<>{q('authenticated')}::regrole OR {str(sig in HELPERS).lower()} OR a.is_grantable))",'unexpected function grant/overload '+name)
            for role in ('anon','authenticated','service_role'):
                db.check(f"has_function_privilege({q(role)},{q(sig)},'EXECUTE')={str(sig in PUBLIC and role=='authenticated').lower()}",'effective RPC privilege '+name)
    for table in TABLES:
        db.check(f"EXISTS(SELECT 1 FROM pg_class c WHERE c.oid=to_regclass({q(table)}) AND c.relrowsecurity AND NOT c.relforcerowsecurity AND pg_get_userbyid(c.relowner)=current_user AND NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=c.oid) AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee<>c.relowner))",'private table RLS/ACL '+table)
        for role in ('anon','authenticated','service_role'):
            db.check(f"NOT EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p WHERE has_table_privilege({q(role)},{q(table)},p)) AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p WHERE has_any_column_privilege({q(role)},{q(table)},p))",'effective table/column grant '+table)
    for table in TABLES:
        db.check(f"NOT EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE a.attrelid=to_regclass({q(table)}) AND a.attnum>0 AND NOT a.attisdropped AND x.grantee<>(SELECT relowner FROM pg_class WHERE oid=a.attrelid))",'unexpected explicit column grants '+table)
    for idx in INDEXES:
        db.check(f"EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass({q(idx)}) AND indisvalid AND indisready)",'index missing '+idx)
    for idx in ('public.as002b3_machine_center_key','public.as002b3_party_center_key','public.as002b3_one_initial_relationship','public.as002b3_one_registration_event'):
        db.check(f"EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass({q(idx)}) AND indisunique)",'unique index drift '+idx)
    db.check("EXISTS(SELECT 1 FROM pg_index WHERE indexrelid='public.as002b3_one_initial_relationship'::regclass AND pg_get_expr(indpred,indrelid)='(effective_until IS NULL)' AND pg_get_indexdef(indexrelid,1,true)='machine_id')",'initial relationship uniqueness drift')
    db.check("EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='public.machines'::regclass AND polname='as002b3_legacy_machine_boundary' AND NOT polpermissive AND polcmd='*' AND polroles=ARRAY[0::oid] AND pg_get_expr(polqual,polrelid)='(as002b3_center_id IS NULL)' AND pg_get_expr(polwithcheck,polrelid)='(as002b3_center_id IS NULL)')",'machine restrictive policy mismatch')
    db.check("EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.machines'::regclass AND conname='as002b3_no_account_owner' AND contype='c' AND convalidated AND pg_get_constraintdef(oid)='CHECK (((as002b3_center_id IS NULL) OR (owner_id IS NULL)))')",'owner constraint mismatch')
    triggers=[('public.machines','as002b3_00_marker_guard','as002b3_machine_marker_guard',31),
              ('public.machines','as002b3_10_reserve_serial','as002b3_reserve_serial',23),
              ('public.asset_party_relationship','as002b3_relationship_immutable','as002b3_immutable_history',27),
              ('public.asset_party_relationship_audit','as002b3_audit_immutable','as002b3_immutable_history',27)]
    for fk in sorted(FK_ALLOW):
        table,col=fk.rsplit('.',1)
        db.check(f"to_regclass({q(table)}) IS NOT NULL AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass({q(table)}) AND attname={q(col)} AND NOT attisdropped)",'legacy consumer missing '+fk)
        triggers.append((table,'as002b3_legacy_asset_guard','as002b3_legacy_reference_guard',23))
    for table,trig,fn,typ in triggers:
        db.check(f"EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid=to_regclass({q(table)}) AND tgname={q(trig)} AND tgfoid=to_regprocedure({q('admin_private.'+fn+'()')}) AND tgenabled IN ('O','A') AND tgtype={typ})",'trigger mismatch '+table+'.'+trig)
    for fk in sorted(FK_ALLOW):
        table,col=fk.rsplit('.',1)
        db.check(f"EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_attribute a ON a.attrelid=t.tgrelid AND a.attname={q(col)} WHERE t.tgrelid=to_regclass({q(table)}) AND t.tgname='as002b3_legacy_asset_guard' AND t.tgattr::text=a.attnum::text AND encode(t.tgargs,'hex')={q((col+chr(0)).encode().hex())})",'legacy guard column drift '+fk)
    db.check("NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid IN ('public.asset_party_relationship'::regclass,'public.asset_party_relationship_audit'::regclass,'admin_private.as002b3_serial_reservation'::regclass) AND NOT convalidated) AND (SELECT count(*)=2 FROM pg_constraint WHERE conrelid='public.asset_party_relationship'::regclass AND contype='f' AND cardinality(conkey)=2 AND confdeltype='r' AND confrelid IN ('public.machines'::regclass,'public.service_customer_parties'::regclass))",'composite relationship constraints missing')
    db.check("NOT EXISTS(SELECT 1 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] WHERE k.contype='f' AND k.confrelid='public.machines'::regclass AND k.conrelid<>'public.asset_party_relationship'::regclass AND (cardinality(k.conkey)<>1 OR n.nspname||'.'||c.relname||'.'||coalesce(a.attname,'') NOT IN ("+','.join(q(f) for f in sorted(FK_ALLOW))+")))",'unexpected machine FK consumer after migration')
    db.check("EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.asset_party_relationship'::regclass AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (created_by_employee_id, idempotency_key)')",'actor-scoped key missing')
    db.check("EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='admin_private.as002b3_serial_reservation' ::regclass AND contype='p' AND pg_get_constraintdef(oid)='PRIMARY KEY (serial_key)') AND NOT EXISTS(SELECT 1 FROM public.machines m CROSS JOIN LATERAL unnest(ARRAY[m.serial_number,m.serial_number_raw,m.serial_canonical]) x(s) WHERE public.machine_serial_canonical_v1(s) IS NOT NULL AND NOT EXISTS(SELECT 1 FROM admin_private.as002b3_serial_reservation r WHERE r.serial_key=public.machine_serial_canonical_v1(s) AND ((m.as002b3_center_id IS NULL AND r.legacy_seen) OR (m.as002b3_center_id IS NOT NULL AND r.account_free_machine_id=m.id))))",'serial reservation missing')

def approval_valid(raw,sha,fingerprint):
    try: obj=json.loads(raw)
    except (ValueError,TypeError): return False
    return type(obj) is dict and type(obj.get('pr')) is int and obj.get('reviewed_privileged_readers_writers_and_trigger_side_effects') is True and obj=={'repository':REPO,'pr':197,'candidate_sha':sha,'staging_ref':REF,
                 'catalog_sha256':fingerprint,'scope':'AS-002B3-STG',
                 'reviewed_privileged_readers_writers_and_trigger_side_effects':True}

def run():
    sha,ev=workflow_identity()
    require(json.loads((OUT/'gate.json').read_text())=={'sha':sha,'parent':PARENT,'base':BASE,'delta':sorted(FILES),'verdict':'GO'},'CI gate marker mismatch')
    label=os.environ.get('MODE_LABEL')
    require(label==ev['label']['name'],'label mismatch')
    env=target_env(os.environ.get('STAGING_DB_URL',''),os.environ.get('STAGING_API_URL',''))
    guardenv=dict(os.environ,STAGING_PROJECT_REF=REF,PROD_PROJECT_REF='shfsebdncjnncqqnewfj',SKIP_DB_TARGET_VALIDATION='0')
    guardenv.pop('STAGING_DB_ROOT_CA_PEM',None)
    cmd(['bash',str(HERE.parent/'as002b1-staging-qualification/validate-db-target.sh')],env=guardenv)
    # Keep the CA outside uploaded evidence; retain it only for this run.
    write('connection.json', {'status':'pending','tls_mode':'verify-full'})
    try:
        with staging_root_ca() as ca_path:
            env['PGSSLROOTCERT'] = ca_path
            db=DB(env)
            verify_connection(db)
            write('connection.json', {'status':'verified','tls_mode':'verify-full',
                                      'ca_source':'protected-staging-environment'})
            run_connected(sha,label,db)
    except Stop as exc:
        # A later catalog failure must not overwrite the successful connection
        # evidence. All connection errors here are controlled Stop messages.
        evidence = json.loads((OUT/'connection.json').read_text())
        if evidence['status']=='pending':
            write('connection.json', {'status':'failed','tls_mode':'verify-full',
                                      'reason':str(exc)})
        raise


def run_connected(sha,label,db):
    snap=preflight(db)
    fp=digest(canonical(snap))
    write('preflight-inventory.json',snap)
    write('preflight-identity.json',{'candidate_sha':sha,'catalog_sha256':fp,'state':snap['state'],'staging_ref':REF})
    if label=='as002b3-staging-preflight':
        packet('PREFLIGHT_READY','read-only inventory; operator review required',catalog_sha256=fp)
        return
    require(label=='as002b3-staging-qualification' and approval_valid(os.environ.get('PREFLIGHT_APPROVAL'),sha,fp),
            'missing or mismatched reviewed preflight approval')
    require(digest(canonical(preflight(db)))==fp,'catalog drift since reviewed preflight')
    write('apply-state.json',{'mode':snap['state'],'migration_sha256':MIG_HASH,'state':'not-started'})
    if snap['state']=='fresh':
        # Exact reviewed bytes, including original transaction; never replay on partial state.
        write('apply-state.json',{'mode':'fresh','state':'apply-attempted; outcome unknown until verified','migration_sha256':MIG_HASH})
        db.sql(MIG.read_bytes().decode(),timeout=240)
        write('apply-state.json',{'mode':'fresh','state':'migration process completed; catalog/ledger not yet verified','migration_sha256':MIG_HASH})
        verify_catalog(db)
        require(legacy_acl(db)==snap['legacy_function_metadata'],'legacy function ACL/metadata changed')
        # Verify before ledger mark; interrupted apply is deliberately manual recovery.
        db.sql("BEGIN; INSERT INTO supabase_migrations.schema_migrations(version,statements,name) VALUES ("+
                q(VERSION)+",'{}'::text[],"+q(NAME)+"); COMMIT;")
    else:
        verify_catalog(db)
    require(db.ledger().get(VERSION)==NAME,'exact B3 ledger pair missing')
    write('apply-state.json',{'mode':snap['state'],'state':'catalog and exact ledger verified','migration_sha256':MIG_HASH})
    write('post-ledger.json',db.ledger())
    write('post-catalog.json',db.inventory())
    from acceptance import acceptance_sql, residue_sql, EXPECTED
    tag='B3STG-'+uuid4().hex.upper()
    ids=[str(uuid4()) for _ in range(13)]
    require(db.read(residue_sql(tag,ids))=='t','synthetic identifiers already present')
    write('fixture-scope.json',{'tag':tag,'ids':ids,'mode':'rollback-only'})
    try:
        lines=db.sql(acceptance_sql(tag,ids),timeout=150).splitlines()
        require(lines==['PASS '+x for x in EXPECTED]+['ROLLBACK COMPLETE'],'assertion inventory mismatch')
        write('sql-results.json',{'pass':len(EXPECTED),'fail':0,'names':EXPECTED})
    finally:
        # New read-only connection. On a failure, retain explicit cleanup evidence.
        clean=db.read(residue_sql(tag,ids))=='t'
        write('cleanup.json',{'zero_scoped_residue':clean})
        require(clean,'rollback residue check failed')
    verify_catalog(db)
    # SQL authorization is not hosted Auth/PostgREST nor committed concurrency.
    # Deliberately never emit an unconditional production GO.
    packet('SQL_QUALIFIED','staging migration/SQL rollback tests passed; REST/Auth and connected concurrency not qualified',
           catalog_sha256=fp,assertions=len(EXPECTED),cleanup='zero scoped residue',
           release_authority='NONE')

if __name__=='__main__':
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ('gate','run'),'expected gate or run')
        {'gate':gate,'run':run}[sys.argv[1]]()
    except Stop as e:
        packet('NO-GO',str(e))
        sys.exit(1)
    except Exception:
        packet('NO-GO','unexpected or malformed evidence; diagnostic withheld')
        sys.exit(1)
