-- FP-029 W2-A: harden transition_execution_stage for scan idempotency.
-- Lock stage first, then receipt replay; unique consumption per bom item;
-- reject payload mismatch on replay; drop useless index.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE public.execution_transition_receipts
  ADD COLUMN IF NOT EXISTS payload_hash TEXT,
  ADD COLUMN IF NOT EXISTS to_status_check TEXT;

ALTER TABLE public.inventory_consumption
  ADD COLUMN IF NOT EXISTS profile_id UUID,
  ADD COLUMN IF NOT EXISTS scan_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_consumption_stage_bom
  ON public.inventory_consumption (execution_stage_id, bom_item_id);

DROP INDEX IF EXISTS uq_execution_stages_idempotency;

CREATE OR REPLACE FUNCTION public.transition_execution_stage(
  p_stage_id UUID,
  p_to_status TEXT,
  p_feedback JSONB DEFAULT NULL,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_operator UUID := auth.uid();
  v_key TEXT := NULLIF(trim(COALESCE(p_idempotency_key, '')), '');
  v_stage public.execution_stages%ROWTYPE;
  v_owner UUID;
  v_from TEXT;
  v_allowed BOOLEAN := FALSE;
  v_receipt JSONB;
  v_item JSONB;
  v_payload_hash TEXT;
  v_existing_hash TEXT;
  v_existing_status TEXT;
BEGIN
  IF v_operator IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_stage_id IS NULL THEN
    RAISE EXCEPTION 'stage id required';
  END IF;
  IF p_to_status IS NULL OR p_to_status NOT IN ('pending', 'in_progress', 'completed', 'failed', 'skipped') THEN
    RAISE EXCEPTION 'invalid target status';
  END IF;

  IF v_key IS NULL THEN
    RAISE EXCEPTION 'idempotency key required for execution transitions';
  END IF;

  v_payload_hash := encode(
    digest(
      coalesce(p_to_status, '') || '|' || coalesce(p_feedback::text, ''),
      'sha256'
    ),
    'hex'
  );

  -- W2-A: lock first so concurrent same-key scans serialize, then replay.
  SELECT * INTO v_stage
  FROM public.execution_stages
  WHERE id = p_stage_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'execution stage not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT pp.user_id INTO v_owner
  FROM public.production_projects pp
  WHERE pp.id = v_stage.production_project_id;

  IF v_owner IS DISTINCT FROM v_operator THEN
    RAISE EXCEPTION 'cross-owner execution access denied' USING ERRCODE = '42501';
  END IF;

  SELECT result_payload, payload_hash, to_status
    INTO v_receipt, v_existing_hash, v_existing_status
  FROM public.execution_transition_receipts
  WHERE stage_id = p_stage_id AND idempotency_key = v_key;

  IF FOUND THEN
    IF v_existing_status IS DISTINCT FROM p_to_status THEN
      RAISE EXCEPTION 'idempotency key reused with different status';
    END IF;
    IF v_existing_hash IS NOT NULL AND v_existing_hash IS DISTINCT FROM v_payload_hash THEN
      RAISE EXCEPTION 'idempotency payload mismatch';
    END IF;
    RETURN v_receipt;
  END IF;

  v_from := v_stage.status;
  v_allowed := CASE
    WHEN v_from = 'pending' AND p_to_status IN ('in_progress', 'skipped') THEN TRUE
    WHEN v_from = 'in_progress' AND p_to_status IN ('completed', 'failed') THEN TRUE
    WHEN v_from = 'failed' AND p_to_status = 'in_progress' THEN TRUE
    ELSE FALSE
  END;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'invalid stage transition % -> %', v_from, p_to_status;
  END IF;

  UPDATE public.execution_stages SET
    status = p_to_status,
    updated_at = now(),
    assigned_operator = v_operator::text,
    last_idempotency_key = v_key,
    started_at = CASE
      WHEN p_to_status = 'in_progress' THEN COALESCE(started_at, now())
      ELSE started_at
    END,
    completed_at = CASE
      WHEN p_to_status IN ('completed', 'failed') THEN now()
      ELSE completed_at
    END,
    actual_duration_minutes = CASE
      WHEN p_feedback ? 'timeSpentMinutes' THEN (p_feedback->>'timeSpentMinutes')::NUMERIC
      ELSE actual_duration_minutes
    END,
    quality_score = CASE
      WHEN p_feedback ? 'qualityScore' THEN (p_feedback->>'qualityScore')::NUMERIC
      ELSE quality_score
    END,
    notes = CASE
      WHEN p_feedback ? 'notes' THEN p_feedback->>'notes'
      ELSE notes
    END
  WHERE id = p_stage_id
  RETURNING * INTO v_stage;

  INSERT INTO public.execution_logs (
    execution_stage_id, log_type, message, metadata, operator_id
  ) VALUES (
    p_stage_id,
    CASE
      WHEN p_to_status = 'completed' THEN 'completion'
      WHEN p_to_status = 'failed' THEN 'error'
      ELSE 'info'
    END,
    COALESCE(p_feedback->>'notes', 'Stage ' || p_to_status),
    COALESCE(p_feedback, '{}'::jsonb) || jsonb_build_object('idempotencyKey', v_key),
    v_operator
  );

  IF p_feedback ? 'issues' AND jsonb_typeof(p_feedback->'issues') = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_feedback->'issues')
    LOOP
      INSERT INTO public.execution_logs (
        execution_stage_id, log_type, message, metadata, operator_id
      ) VALUES (
        p_stage_id, 'warning', COALESCE(v_item#>>'{}', 'issue'),
        jsonb_build_object('issue', v_item, 'idempotencyKey', v_key),
        v_operator
      );
    END LOOP;
  END IF;

  IF p_feedback ? 'consumptionData' AND jsonb_typeof(p_feedback->'consumptionData') = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_feedback->'consumptionData')
    LOOP
      INSERT INTO public.inventory_consumption (
        execution_stage_id, bom_item_id, item_category, item_code, item_name,
        planned_quantity, actual_quantity, unit, wastage_quantity, wastage_reason,
        supplier, batch_number, quality_check_passed, scan_code
      ) VALUES (
        p_stage_id,
        COALESCE(v_item->>'bomItemId', ''),
        COALESCE(v_item->>'itemCategory', 'unknown'),
        COALESCE(v_item->>'itemCode', ''),
        COALESCE(v_item->>'itemName', ''),
        COALESCE((v_item->>'plannedQuantity')::NUMERIC, 0),
        COALESCE((v_item->>'actualQuantity')::NUMERIC, 0),
        COALESCE(v_item->>'unit', 'ea'),
        COALESCE((v_item->>'wastageQuantity')::NUMERIC, 0),
        v_item->>'wastageReason',
        v_item->>'supplier',
        v_item->>'batchNumber',
        COALESCE((v_item->>'qualityCheckPassed')::BOOLEAN, NULL),
        v_item->>'scanCode'
      )
      ON CONFLICT (execution_stage_id, bom_item_id) DO NOTHING;
    END LOOP;
  END IF;

  v_receipt := jsonb_build_object(
    'id', v_stage.id,
    'production_project_id', v_stage.production_project_id,
    'stage_id', v_stage.stage_id,
    'stage_name', v_stage.stage_name,
    'description', v_stage.description,
    'status', v_stage.status,
    'estimated_duration_minutes', v_stage.estimated_duration_minutes,
    'actual_duration_minutes', v_stage.actual_duration_minutes,
    'started_at', v_stage.started_at,
    'completed_at', v_stage.completed_at,
    'assigned_operator', v_stage.assigned_operator,
    'quality_score', v_stage.quality_score,
    'notes', v_stage.notes,
    'created_at', v_stage.created_at,
    'updated_at', v_stage.updated_at,
    'idempotency_key', v_key,
    'operator_id', v_operator,
    'payload_hash', v_payload_hash
  );

  INSERT INTO public.execution_transition_receipts (
    stage_id, idempotency_key, operator_id, to_status, result_payload, payload_hash, to_status_check
  ) VALUES (
    p_stage_id, v_key, v_operator, p_to_status, v_receipt, v_payload_hash, p_to_status
  );

  RETURN v_receipt;
END;
$$;

REVOKE ALL ON FUNCTION public.transition_execution_stage(UUID, TEXT, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_execution_stage(UUID, TEXT, JSONB, TEXT) TO authenticated;

COMMIT;
