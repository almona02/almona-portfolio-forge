-- AS-002B2 disposable seed: pilot centers + memberships. TEST-ONLY.
-- Applied AFTER the real AS-002B2 migration by the runner, as the migration
-- owner (postgres). Mirrors the documented, separately-authorized
-- membership-provisioning procedure for the pilot center, plus fixtures for
-- cross-center and inactive-center authorization tests.
INSERT INTO public.service_centers (id, name, slug, governorate, is_active) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'Cairo Pilot Center', 'cairo-pilot', 'Cairo', true),
  ('c0000000-0000-0000-0000-000000000002', 'Alexandria Center', 'alexandria', 'Alexandria', true),
  ('c0000000-0000-0000-0000-000000000003', 'Retired Center', 'retired', 'Giza', false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.service_center_memberships
  (service_center_id, profile_id, status, granted_by) VALUES
  ('c0000000-0000-0000-0000-000000000001', '5a1e0000-0000-0000-0000-000000000001', 'active', '5a1e0000-0000-0000-0000-000000000004'),  -- sales1 -> center1
  ('c0000000-0000-0000-0000-000000000001', '5a1e0000-0000-0000-0000-000000000003', 'active', '5a1e0000-0000-0000-0000-000000000004'),  -- support1 -> center1
  ('c0000000-0000-0000-0000-000000000001', '5a1e0000-0000-0000-0000-000000000004', 'active', '5a1e0000-0000-0000-0000-000000000004'),  -- admin1 -> center1
  ('c0000000-0000-0000-0000-000000000001', '5a1e0000-0000-0000-0000-000000000008', 'revoked', '5a1e0000-0000-0000-0000-000000000004'),  -- revoked (sales_rep)
  ('c0000000-0000-0000-0000-000000000002', '5a1e0000-0000-0000-0000-000000000002', 'active', '5a1e0000-0000-0000-0000-000000000004'),  -- sales2 -> center2
  ('c0000000-0000-0000-0000-000000000002', '5a1e0000-0000-0000-0000-000000000009', 'active', '5a1e0000-0000-0000-0000-000000000004'),  -- support2 -> center2
  ('c0000000-0000-0000-0000-000000000003', '5a1e0000-0000-0000-0000-000000000001', 'active', '5a1e0000-0000-0000-0000-000000000004'),  -- sales1 -> center3 (inactive center)
  ('c0000000-0000-0000-0000-000000000001', '5a1e0000-0000-0000-0000-000000000010', 'active', '5a1e0000-0000-0000-0000-000000000004')   -- rolechg -> center1 (role changed in F4 test)
ON CONFLICT (service_center_id, profile_id) DO NOTHING;

UPDATE public.service_center_memberships
SET revoked_at = now(), revoked_by = '5a1e0000-0000-0000-0000-000000000004'
WHERE service_center_id = 'c0000000-0000-0000-0000-000000000001'
  AND profile_id = '5a1e0000-0000-0000-0000-000000000008';
