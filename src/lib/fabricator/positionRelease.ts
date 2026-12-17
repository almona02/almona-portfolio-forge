/**
 * UP-18 / FP-029 W2-E — Freeze qualified BOM / stock / optimization for a position revision.
 * Immutable production release via server RPC (release_fabricator_position).
 * Design/settings changes invalidate via supersede_fabricator_position_release + workflow nulling.
 */

import { supabase } from '@/lib/supabase';
import { sha256HexSync } from '@/lib/fabricator/bom/preserveCutLedger';
import type { CompleteBOM } from '@/lib/fabricator/PresetAwareBOMGenerator';
import type {
  StockReservationEvidence,
  WorkflowIdentity,
} from '@/store/workflowStore';
import type { OptimizationResult } from '@/types/fabricator';

export interface PositionReleaseAcknowledgement {
  releaseId: string;
  projectId: string;
  positionId: string;
  source: 'v1' | 'v2';
  revision: number;
  bomFingerprint: string;
  stockFingerprint: string;
  optimizationFingerprint: string;
  releasedAt: string;
}

export type ProductionReleaseBindings = {
  catalogueVersion: string;
  ruleVersion: string;
  settingsProvenance: Record<string, unknown>;
  priceRevision: number | null;
  priceAsOf: string | null;
  priceSnapshotHash: string | null;
  controllerVersion: string;
  postprocessorVersion: string;
  validationEvidence: Record<string, unknown>;
};

export function fingerprintBom(bom: CompleteBOM | null): string {
  if (!bom) return '';
  const profiles = (bom.profiles ?? [])
    .map((p) => `${p.id ?? p.profileCode ?? ''}:${p.length ?? 0}:${p.quantity ?? 1}:profile=${p.profileCode ?? ''}:cuts=${JSON.stringify(p.cuttingLengths ?? [])}:angles=${JSON.stringify(p.angles ?? [])}`)
    .sort()
    .join('|');
  const hardware = (bom.hardware ?? [])
    .map((h) => `${h.id ?? h.supplierCode ?? ''}:${h.quantity ?? 1}`)
    .sort()
    .join('|');
  return `bom:${profiles};hw:${hardware};glazing:${JSON.stringify(bom.glazing ?? [])};authority:${JSON.stringify(bom.qualification ?? null)}`;
}

export function fingerprintStock(reservation: StockReservationEvidence | null): string {
  if (!reservation) return '';
  const meters = Object.entries(reservation.metersByProfile ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, m]) => `${id}:${m}`)
    .join('|');
  return `stock:${reservation.profileIds.slice().sort().join(',')};m:${meters};ok:${reservation.availabilityOk ? 1 : 0};identity:${JSON.stringify(reservation.identity)}`;
}

/**
 * UTF-16 code-unit order (same as Python str sort for BMP identifiers).
 * Do not use localeCompare here — it is locale-dependent and diverges from
 * the server piece-ledger hash (`frame_Top` vs `frame_bottom`).
 */
export function compareCanonicalUtf16(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function fingerprintOptimization(result: OptimizationResult | null): string {
  if (!result) return '';
  const cuts = (result.cuttingPlan ?? [])
    .flatMap((plan) =>
      (plan.cuts ?? []).map(
        (cut) =>
          `${cut.cutId ?? cut.componentId ?? ''}:${cut.length ?? 0}:${plan.stockLength ?? 0}:angle=${cut.angle}:profile=${plan.profile?.id ?? ''}`,
      ),
    )
    .sort(compareCanonicalUtf16)
    .join('|');
  const bars = result.cuttingPlan.map(plan => JSON.stringify({ profile: plan.profile?.id, stockLength: plan.stockLength,
    cuts: plan.cuts.map(cut => ({ id: cut.cutId ?? cut.componentId, length: cut.length, angle: cut.angle })).sort((a, b) => compareCanonicalUtf16(JSON.stringify(a), JSON.stringify(b))) })).sort(compareCanonicalUtf16).join('|');
  return `opt:${cuts};waste:${result.wastePercentage ?? 0};usage:${result.materialUsage ?? 0};bars:${bars}`;
}

export function buildExpectedProductQr(positionId: string, revision: number): string {
  return `ALMONA_${positionId}_R${revision}`;
}

/**
 * Deterministic idempotency key for a position release. The same release
 * (position + source + revision) always yields the same key, so retries and
 * concurrent duplicate requests collapse onto a single row.
 */
export function buildReleaseIdempotencyKey(identity: WorkflowIdentity): string {
  return `release:${identity.positionId}:${identity.source}:${identity.revision}`;
}

export function hashBomCanonical(bom: CompleteBOM | null): string {
  return sha256HexSync(fingerprintBom(bom));
}

export function hashPieceLedger(optimizationResult: OptimizationResult | null): string {
  return sha256HexSync(fingerprintOptimization(optimizationResult));
}

const RELEASE_SELECT_COLUMNS =
  'id, project_id, position_id, position_source, revision, bom_fingerprint, stock_fingerprint, optimization_fingerprint, released_at, superseded_at';

async function findExistingRelease(db: any, identity: WorkflowIdentity) {
  const { data, error } = await db
    .from('fabricator_position_releases')
    .select(RELEASE_SELECT_COLUMNS)
    .eq('position_id', identity.positionId)
    .eq('position_source', identity.source)
    .eq('revision', identity.revision)
    .is('superseded_at', null)
    .maybeSingle();
  if (error) {
    throw new Error(`Unable to check existing release: ${error.message}`);
  }
  return data;
}

function mapExistingRelease(
  existing: Record<string, unknown>,
  fingerprints: {
    bomFingerprint: string;
    stockFingerprint: string;
    optimizationFingerprint: string;
  },
): PositionReleaseAcknowledgement {
  if (
    String(existing.bom_fingerprint) !== fingerprints.bomFingerprint ||
    String(existing.stock_fingerprint) !== fingerprints.stockFingerprint ||
    String(existing.optimization_fingerprint) !== fingerprints.optimizationFingerprint
  ) {
    throw new Error(
      'A release already exists for this revision with different fingerprints. Bump revision before re-releasing.',
    );
  }
  return mapReleaseRow(existing);
}

function defaultBindings(bom: CompleteBOM | null): ProductionReleaseBindings {
  const qualification = (bom as { qualification?: Record<string, unknown> } | null)?.qualification ?? null;
  return {
    catalogueVersion: String(
      (qualification as { catalogueVersion?: string } | null)?.catalogueVersion
        ?? (bom as { systemPackId?: string } | null)?.systemPackId
        ?? 'unspecified',
    ),
    ruleVersion: String(
      (qualification as { ruleVersion?: string } | null)?.ruleVersion ?? 'unspecified',
    ),
    settingsProvenance: {
      manufacturingSettingsApproved:
        (qualification as { manufacturingSettingsApproved?: unknown } | null)
          ?.manufacturingSettingsApproved ?? null,
    },
    priceRevision:
      typeof (qualification as { priceRevision?: number } | null)?.priceRevision === 'number'
        ? (qualification as { priceRevision: number }).priceRevision
        : null,
    priceAsOf:
      typeof (qualification as { priceAsOf?: string } | null)?.priceAsOf === 'string'
        ? (qualification as { priceAsOf: string }).priceAsOf
        : null,
    priceSnapshotHash: null,
    controllerVersion: 'almona-controller/unspecified',
    postprocessorVersion: 'almona-post/unspecified',
    validationEvidence: {
      bomQualified: Boolean(qualification),
    },
  };
}

export async function freezePositionRelease(input: {
  identity: WorkflowIdentity;
  bom: CompleteBOM | null;
  stockReservation: StockReservationEvidence | null;
  optimizationResult: OptimizationResult | null;
  bindings?: Partial<ProductionReleaseBindings>;
}): Promise<PositionReleaseAcknowledgement> {
  const { identity, bom, stockReservation, optimizationResult } = input;
  if (!identity.ownerUserId || !identity.projectId || !identity.positionId) {
    throw new Error('Workflow identity is required to freeze a release.');
  }
  if (!Number.isInteger(identity.revision) || identity.revision < 1) {
    throw new Error('Positive revision required for release.');
  }
  if (!stockReservation || !workflowIdentityMatchesLocal(stockReservation.identity, identity)) {
    throw new Error('Stock acknowledgement must match the release identity.');
  }
  if (!stockReservation.availabilityOk) {
    throw new Error('Stock must be available before release freeze.');
  }

  const bomFingerprint = fingerprintBom(bom);
  const stockFingerprint = fingerprintStock(stockReservation);
  const optimizationFingerprint = fingerprintOptimization(optimizationResult);
  if (!bomFingerprint || !optimizationFingerprint) {
    throw new Error('Qualified BOM and optimization are required to freeze a release.');
  }
  const fingerprints = { bomFingerprint, stockFingerprint, optimizationFingerprint };
  const bindings = { ...defaultBindings(bom), ...input.bindings };
  const bomHash = hashBomCanonical(bom);
  const pieceLedgerHash = hashPieceLedger(optimizationResult);
  if (bomHash.length < 16 || pieceLedgerHash.length < 16) {
    throw new Error('BOM and piece-ledger hashes are required for release.');
  }

  const db = supabase as any;

  // Sequential replay: return the already-frozen row.
  const existing = await findExistingRelease(db, identity);
  if (existing?.id) {
    return mapExistingRelease(existing, fingerprints);
  }

  // W2-E: server RPC write path (browser INSERT revoked).
  const { data: releaseId, error } = await db.rpc('release_fabricator_position', {
    p_project_id: identity.projectId,
    p_position_id: identity.positionId,
    p_position_source: identity.source,
    p_revision: identity.revision,
    p_bom_fingerprint: bomFingerprint,
    p_stock_fingerprint: stockFingerprint,
    p_optimization_fingerprint: optimizationFingerprint,
    p_bom_hash: bomHash,
    p_piece_ledger_hash: pieceLedgerHash,
    p_catalogue_version: bindings.catalogueVersion,
    p_rule_version: bindings.ruleVersion,
    p_settings_provenance: bindings.settingsProvenance,
    p_price_revision: bindings.priceRevision,
    p_price_as_of: bindings.priceAsOf,
    p_price_snapshot_hash: bindings.priceSnapshotHash
      ?? sha256HexSync(`${bindings.priceRevision ?? ''}|${bindings.priceAsOf ?? ''}`),
    p_controller_version: bindings.controllerVersion,
    p_postprocessor_version: bindings.postprocessorVersion,
    p_validation_evidence: bindings.validationEvidence,
    p_release_payload: {
      productQr: buildExpectedProductQr(identity.positionId, identity.revision),
      stockProfileIds: stockReservation.profileIds,
      reservedAt: stockReservation.reservedAt,
    },
    p_idempotency_key: buildReleaseIdempotencyKey(identity),
  });

  if (error) {
    throw new Error(error?.message ?? 'Release freeze failed.');
  }
  if (!releaseId) {
    throw new Error('Release freeze failed.');
  }

  const winner = await findExistingRelease(db, identity);
  if (winner?.id) {
    return mapExistingRelease(winner, fingerprints);
  }

  return {
    releaseId: String(releaseId),
    projectId: identity.projectId,
    positionId: identity.positionId,
    source: identity.source,
    revision: identity.revision,
    bomFingerprint,
    stockFingerprint,
    optimizationFingerprint,
    releasedAt: new Date().toISOString(),
  };
}

/**
 * Invalidate an active release when design/settings change for the same revision.
 * Workflow store also nulls `positionRelease` on design/BOM/settings edits.
 */
export async function supersedePositionRelease(
  identity: WorkflowIdentity,
  reason: string,
): Promise<number> {
  if (!identity.positionId || !Number.isInteger(identity.revision) || identity.revision < 1) {
    throw new Error('Valid position identity required to supersede release.');
  }
  const { data, error } = await (supabase as any).rpc('supersede_fabricator_position_release', {
    p_position_id: identity.positionId,
    p_position_source: identity.source,
    p_revision: identity.revision,
    p_reason: reason,
  });
  if (error) {
    throw new Error(error.message ?? 'supersede_fabricator_position_release failed');
  }
  return typeof data === 'number' ? data : Number(data ?? 0);
}

export async function getLatestPositionRelease(
  positionId: string,
  revision: number,
): Promise<PositionReleaseAcknowledgement | null> {
  if (!positionId || !Number.isInteger(revision) || revision < 1) return null;
  const db = supabase as any;
  const { data, error } = await db
    .from('fabricator_position_releases')
    .select(
      'id, project_id, position_id, position_source, revision, bom_fingerprint, stock_fingerprint, optimization_fingerprint, released_at, superseded_at',
    )
    .eq('position_id', positionId)
    .eq('revision', revision)
    .is('superseded_at', null)
    .order('released_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to reload position release: ${error.message}`);
  }
  if (!data?.id) return null;
  return mapReleaseRow(data);
}

function mapReleaseRow(data: Record<string, unknown>): PositionReleaseAcknowledgement {
  const source = data.position_source === 'v2' ? 'v2' : 'v1';
  return {
    releaseId: String(data.id),
    projectId: String(data.project_id),
    positionId: String(data.position_id),
    source,
    revision: Number(data.revision),
    bomFingerprint: String(data.bom_fingerprint),
    stockFingerprint: String(data.stock_fingerprint),
    optimizationFingerprint: String(data.optimization_fingerprint),
    releasedAt: String(data.released_at),
  };
}

function workflowIdentityMatchesLocal(
  actual: WorkflowIdentity,
  expected: WorkflowIdentity,
): boolean {
  return (
    actual.ownerUserId === expected.ownerUserId &&
    actual.projectId === expected.projectId &&
    actual.positionId === expected.positionId &&
    actual.source === expected.source &&
    actual.revision === expected.revision
  );
}
