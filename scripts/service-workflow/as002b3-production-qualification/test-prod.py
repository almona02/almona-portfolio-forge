#!/usr/bin/env python3
"""Offline, no hosted connections or credentials. Mocks cover orchestration, not PG."""
import copy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import zipfile

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('qualify_prod',HERE/'qualify-prod.py')
p=importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
Stop=p.b3.Stop
SHA='d'*40
FP='e'*64
HASH='f'*64
API=f'https://{p.REF}.supabase.co'
URL=f'postgresql://postgres:fixture%40password@db.{p.REF}.supabase.co:5432/postgres?sslmode=require'
EVENT={'action':'labeled','number':197,'label':{'name':p.PRE_LABEL},'pull_request':{
    'number':197,'draft':True,'state':'open','merged':False,
    'head':{'sha':SHA,'ref':p.b3.BRANCH,'repo':{'full_name':p.b3.REPO}},
    'base':{'sha':p.PRODUCTION_BASE,'ref':'main','repo':{'full_name':p.b3.REPO}}}}
APPROVAL=dict(repository=p.b3.REPO,pr=197,candidate_sha=SHA,production_ref=p.REF,scope=p.PROD_SCOPE,production_sql_sha256=p.PRODUCTION_SQL_SHA256,
    production_base_sha=p.PRODUCTION_BASE,r3_parent_sha=p.R3_PARENT,
    managed_run=p.STG_RUN,managed_artifact=p.STG_ART,migration_sha256=p.b3.MIG_HASH,
    preflight_run=123,preflight_artifact=456,preflight_artifact_digest=HASH,catalog_sha256=FP,
    reviewed_privileged_readers_writers_and_trigger_side_effects=True,maintenance_window_confirmed=True,
    retain_immutable_synthetic_records=False)

class Offline(unittest.TestCase):
    def setUp(self):
        self.t=tempfile.TemporaryDirectory()
        self.addCleanup(self.t.cleanup)
        self.out=Path(self.t.name)/'evidence'
        self.rec=Path(self.t.name)/'recovery'/'cipher.gpg'
        self.out_patch=patch.multiple(p,OUT=self.out,RECOVERY=self.rec)
        self.out_patch.start()
        self.addCleanup(self.out_patch.stop)
        self.env_patch=patch.dict(os.environ,{'CANDIDATE_SHA':SHA,'GITHUB_RUN_ID':'987','GITHUB_RUN_ATTEMPT':'1',
                                              'SKIP_DB_TARGET_VALIDATION':'0'},clear=False)
        self.env_patch.start()
        self.addCleanup(self.env_patch.stop)

    def test_frozen_migration_and_inventory(self):
        self.assertEqual(p.digest(p.b3.MIG.read_bytes()),p.b3.MIG_HASH)
        self.assertEqual(len(p.b3.function_pins()),12)
        self.assertEqual(len(p.acceptance.EXPECTED),43)
        self.assertEqual(len(set(p.acceptance.EXPECTED)),43)
        self.assertEqual(len(p.FILES),3)

    def test_event_exact_and_mutation_label(self):
        self.assertTrue(p.event_ok(EVENT,SHA,p.PRE_LABEL))
        e=copy.deepcopy(EVENT); e['label']['name']=p.APPLY_LABEL
        self.assertTrue(p.event_ok(e,SHA,p.APPLY_LABEL))
        self.assertFalse(p.event_ok(e,SHA,p.PRE_LABEL))

    def test_event_denials(self):
        for field,value in [('draft',False),('state','closed'),('merged',True),('number',196)]:
            with self.subTest(field=field):
                e=copy.deepcopy(EVENT); e['pull_request'][field]=value
                self.assertFalse(p.event_ok(e,SHA,p.PRE_LABEL))
        for part,field,value in [('head','sha','a'*40),('head','ref','main'),('base','sha','b'*40),('base','ref','dev')]:
            with self.subTest(part=part,field=field):
                e=copy.deepcopy(EVENT); e['pull_request'][part][field]=value
                self.assertFalse(p.event_ok(e,SHA,p.PRE_LABEL))
        for part in ('head','base'):
            e=copy.deepcopy(EVENT); e['pull_request'][part]['repo']['full_name']='fork/repo'
            self.assertFalse(p.event_ok(e,SHA,p.PRE_LABEL))
        for key,val in [('action','synchronize'),('number',196)]:
            e=copy.deepcopy(EVENT); e[key]=val
            self.assertFalse(p.event_ok(e,SHA,p.PRE_LABEL))

    def test_target_direct_and_pooler(self):
        pool=f'postgres://postgres.{p.REF}:fixture@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'
        for url in (URL,pool):
            with self.subTest(url=url):
                env=p.target_env(url,API)
                self.assertEqual(env['PGPORT'],'5432')
                self.assertEqual(env['PGSSLMODE'],'verify-full')
                self.assertEqual(env['PGGSSENCMODE'],'disable')
                self.assertEqual(env['PGDATABASE'],'postgres')
        self.assertEqual(p.target_env(URL,API)['PGPASSWORD'],'fixture@password')

    def test_target_rejections(self):
        bad=[URL.replace(p.REF,p.b3.REF),URL.replace('supabase.co','supabase.co.evil.test'),
             URL.replace('5432','6543'),URL.replace('/postgres?','/other?'),
             URL+'&host=127.0.0.1',URL+'&%68ost=127.0.0.1',URL+'&options=x',
             URL.replace('sslmode=require','sslmode=disable'),URL+'&sslmode=verify-full',
             URL.replace('fixture%40password','fixture%0Apassword'),URL.replace('%40','%XX'),
             URL+'#fragment',URL.replace('postgresql','https'),URL.replace('5432','abc'),
             URL.replace(f'db.{p.REF}.supabase.co',f'db.{p.REF}.supabase.co,127.0.0.1'),
             f'postgresql://postgres.{p.b3.REF}:fixture@aws.pooler.supabase.com/postgres',
             f'postgresql://postgres:fixture@aws.pooler.supabase.com/postgres','']
        for url in bad:
            with self.subTest(url=url), self.assertRaises(Stop): p.target_env(url,API)
        for api in ('http://'+p.REF+'.supabase.co',API+'/',API+'.evil.test',f'https://{p.b3.REF}.supabase.co'):
            with self.subTest(api=api),self.assertRaises(Stop): p.target_env(URL,api)

    def test_inherited_environment_not_forwarded(self):
        with patch.dict(os.environ,dict(PGHOST='malicious',PGSERVICE='other',PGHOSTADDR='127.0.0.1',
            PGSSLMODE='disable',PGSSLROOTCERT='/other',PGOPTIONS='unsafe',PROD_APPROVAL='fixture',
            GH_TOKEN='fixture',DATABASE_URL='fixture',PROD_DB_ROOT_CA_PEM='fixture')):
            e=p.target_env(URL,API)
            self.assertEqual(e['PGHOST'],f'db.{p.REF}.supabase.co')
            for k in ('PGSERVICE','PGHOSTADDR','PGSSLROOTCERT','PGOPTIONS','PROD_APPROVAL','GH_TOKEN','DATABASE_URL','PROD_DB_ROOT_CA_PEM'):
                self.assertNotIn(k,e)
        with patch.dict(os.environ,{'SKIP_DB_TARGET_VALIDATION':'1'}),self.assertRaises(Stop):
            p.target_env(URL,API)

    def test_ca_negatives(self):
        for pem in ('','not a PEM','-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
                    '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----'):
            with self.subTest(case=pem[:22]),patch.dict(os.environ,{'PROD_DB_ROOT_CA_PEM':pem}),self.assertRaises(Stop):
                with p.prod_ca(): pass

    @unittest.skipUnless(shutil.which('openssl'),'openssl not installed')
    def test_ca_actual_parse_file_and_cleanup(self):
        key=Path(self.t.name)/'test-key'; cert=Path(self.t.name)/'test-cert'
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=offline fixture',
                        '-addext','basicConstraints=critical,CA:TRUE','-keyout',str(key),'-out',str(cert)],
                        check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        with patch.dict(os.environ,{'PROD_DB_ROOT_CA_PEM':cert.read_text()}):
            with p.prod_ca() as f:
                c=Path(f)
                self.assertEqual(c.read_text(),cert.read_text())
                self.assertEqual(c.stat().st_mode & 0o777,0o600)
                self.assertNotIn(str(self.out),str(c))
            self.assertFalse(c.exists())
            with self.assertRaises(RuntimeError):
                with p.prod_ca() as f:
                    c=Path(f)
                    raise RuntimeError('fixture')
            self.assertFalse(c.exists())

    def test_approval_exact(self):
        self.assertEqual(p.approval(json.dumps(APPROVAL),SHA),APPROVAL)

    def test_approval_rejections(self):
        for k,v in [('pr',196),('candidate_sha','a'*40),('production_ref',p.b3.REF),('managed_run',0),
                    ('managed_artifact',0),('preflight_run',True),('preflight_artifact',0),
                    ('preflight_artifact_digest','bad'),('catalog_sha256','bad'),('migration_sha256','a'*64),
                    ('scope','release'),('production_base_sha',p.HISTORICAL_BASE),('r3_parent_sha',p.R2_HEAD),
                    ('maintenance_window_confirmed',1),
                    ('reviewed_privileged_readers_writers_and_trigger_side_effects',False),
                    ('retain_immutable_synthetic_records',True)]:
            with self.subTest(field=k), self.assertRaises(Stop):
                p.approval(json.dumps(dict(APPROVAL,**{k:v})),SHA)
        for raw in ('','{','[]','null',json.dumps(dict(APPROVAL,extra=True))):
            with self.subTest(raw=raw[:20]),self.assertRaises(Stop): p.approval(raw,SHA)

    def test_artifact_binding(self):
        run=dict(id=1,head_sha=SHA,status='completed',conclusion='success',path=p.PATH,event='pull_request')
        art=dict(id=2,name='artifact',expired=False,digest='sha256:'+HASH,workflow_run=dict(id=1,head_sha=SHA))
        def check(r,a): return p.artifact_ok(r,a,1,2,SHA,p.PATH,'artifact',HASH)
        self.assertTrue(check(run,art))
        for k,v in [('id',9),('head_sha','x'),('status','in_progress'),('conclusion','failure'),('event','push'),('path','other')]:
            self.assertFalse(check(dict(run,**{k:v}),art),k)
        for k,v in [('id',3),('name','other'),('expired',True),('digest','sha256:'+'0'*64),('workflow_run',{'id':9,'head_sha':SHA})]:
            self.assertFalse(check(run,dict(art,**{k:v})),k)

    def test_zip_bytes_and_names(self):
        def archive(entries):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,'w') as z:
                for n,v in entries: z.writestr(n,json.dumps(v))
            return buf.getvalue()
        data=archive([('packet.json',{'pass':1})])
        self.assertEqual(p.zip_json(data,p.digest(data),['packet.json']),{'packet.json':{'pass':1}})
        with self.assertRaises(Stop): p.zip_json(data,HASH,['packet.json'])
        with self.assertRaises(Stop): p.zip_json(data,p.digest(data),['missing.json'])
        for path in ('../bad','/bad','bad\\bad'):
            raw=archive([('packet.json',{}),(path,{})])
            with self.assertRaises(Stop): p.zip_json(raw,p.digest(raw),['packet.json'])

    def test_download_exact_size_and_digest(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,'w') as z: z.writestr('packet.json','{}')
        raw=b.getvalue(); art={'id':123,'size_in_bytes':len(raw)}
        with patch.object(p.subprocess,'run',return_value=Mock(returncode=0,stdout=raw)):
            self.assertEqual(p.download_json(art,p.digest(raw),['packet.json']),{'packet.json':{}})
            with self.assertRaises(Stop): p.download_json(dict(art,size_in_bytes=len(raw)+1),p.digest(raw),['packet.json'])
        with patch.object(p.subprocess,'run',return_value=Mock(returncode=1,stdout=raw)),self.assertRaises(Stop):
            p.download_json(art,p.digest(raw),['packet.json'])

    def test_managed_assertions_exact(self):
        names=(p.HERE.parent/'as002b3-stg-managed'/'assertion-inventory.txt').read_text().splitlines()
        rows=[{'name':n,'pass':True} for n in names]
        self.assertTrue(p.managed_assertions(rows))
        for bad in (rows[:-1],rows[:-1]+[rows[0]],rows[:-1]+[{'name':names[-1],'pass':False}],
                    rows[:-1]+[{'name':names[-1],'pass':1}],rows[:-1]+[{'name':'unknown','pass':True}]):
            self.assertFalse(p.managed_assertions(bad))

    @staticmethod
    def git_fixture(args):
        # Independent expected history, not derived from history_segments().
        segments={(p.PARENT,p.R2_HEAD):('A',p.FILES),
            (p.R1_PARENT,p.R2_HEAD):('M',p.R2_FILES),
            (p.HISTORICAL_BASE,p.PRODUCTION_BASE):('M',p.SECURITY_FILES),
            (p.R2_HEAD,p.R3_PARENT):('M',p.SECURITY_FILES),
            (p.R3_PARENT,SHA):('M',p.FILES)}
        if args==['git','rev-list','--parents','-n','1',SHA]:
            return SHA+' '+p.R3_PARENT
        pair=tuple(args[-2:])
        if args[1:4]==['diff','--name-status','--no-renames'] and pair in segments:
            kind,paths=segments[pair]
            return '\n'.join(kind+'\t'+f for f in sorted(paths))
        if args[1:3]==['merge-base','--is-ancestor'] and (pair in segments or pair==(p.PRODUCTION_BASE,p.R3_PARENT)):
            return ''
        raise AssertionError(args)

    def test_r3_exact_history_and_scope(self):
        self.assertEqual(p.SECURITY_FILES,{'fabricator-mobile/package-lock.json','fabricator-mobile/package.json',
            'package-lock.json','package.json','scripts/security/pillow_exception.py','scripts/security/test_pillow_exception.py'})
        self.assertEqual(p.b3.BASE,p.HISTORICAL_BASE)
        self.assertNotEqual(p.PRODUCTION_BASE,p.HISTORICAL_BASE)
        with patch.object(p.b3,'cmd',side_effect=self.git_fixture) as git:
            p.reconcile_history(SHA)
            git.assert_any_call(['git','merge-base','--is-ancestor',p.PRODUCTION_BASE,p.R3_PARENT])
        self.assertEqual(p.gate_record(SHA)['base'],p.PRODUCTION_BASE)
        self.assertEqual(p.gate_record(SHA)['historical_base'],p.HISTORICAL_BASE)
        self.assertEqual(p.gate_record(SHA)['r2_head'],p.R2_HEAD)
        self.assertEqual(p.gate_record(SHA)['r3_parent'],p.R3_PARENT)
        workflow=(p.ROOT/p.PATH).read_text()
        self.assertIn("github.event.pull_request.base.sha == '"+p.PRODUCTION_BASE+"'",workflow)
        self.assertNotIn("github.event.pull_request.base.sha == '"+p.HISTORICAL_BASE+"'",workflow)
        self.assertIn('REQUIRE_GPG_TEST: "1"',workflow)
        e=copy.deepcopy(EVENT); e['pull_request']['base']['sha']=p.HISTORICAL_BASE
        self.assertFalse(p.event_ok(e,SHA,p.PRE_LABEL))

    def test_r3_rejects_each_history_segment_drift_and_ancestry(self):
        for left,right,_,_,name in p.history_segments(SHA):
            for fault in ('extra','missing','duplicate','wrong-kind','not-ancestor'):
                def git(args):
                    result=self.git_fixture(args)
                    if args[-2:]==[left,right]:
                        if args[1]=='merge-base' and fault=='not-ancestor': raise Stop('fixture not ancestor')
                        if args[1]=='diff':
                            rows=result.splitlines()
                            if fault=='extra': rows.append('M\tunreviewed.py')
                            if fault=='missing': rows.pop()
                            if fault=='duplicate': rows.append(rows[0])
                            if fault=='wrong-kind': rows[0]='D'+rows[0][1:]
                            return '\n'.join(rows)
                    return result
                with self.subTest(segment=name,fault=fault),patch.object(p.b3,'cmd',side_effect=git),self.assertRaises(Stop):
                    p.reconcile_history(SHA)
        with patch.object(p.b3,'BASE',p.PRODUCTION_BASE),self.assertRaises(Stop): p.reconcile_history(SHA)

    def test_r3_rejects_non_direct_parent_and_unincorporated_main(self):
        for parent_line in (SHA+' '+p.R2_HEAD,SHA+' '+p.R3_PARENT+' '+p.PRODUCTION_BASE,SHA):
            def git(args):
                return parent_line if args[1]=='rev-list' else self.git_fixture(args)
            with self.subTest(parents=parent_line),patch.object(p.b3,'cmd',side_effect=git),self.assertRaises(Stop):
                p.reconcile_history(SHA)
        def no_base(args):
            if args==['git','merge-base','--is-ancestor',p.PRODUCTION_BASE,p.R3_PARENT]: raise Stop('fixture base not incorporated')
            return self.git_fixture(args)
        with patch.object(p.b3,'cmd',side_effect=no_base),self.assertRaises(Stop): p.reconcile_history(SHA)

    @unittest.skipUnless(shutil.which('git'),'git unavailable')
    def test_r3_real_git_history(self):
        repo=Path(self.t.name)/'isolated-git'; repo.mkdir()
        def git(*args):
            return subprocess.check_output(['git','-C',str(repo),*args],text=True,stderr=subprocess.PIPE).strip()
        def files(paths,value):
            for rel in paths:
                f=repo/rel; f.parent.mkdir(parents=True,exist_ok=True); f.write_text(value+'\n')
        def commit(name):
            git('add','-A'); git('commit','-m',name); return git('rev-parse','HEAD')
        git('init','-b','main'); git('config','user.name','fixture'); git('config','user.email','fixture@example.invalid')
        git('config','commit.gpgsign','false')
        files(p.SECURITY_FILES,'old dependency'); historic=commit('historical base')
        git('checkout','-b','feature'); files({'staged-fixture.txt'},'staged'); stage=commit('stage')
        files(p.FILES,'R1'); r1=commit('R1'); files(p.R2_FILES,'R2'); r2=commit('R2')
        git('checkout','main'); files(p.SECURITY_FILES,'security fix'); main=commit('security main')
        git('checkout','feature'); git('merge','--no-ff','main','-m','merge reviewed main')
        files({'scripts/security/pillow_exception.py','scripts/security/test_pillow_exception.py'},'reviewed PR policy'); parent=commit('PR security')
        files(p.FILES,'R3'); head=commit('R3')
        with patch.multiple(p,PARENT=stage,R1_PARENT=r1,R2_HEAD=r2,HISTORICAL_BASE=historic,PRODUCTION_BASE=main,R3_PARENT=parent),patch.multiple(p.b3,BASE=historic,ROOT=repo):
            p.reconcile_history(head)
            # Even a commit touching only allowed production paths is rejected
            # if followed by another commit, regardless of aggregate diff.
            files({p.PATH},'second revision'); other=commit('unexpected extra commit')
            with self.assertRaises(Stop): p.reconcile_history(other)
            git('reset','--hard',parent); files(p.FILES,'R3'); files({'unexpected.txt'},'unreviewed'); extra=commit('unexpected diff')
            with self.assertRaises(Stop): p.reconcile_history(extra)

    def test_r3_live_base_or_main_drift_stops_before_staging_evidence(self):
        for fault in ('base','main'):
            live=copy.deepcopy(EVENT['pull_request'])
            if fault=='base': live['base']['sha']=p.HISTORICAL_BASE
            def api(path):
                if path=='pulls/197': return live
                if path=='git/ref/heads/main': return {'object':{'sha':p.HISTORICAL_BASE if fault=='main' else p.PRODUCTION_BASE}}
                raise AssertionError(path)
            with self.subTest(fault=fault),patch.object(p,'identity',return_value=(SHA,p.PRE_LABEL)),patch.object(p.b3,'cmd',side_effect=self.git_fixture),patch.object(p,'gh',side_effect=api),patch.object(p,'staging_evidence') as staging,self.assertRaises(Stop):
                p.gate()
            staging.assert_not_called()

    def test_gate_ci_and_delta(self):
        import ci_evidence
        runs={'total_count':17,'workflow_runs':[dict(id=i+1,name=n,head_sha=SHA,run_number=1,run_attempt=1,
            status='completed',conclusion='success') for i,n in enumerate(ci_evidence.REQUIRED_WORKFLOWS)]}
        status={'sha':SHA,'total_count':2,'statuses':[dict(context=n,state='success') for n in ci_evidence.VERCEL_CONTEXTS]}
        live=EVENT['pull_request']
        def api(path):
            if path=='pulls/197': return live
            if path=='git/ref/heads/main': return {'object':{'sha':p.PRODUCTION_BASE}}
            if path.startswith('actions/runs?'): return runs
            if path.startswith('commits/'): return status
            raise AssertionError(path)
        extra=False
        def git(args):
            result=self.git_fixture(args)
            return result+'\nM\tother.py' if extra and args[1]=='diff' and args[-2:]==[p.R3_PARENT,SHA] else result
        with patch.object(p,'identity',return_value=(SHA,p.PRE_LABEL)),patch.object(p.b3,'cmd',side_effect=git),patch.object(p,'gh',side_effect=api),patch.object(p,'staging_evidence',return_value={}):
            p.gate()
            self.assertEqual(p.read('gate.json'),p.gate_record(SHA))
            runs['workflow_runs'][0]['conclusion']='failure'
            self.assertRaises(Stop,p.gate)
            runs['workflow_runs'][0]['conclusion']='success'
            status['statuses'][0]['state']='pending'
            self.assertRaises(Stop,p.gate)
            status['statuses'][0]['state']='success'
            extra=True
            self.assertRaises(Stop,p.gate)

    def test_runner_client_probe(self):
        workflow=(p.ROOT/p.PATH).read_text()
        self.assertIn('runs-on: ubuntu-26.04',workflow)
        self.assertNotIn('apt-get install',workflow)
        self.assertNotIn('/usr/lib/postgresql/17/bin',workflow)
        start=workflow.index('        run: |',workflow.index('Verify runner-provided PostgreSQL 18'))
        stop=workflow.index('      - name:',start)
        block='\n'.join(line[10:] for line in workflow[start:stop].splitlines()[1:])
        bindir=Path(self.t.name)/'bin'; bindir.mkdir()
        for exe in ('psql','pg_dump','pg_restore','gpg','gpgconf','openssl'):
            path=bindir/exe
            path.write_text(f'#!/bin/sh\necho "{exe} (PostgreSQL) 18.1"\n'); path.chmod(0o700)
        env=dict(os.environ,PATH=str(bindir)+os.pathsep+os.environ['PATH'])
        def run():
            return subprocess.run(['bash','-c',block],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        self.assertEqual(run().returncode,0)
        for exe in ('psql','pg_dump','pg_restore'):
            path=bindir/exe; path.write_text(f'#!/bin/sh\necho "{exe} (PostgreSQL) 17.6"\n')
            self.assertNotEqual(run().returncode,0,exe)
            path.write_text(f'#!/bin/sh\necho "{exe} (PostgreSQL) 18.1"\n')

    def test_paginated_runs_over_100(self):
        rows=[dict(id=i+1) for i in range(137)]
        def api(path):
            page=int(path.split('page=')[-1])
            return dict(total_count=len(rows),workflow_runs=rows[(page-1)*100:page*100])
        with patch.object(p,'gh',side_effect=api) as gh:
            self.assertEqual(p.paginated('actions/runs?head_sha='+SHA,'workflow_runs','id'),rows)
            self.assertEqual(gh.call_count,3)

    def test_paginated_statuses_over_100(self):
        rows=[dict(context=f'context-{i}') for i in range(111)]
        def api(path):
            self.assertIn('/status?per_page=100&page=',path)
            page=int(path.split('page=')[-1])
            return dict(sha=SHA,total_count=len(rows),statuses=rows[(page-1)*100:page*100])
        with patch.object(p,'gh',side_effect=api):
            self.assertEqual(p.paginated(f'commits/{SHA}/status','statuses','context',sha=SHA),rows)

    def test_paginated_incomplete_duplicate_and_changing_rejected(self):
        first=dict(total_count=101,workflow_runs=[{'id':i+1} for i in range(100)])
        second=dict(total_count=101,workflow_runs=[{'id':101}])
        variants=[
            [dict(first,total_count=1000)],
            [dict(first,total_count=None)],
            [dict(first,workflow_runs=first['workflow_runs'][:-1])],
            [first,dict(second,total_count=102)],
            [first,dict(second,workflow_runs=[])],
            [first,dict(second,workflow_runs=[{'id':1}])],
            [first,second,dict(first,workflow_runs=list(reversed(first['workflow_runs'])))],
        ]
        for variant in variants:
            with self.subTest(pages=len(variant)),patch.object(p,'gh',side_effect=variant),self.assertRaises(Stop):
                p.paginated('actions/runs?head_sha='+SHA,'workflow_runs','id')
        with patch.object(p,'gh',return_value=dict(sha='wrong',total_count=0,statuses=[])),self.assertRaises(Stop):
            p.paginated(f'commits/{SHA}/status','statuses','context',sha=SHA)

    def test_gate_ci_over_100_does_not_hide_latest_failure(self):
        import ci_evidence
        required=[dict(id=i+1,name=n,head_sha=SHA,run_number=1,run_attempt=1,status='completed',conclusion='success')
                  for i,n in enumerate(ci_evidence.REQUIRED_WORKFLOWS)]
        # The latest required run is on page one; the older success and remaining
        # required checks are on page two beyond 100 unrelated label runs.
        newest=dict(required[0],id=1001,run_number=2,conclusion='failure')
        noise=[dict(id=100+i,name='unrelated label workflow',head_sha=SHA,run_number=i+1,run_attempt=1,
                    status='completed',conclusion='success') for i in range(121)]
        rows=[newest]+noise+required
        statuses=dict(sha=SHA,total_count=2,statuses=[dict(context=n,state='success') for n in ci_evidence.VERCEL_CONTEXTS])
        def api(path):
            if path=='pulls/197': return EVENT['pull_request']
            if path=='git/ref/heads/main': return {'object':{'sha':p.PRODUCTION_BASE}}
            if path.startswith('actions/runs?'):
                page=int(path.split('page=')[-1])
                return dict(total_count=len(rows),workflow_runs=copy.deepcopy(rows[(page-1)*100:page*100]))
            if path.startswith('commits/'): return statuses
            raise AssertionError(path)
        with patch.object(p,'identity',return_value=(SHA,p.PRE_LABEL)),patch.object(p.b3,'cmd',side_effect=self.git_fixture),patch.object(p,'gh',side_effect=api),patch.object(p,'staging_evidence',return_value={}):
            self.assertRaises(Stop,p.gate)
            newest['conclusion']='success'
            p.gate()
            self.assertEqual(p.read('gate.json'),p.gate_record(SHA))
            self.assertEqual(len(p.read('ci-runs.json')['workflow_runs']),len(rows))

    def ticket_fixture(self,state='fresh'):
        rows=[dict(kind='constraint',identity=p.EXTRA_FK,detail=copy.deepcopy(p.EXTRA_DETAIL)),
              dict(kind='relation',identity='public.tickets',detail=dict(owner='postgres',kind='r',rls=True,force=False)),
              dict(kind='policy',identity='public.tickets.tickets_manage_own',detail=dict(command='*',permissive=True,
                  using_md5='d6d32338d5f49fe81a5710e6075f6c34',check_md5='d6d32338d5f49fe81a5710e6075f6c34'))]
        if state=='recorded-verified-skip':
            rows.append(dict(kind='trigger',identity='public.tickets.as002b3_legacy_asset_guard',detail=dict(internal=False,enabled='O')))
        return rows

    def preflight_fixture(self,state='fresh'):
        inv=[dict(kind='constraint',identity='public.service_tickets.machine_fk',
                  detail=dict(machine_fk=True,columns=['machine_id']))]
        inv+=self.ticket_fixture(state)
        ledger=dict(p.b3.LEDGER)
        if state=='recorded-verified-skip':
            ledger[p.b3.VERSION]=p.b3.NAME
            inv.append(dict(kind='constraint',identity='public.asset_party_relationship.machine_center_fk',
                detail=dict(machine_fk=True,columns=['machine_id','service_center_id'])))
        snap=dict(state=state,catalog=inv,ledger=ledger,legacy_function_metadata={'fixture':1})
        db=Mock(); db.inventory.return_value=inv; db.ledger.return_value=ledger; db.read.return_value=''
        return db,snap

    def test_preflight_fresh_all_legacy_and_existing_residue_columns(self):
        db,snap=self.preflight_fixture()
        with patch.object(p.b3,'preflight',return_value=snap):
            actual,fp=p.capture(db,SHA)
        self.assertEqual(actual,snap)
        self.assertEqual(actual['production_sql_sha256'],p.PRODUCTION_SQL_SHA256)
        self.assertEqual(fp,p.digest(p.canonical(snap)))
        probes=p.read('preflight-column-probes.json')
        checked={(r['table'],c) for r in probes for c in r['columns'] if r['pass'] is True}
        self.assertTrue({tuple(f.rsplit('.',1)) for f in p.b3.FK_ALLOW}<=checked)
        self.assertTrue({(t,c) for t,cols in p.RESIDUE_EXISTING.items() for c in cols}<=checked)
        self.assertNotIn(('public.machines','as002b3_center_id'),checked)
        self.assertTrue(set(p.RESIDUE_NEW).isdisjoint(t for t,c in checked))
        for call in db.read.call_args_list:
            self.assertTrue(call.args[0].startswith('SELECT '))
            self.assertTrue(call.args[0].endswith('LIMIT 0;'))
        db.sql.assert_not_called()

    def test_preflight_recorded_checks_new_residue_columns(self):
        db,snap=self.preflight_fixture('recorded-verified-skip')
        with patch.object(p.b3,'preflight',return_value=snap):
            p.capture(db,SHA)
        checked={(r['table'],c) for r in p.read('preflight-column-probes.json') for c in r['columns']}
        self.assertIn(('public.machines','as002b3_center_id'),checked)
        self.assertTrue({(t,c) for t,cols in p.RESIDUE_NEW.items() for c in cols}<=checked)
        db.sql.assert_not_called()

    def test_preflight_failing_column_preserves_metadata_no_approval(self):
        for target in ('public.quotes','auth.refresh_tokens'):
            db,snap=self.preflight_fixture()
            def failure(sql):
                if 'FROM '+target+' AS a' in sql: raise Stop('psql failed rc=1 SQLSTATE=42703')
                return ''
            db.read.side_effect=failure
            # Simulate stale successful evidence from earlier capture in this job.
            p.write('preflight-inventory.json',snap)
            with patch.object(p.b3,'preflight',return_value=snap),self.assertRaisesRegex(Stop,target):
                p.capture(db,SHA)
            self.assertEqual(p.read('preflight-observed-catalog.json'),snap['catalog'])
            self.assertEqual(p.read('preflight-column-probes.json')[-1]['table'],target)
            self.assertIs(p.read('preflight-column-probes.json')[-1]['pass'],False)
            self.assertFalse((self.out/'preflight-inventory.json').exists())
            db.sql.assert_not_called()

    def test_preflight_unknown_fk_named_and_inventory_retained(self):
        db,snap=self.preflight_fixture()
        bad=dict(kind='constraint',identity='public.unknown_consumer.unknown_fk',detail=dict(machine_fk=True,columns=['machine_id']))
        snap['catalog'].append(bad)
        with patch.object(p.b3,'preflight') as legacy,self.assertRaisesRegex(Stop,'public.unknown_consumer.unknown_fk'):
            p.capture(db,SHA)
        legacy.assert_not_called()
        self.assertEqual(p.read('preflight-observed-catalog.json'),snap['catalog'])
        self.assertEqual(p.read('preflight-unexpected-machine-fks.json'),[dict(identity=bad['identity'],columns=['machine_id'])])
        self.assertFalse((self.out/'preflight-inventory.json').exists())
        db.sql.assert_not_called()

    def test_preflight_underlying_rejection_preserves_inventory(self):
        db,snap=self.preflight_fixture()
        with patch.object(p.b3,'preflight',side_effect=Stop('prior qualified ledger mismatch')),self.assertRaises(Stop):
            p.capture(db,SHA)
        self.assertEqual(p.read('preflight-observed-catalog.json'),snap['catalog'])
        self.assertEqual(p.read('preflight-observed-ledger.json'),snap['ledger'])
        self.assertFalse((self.out/'preflight-inventory.json').exists())

    def test_preflight_catalog_or_ledger_drift_stops(self):
        for change in ('catalog','ledger'):
            db,snap=self.preflight_fixture()
            if change=='catalog': db.inventory.side_effect=[snap['catalog'],[]]
            else: db.ledger.side_effect=[snap['ledger'],{}]
            with patch.object(p.b3,'preflight',return_value=snap),self.assertRaises(Stop):
                p.capture(db,SHA)
            self.assertFalse((self.out/'preflight-inventory.json').exists())
            db.sql.assert_not_called()

    def test_reviewed_preflight_reconciles(self):
        snap={'state':'fresh','catalog':self.ticket_fixture(),'ledger':dict(p.b3.LEDGER),'production_sql_sha256':p.PRODUCTION_SQL_SHA256}
        fp=p.digest(p.canonical(snap)); a=dict(APPROVAL,catalog_sha256=fp)
        ev={'packet.json':dict(verdict='PREFLIGHT_READY',stage='read-only review required',candidate_sha=SHA,
              production_ref=p.REF,catalog_sha256=fp,migration_sha256=p.b3.MIG_HASH,production_sql_sha256=p.PRODUCTION_SQL_SHA256,
              production_base_sha=p.PRODUCTION_BASE,r3_parent_sha=p.R3_PARENT,release_authority='NONE'),
            'preflight-inventory.json':snap,'preflight-identity.json':dict(candidate_sha=SHA,production_ref=p.REF,catalog_sha256=fp,state='fresh'),
            'gate.json':p.gate_record(SHA),'connection.json':dict(production_ref=p.REF,tls='verify-full',status='verified'),
            'preflight-observed-catalog.json':snap['catalog'],'preflight-observed-ledger.json':snap['ledger'],
            'preflight-unexpected-machine-fks.json':[],'preflight-column-probes.json':[
                {'table':t,'columns':c,'pass':True} for t,c in p.preflight_projections('fresh')]}
        run=dict(id=123,head_sha=SHA,status='completed',conclusion='success',path=p.PATH,event='pull_request',run_attempt=1)
        art=dict(id=456,name='as002b3-production-qualification-evidence-123-1',expired=False,
                 digest='sha256:'+HASH,workflow_run=dict(id=123,head_sha=SHA))
        with patch.object(p,'gh',side_effect=lambda x:run if x.startswith('actions/runs/') else art):
            with patch.object(p,'download_json',return_value=ev):
                self.assertEqual(p.reviewed_preflight(a,SHA),fp)
            for key,mutation in [('packet.json',{'verdict':'NO-GO'}),('preflight-inventory.json',{'catalog':['changed']}),
                                 ('connection.json',{'tls':'require'}),('gate.json',{'sha':'wrong'}),
                                 ('gate.json',{'base':p.HISTORICAL_BASE}),('gate.json',{'r3_parent':p.R2_HEAD}),
                                 ('packet.json',{'production_base_sha':p.HISTORICAL_BASE}),('packet.json',{'r3_parent_sha':p.R2_HEAD})]:
                changed=copy.deepcopy(ev); changed[key].update(mutation)
                with patch.object(p,'download_json',return_value=changed),self.assertRaises(Stop):
                    p.reviewed_preflight(a,SHA)
            for field in ('preflight-observed-catalog.json','preflight-observed-ledger.json',
                          'preflight-unexpected-machine-fks.json','preflight-column-probes.json'):
                changed=copy.deepcopy(ev); changed[field]=None
                with patch.object(p,'download_json',return_value=changed),self.assertRaises(Stop):
                    p.reviewed_preflight(a,SHA)

    def test_preflight_cannot_authorize_apply(self):
        p.write('gate.json',p.gate_record(SHA))
        with self.assertRaises(Stop): p.approved_args(SHA,p.PRE_LABEL)
        with patch.dict(os.environ,{'PROD_APPROVAL':''}),self.assertRaises(Stop):
            p.approved_args(SHA,p.APPLY_LABEL)

    def test_pipeline_checks_both_exit_codes(self):
        env=dict(os.environ)
        def cmd(s): return [sys.executable,'-c',s]
        p.pipeline(cmd('print("fixture")'),cmd('import sys; assert sys.stdin.read().strip()=="fixture"'),env,env,5)
        for l,r in [('raise SystemExit(3)','import sys; sys.stdin.read()'),
                    ('print("fixture")','raise SystemExit(4)')]:
            with self.subTest(l=l,r=r),self.assertRaises(Stop): p.pipeline(cmd(l),cmd(r),env,env,5)

    def test_real_gpg_round_trip(self):
        # Real cipher pipeline; fixture bytes only, not a pg_dump/restore claim.
        home=Path(self.t.name)/'gnupg'; home.mkdir(mode=0o700)
        key=home/'fixture-passphrase'; key.write_text('offline-fixture-not-a-real-password'); key.chmod(0o600)
        encrypted=home/'cipher'
        env=dict(os.environ,GNUPGHOME=str(home))
        strict=os.getenv('REQUIRE_GPG_TEST')=='1'
        if not shutil.which('gpg') or not shutil.which('gpgconf'):
            if strict: self.fail('required gpg utilities missing')
            self.skipTest('gpg utilities unavailable')
        probe=subprocess.run(['gpgconf','--launch','gpg-agent'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15)
        if probe.returncode:
            if strict: self.fail('required gpg-agent unavailable')
            self.skipTest('local gpg-agent IPC unavailable')
        self.addCleanup(lambda:subprocess.run(['gpgconf','--kill','gpg-agent'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15))
        gpg=['gpg','--batch','--no-tty','--no-symkey-cache','--pinentry-mode','loopback','--passphrase-file',str(key)]
        producer=[sys.executable,'-c','import sys; sys.stdout.buffer.write(b"offline recovery fixture")']
        consumer=[sys.executable,'-c','import sys; assert sys.stdin.buffer.read()==b"offline recovery fixture"']
        p.pipeline(producer,gpg+['--symmetric','--cipher-algo','AES256','--output',str(encrypted)],env,env,10)
        self.assertTrue(encrypted.is_file())
        self.assertNotIn(b'offline recovery fixture',encrypted.read_bytes())
        p.pipeline(gpg+['--decrypt',str(encrypted)],consumer,env,env,10)

    def test_dump_client_version(self):
        db=Mock(); db.read.return_value='17'
        for version in ('pg_dump (PostgreSQL) 16.6','not a version'):
            with patch.object(p.b3,'cmd',return_value=version),self.assertRaises(Stop): p.check_dump_client(db,{})
        with patch.object(p.b3,'cmd',return_value='pg_dump (PostgreSQL) 17.6'):
            self.assertEqual(p.check_dump_client(db,{}),17)

    def test_recovery_upload_binding(self):
        self.rec.parent.mkdir(); self.rec.write_bytes(b'encrypted fixture')
        row=dict(candidate_sha=SHA,catalog_sha256=FP,run_id=987,run_attempt=1,archive_decode_verified=True,
                 restore_executed=False,encryption='AES256',ciphertext_bytes=self.rec.stat().st_size,
                 ciphertext_sha256=p.file_sha(self.rec))
        p.write('recovery.json',row)
        art=dict(id=456,name='as002b3-production-recovery-987-1',expired=False,digest='sha256:'+HASH,
                 workflow_run=dict(id=987,head_sha=SHA),size_in_bytes=100)
        with patch.dict(os.environ,dict(RECOVERY_ARTIFACT_ID='456',RECOVERY_ARTIFACT_DIGEST=HASH)):
            with patch.object(p,'gh',return_value=art):
                p.recovery_binding(SHA,FP)
                self.assertEqual(p.read('recovery-upload.json')['artifact'],456)
                self.rec.write_bytes(b'tampered fixture')
                with self.assertRaises(Stop): p.recovery_binding(SHA,FP)
            self.rec.write_bytes(b'encrypted fixture')
            for k,v in [('expired',True),('digest','sha256:'+'a'*64),('workflow_run',{'id':987,'head_sha':'wrong'})]:
                with patch.object(p,'gh',return_value=dict(art,**{k:v})),self.assertRaises(Stop):
                    p.recovery_binding(SHA,FP)

    def test_recovery_pipeline_failure_removes_partial_ciphertext(self):
        db=Mock(); db.read.return_value='17'
        with patch.dict(os.environ,{'PROD_BACKUP_PASSPHRASE':'fixture-passphrase-not-a-secret-123'}):
            with patch.object(p.b3,'cmd',return_value='pg_dump 17.6'):
                def fail(*a,**kw):
                    self.rec.write_bytes(b'partial')
                    raise Stop('fixture failure')
                with patch.object(p,'pipeline',side_effect=fail),self.assertRaises(Stop):
                    p.recovery(dict(os.environ),db)
        self.assertFalse(self.rec.exists())

    def db_fixture(self,mode='fresh'):
        snap={'state':mode,'legacy_function_metadata':{'fixture':1},'ledger':{},'catalog':self.ticket_fixture(mode),'production_sql_sha256':p.PRODUCTION_SQL_SHA256}
        db=Mock()
        db.ledger.return_value={p.b3.VERSION:p.b3.NAME}
        db.inventory.return_value=self.ticket_fixture('recorded-verified-skip')
        db.read.return_value='t'
        db.sql.side_effect=lambda sql,**kw: '\n'.join('PASS '+x for x in p.EXPECTED)+'\nROLLBACK COMPLETE' if 'ROLLBACK COMPLETE' in sql else ''
        return db,snap,p.digest(p.canonical(snap))

    def test_apply_fresh_verify_before_ledger(self):
        db,snap,fp=self.db_fixture()
        order=[]
        original=db.sql.side_effect
        def sql(s,**kw):
            order.append('ledger' if 'INSERT INTO supabase_migrations.schema_migrations' in s else 'sql')
            return original(s,**kw)
        db.sql.side_effect=sql
        with patch.object(p,'prod_verify_catalog',side_effect=lambda db:order.append('verify')),patch.object(p.b3,'legacy_acl',return_value=snap['legacy_function_metadata']):
            p.apply_connected(db,SHA,fp,snap)
        self.assertEqual(order[:3],['sql','verify','ledger'])
        self.assertEqual(db.sql.call_count,3)
        self.assertEqual(p.read('packet.json')['verdict'],'PRODUCTION_SQL_QUALIFIED')
        self.assertEqual(p.read('packet.json')['release_authority'],'NONE')
        self.assertEqual(p.read('sql-results.json')['pass'],50)
        self.assertEqual(p.read('cleanup.json'),{'zero_scoped_residue':True})
        residue=db.read.call_args_list[-1].args[0]
        self.assertIn('public.subscriptions',residue)
        self.assertIn('auth.refresh_tokens',residue)

    def test_recorded_skip(self):
        db,snap,fp=self.db_fixture('recorded-verified-skip')
        with patch.object(p,'prod_verify_catalog'):
            p.apply_connected(db,SHA,fp,snap)
        self.assertEqual(db.sql.call_count,1)
        self.assertNotIn('INSERT INTO supabase_migrations.schema_migrations',db.sql.call_args.args[0])

    def test_drift_or_partial_stops_before_sql(self):
        for mode,fp_override in [('fresh',HASH),('partial',None)]:
            db,snap,fp=self.db_fixture(mode)
            with self.assertRaises(Stop): p.apply_connected(db,SHA,fp_override or fp,snap)
            db.sql.assert_not_called()

    def test_catalog_failure_never_marks_ledger(self):
        db,snap,fp=self.db_fixture()
        with patch.object(p,'prod_verify_catalog',side_effect=Stop('fixture catalog drift')),self.assertRaises(Stop):
            p.apply_connected(db,SHA,fp,snap)
        self.assertEqual(db.sql.call_count,1)
        self.assertIn('migration process completed',p.read('apply-state.json')['state'])

    def test_legacy_drift_never_marks_ledger(self):
        db,snap,fp=self.db_fixture()
        with patch.object(p,'prod_verify_catalog'),patch.object(p.b3,'legacy_acl',return_value={'changed':1}),self.assertRaises(Stop):
            p.apply_connected(db,SHA,fp,snap)
        self.assertEqual(db.sql.call_count,1)

    def test_acceptance_failure_checks_cleanup(self):
        db,snap,fp=self.db_fixture('recorded-verified-skip')
        db.sql.side_effect=Stop('fixture SQL failure')
        with patch.object(p,'prod_verify_catalog'),self.assertRaises(Stop):
            p.apply_connected(db,SHA,fp,snap)
        self.assertEqual(p.read('cleanup.json'),{'zero_scoped_residue':True})
        self.assertFalse((self.out/'packet.json').exists())

    def test_residue_rejects_positive_and_unknown(self):
        for failure in ('f',Stop('readback failed')):
            db,snap,fp=self.db_fixture('recorded-verified-skip')
            db.read.side_effect=['t',failure]
            with patch.object(p,'prod_verify_catalog'),self.assertRaises(Stop):
                p.apply_connected(db,SHA,fp,snap)
            self.assertEqual(p.read('cleanup.json'),{'zero_scoped_residue':False})

    def test_inventory_mismatch_fails_even_with_rollback(self):
        db,snap,fp=self.db_fixture('recorded-verified-skip')
        db.sql.side_effect=None; db.sql.return_value='ROLLBACK COMPLETE'
        with patch.object(p,'prod_verify_catalog'),self.assertRaises(Stop):
            p.apply_connected(db,SHA,fp,snap)
        self.assertTrue(p.read('cleanup.json')['zero_scoped_residue'])

    def test_post_catalog_drift_fails(self):
        db,snap,fp=self.db_fixture('recorded-verified-skip')
        db.inventory.side_effect=[self.ticket_fixture('recorded-verified-skip'),['changed']]
        with patch.object(p,'prod_verify_catalog'),self.assertRaises(Stop):
            p.apply_connected(db,SHA,fp,snap)
        self.assertFalse((self.out/'packet.json').exists())

    def test_r2_exact_variant_and_frozen_base(self):
        original=p.b3.MIG.read_bytes()
        variant=p.production_sql()
        self.assertEqual(p.digest(variant.encode()),p.PRODUCTION_SQL_SHA256)
        self.assertEqual(variant.count("('tickets','machine_id')"),2)
        self.assertEqual(variant.count('LOCK TABLE public.tickets IN ACCESS EXCLUSIVE MODE;'),1)
        self.assertNotIn('DROP CONSTRAINT tickets_machine_id_fkey',variant)
        self.assertNotIn('DISABLE TRIGGER',variant.upper())
        self.assertEqual(variant.count('COMMIT;'),1)
        self.assertIn(p.TICKET_FK_SQL,variant)
        self.assertIn(p.TICKET_GUARD_SQL,variant)
        self.assertEqual(p.digest(original),p.b3.MIG_HASH)
        with patch.object(p,'PRODUCTION_SQL_SHA256','0'*64),self.assertRaises(Stop):
            p.production_sql()

    def test_r2_only_exact_fk_is_accepted(self):
        exact=self.ticket_fixture()[0]
        self.assertEqual(p.unknown_machine_fks([exact],{}),[])
        for key,value in [('identity','public.tickets.other_fkey'),('detail',dict(p.EXTRA_DETAIL,valid=False)),
                          ('detail',dict(p.EXTRA_DETAIL,definition_md5='a'*32)),('detail',dict(p.EXTRA_DETAIL,columns=['other']))]:
            changed=copy.deepcopy(exact); changed[key]=value
            self.assertEqual(len(p.unknown_machine_fks([changed],{})),1)
        with self.assertRaises(Stop): p.ticket_catalog(self.ticket_fixture()[1:],'fresh')

    def test_r2_guard_and_policy_drift(self):
        p.ticket_catalog(self.ticket_fixture(),'fresh')
        p.ticket_catalog(self.ticket_fixture('recorded-verified-skip'),'recorded-verified-skip')
        for rows,mode in [(self.ticket_fixture(),'recorded-verified-skip'),(self.ticket_fixture('recorded-verified-skip'),'fresh')]:
            with self.assertRaises(Stop): p.ticket_catalog(rows,mode)
        rows=self.ticket_fixture(); rows[-1]['detail']['check_md5']='0'*32
        with self.assertRaises(Stop): p.ticket_catalog(rows,'fresh')

    def test_r2_staging_allowlist_restored_on_error(self):
        old=p.b3.FK_ALLOW
        with self.assertRaises(Stop):
            with p.production_consumers():
                self.assertEqual(p.b3.FK_ALLOW,old|{p.EXTRA_COL})
                raise Stop('fixture')
        self.assertIs(p.b3.FK_ALLOW,old)

    def test_r3_approval_does_not_accept_r1_r2_or_wrong_variant(self):
        self.assertEqual(p.approval(json.dumps(APPROVAL),SHA),APPROVAL)
        for a in [dict(APPROVAL,scope='AS-002B3-PROD-SQL'),dict(APPROVAL,scope='AS-002B3-PROD-R2-SQL'),
                  dict(APPROVAL,production_sql_sha256=HASH),dict(APPROVAL,candidate_sha=p.R2_HEAD),
                  *[{k:v for k,v in APPROVAL.items() if k!=field} for field in ('production_sql_sha256','production_base_sha','r3_parent_sha')]]:
            with self.assertRaises(Stop): p.approval(json.dumps(a),SHA)

    def test_r2_rollback_sql_inventory_and_scoped_residue(self):
        from uuid import uuid4
        ids=[str(uuid4()) for _ in range(13)]
        tag='B3STG-'+'A'*32
        sql=p.production_acceptance_sql(tag,ids)
        self.assertEqual(len(p.EXPECTED),50)
        self.assertEqual([line for line in sql.splitlines() if line.startswith("SELECT 'PASS ")],
                         ["SELECT 'PASS "+n+"';" for n in p.EXPECTED])
        self.assertIn("SQLSTATE '23503'",sql)
        self.assertIn("SET LOCAL ROLE service_role;",sql)
        self.assertIn("UPDATE public.tickets SET machine_id=mid",sql)
        self.assertEqual(sql.count('ROLLBACK;'),1)
        self.assertNotIn('COMMIT;',sql)
        residue=p.residue_sql(tag,ids)
        self.assertIn('public.tickets WHERE user_id IN',residue)
        self.assertIn(tag,residue)

    def test_r2_ledger_records_and_checks_actual_sql(self):
        db,snap,fp=self.db_fixture()
        with patch.object(p,'prod_verify_catalog'),patch.object(p.b3,'legacy_acl',return_value=snap['legacy_function_metadata']):
            p.apply_connected(db,SHA,fp,snap)
        ledger=db.sql.call_args_list[1].args[0]
        self.assertIn(p.q(p.production_sql()),ledger)
        self.assertTrue(any(p.PRODUCTION_SQL_SHA256 in c.args[0] for c in db.check.call_args_list))
        self.assertEqual(p.read('production-sql-identity.json')['executed_sha256'],p.PRODUCTION_SQL_SHA256)

    def test_r2_fails_closed_on_legacy_ticket_metadata_change(self):
        db,snap,fp=self.db_fixture()
        db.inventory.return_value[1]['detail']['rls']=False
        with patch.object(p,'prod_verify_catalog'),patch.object(p.b3,'legacy_acl',return_value=snap['legacy_function_metadata']),self.assertRaises(Stop):
            p.apply_connected(db,SHA,fp,snap)
        self.assertEqual(db.sql.call_count,1)

    def test_packet_never_release_authority(self):
        p.packet('NO-GO','fixture')
        self.assertEqual(p.read('packet.json')['release_authority'],'NONE')

if __name__=='__main__':
    unittest.main(verbosity=2)
