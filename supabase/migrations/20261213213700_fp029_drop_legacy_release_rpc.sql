-- FP-029 P0-02 follow-up: drop the legacy 7-arg release_fabricator_position overload.
-- The deployed frontend calls the 20-arg fully-bound contract (bom_hash,
-- piece_ledger_hash, catalogue/rule/settings provenance, price/controller/
-- postprocessor/validation, idempotency key). The legacy 7-arg overload is a
-- weaker SECURITY DEFINER path (no hash/provenance binding) still granted to
-- authenticated and anon; remove it so only the authoritative release contract
-- remains callable. Reversible: recreate from 20261005020000-era definition.
BEGIN;
DROP FUNCTION IF EXISTS public.release_fabricator_position(uuid, bigint, text, text, text, jsonb, numeric);
COMMIT;
