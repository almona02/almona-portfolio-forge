-- Apply with the compatible media reader release during the approved cutover.
BEGIN;

CREATE FUNCTION admin_private.as001_visit_photo_access(object_name text, uploading boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT admin_private.as001_actor() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.service_visits v
    JOIN public.service_contracts c ON c.id = v.contract_id
    WHERE CASE WHEN uploading THEN
      admin_private.as001_is_admin() AND v.id::text = split_part(object_name, '/', 1)
      AND split_part(object_name, '/', 2) <> ''
    ELSE
      (admin_private.as001_is_admin()
       OR (c.owner_id = admin_private.as001_actor()
           AND v.id::text = split_part(object_name, '/', 1)))
      AND EXISTS (
        SELECT 1 FROM unnest(v.photos) AS photo(ref)
        WHERE ref = object_name
           OR split_part(substring(ref from '/service-visit-photos/(.+)$'), '?', 1) = object_name
      )
    END
  );
$$;
REVOKE ALL ON FUNCTION admin_private.as001_visit_photo_access(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_private.as001_visit_photo_access(text, boolean) TO authenticated;

CREATE FUNCTION admin_private.as001_message_attachments_allowed(target uuid, items jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN jsonb_typeof(coalesce(items, '[]'::jsonb)) <> 'array' THEN false
  ELSE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(coalesce(items, '[]'::jsonb)) item
    WHERE NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'ticket-attachments' AND o.name = item->>'storage_path'
        AND split_part(o.name, '/', 1) IN (target::text, admin_private.as001_actor()::text)
        AND o.owner_id::text = admin_private.as001_actor()::text
    )
  ) END;
$$;
REVOKE ALL ON FUNCTION admin_private.as001_message_attachments_allowed(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_private.as001_message_attachments_allowed(uuid, jsonb) TO authenticated;

CREATE POLICY as001_message_attachment_boundary ON public.ticket_messages
AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (admin_private.as001_message_attachments_allowed(ticket_id, attachments));

-- Restrict even if an older generic storage policy remains installed.
CREATE POLICY as001_sensitive_media_anon_boundary ON storage.objects
AS RESTRICTIVE FOR ALL TO anon USING (
  bucket_id NOT IN ('ticket-attachments', 'machine-photos', 'service-visit-photos')
) WITH CHECK (
  bucket_id NOT IN ('ticket-attachments', 'machine-photos', 'service-visit-photos')
);

CREATE POLICY as001_sensitive_media_read_boundary ON storage.objects
AS RESTRICTIVE FOR SELECT TO authenticated USING (
  CASE bucket_id
    WHEN 'ticket-attachments' THEN admin_private.as001_actor() IS NOT NULL
      AND (owner_id::text = admin_private.as001_actor()::text
           OR admin_private.can_read_ticket_attachment(name))
    WHEN 'machine-photos' THEN (storage.foldername(name))[1] = admin_private.as001_actor()::text
    WHEN 'service-visit-photos' THEN admin_private.as001_visit_photo_access(name, false)
    ELSE true
  END
);
CREATE POLICY as001_sensitive_media_insert_boundary ON storage.objects
AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (
  CASE bucket_id
    WHEN 'ticket-attachments' THEN admin_private.as001_actor() IS NOT NULL
      AND admin_private.can_insert_ticket_attachment(name)
    WHEN 'machine-photos' THEN (storage.foldername(name))[1] = admin_private.as001_actor()::text
    WHEN 'service-visit-photos' THEN admin_private.as001_visit_photo_access(name, true)
    ELSE true
  END
);
CREATE POLICY as001_sensitive_media_update_boundary ON storage.objects
AS RESTRICTIVE FOR UPDATE TO authenticated USING (
  CASE bucket_id
    WHEN 'machine-photos' THEN (storage.foldername(name))[1] = admin_private.as001_actor()::text
    ELSE bucket_id NOT IN ('ticket-attachments', 'service-visit-photos')
  END
) WITH CHECK (
  CASE bucket_id
    WHEN 'machine-photos' THEN (storage.foldername(name))[1] = admin_private.as001_actor()::text
    ELSE bucket_id NOT IN ('ticket-attachments', 'service-visit-photos')
  END
);
CREATE POLICY as001_sensitive_media_delete_boundary ON storage.objects
AS RESTRICTIVE FOR DELETE TO authenticated USING (
  CASE bucket_id
    WHEN 'machine-photos' THEN (storage.foldername(name))[1] = admin_private.as001_actor()::text
    ELSE bucket_id NOT IN ('ticket-attachments', 'service-visit-photos')
  END
);

-- Allow the new scoped read for the uploader before a message references the object.
CREATE POLICY as001_ticket_upload_owner_read ON storage.objects
FOR SELECT TO authenticated USING (
  bucket_id = 'ticket-attachments' AND owner_id::text = admin_private.as001_actor()::text
);
CREATE POLICY as001_visit_photo_read ON storage.objects
FOR SELECT TO authenticated USING (
  bucket_id = 'service-visit-photos' AND admin_private.as001_visit_photo_access(name, false)
);
CREATE POLICY as001_visit_photo_insert ON storage.objects
FOR INSERT TO authenticated WITH CHECK (
  bucket_id = 'service-visit-photos' AND admin_private.as001_visit_photo_access(name, true)
);

UPDATE storage.buckets SET public = false
WHERE id IN ('ticket-attachments', 'machine-photos', 'service-visit-photos');

COMMIT;
