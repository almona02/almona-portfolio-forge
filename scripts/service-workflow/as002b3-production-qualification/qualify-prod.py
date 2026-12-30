#!/usr/bin/env python3
"""AS-002B3 production-only operator gate. No hosted credential or test data retention.
Structural catalog and rollback battery are imported without modifying staging target logic.
"""
from __future__ import annotations
from contextlib import contextmanager
import hashlib
import io
import json
import os
from pathlib import Path
import re
import ssl
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit, unquote, parse_qsl
from uuid import UUID, uuid4, uuid5
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent/'as002b3-staging-qualification'))
import qualify as b3
import acceptance
sys.path.insert(0, str(HERE.parent/'as002b2-production-qualification'))
from ci_evidence import check as ci_check, REQUIRED_WORKFLOWS

PARENT = '792f246f3a438ae525b41a66814415179d8f1bab'
R1_PARENT = '0687e8e2742411f2ead458690438996a35ebc9b2'
# Keep the historical staging baseline separate from the reconciled production base.
# The split history is reviewed: no runtime substitution of a moving main/head.
HISTORICAL_BASE = 'cfdd952c4106783db22ce44c1580d85e192b15d6'
R2_HEAD = 'c1f472a840c8296838cd3c439ad7ea9d033a90e0'
PRODUCTION_BASE = '35a432d1575228afc5f71a74be842331bd4ca517'
R3_PARENT = '4170b277e14221f1096a761a73f75111a1abb454'
PROD_SCOPE = 'AS-002B3-PROD-R3-SQL'
REF = 'shfsebdncjnncqqnewfj'
PRE_LABEL = 'as002b3-production-preflight'
APPLY_LABEL = 'as002b3-production-qualification'
PATH = '.github/workflows/as002b3-production-qualification.yml'
FILES = {PATH} | {'scripts/service-workflow/as002b3-production-qualification/'+x for x in ('qualify-prod.py','test-prod.py')}
R2_FILES = FILES-{PATH}
R3_FILES = FILES
SECURITY_FILES = frozenset({'fabricator-mobile/package-lock.json','fabricator-mobile/package.json',
    'package-lock.json','package.json','scripts/security/pillow_exception.py','scripts/security/test_pillow_exception.py'})
OUT = ROOT/'.artifacts/as002b3-production-qualification'
RECOVERY = ROOT/'.artifacts/as002b3-production-recovery/pre-cutover.dump.gpg'
SQL_SHA = '41a2f708dee6ee88b918234815417a4d31969d13'
SQL_RUN, SQL_ART = 52171633658, 18001195616
SQL_DIGEST = '44eceb13d0d985cc0ccea94ccc19e267928940e3e2e10bfe8d305360ba40c4e1'
STG_RUN, STG_ART = 52356370045, 18077025963
STG_DIGEST = 'a3d4c0a15e1d52e39ede192f0af159782018a42ae90a01eae533be43ff01ffcf'
STG_CATALOG = '59a76abf0cd5ee86eec51c78a772006a7739059f5c61cb6b999042dec8fb403a'
STG_COUNTS = dict(users=7,centers=3,parties=2,memberships=7,machines=3,relationships=3,
                  audits=3,reservations=3,profiles=7,identities=7,subscriptions=7,legacy_events=0,legacy_cases=0)
require, q, digest, canonical = b3.require,b3.q,b3.digest,b3.canonical

# R2 production-specific SQL variant: frozen source remains unmodified. The
# actual executed bytes are separately pinned, approved, recorded, and verified.
# Never drop or suspend the legacy FK. This is NOT the staging SQL hash.
EXTRA_FK = 'public.tickets.tickets_machine_id_fkey'
EXTRA_COL = 'public.tickets.machine_id'
EXTRA_DETAIL = dict(columns=['machine_id'],definition_md5='9ba2151924314fb20c0b86738e3beed1',
                    machine_fk=True,type='f',valid=True)
PRODUCTION_SQL_SHA256 = '94319de32edaa6863f55f0cd7ba9655e72252c96355ccc4a2ee0ee300bfe41dd'
TICKET_ASSERTIONS = ['prod-legacy-ticket-link-preserved','prod-ticket-b3-insert-denied',
    'prod-ticket-b3-update-denied','prod-ticket-service-role-insert-denied',
    'prod-ticket-service-role-update-denied','prod-ticket-orphan-fk-denied',
    'prod-ticket-unchanged-after-denials']
EXPECTED = acceptance.EXPECTED + TICKET_ASSERTIONS

# Independent structural check, including exact referent and action. Run under
# table locks inside the migration as well as in the read-only preflight.
TICKET_FK_SQL = """(SELECT count(*)=1 FROM pg_catalog.pg_constraint k
  JOIN pg_catalog.pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1]
  JOIN pg_catalog.pg_attribute b ON b.attrelid=k.confrelid AND b.attnum=k.confkey[1]
  WHERE k.conrelid='public.tickets'::regclass AND k.confrelid='public.machines'::regclass
    AND k.conname='tickets_machine_id_fkey' AND k.contype='f'
    AND cardinality(k.conkey)=1 AND cardinality(k.confkey)=1
    AND a.attname='machine_id' AND a.atttypid='uuid'::regtype AND NOT a.attisdropped
    AND b.attname='id' AND b.atttypid='uuid'::regtype AND NOT b.attisdropped
    AND k.convalidated AND NOT k.condeferrable AND NOT k.condeferred
    AND k.confdeltype='n' AND k.confupdtype='a' AND k.confmatchtype='s')
  AND (SELECT count(*)=1 FROM pg_catalog.pg_constraint
    WHERE conrelid='public.tickets'::regclass AND confrelid='public.machines'::regclass AND contype='f')
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_class WHERE oid='public.tickets'::regclass
    AND relkind='r' AND relrowsecurity AND NOT relforcerowsecurity
    AND pg_get_userbyid(relowner)=current_user)
  AND (SELECT count(*)=1 FROM pg_catalog.pg_policy WHERE polrelid='public.tickets'::regclass)
  AND EXISTS(SELECT 1 FROM pg_catalog.pg_policy p WHERE polrelid='public.tickets'::regclass
    AND polname='tickets_manage_own' AND polcmd='*' AND polpermissive
    AND polroles=ARRAY['authenticated'::regrole::oid]
    AND md5(pg_get_expr(polqual,polrelid))='d6d32338d5f49fe81a5710e6075f6c34'
    AND md5(pg_get_expr(polwithcheck,polrelid))='d6d32338d5f49fe81a5710e6075f6c34')"""
TICKET_GUARD_SQL = """EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t
  JOIN pg_catalog.pg_attribute a ON a.attrelid=t.tgrelid AND a.attname='machine_id'
  WHERE t.tgrelid='public.tickets'::regclass AND t.tgname='as002b3_legacy_asset_guard'
    AND t.tgfoid=to_regprocedure('admin_private.as002b3_legacy_reference_guard()')
    AND NOT t.tgisinternal AND t.tgenabled='O' AND t.tgtype=23
    AND t.tgattr::text=a.attnum::text AND encode(t.tgargs,'hex')='6d616368696e655f696400')"""

def production_sql():
    raw=b3.MIG.read_bytes()
    require(digest(raw)==b3.MIG_HASH,'frozen B3 source hash mismatch')
    sql=raw.decode('utf-8')
    # Both lists must receive precisely the same additional consumer. Reject
    # any unexpected source layout rather than broaden the migration dynamically.
    needle="('machine_duplicate_cases','candidate_machine_id')"
    require(sql.count(needle)==2,'unexpected frozen consumer lists')
    sql=sql.replace(needle,needle+",('tickets','machine_id')")
    lock='LOCK TABLE public.machines IN ACCESS EXCLUSIVE MODE;'
    require(sql.count(lock)==1 and sql.endswith('COMMIT;\n') and sql.count('COMMIT;')==1,
            'unexpected frozen transaction layout')
    sql=sql.replace(lock,lock+"\nLOCK TABLE public.tickets IN ACCESS EXCLUSIVE MODE;\n"
        +"DO $prod_r2$ BEGIN IF ("+TICKET_FK_SQL+") IS DISTINCT FROM true THEN "
        +"RAISE EXCEPTION 'AS-002B3 production tickets FK drift'; END IF; END $prod_r2$;")
    sql=(sql[:-len('COMMIT;\n')]+"DO $prod_r2$ BEGIN IF ("+TICKET_FK_SQL+" AND "+TICKET_GUARD_SQL+
        ") IS DISTINCT FROM true THEN RAISE EXCEPTION 'AS-002B3 production tickets FK or guard drift'; "
        "END IF; END $prod_r2$;\nCOMMIT;\n")
    require(digest(sql.encode('utf-8'))==PRODUCTION_SQL_SHA256,'production SQL variant hash mismatch')
    return sql

def ticket_catalog(inv,state):
    require(state in ('fresh','recorded-verified-skip'),'unknown migration state')
    matches=[f for f in inv if f['kind']=='constraint' and f['identity']==EXTRA_FK]
    require(len(matches)==1 and matches[0]['detail']==EXTRA_DETAIL,'production tickets FK identity/definition drift')
    relations=[f['detail'] for f in inv if f['kind']=='relation' and f['identity']=='public.tickets']
    require(len(relations)==1 and relations[0]['owner']=='postgres' and relations[0]['kind']=='r'
        and relations[0]['rls'] is True and relations[0]['force'] is False,'production tickets relation/RLS drift')
    guards=[f for f in inv if f['kind']=='trigger' and f['identity'].startswith('public.tickets.')
            and not f['detail']['internal']]
    require((not guards if state=='fresh' else
        len(guards)==1 and guards[0]['identity']=='public.tickets.as002b3_legacy_asset_guard'
        and guards[0]['detail']['enabled']=='O'),'unexpected production tickets trigger')
    # The reference and all pre-existing metadata remain intact. Require
    # the observed ownership policy and no new custom trigger side effects.
    policy_rows=[f for f in inv if f['kind']=='policy' and f['identity'].startswith('public.tickets.')]
    require(len(policy_rows)==1 and policy_rows[0]['identity']=='public.tickets.tickets_manage_own','production tickets ownership policy identity drift')
    policies=[f['detail'] for f in policy_rows]
    require(len(policies)==1 and policies[0]['command']=='*' and policies[0]['permissive'] is True
        and policies[0]['using_md5']==policies[0]['check_md5']=='d6d32338d5f49fe81a5710e6075f6c34',
        'production tickets ownership policy drift')
    return matches[0]

def ticket_legacy_metadata(inv):
    return [f for f in inv if (f['identity']=='public.tickets' or f['identity']=='public.tickets_pkey'
        or f['identity'].startswith('public.tickets.')) and f['identity']!='public.tickets.as002b3_legacy_asset_guard']

@contextmanager
def production_consumers():
    # Only this production process uses the additional consumer. Staging's
    # source, default allowlist and qualified artifacts remain unchanged.
    original=b3.FK_ALLOW
    require(EXTRA_COL not in original,'unexpected staging consumer set')
    b3.FK_ALLOW=original|{EXTRA_COL}
    try: yield
    finally: b3.FK_ALLOW=original

def prod_preflight(db):
    with production_consumers(): snap=b3.preflight(db)
    ticket_catalog(snap['catalog'],snap['state'])
    db.check(TICKET_FK_SQL,'production tickets FK structural drift')
    if snap['state']=='recorded-verified-skip':
        db.check(TICKET_GUARD_SQL,'production tickets guard drift')
        verify_execution_ledger(db)
    snap['production_sql_sha256']=PRODUCTION_SQL_SHA256
    return snap

def prod_verify_catalog(db):
    with production_consumers(): b3.verify_catalog(db)
    ticket_catalog(db.inventory(),'recorded-verified-skip')
    db.check(TICKET_FK_SQL+' AND '+TICKET_GUARD_SQL,'production tickets FK or guard drift')

def verify_execution_ledger(db):
    db.check("EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version="+q(b3.VERSION)
        +" AND name="+q(b3.NAME)+" AND cardinality(statements)=1 AND "
        "encode(pg_catalog.sha256(convert_to(statements[1],'UTF8')),'hex')="+q(PRODUCTION_SQL_SHA256)+")",
        'actual production migration SQL ledger hash mismatch')

def hex64(x): return isinstance(x,str) and re.fullmatch(r'[0-9a-f]{64}',x) is not None
def positive_int(x): return type(x) is int and x>0

def write(name,obj):
    OUT.mkdir(parents=True,exist_ok=True)
    (OUT/name).write_text(json.dumps(obj,sort_keys=True,indent=2)+'\n',encoding='utf-8')

def read(name): return json.loads((OUT/name).read_text(encoding='utf-8'))

def packet(verdict,stage,**details):
    write('packet.json',dict(verdict=verdict,stage=stage,release_authority='NONE',
          repository=b3.REPO,pr=197,candidate_sha=os.getenv('CANDIDATE_SHA',''),
          production_ref=REF,migration_sha256=b3.MIG_HASH,production_sql_sha256=PRODUCTION_SQL_SHA256,
          production_base_sha=PRODUCTION_BASE,r3_parent_sha=R3_PARENT,**details))
    print(verdict+': '+stage,flush=True)

def event_ok(event,sha,label):
    p=event.get('pull_request',{}); h=p.get('head',{}); b=p.get('base',{})
    return (event.get('action')=='labeled' and label in (PRE_LABEL,APPLY_LABEL)
        and event.get('label',{}).get('name')==label and event.get('number',p.get('number'))==197
        and p.get('number')==197 and p.get('draft') is True and p.get('state')=='open'
        and p.get('merged') is False and h.get('sha')==sha and h.get('ref')==b3.BRANCH
        and h.get('repo',{}).get('full_name')==b3.REPO and b.get('sha')==PRODUCTION_BASE
        and b.get('ref')=='main' and b.get('repo',{}).get('full_name')==b3.REPO)

def identity():
    sha=os.getenv('CANDIDATE_SHA',''); label=os.getenv('MODE_LABEL','')
    require(re.fullmatch('[0-9a-f]{40}',sha) is not None and os.getenv('GITHUB_ACTIONS')=='true'
        and os.getenv('GITHUB_EVENT_NAME')=='pull_request' and os.getenv('GITHUB_REPOSITORY')==b3.REPO,
        'workflow identity mismatch')
    require(event_ok(json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text()),sha,label),'PR event mismatch')
    require(b3.cmd(['git','rev-parse','HEAD'])==sha and digest(b3.MIG.read_bytes())==b3.MIG_HASH,'checkout or migration mismatch')
    production_sql()
    return sha,label

def gh(path):
    return json.loads(b3.cmd(['gh','api',f'repos/{b3.REPO}/'+path]))

def paginated(path,key,unique,*,sha=None,limit=1000):
    """Collect exact REST pages, never silently truncate at GitHub's search cap."""
    rows=[]; seen=set(); total=None; first=None
    sep='&' if '?' in path else '?'
    for page in range(1,(limit+99)//100+1):
        obj=gh(f'{path}{sep}per_page=100&page={page}')
        count=obj.get('total_count'); batch=obj.get(key)
        require(type(count) is int and 0<=count<limit
            and (total is None or count==total),'incomplete or changing CI evidence count')
        total=count
        require(sha is None or obj.get('sha')==sha,'CI evidence SHA mismatch')
        require(type(batch) is list and len(batch)==min(100,max(0,total-len(rows))),
                'incomplete CI evidence page')
        for item in batch:
            require(type(item) is dict,'malformed CI evidence row')
            ident=item.get(unique)
            require((positive_int(ident) if unique=='id' else isinstance(ident,str) and bool(ident))
                and ident not in seen,'ambiguous CI evidence')
            seen.add(ident)
        rows.extend(batch)
        if page==1: first=obj
        if len(rows)==total:
            # Offset pagination can shift while label events/reruns are created.
            # On multi-page reads, confirm the first page is still identical.
            if page>1:
                require(gh(f'{path}{sep}per_page=100&page=1')==first,
                        'CI evidence changed during pagination')
            return rows
    raise b3.Stop('CI evidence pagination limit reached')

def artifact_ok(run,art,run_id,art_id,sha,path,artifact_name,sha256):
    return (run.get('id')==run_id and run.get('head_sha')==sha
        and run.get('status')=='completed' and run.get('conclusion')=='success'
        and run.get('path')==path and run.get('event')=='pull_request'
        and art.get('id')==art_id and art.get('name')==artifact_name and art.get('expired') is False
        and art.get('digest')=='sha256:'+sha256 and art.get('workflow_run',{}).get('id')==run_id
        and art.get('workflow_run',{}).get('head_sha')==sha)

def zip_json(raw,sha256,names):
    require(len(raw)<=16*1024*1024 and digest(raw)==sha256,'artifact bytes mismatch')
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        entries=z.infolist(); paths=[x.filename for x in entries]
        require(len(paths)==len(set(paths)) and len(paths)<=100 and all(
            not p.startswith('/') and '..' not in p.split('/') and '\\' not in p for p in paths)
            and sum(x.file_size for x in entries)<=64*1024*1024,'unsafe evidence archive')
        require(z.testzip() is None,'evidence archive CRC')
        require(set(names)<=set(paths),'missing required evidence')
        return {n:json.loads(z.read(n)) for n in names}

def download_json(artifact,sha256,names):
    size=artifact.get('size_in_bytes')
    require(positive_int(size) and size<=16*1024*1024,'unexpected evidence size')
    try:
        p=subprocess.run(['gh','api',f'repos/{b3.REPO}/actions/artifacts/{artifact["id"]}/zip'],
                         cwd=ROOT,capture_output=True,timeout=90)
    except (OSError,subprocess.TimeoutExpired): raise b3.Stop('artifact download unavailable') from None
    require(p.returncode==0 and len(p.stdout)==size,'artifact download failed or size mismatch')
    return zip_json(p.stdout,sha256,names)

def managed_assertions(rows):
    expected=(HERE.parent/'as002b3-stg-managed'/'assertion-inventory.txt').read_text().splitlines()
    return (type(rows) is list and len(expected)==len(set(expected))==len(rows)==41
        and all(type(r) is dict and isinstance(r.get('name'),str) and r.get('pass') is True for r in rows)
        and {r['name'] for r in rows}==set(expected))

def staging_evidence():
    for rid,aid,sha,path,name,checksum in (
        (SQL_RUN,SQL_ART,SQL_SHA,'.github/workflows/as002b3-staging-qualification.yml','as002b3-staging-qualification-evidence',SQL_DIGEST),
        (STG_RUN,STG_ART,PARENT,'.github/workflows/as002b3-stg-managed.yml','as002b3-stg-managed-evidence',STG_DIGEST)):
        run,art=gh(f'actions/runs/{rid}'),gh(f'actions/artifacts/{aid}')
        require(artifact_ok(run,art,rid,aid,sha,path,name,checksum),'staging run/artifact binding')
        if rid==SQL_RUN:
            ev=download_json(art,checksum,['packet.json','post-catalog.json','sql-results.json','cleanup.json','post-ledger.json'])
            p=ev['packet.json']; s=ev['sql-results.json']
            require(p.get('verdict')=='SQL_QUALIFIED' and p.get('candidate_sha')==sha
                and p.get('migration_sha256')==b3.MIG_HASH and p.get('release_authority')=='NONE'
                and s=={'pass':43,'fail':0,'names':acceptance.EXPECTED}
                and ev['cleanup.json']=={'zero_scoped_residue':True}
                and ev['post-ledger.json']==dict(b3.LEDGER,**{b3.VERSION:b3.NAME})
                and digest(canonical(ev['post-catalog.json']))==STG_CATALOG,'staging SQL packet mismatch')
        else:
            ev=download_json(art,checksum,['packet.json','retirement.json','target.json','assertions.json'])
            p=ev['packet.json']; t=ev['target.json']; ret=ev['retirement.json']
            require(p.get('verdict')=='MANAGED_SCOPED_QUALIFIED' and p.get('candidate_sha')==sha
                and p.get('release_authority')=='NONE' and p.get('assertions')==41
                and managed_assertions(ev['assertions.json'])
                and p.get('retention')==STG_COUNTS and ret.get('counts')==STG_COUNTS
                and ret.get('errors')==[] and ret.get('flags')=={k:True for k in
                    ('centers','memberships','roles','banned','refresh','profiles','identities','subscriptions')}
                and t.get('staging_ref')==b3.REF and t.get('tls')=='verify-full'
                and t.get('catalog_sha256')==STG_CATALOG
                and t.get('ledger')==dict(b3.LEDGER,**{b3.VERSION:b3.NAME}),'managed staging packet mismatch')
    return dict(sql_run=SQL_RUN,sql_artifact=SQL_ART,sql_digest=SQL_DIGEST,managed_run=STG_RUN,
                managed_artifact=STG_ART,managed_digest=STG_DIGEST,staging_catalog_sha256=STG_CATALOG)

def gate_record(sha):
    return dict(sha=sha,parent=PARENT,r1_parent=R1_PARENT,r2_head=R2_HEAD,r3_parent=R3_PARENT,
        historical_base=HISTORICAL_BASE,base=PRODUCTION_BASE,delta=sorted(FILES),r2_delta=sorted(R2_FILES),
        security_delta=sorted(SECURITY_FILES),r3_delta=sorted(R3_FILES),production_sql_sha256=PRODUCTION_SQL_SHA256,
        sql_run=SQL_RUN,sql_artifact=SQL_ART,sql_digest=SQL_DIGEST,managed_run=STG_RUN,
        managed_artifact=STG_ART,managed_digest=STG_DIGEST,staging_catalog_sha256=STG_CATALOG)

def history_segments(sha):
    # Every intermediate endpoint is immutable. Do not add security paths to a
    # general-purpose future allowlist or rewrite the historical staging base.
    return ((PARENT,R2_HEAD,'A',FILES,'historical production delta'),
            (R1_PARENT,R2_HEAD,'M',R2_FILES,'historical R2 delta'),
            (HISTORICAL_BASE,PRODUCTION_BASE,'M',SECURITY_FILES,'reviewed main security delta'),
            (R2_HEAD,R3_PARENT,'M',SECURITY_FILES,'reviewed PR security delta'),
            (R3_PARENT,sha,'M',R3_FILES,'R3 reconciliation delta'))

def reconcile_history(sha):
    require(b3.BASE==HISTORICAL_BASE,'historical staging base changed')
    # Publication must be exactly one normal commit atop the reviewed PR head.
    require(b3.cmd(['git','rev-list','--parents','-n','1',sha]).split()==[sha,R3_PARENT],
            'R3 candidate must have the exact reviewed parent')
    for left,right,kind,paths,description in history_segments(sha):
        b3.cmd(['git','merge-base','--is-ancestor',left,right])
        rows=b3.cmd(['git','diff','--name-status','--no-renames',left,right]).splitlines()
        require(set(rows)=={kind+'\t'+p for p in paths} and len(rows)==len(paths),'unexpected '+description)
    # New main must already be incorporated in the reviewed parent; even a
    # clean PR merge against an unincorporated base is not sufficient evidence.
    b3.cmd(['git','merge-base','--is-ancestor',PRODUCTION_BASE,R3_PARENT])

def gate():
    sha,_=identity()
    reconcile_history(sha)
    live=gh('pulls/197')
    require(live.get('state')=='open' and live.get('draft') is True and live.get('merged') is False
        and live['head']['sha']==sha and live['head']['repo']['full_name']==b3.REPO
        and live['head']['ref']==b3.BRANCH and live['base']['sha']==PRODUCTION_BASE and live['base']['ref']=='main'
        and live['base']['repo']['full_name']==b3.REPO,'live PR changed')
    require(gh('git/ref/heads/main').get('object',{}).get('sha')==PRODUCTION_BASE,'main changed since qualification')
    evidence=staging_evidence()
    runs=paginated(f'actions/runs?head_sha={sha}&event=pull_request','workflow_runs','id')
    statuses=paginated(f'commits/{sha}/status','statuses','context',sha=sha)
    require(all(r.get('head_sha')==sha and positive_int(r.get('run_number'))
                and positive_int(r.get('run_attempt')) for r in runs),'workflow run identity mismatch')
    required_runs=[r for r in runs if r.get('name') in REQUIRED_WORKFLOWS]
    require(len({(r.get('name'),r.get('run_number')) for r in required_runs})==len(required_runs),
            'ambiguous required workflow run number')
    write('ci-runs.json',{'workflow_runs':[{k:r.get(k) for k in ('id','name','head_sha','run_number','run_attempt','status','conclusion')} for r in runs]})
    write('ci-statuses.json',{'statuses':[{k:s.get(k) for k in ('context','state')} for s in statuses]})
    require(ci_check(OUT/'ci-runs.json',OUT/'ci-statuses.json',sha)=='GO','exact-head CI not green')
    write('gate.json',gate_record(sha)); write('staging-binding.json',evidence)
    packet('NO-GO','CI and staging gate passed; production qualification not completed')

def target_env(url,api):
    require(api==f'https://{REF}.supabase.co','API origin not production')
    require(os.getenv('SKIP_DB_TARGET_VALIDATION','0')=='0','validation bypass forbidden')
    require(isinstance(url,str) and all(32<ord(c)<127 for c in url)
        and not re.search(r'%(?![0-9a-fA-F]{2})',url),'invalid DB URL characters')
    try:
        u=urlsplit(url); port=u.port
        user=unquote(u.username or '',errors='strict'); password=unquote(u.password or '',errors='strict')
        params=parse_qsl(u.query,keep_blank_values=True,strict_parsing=True)
    except (ValueError,UnicodeError): raise b3.Stop('invalid production URL') from None
    host=u.hostname or ''
    require(u.scheme in ('postgres','postgresql') and u.netloc.count('@')==1 and not u.fragment and
        u.path=='/postgres' and user and password and port in (None,5432)
        and not any(ord(c)<32 or ord(c)==127 for c in password),'invalid production DB URL')
    require((host==f'db.{REF}.supabase.co' and user=='postgres') or
        (re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pooler\.supabase\.com',host) and user==f'postgres.{REF}'),
        'DB host/user not production')
    require(b3.REF not in host+user and len({k for k,v in params})==len(params)
        and all(k in ('sslmode','application_name','connect_timeout') for k,v in params)
        and all(v in ('require','verify-ca','verify-full') for k,v in params if k=='sslmode'),'unsafe DB options')
    # Allowlist child environment. No inherited overrides, tokens, approvals, or DSNs.
    env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL','TMPDIR','SYSTEMROOT')}
    env.update(PGHOST=host,PGPORT='5432',PGDATABASE='postgres',PGUSER=user,PGPASSWORD=password,
               PGSSLMODE='verify-full',PGGSSENCMODE='disable',PGCONNECT_TIMEOUT='10',
               PGAPPNAME='as002b3-production',PGCLIENTENCODING='UTF8')
    return env

@contextmanager
def prod_ca():
    raw=os.getenv('PROD_DB_ROOT_CA_PEM','')
    pem=raw.replace('\r\n','\n').strip()+'\n'
    require(pem.isascii() and len(pem)<=65536 and re.fullmatch(
        r'(?:-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----\n\s*)+',pem) is not None,'production CA missing or malformed')
    try:
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT); ctx.load_verify_locations(cadata=pem)
        require(ctx.cert_store_stats()['x509_ca']>0,'production CA has no CA certificate')
    except (ssl.SSLError,ValueError): raise b3.Stop('production CA invalid') from None
    with tempfile.TemporaryDirectory(prefix='as002b3-prod-ca-') as directory:
        path=Path(directory)/'root.pem'
        fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w',encoding='ascii',newline='\n') as h: h.write(pem)
        yield str(path)

@contextmanager
def connect():
    env=target_env(os.getenv('PROD_DB_URL',''),os.getenv('PROD_API_URL',''))
    guard={k:v for k,v in env.items() if not k.startswith('PG')}
    guard.update(PROD_DB_URL=os.environ['PROD_DB_URL'],PROD_PROJECT_REF=REF,STAGING_PROJECT_REF=b3.REF)
    b3.cmd(['bash',str(HERE.parent/'as002b1-production-cutover/validate-prod-target.sh')],env=guard)
    with prod_ca() as ca:
        env['PGSSLROOTCERT']=ca
        db=b3.DB(env)
        db.check("current_database()='postgres' AND current_user='postgres' AND current_setting('server_version_num')::int BETWEEN 160000 AND 179999",'production DB identity/version mismatch')
        write('connection.json',{'production_ref':REF,'tls':'verify-full','status':'verified'})
        yield db,env

# All existing columns referenced by the frozen residue query and its production
# extension. The customer-party audit predicate accesses the whole row as JSON.
RESIDUE_EXISTING={
    'auth.users':('id','email'),
    'public.profiles':('id',),
    'public.service_centers':('id','slug'),
    'public.service_center_memberships':('service_center_id','profile_id'),
    'public.service_center_membership_events':('service_center_id','profile_id','actor_id'),
    'public.service_customer_parties':('id','service_center_id'),
    'public.service_customer_party_audit':('to_jsonb(a)',),
    'public.machines':('id','serial_number','serial_number_raw','serial_canonical'),
    'public.admin_audit_log':('actor_id',),
    'public.tickets':('id','user_id','title','description'),
    'public.subscriptions':('user_id',),
    'auth.identities':('user_id',),
    'auth.sessions':('user_id',),
    'auth.refresh_tokens':('user_id',),
}
RESIDUE_NEW={
    'public.asset_party_relationship':('party_id','service_center_id','created_by_employee_id','idempotency_key'),
    'public.asset_party_relationship_audit':('actor_id','details'),
    'admin_private.as002b3_serial_reservation':('serial_key',),
}

def unknown_machine_fks(inv,ledger):
    unexpected=[]
    for f in inv:
        if f['kind']!='constraint' or not f['detail']['machine_fk']:
            continue
        rel=f['identity'].rsplit('.',1)[0]; cols=f['detail']['columns']
        allowed=(len(cols)==1 and rel+'.'+cols[0] in b3.FK_ALLOW) or (f['identity']==EXTRA_FK and f['detail']==EXTRA_DETAIL)
        recorded=(rel=='public.asset_party_relationship' and cols==['machine_id','service_center_id']
                  and ledger.get(b3.VERSION)==b3.NAME)
        if not (allowed or recorded):
            unexpected.append({'identity':f['identity'],'columns':cols})
    return unexpected

def preflight_projections(state):
    checks={table:list(cols) for table,cols in RESIDUE_EXISTING.items()}
    for fk in sorted(b3.FK_ALLOW|{EXTRA_COL}):
        table,col=fk.rsplit('.',1)
        checks.setdefault(table,[]).append(col)
    if state=='recorded-verified-skip':
        checks['public.machines'].append('as002b3_center_id')
        checks.update({table:list(cols) for table,cols in RESIDUE_NEW.items()})
    else:
        require(state=='fresh','unknown preflight migration state')
    return sorted(checks.items())

def preflight_read_probes(db,state):
    # Compile and permission-check projections in explicit read-only transactions;
    # LIMIT 0 yields no customer rows. No trigger or write is executed.
    results=[]
    for table,cols in preflight_projections(state):
        probe={'table':table,'columns':cols,'pass':False}
        results.append(probe)
        try:
            require(db.read(f"SELECT {','.join(cols)} FROM {table} AS a LIMIT 0;")=='',
                    'unexpected preflight projection output')
            probe['pass']=True
        except b3.Stop:
            raise b3.Stop('preflight column read failed: '+table+'.'+','.join(cols)) from None
        finally:
            write('preflight-column-probes.json',results)

def capture(db,sha):
    # Persist observed metadata before any shape gate can reject it. The approval
    # snapshot is still written ONLY after the full qualified preflight passes.
    for filename in ('preflight-inventory.json','preflight-identity.json','preflight-observed-catalog.json',
                     'preflight-observed-ledger.json','preflight-unexpected-machine-fks.json','preflight-column-probes.json'):
        (OUT/filename).unlink(missing_ok=True)
    inv=db.inventory()
    write('preflight-observed-catalog.json',inv)
    ledger=db.ledger()
    write('preflight-observed-ledger.json',ledger)
    unexpected=unknown_machine_fks(inv,ledger)
    write('preflight-unexpected-machine-fks.json',unexpected)
    require(not unexpected,'unreviewed machine FK consumer: '+json.dumps(unexpected,ensure_ascii=True,separators=(',',':')))
    snap=prod_preflight(db)
    require(snap['catalog']==inv and snap['ledger']==ledger,'catalog or ledger changed during preflight')
    preflight_read_probes(db,snap['state'])
    # Preserve a successful approval fingerprint only for the checked snapshot.
    require(db.inventory()==inv and db.ledger()==ledger,'catalog or ledger changed during column probes')
    fp=digest(canonical(snap))
    write('preflight-inventory.json',snap)
    write('preflight-identity.json',dict(candidate_sha=sha,production_ref=REF,catalog_sha256=fp,state=snap['state']))
    return snap,fp

def approval(raw,sha):
    try: a=json.loads(raw)
    except (ValueError,TypeError): raise b3.Stop('missing or invalid production approval') from None
    require(type(a) is dict,'invalid approval')
    expected=dict(repository=b3.REPO,pr=197,candidate_sha=sha,production_ref=REF,scope=PROD_SCOPE,production_sql_sha256=PRODUCTION_SQL_SHA256,
        production_base_sha=PRODUCTION_BASE,r3_parent_sha=R3_PARENT,
        managed_run=STG_RUN,managed_artifact=STG_ART,migration_sha256=b3.MIG_HASH,
        preflight_run=a.get('preflight_run'),preflight_artifact=a.get('preflight_artifact'),
        preflight_artifact_digest=a.get('preflight_artifact_digest'),catalog_sha256=a.get('catalog_sha256'),
        reviewed_privileged_readers_writers_and_trigger_side_effects=True,
        maintenance_window_confirmed=True,retain_immutable_synthetic_records=False)
    require(type(a.get('pr')) is int and type(a.get('managed_run')) is int and type(a.get('managed_artifact')) is int
        and positive_int(a.get('preflight_run')) and positive_int(a.get('preflight_artifact'))
        and hex64(a.get('preflight_artifact_digest')) and hex64(a.get('catalog_sha256'))
        and a.get('reviewed_privileged_readers_writers_and_trigger_side_effects') is True
        and a.get('maintenance_window_confirmed') is True and a.get('retain_immutable_synthetic_records') is False
        and a==expected,'production approval scope mismatch')
    return a

def reviewed_preflight(a,sha):
    rid,aid,h=a['preflight_run'],a['preflight_artifact'],a['preflight_artifact_digest']
    run,art=gh(f'actions/runs/{rid}'),gh(f'actions/artifacts/{aid}')
    attempt=run.get('run_attempt')
    require(positive_int(attempt) and rid!=int(os.environ['GITHUB_RUN_ID'])
        and artifact_ok(run,art,rid,aid,sha,PATH,f'as002b3-production-qualification-evidence-{rid}-{attempt}',h),
        'production preflight artifact binding')
    ev=download_json(art,h,['packet.json','preflight-inventory.json','preflight-identity.json','gate.json','connection.json',
        'preflight-observed-catalog.json','preflight-observed-ledger.json','preflight-unexpected-machine-fks.json','preflight-column-probes.json'])
    p=ev['packet.json']; snap=ev['preflight-inventory.json']; fp=a['catalog_sha256']
    require(p.get('verdict')=='PREFLIGHT_READY' and p.get('stage')=='read-only review required'
        and p.get('candidate_sha')==sha and p.get('production_ref')==REF and p.get('catalog_sha256')==fp
        and p.get('production_base_sha')==PRODUCTION_BASE and p.get('r3_parent_sha')==R3_PARENT
        and p.get('migration_sha256')==b3.MIG_HASH and p.get('production_sql_sha256')==PRODUCTION_SQL_SHA256
        and snap.get('production_sql_sha256')==PRODUCTION_SQL_SHA256 and p.get('release_authority')=='NONE'
        and ev['preflight-identity.json']==dict(candidate_sha=sha,production_ref=REF,catalog_sha256=fp,state=snap.get('state'))
        and snap.get('state') in ('fresh','recorded-verified-skip') and digest(canonical(snap))==fp
        and ev['preflight-observed-catalog.json']==snap.get('catalog')
        and ev['preflight-observed-ledger.json']==snap.get('ledger')
        and ev['preflight-unexpected-machine-fks.json']==[]
        and ev['preflight-column-probes.json']==[{'table':table,'columns':cols,'pass':True}
            for table,cols in preflight_projections(snap['state'])]
        and ev['connection.json']==dict(production_ref=REF,tls='verify-full',status='verified')
        and ev['gate.json']==gate_record(sha),'reviewed preflight evidence mismatch')
    ticket_catalog(snap['catalog'],snap['state'])
    return fp

def preflight():
    sha,label=identity(); require(label==PRE_LABEL,'preflight label required')
    require(read('gate.json')==gate_record(sha),'gate marker mismatch')
    with connect() as (db,env):
        snap,fp=capture(db,sha)
        check_dump_client(db,env)
    packet('PREFLIGHT_READY','read-only review required',catalog_sha256=fp,state=snap['state'])

def file_sha(path):
    with open(path,'rb') as h: return hashlib.file_digest(h,'sha256').hexdigest()

def pipeline(left,right,leftenv,rightenv,timeout):
    # No plaintext on disk, raw stderr discarded; require BOTH exit codes.
    procs=[]
    try:
        p=subprocess.Popen(left,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=leftenv,cwd=ROOT)
        procs.append(p)
        try:
            s=subprocess.Popen(right,stdin=p.stdout,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env=rightenv,cwd=ROOT)
            procs.append(s)
        finally:
            p.stdout.close()
        require(s.wait(timeout=timeout)==0 and p.wait(timeout=30)==0,'recovery pipeline failed')
    except (OSError,subprocess.TimeoutExpired): raise b3.Stop('recovery pipeline unavailable or timeout') from None
    finally:
        for proc in reversed(procs):
            if proc.poll() is None: proc.kill()
            proc.wait()

def check_dump_client(db,env):
    major=int(db.read("SELECT current_setting('server_version_num')::int / 10000;"))
    version=b3.cmd(['pg_dump','--version'],env=env)
    match=re.search(r'\b(\d+)\.\d+',version)
    require(match and int(match.group(1))>=major,'pg_dump client older than server')
    return int(match.group(1))

def recovery(env,db):
    require(not RECOVERY.exists(),'recovery path already exists; new run required')
    passphrase=os.getenv('PROD_BACKUP_PASSPHRASE','')
    require(len(passphrase)>=24 and '\r' not in passphrase and '\n' not in passphrase,'backup passphrase absent or invalid')
    check_dump_client(db,env)
    RECOVERY.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='as002b3-prod-recovery-') as td:
        key=Path(td)/'passphrase'
        fd=os.open(key,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with os.fdopen(fd,'w',encoding='utf-8') as h: h.write(passphrase)
        clean={k:v for k,v in env.items() if not k.startswith('PG')}
        clean['GNUPGHOME']=td
        gpg=['gpg','--batch','--no-tty','--no-symkey-cache','--pinentry-mode','loopback','--passphrase-file',str(key)]
        try:
            pipeline(['pg_dump','-w','--format=custom','--schema=public','--schema=auth','--schema=storage',
                      '--schema=admin_private','--schema=supabase_migrations'],gpg+['--symmetric','--cipher-algo','AES256','--output',str(RECOVERY)],env,clean,1200)
            require(RECOVERY.is_file() and RECOVERY.stat().st_size>0,'empty encrypted recovery')
            pipeline(gpg+['--decrypt',str(RECOVERY)],['pg_restore','--exit-on-error','--file=/dev/null'],clean,clean,1200)
        except Exception:
            RECOVERY.unlink(missing_ok=True)
            raise
        finally:
            try:
                subprocess.run(['gpgconf','--kill','gpg-agent'],env=clean,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15)
            except (OSError,subprocess.TimeoutExpired):
                pass
    return dict(ciphertext_sha256=file_sha(RECOVERY),ciphertext_bytes=RECOVERY.stat().st_size,
                encryption='AES256',archive_decode_verified=True,restore_executed=False)

def approved_args(sha,label):
    require(label==APPLY_LABEL,'qualification label required')
    require(read('gate.json')==gate_record(sha),'gate marker mismatch')
    a=approval(os.getenv('PROD_APPROVAL'),sha)
    fp=reviewed_preflight(a,sha)
    return a,fp

def backup():
    sha,label=identity()
    a,fp=approved_args(sha,label)
    with connect() as (db,env):
        snap,current=capture(db,sha)
        require(current==fp,'production drift since review')
        result=recovery(env,db)
        require(digest(canonical(prod_preflight(db)))==fp,'production catalog drift during backup')
    result.update(candidate_sha=sha,catalog_sha256=fp,run_id=int(os.environ['GITHUB_RUN_ID']),
                  run_attempt=int(os.environ['GITHUB_RUN_ATTEMPT']))
    write('recovery.json',result)
    packet('NO-GO','encrypted recovery verified locally; upload and apply still pending',catalog_sha256=fp)

def recovery_binding(sha,fp):
    rid=int(os.environ['GITHUB_RUN_ID']); attempt=int(os.environ['GITHUB_RUN_ATTEMPT'])
    a=read('recovery.json')
    require(a.get('candidate_sha')==sha and a.get('catalog_sha256')==fp and a.get('run_id')==rid
        and a.get('run_attempt')==attempt and a.get('archive_decode_verified') is True
        and a.get('restore_executed') is False and a.get('encryption')=='AES256'
        and RECOVERY.is_file() and a.get('ciphertext_bytes')==RECOVERY.stat().st_size
        and a.get('ciphertext_sha256')==file_sha(RECOVERY),'recovery evidence mismatch')
    aid=os.getenv('RECOVERY_ARTIFACT_ID',''); checksum=os.getenv('RECOVERY_ARTIFACT_DIGEST','')
    require(re.fullmatch('[1-9][0-9]*',aid) and hex64(checksum),'recovery artifact output absent')
    art=gh(f'actions/artifacts/{aid}')
    require(art.get('id')==int(aid) and art.get('name')==f'as002b3-production-recovery-{rid}-{attempt}'
        and art.get('expired') is False and art.get('digest')=='sha256:'+checksum
        and art.get('workflow_run',{}).get('id')==rid and art.get('workflow_run',{}).get('head_sha')==sha
        and positive_int(art.get('size_in_bytes')),'encrypted recovery upload not verified')
    write('recovery-upload.json',dict(artifact=int(aid),digest=checksum,run_id=rid,run_attempt=attempt))

def production_acceptance_sql(tag,ids):
    source=acceptance.acceptance_sql(tag,ids)
    customer=ids[4]; legacy=ids[-1]
    tid=str(uuid5(UUID(legacy),'prod-r2-ticket'))
    rejected=str(uuid5(UUID(legacy),'prod-r2-rejected-ticket'))
    missing=str(uuid5(UUID(legacy),'prod-r2-missing-machine'))
    marker=q(tag); title=q(tag)
    uid=q(customer)
    claims=q(json.dumps(dict(sub=customer,role='authenticated',is_anonymous=False),separators=(',',':')))
    actor=f"""RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub',{uid},true);
    PERFORM set_config('request.jwt.claim.role','authenticated',true);
    PERFORM set_config('request.jwt.claims',{claims},true);
    PERFORM set_config('request.jwt.claim',{claims},true);
    SET LOCAL ROLE authenticated;"""
    def insert(row,machine):
        return f"INSERT INTO public.tickets(id,user_id,title,description,machine_id) VALUES({q(row)},{uid},{title},{marker},{machine})"
    def deny(statement,state,name,message=None):
        check=("IF SQLERRM <> "+q(message)+" THEN RAISE; END IF;") if message else "NULL;"
        return (f"BEGIN {statement}; RAISE EXCEPTION 'unexpected success: {name}' USING ERRCODE='P0001'; "
                f"EXCEPTION WHEN SQLSTATE '{state}' THEN {check} END;")
    msg='Account-free machine linkage is not enabled in this workflow'
    update=f"UPDATE public.tickets SET machine_id=mid WHERE id={q(tid)}"
    hit=f"EXISTS(SELECT 1 FROM public.tickets WHERE id={q(tid)} AND user_id={uid} AND machine_id={q(legacy)})"
    checks=[
        actor,insert(tid,q(legacy))+';',
        f"IF ({hit}) IS DISTINCT FROM true THEN RAISE EXCEPTION 'assertion prod-legacy-ticket-link-preserved'; END IF;",
        deny(insert(rejected,'mid'),'42501',TICKET_ASSERTIONS[1],msg),
        deny(update,'42501',TICKET_ASSERTIONS[2],msg),
        'RESET ROLE; SET LOCAL ROLE service_role;',
        deny(insert(rejected,'mid'),'42501',TICKET_ASSERTIONS[3],msg),
        deny(update,'42501',TICKET_ASSERTIONS[4],msg),
        'RESET ROLE;',
        deny(insert(rejected,q(missing)),'23503',TICKET_ASSERTIONS[5]),
        f"IF NOT ({hit}) OR EXISTS(SELECT 1 FROM public.tickets WHERE id={q(rejected)}) THEN "
        "RAISE EXCEPTION 'assertion prod-ticket-unchanged-after-denials'; END IF;",
    ]
    ending="RESET ROLE; END $b3stg$;\nROLLBACK;"
    output="SELECT 'ROLLBACK COMPLETE';"
    require(source.count(ending)==1 and source.count(output)==1,'frozen acceptance layout mismatch')
    return source.replace(ending,"\n".join(checks)+"\n"+ending).replace(output,
        "\n".join("SELECT "+q('PASS '+name)+";" for name in TICKET_ASSERTIONS)+"\n"+output)

def residue_sql(tag,ids):
    # The qualified rollback battery also exercises Auth-user triggers; verify
    # their subscription/identity/session effects separately on production.
    base=acceptance.residue_sql(tag,ids).rstrip().removesuffix(';')
    users=','.join(q(i) for i in ids[:7])
    ticket_ids=','.join(q(str(uuid5(UUID(ids[-1]),suffix))) for suffix in ('prod-r2-ticket','prod-r2-rejected-ticket'))
    missing_machine=q(str(uuid5(UUID(ids[-1]),'prod-r2-missing-machine')))
    return base+f"""
      AND NOT EXISTS(SELECT 1 FROM public.machines WHERE id={missing_machine})
      AND NOT EXISTS(SELECT 1 FROM public.tickets WHERE user_id IN ({users}) OR title={q(tag)} OR id IN ({ticket_ids}))
      AND NOT EXISTS(SELECT 1 FROM public.subscriptions WHERE user_id IN ({users}))
      AND NOT EXISTS(SELECT 1 FROM auth.identities WHERE user_id IN ({users}))
      AND NOT EXISTS(SELECT 1 FROM auth.sessions WHERE user_id IN ({users}))
      AND NOT EXISTS(SELECT 1 FROM auth.refresh_tokens WHERE user_id::text IN ({users}));"""

def apply_connected(db,sha,fp,snap):
    require(digest(canonical(snap))==fp and snap.get('production_sql_sha256')==PRODUCTION_SQL_SHA256,'production drift since review')
    ticket_catalog(snap['catalog'],snap['state'])
    write('apply-state.json',dict(mode=snap['state'],state='not-started',migration_sha256=b3.MIG_HASH))
    if snap['state']=='fresh':
        write('apply-state.json',dict(mode='fresh',state='apply-attempted; outcome unknown until verified',migration_sha256=b3.MIG_HASH))
        sql=production_sql()
        write('production-sql-identity.json',dict(frozen_sha256=b3.MIG_HASH,executed_sha256=PRODUCTION_SQL_SHA256))
        db.sql(sql,timeout=240)
        write('apply-state.json',dict(mode='fresh',state='migration process completed; ledger not yet verified',migration_sha256=b3.MIG_HASH))
        prod_verify_catalog(db)
        require(b3.legacy_acl(db)==snap['legacy_function_metadata'],'legacy function ACL/metadata changed')
        require(ticket_legacy_metadata(db.inventory())==ticket_legacy_metadata(snap['catalog']),
                'legacy tickets catalog changed beyond the B3 guard')
        db.sql("BEGIN; SET LOCAL standard_conforming_strings=on; INSERT INTO supabase_migrations.schema_migrations(version,statements,name) VALUES ("+
               q(b3.VERSION)+",ARRAY["+q(sql)+"]::text[],"+q(b3.NAME)+"); COMMIT;")
    else:
        require(snap['state']=='recorded-verified-skip','unknown migration state')
        prod_verify_catalog(db)
    require(db.ledger().get(b3.VERSION)==b3.NAME,'exact production ledger pair missing')
    verify_execution_ledger(db)
    write('apply-state.json',dict(mode=snap['state'],state='catalog and exact ledger verified',migration_sha256=b3.MIG_HASH))
    write('post-ledger.json',db.ledger())
    post=db.inventory(); write('post-catalog.json',post)
    tag='B3STG-'+uuid4().hex.upper(); ids=[str(uuid4()) for _ in range(13)]
    require(db.read(residue_sql(tag,ids))=='t','fixture scope not vacant')
    write('fixture-scope.json',dict(tag=tag,ids=ids,mode='production rollback only'))
    try:
        lines=db.sql(production_acceptance_sql(tag,ids),timeout=150).splitlines()
        require(lines==['PASS '+x for x in EXPECTED]+['ROLLBACK COMPLETE'],'SQL assertion inventory mismatch')
        write('sql-results.json',{'pass':len(EXPECTED),'fail':0,'names':EXPECTED})
    finally:
        clean=False
        try: clean=db.read(residue_sql(tag,ids))=='t'
        finally: write('cleanup.json',{'zero_scoped_residue':clean})
        require(clean,'production rollback residue unknown or present')
    prod_verify_catalog(db)
    verify_execution_ledger(db)
    require(db.ledger().get(b3.VERSION)==b3.NAME and db.inventory()==post,'post-qualification catalog/ledger drift')
    packet('PRODUCTION_SQL_QUALIFIED','production migration and rollback SQL passed; hosted managed qualification is staging only',
           catalog_sha256=fp,post_catalog_sha256=digest(canonical(post)),assertions=len(EXPECTED),
           cleanup='zero scoped residue',retained_synthetic_records=0)

def apply():
    sha,label=identity()
    # Recheck live PR, CI and staged artifacts after recovery, before any writes.
    gate()
    _,fp=approved_args(sha,label)
    recovery_binding(sha,fp)
    with connect() as (db,_):
        snap,current=capture(db,sha)
        require(current==fp,'production drift since reviewed preflight')
        apply_connected(db,sha,fp,snap)

if __name__=='__main__':
    try:
        require(len(sys.argv)==2 and sys.argv[1] in ('gate','preflight','backup','apply'),'invalid command')
        {'gate':gate,'preflight':preflight,'backup':backup,'apply':apply}[sys.argv[1]]()
    except b3.Stop as exc:
        packet('NO-GO',str(exc))
        sys.exit(1)
    except Exception:
        packet('NO-GO','unexpected failure; inspect scoped evidence; no automatic replay')
        sys.exit(1)
