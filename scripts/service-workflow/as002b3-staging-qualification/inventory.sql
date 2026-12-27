-- Read-only catalog inventory. No customer rows or raw stored function bodies.
-- All application functions, views, role memberships, policies, triggers, columns,
-- constraints, indexes, grants, extensions are fingerprinted for operator review.
WITH app_ns AS (
 SELECT oid,nspname FROM pg_namespace
 WHERE nspname NOT IN ('pg_catalog','information_schema')
 AND nspname NOT LIKE 'pg_%'
), objects AS (
 SELECT 'relation' kind, n.nspname||'.'||c.relname identity,
 jsonb_build_object('kind',c.relkind,'owner',pg_get_userbyid(c.relowner),
 'acl',c.relacl,'rls',c.relrowsecurity,'force',c.relforcerowsecurity,
 'view_md5',CASE WHEN c.relkind IN ('v','m') THEN md5(pg_get_viewdef(c.oid,true)) END, 'machine_reference',CASE WHEN c.relkind IN ('v','m') THEN pg_get_viewdef(c.oid,true)~*'(^|[^a-z_])machines([^a-z_]|$)' END) detail
 FROM pg_class c JOIN app_ns n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','v','m','f','S')
 UNION ALL SELECT 'column',n.nspname||'.'||c.relname||'.'||a.attname,
 jsonb_build_object('type',format_type(a.atttypid,a.atttypmod),'notnull',a.attnotnull,
 'acl',a.attacl,'default_md5',md5(pg_get_expr(d.adbin,d.adrelid)))
 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN app_ns n ON n.oid=c.relnamespace
 LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE a.attnum>0 AND NOT a.attisdropped AND c.relkind IN ('r','p','v','m','f')
 UNION ALL SELECT 'function',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')',
 jsonb_build_object('definition_md5',md5(pg_get_functiondef(p.oid)), 'body_md5',md5(replace(p.prosrc,E'\r\n',E'\n')),
 'owner',pg_get_userbyid(p.proowner),'acl',p.proacl,'definer',p.prosecdef,'config_md5',md5(p.proconfig::text),
 'machine_reference',p.prosrc~*'(^|[^a-z_])machines([^a-z_]|$)',
 'dynamic_sql',p.prosrc~*'(^|[^a-z_])execute([^a-z_]|$)')
 FROM pg_proc p JOIN app_ns n ON n.oid=p.pronamespace WHERE p.prokind IN ('f','p','w')
 UNION ALL SELECT 'constraint',n.nspname||'.'||c.relname||'.'||k.conname,
 jsonb_build_object('type',k.contype,'valid',k.convalidated,'definition_md5',md5(pg_get_constraintdef(k.oid)),
 'machine_fk',k.contype='f' AND k.confrelid=to_regclass('public.machines'),
 'columns',ARRAY(SELECT a.attname FROM unnest(k.conkey) WITH ORDINALITY x(attnum,ord)
 JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=x.attnum ORDER BY x.ord))
 FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN app_ns n ON n.oid=c.relnamespace
 UNION ALL SELECT 'trigger',n.nspname||'.'||c.relname||'.'||t.tgname,
 jsonb_build_object('definition_md5',md5(pg_get_triggerdef(t.oid)),'enabled',t.tgenabled,
 'function',t.tgfoid::regprocedure::text,'internal',t.tgisinternal)
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN app_ns n ON n.oid=c.relnamespace
 UNION ALL SELECT 'policy',n.nspname||'.'||c.relname||'.'||p.polname,
 jsonb_build_object('permissive',p.polpermissive,'command',p.polcmd,'roles',p.polroles,
 'using_md5',md5(pg_get_expr(p.polqual,p.polrelid)), 'check_md5',md5(pg_get_expr(p.polwithcheck,p.polrelid)))
 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN app_ns n ON n.oid=c.relnamespace
 UNION ALL SELECT 'index',n.nspname||'.'||c.relname,
 jsonb_build_object('definition_md5',md5(pg_get_indexdef(c.oid)),'valid',i.indisvalid,'unique',i.indisunique)
 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN app_ns n ON n.oid=c.relnamespace
 UNION ALL SELECT 'schema',n.nspname,jsonb_build_object('owner',pg_get_userbyid(s.nspowner),'acl',s.nspacl)
 FROM app_ns n JOIN pg_namespace s ON s.oid=n.oid
 UNION ALL SELECT 'role',rolname,jsonb_build_object('super',rolsuper,'bypassrls',rolbypassrls,'inherit',rolinherit,'login',rolcanlogin) FROM pg_roles
 UNION ALL SELECT 'role_membership',pg_get_userbyid(roleid)||'/'||pg_get_userbyid(member)||'/'||pg_get_userbyid(grantor),
 jsonb_build_object('admin_option',admin_option,'inherit_option',inherit_option,'set_option',set_option) FROM pg_auth_members
 UNION ALL SELECT 'extension',extname,jsonb_build_object('version',extversion,'schema',extnamespace::regnamespace::text) FROM pg_extension
 UNION ALL SELECT 'default_acl',pg_get_userbyid(defaclrole)||'/'||defaclnamespace::text||'/'||defaclobjtype::text,
 jsonb_build_object('acl',defaclacl) FROM pg_default_acl
)
SELECT coalesce(jsonb_agg(to_jsonb(objects) ORDER BY kind,identity,detail::text),'[]'::jsonb) FROM objects;
