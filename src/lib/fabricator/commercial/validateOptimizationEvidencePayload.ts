/**
 * Client-side mirror of server validate_optimization_evidence_payload.
 * AICS-001: deterministic structural checks only.
 *
 * schemaVersion >= 2 requires:
 * - kerf/trim bar-pack accounting (FP-023B: Σ(piece+kerf)+trim)
 * - requiredCuts design-ledger reconciliation (exact multiset)
 */

import { PLATFORM_MANUFACTURING_DEFAULTS } from '@/lib/fabricator/ManufacturingSettings';
import { barConsumedLengthMm } from '@/lib/fabricator/barPackAccounting';
import { canonicalizeEvidenceLengthMm, evidenceCutKey } from './evidenceNumericCanonical';

export interface EvidenceCutSpec {
  cutId: string;
  profileId: string;
  length: number;
  angle?: number;
}

export interface OptimizationEvidencePayload {
  schema: 'almona.optimization-result';
  schemaVersion: number;
  materialUsage?: number;
  wastePercentage?: number;
  nestingEfficiency?: number;
  cutCount?: number;
  /** Saw kerf mm (required for schemaVersion >= 2). */
  kerfMm?: number;
  /** Bar-end trim mm (required for schemaVersion >= 2). */
  trimMm?: number;
  /**
   * Authoritative design ledger — one-window cutIds, repeated poseQuantity times
   * as a multiset (shared cutId copies). See requiredCutsFromBom.
   */
  requiredCuts?: EvidenceCutSpec[];
  displayResult?: { costBreakdown: import('@/types/fabricator').OptimizationResult['costBreakdown']; estimatedProductionTime: number };
  cuttingPlan: Array<{
    stockLength?: number;
    stockLengthMm?: number;
    kerfMm?: number;
    trimMm?: number;
    profile?: { id?: string; specifications?: { sawKerf?: number; barEndTrim?: number } };
    profileId?: string;
    cuts?: Array<{
      cutId?: string;
      componentId?: string;
      length?: number;
      angle?: number;
      occurrenceIndex?: number;
    }>;
  }>;
}

export type EvidenceValidationResult =
  | {
      ok: true;
      serverCutCount: number;
      placementCanonical: string;
      designCanonical: string;
      kerfMm: number;
      trimMm: number;
    }
  | { ok: false; error: string };

const LENGTH_TOLERANCE_MM = 0.001;

function cutKey(cut: EvidenceCutSpec): string {
  const angle = Number.isFinite(cut.angle) ? Number(cut.angle) : 0;
  return evidenceCutKey({
    cutId: cut.cutId,
    profileId: cut.profileId,
    length: Number(cut.length),
    angle,
  });
}

export function canonicalizeRequiredCuts(required: EvidenceCutSpec[]): string {
  return [...required]
    .map((cut) => cutKey(cut))
    .sort()
    .join(';');
}

export function canonicalizeOptimizationPlacement(payload: OptimizationEvidencePayload): string {
  const kerf = Number(payload.kerfMm ?? PLATFORM_MANUFACTURING_DEFAULTS.sawKerfMm);
  const trim = Number(payload.trimMm ?? PLATFORM_MANUFACTURING_DEFAULTS.trimCutMm);
  const parts = (payload.cuttingPlan ?? []).map((plan) => {
    const stock = String(plan.stockLength ?? plan.stockLengthMm ?? '');
    const profile = plan.profile?.id ?? plan.profileId ?? '';
    const cuts = [...(plan.cuts ?? [])]
      .map((cut, index) =>
        [
          cut.cutId ?? cut.componentId ?? String(index),
          String(cut.length ?? ''),
          String(cut.angle ?? 0),
        ].join(':'),
      )
      .sort();
    return [profile, stock, `kerf=${kerf}`, `trim=${trim}`, cuts.join(',')].join('|');
  });
  return parts.sort().join(';');
}

function resolveBarKerfTrim(
  payload: OptimizationEvidencePayload,
  plan: OptimizationEvidencePayload['cuttingPlan'][number],
): { kerfMm: number; trimMm: number } | { error: string } {
  // Plan/profile overrides are non-authoritative; only payload machining settings apply.
  if (
    plan.kerfMm != null ||
    plan.trimMm != null ||
    plan.profile?.specifications?.sawKerf != null ||
    plan.profile?.specifications?.barEndTrim != null
  ) {
    return {
      error:
        'cuttingPlan must not override kerfMm/trimMm (use approved payload machining settings)',
    };
  }
  const kerf = Number(payload.kerfMm);
  const trim = Number(payload.trimMm);
  if (!Number.isFinite(kerf) || kerf < 0) {
    return { error: 'kerfMm must be a non-negative number' };
  }
  if (!Number.isFinite(trim) || trim < 0) {
    return { error: 'trimMm must be a non-negative number' };
  }
  return { kerfMm: kerf, trimMm: trim };
}

function placedCutsFromPlan(
  payload: OptimizationEvidencePayload,
): EvidenceCutSpec[] | { error: string } {
  const placed: EvidenceCutSpec[] = [];
  for (let i = 0; i < payload.cuttingPlan.length; i += 1) {
    const plan = payload.cuttingPlan[i];
    const profileId = plan.profile?.id ?? plan.profileId ?? '';
    if (!profileId) {
      return { error: `cuttingPlan[${i}] profile id required` };
    }
    for (let j = 0; j < (plan.cuts ?? []).length; j += 1) {
      const cut = plan.cuts![j];
      const cutId = (cut.cutId ?? cut.componentId ?? '').trim();
      if (!cutId) {
        return { error: `cuttingPlan[${i}].cuts[${j}] cutId required (placed cut has no occurrence identity)` };
      }
      const length = Number(cut.length ?? NaN);
      if (!Number.isFinite(length) || length <= 0) {
        return { error: `cuttingPlan[${i}].cuts[${j}] length missing or non-positive` };
      }
      placed.push({
        cutId,
        profileId,
        length,
        angle: Number.isFinite(cut.angle) ? Number(cut.angle) : 0,
      });
    }
  }
  return placed;
}

function cutAngle(cut: EvidenceCutSpec): number {
  return Number.isFinite(cut.angle) ? Number(cut.angle) : 0;
}

/**
 * Structured occurrence key. Component IDs may themselves contain ':' (e.g.
 * `PS-6601-BEAD:glazing_bead:0`), so this is never split back into fields —
 * diagnostics below read the typed spec, not the key.
 */
function occurrenceKey(cut: EvidenceCutSpec): string {
  // Half-away 3dp (not raw toFixed) so JS/SQL ledger keys agree at halfway boundaries.
  // JSON array keeps cutIds that themselves contain ':' (e.g. PS-6601-BEAD:glazing_bead:0).
  return JSON.stringify([
    cut.cutId,
    cut.profileId,
    canonicalizeEvidenceLengthMm(Number(cut.length)),
    String(cutAngle(cut)),
  ]);
}

function describeCut(cut: EvidenceCutSpec): string {
  return `${cut.profileId} ${canonicalizeEvidenceLengthMm(Number(cut.length))} mm @ ${cutAngle(cut)}°`;
}

function groupByCutId(cuts: EvidenceCutSpec[]): Map<string, EvidenceCutSpec[]> {
  const groups = new Map<string, EvidenceCutSpec[]>();
  for (const cut of cuts) {
    const group = groups.get(cut.cutId);
    if (group) group.push(cut);
    else groups.set(cut.cutId, [cut]);
  }
  return groups;
}

/**
 * Exact multiset reconciliation of the design ledger against placed cuts.
 * Identity (cutId), profile, length (3 dp), angle and multiplicity are judged
 * together; the first failure names the occurrence and what differed so the
 * operator can tell a missing identity from a wrong length or substituted profile.
 */
function reconcileDesignLedger(
  required: EvidenceCutSpec[],
  placed: EvidenceCutSpec[],
): string | null {
  if (required.length !== placed.length) {
    return `design ledger cut count mismatch (required ${required.length}, placed ${placed.length})`;
  }

  const requiredById = groupByCutId(required);
  const placedById = groupByCutId(placed);

  for (const [cutId, requiredCuts] of requiredById) {
    const placedCuts = placedById.get(cutId);
    if (!placedCuts) {
      return `design ledger missing cut ${cutId} (${describeCut(requiredCuts[0])})`;
    }
    if (placedCuts.length > requiredCuts.length) {
      return `design ledger duplicate occurrence ${cutId} (placed ${placedCuts.length}, required ${requiredCuts.length})`;
    }
    if (placedCuts.length < requiredCuts.length) {
      return `design ledger missing cut ${cutId} (placed ${placedCuts.length}, required ${requiredCuts.length})`;
    }
    const requiredKeys = requiredCuts.map(occurrenceKey).sort();
    const placedKeys = placedCuts.map(occurrenceKey).sort();
    if (requiredKeys.some((key, index) => key !== placedKeys[index])) {
      const req = requiredCuts[0];
      const got = placedCuts.find((cut) => occurrenceKey(cut) !== occurrenceKey(req)) ?? placedCuts[0];
      if (got.profileId !== req.profileId) {
        return `design ledger substituted profile for cut ${cutId} (required ${req.profileId}, placed ${got.profileId})`;
      }
      if (
        canonicalizeEvidenceLengthMm(Number(got.length)) !==
        canonicalizeEvidenceLengthMm(Number(req.length))
      ) {
        return `design ledger wrongly sized cut ${cutId} (required ${canonicalizeEvidenceLengthMm(Number(req.length))} mm, placed ${canonicalizeEvidenceLengthMm(Number(got.length))} mm)`;
      }
      if (cutAngle(got) !== cutAngle(req)) {
        return `design ledger wrong angle for cut ${cutId} (required ${cutAngle(req)}°, placed ${cutAngle(got)}°)`;
      }
      return `design ledger mismatched cut ${cutId} (required ${describeCut(req)}, placed ${describeCut(got)})`;
    }
  }

  for (const [cutId, placedCuts] of placedById) {
    if (!requiredById.has(cutId)) {
      return `design ledger unexpected cut ${cutId} (${describeCut(placedCuts[0])}) is not in the saved design`;
    }
  }

  return null;
}

export function validateOptimizationEvidencePayload(
  payload: unknown,
  cutCount: number,
): EvidenceValidationResult {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'evidence payload must be a JSON object' };
  }
  const body = payload as Partial<OptimizationEvidencePayload>;
  if (body.schema !== 'almona.optimization-result') {
    return { ok: false, error: 'evidence payload schema must be almona.optimization-result' };
  }
  if (!Number.isInteger(body.schemaVersion) || (body.schemaVersion ?? 0) < 2) {
    return { ok: false, error: 'evidence payload schemaVersion must be >= 2' };
  }
  if (!Array.isArray(body.cuttingPlan) || body.cuttingPlan.length === 0) {
    return { ok: false, error: 'evidence payload cuttingPlan required' };
  }
  if (!Array.isArray(body.requiredCuts) || body.requiredCuts.length === 0) {
    return { ok: false, error: 'evidence payload requiredCuts design ledger required' };
  }

  const payloadKerf = Number(body.kerfMm);
  const payloadTrim = Number(body.trimMm);
  if (!Number.isFinite(payloadKerf) || payloadKerf < 0) {
    return { ok: false, error: 'kerfMm must be a non-negative number' };
  }
  if (!Number.isFinite(payloadTrim) || payloadTrim < 0) {
    return { ok: false, error: 'trimMm must be a non-negative number' };
  }

  for (let r = 0; r < body.requiredCuts.length; r += 1) {
    const req = body.requiredCuts[r];
    if (!req?.cutId?.trim() || !req?.profileId?.trim()) {
      return { ok: false, error: `requiredCuts[${r}] cutId and profileId required` };
    }
    if (!Number.isFinite(req.length) || req.length <= 0) {
      return { ok: false, error: `requiredCuts[${r}] length must be positive` };
    }
  }

  let serverCutCount = 0;
  for (let i = 0; i < body.cuttingPlan.length; i += 1) {
    const plan = body.cuttingPlan[i];
    const stock = Number(plan.stockLength ?? plan.stockLengthMm ?? NaN);
    if (!Number.isFinite(stock) || stock <= 0) {
      return { ok: false, error: `cuttingPlan[${i}] stockLength must be positive` };
    }
    if (!Array.isArray(plan.cuts) || plan.cuts.length === 0) {
      return { ok: false, error: `cuttingPlan[${i}] has no placed cuts` };
    }
    const settings = resolveBarKerfTrim(body as OptimizationEvidencePayload, plan);
    if ('error' in settings) {
      return { ok: false, error: settings.error };
    }
    const lengths: number[] = [];
    for (let j = 0; j < plan.cuts.length; j += 1) {
      const length = Number(plan.cuts[j]?.length ?? NaN);
      if (!Number.isFinite(length) || length <= 0) {
        return { ok: false, error: `cuttingPlan[${i}].cuts[${j}] length missing or non-positive` };
      }
      lengths.push(length);
      serverCutCount += 1;
    }
    const consumed = barConsumedLengthMm(lengths, {
      sawKerfMm: settings.kerfMm,
      trimCutMm: settings.trimMm,
    });
    if (consumed > stock + LENGTH_TOLERANCE_MM) {
      return {
        ok: false,
        error: `cuttingPlan[${i}] stock overrun (consumed ${consumed} mm > stock ${stock} mm including kerf/trim)`,
      };
    }
  }

  if (serverCutCount <= 0) {
    return { ok: false, error: 'no placed cuts in evidence payload' };
  }
  if (cutCount !== serverCutCount) {
    return { ok: false, error: `cut_count mismatch (client ${cutCount}, server ${serverCutCount})` };
  }

  const placed = placedCutsFromPlan(body as OptimizationEvidencePayload);
  if ('error' in placed) {
    return { ok: false, error: placed.error };
  }

  const reconcileError = reconcileDesignLedger(body.requiredCuts, placed);
  if (reconcileError) {
    return { ok: false, error: reconcileError };
  }

  const full = body as OptimizationEvidencePayload;
  const placementCanonical = canonicalizeOptimizationPlacement(full);
  if (placementCanonical.length < 8) {
    return { ok: false, error: 'placement canonicalization failed' };
  }
  const designCanonical = canonicalizeRequiredCuts(body.requiredCuts);
  if (designCanonical.length < 8) {
    return { ok: false, error: 'design ledger canonicalization failed' };
  }

  return {
    ok: true,
    serverCutCount,
    placementCanonical,
    designCanonical,
    kerfMm: payloadKerf,
    trimMm: payloadTrim,
  };
}

/** Async SHA-256 hex for placement / design binding (browser + node). */
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(text).digest('hex');
}

/** Canonical rule-version label from approved authority cutting rules (content-bound). */
export function canonicalApprovedRuleVersion(
  rules: ReadonlyArray<{ approvalId?: string; ruleId: string; revision: number }>,
): string {
  return [...rules]
    .map((r) => `${r.approvalId ?? ''}:${r.ruleId}:r${r.revision}`)
    .sort()
    .join('|');
}

export type ApprovedRuleContent = {
  approvalId?: string;
  ruleId: string;
  revision: number;
  evidenceStatus?: string;
  deductions?: unknown;
  allowances?: unknown;
  applicability?: unknown;
};

/**
 * Explicit canonical JSON serialization shared with SQL
 * `public.canonical_jsonb_serialize` — never rely on jsonb::text formatting.
 *
 * Contract:
 * - null/undefined → null
 * - boolean → true|false
 * - number → shortest decimal (safe integers without fraction; no exponent)
 * - string → JSON.stringify (UTF-8, escaped)
 * - array → [elem, elem] (comma+space)
 * - object → sorted UTF-8 keys, {"k": v, ...} (comma+space, space after :)
 */
export function canonicalJsonbSerialize(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'null';
    if (Number.isSafeInteger(value)) return String(value);
    // Expand JS's shortest decimal, rather than exposing binary rounding via toFixed(20).
    const decimal = String(value);
    if (!/[eE]/.test(decimal)) return decimal;
    const [mantissa, exponentText] = decimal.toLowerCase().split('e');
    const negative = mantissa.startsWith('-');
    const unsigned = negative ? mantissa.slice(1) : mantissa;
    const [integer, fraction = ''] = unsigned.split('.');
    const digits = integer + fraction;
    const point = integer.length + Number(exponentText);
    const expanded = point <= 0 ? `0.${'0'.repeat(-point)}${digits}`
      : point >= digits.length ? digits + '0'.repeat(point - digits.length)
      : `${digits.slice(0, point)}.${digits.slice(point)}`;
    return negative ? `-${expanded}` : expanded;
  }
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonbSerialize(item)).join(', ')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    const body = keys
      .map(
        (key) =>
          `${JSON.stringify(key)}: ${canonicalJsonbSerialize(
            (value as Record<string, unknown>)[key],
          )}`,
      )
      .join(', ');
    return `{${body}}`;
  }
  return 'null';
}

/** @deprecated Use canonicalJsonbSerialize — same contract. */
export function pgJsonbText(value: unknown): string {
  return canonicalJsonbSerialize(value);
}

/** SHA-256 of approved cutting-rule content (must match SQL approved_rule_content_fingerprint). */
export async function approvedRuleContentFingerprint(
  rules: ReadonlyArray<ApprovedRuleContent>,
): Promise<string> {
  // Match SQL: missing evidenceStatus is excluded (fail-closed), not treated as approved.
  const parts = rules
    .filter((r) => r.evidenceStatus === 'approved')
    .map((r) =>
      [
        r.approvalId ?? '',
        r.ruleId,
        String(r.revision ?? 0),
        'approved',
        canonicalJsonbSerialize(r.deductions ?? null),
        canonicalJsonbSerialize(r.allowances ?? null),
        canonicalJsonbSerialize(r.applicability ?? null),
      ].join('|'),
    )
    .sort();
  const canonical = parts.join(';');
  if (canonical.length < 4) return '';
  return sha256Hex(canonical);
}

/** Fingerprint of approved machining settings + stocks + rules + P1 transform inputs (SQL parity). */
export async function authorityContentFingerprint(input: {
  manufacturingSettings: Record<string, unknown> | { sawKerfMm: number; trimCutMm: number };
  permittedStockLengths: number[];
  cuttingRules: ReadonlyArray<ApprovedRuleContent>;
  /** profileId:occurrenceAllowanceMm pairs — required for P1 SQL parity. */
  occurrenceAllowances?: ReadonlyArray<{ profileId: string; occurrenceAllowanceMm: number | string }>;
  ledgerTransform?: Record<string, unknown> | null;
}): Promise<string> {
  const rulesFp = await approvedRuleContentFingerprint(input.cuttingRules);
  const stocks = [...new Set(input.permittedStockLengths)]
    .filter((s) => s > 0)
    .sort((a, b) => a - b)
    .join(',');
  const settings = canonicalJsonbSerialize(input.manufacturingSettings ?? {});
  const allowances = [...(input.occurrenceAllowances ?? [])]
    .map((p) => `${p.profileId}:${String(p.occurrenceAllowanceMm)}`)
    .sort()
    .join(',');
  const ledger = canonicalJsonbSerialize(input.ledgerTransform ?? null);
  const canonical = [
    settings,
    `stocks=${stocks}`,
    `rules=${rulesFp}`,
    `occurrenceAllowances=${allowances}`,
    `ledgerTransform=${ledger}`,
  ].join('||');
  return sha256Hex(canonical);
}
