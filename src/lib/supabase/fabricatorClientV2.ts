import { loadReviewSnapshot, type VerifiedReview } from '@/lib/fabricator/reviewSnapshot';
import { loadSavedOptimizationEvidence } from '@/lib/fabricator/commercial/loadSavedOptimizationEvidence';
/**
 * Fabricator v2 Supabase client: canonical read/write for fabricator_projects_v2 and fabricator_positions_v2.
 * Used by React Query hooks as the single data layer when FABRICATOR_READ_V2 is true.
 */

import type { Database } from '@/types/database';
import {
  designFingerprintFromWindowUnit,
  mergeComponentsForSave,
  mergeSelectedPresetForSave,
  readCutLedgerDesignFingerprint,
  withCutLedgerMeta,
} from '@/lib/fabricator/bom/preserveCutLedger';
import type { WindowComponent, WindowUnit } from '@/types/fabricator';
import { supabase } from '../supabase';

type ProjectV2Insert = Database['public']['Tables']['fabricator_projects_v2']['Insert'];
type PositionV2Row = Database['public']['Tables']['fabricator_positions_v2']['Row'];
type PositionV2Insert = Database['public']['Tables']['fabricator_positions_v2']['Insert'];
type PositionV2Update = Database['public']['Tables']['fabricator_positions_v2']['Update'];

export interface FabricatorProjectV2 {
  id: string;
  owner_user_id: string;
  project_code: string;
  project_name: string;
  client_name: string;
  site_name: string | null;
  status: string;
  meta: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface FabricatorPositionV2 {
  id: string;
  project_id: string | null;
  owner_user_id: string;
  order_number: string | null;
  pos_number: string | null;
  type: string | null;
  overall_width_mm: number | null;
  overall_height_mm: number | null;
  status: string;
  quantity: number;
  window_unit: Record<string, unknown> | null;
  components: unknown;
  grid: Record<string, unknown> | null;
  meta: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface AuthoritativePositionIdentity {
  ownerUserId: string;
  projectId: string;
  positionId: string;
  source: 'v2';
  revision: number;
}

/** Map v2 position row to WindowUnit for UI (exported for use in hooks/components).
 * AICS-001: sizes come from stored millimetre columns, not inferred values.
 * `window_unit` JSON is optional overlay — missing blob must not hide a pose.
 */
export function mapPositionRowToWindowUnit(row: PositionV2Row): WindowUnit | null {
  if (!row?.id) return null;
  const wu = (row.window_unit ?? {});
  const components = (row.components ?? wu.components ?? []) as WindowUnit['components'];
  const hardwareRaw = wu.hardware ?? row.hardware;
  return {
    id: row.id,
    orderNumber: row.order_number ?? (wu.orderNumber as string) ?? '',
    posNumber: row.pos_number ?? (wu.posNumber as string) ?? '',
    type: row.type ?? (wu.type as string) ?? 'window',
    components: Array.isArray(components) ? components : [],
    overallWidth: Number(row.overall_width_mm),
    overallHeight: Number(row.overall_height_mm),
    color: row.color ?? (wu.color as string) ?? '',
    glazing: (row.glazing ?? wu.glazing ?? {}) as WindowUnit['glazing'],
    hardware: (Array.isArray(hardwareRaw) ? hardwareRaw : []) as WindowUnit['hardware'],
    status: row.status as WindowUnit['status'],
    optimization: (row.optimization ?? wu.optimization) as WindowUnit['optimization'],
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
    customer: (wu.customer as string) ?? undefined,
    projectCode: (wu.projectCode as string) ?? undefined,
    positionMeta: (row.position_meta ?? wu.positionMeta ?? {}) as WindowUnit['positionMeta'],
    quantity: row.quantity ?? 1,
    systemPackId: (row.system_pack_id ?? wu.systemPackId) as string | undefined,
    projectId: (row.project_id ?? wu.projectId) ?? undefined,
    grid: (() => {
      const raw = (row.grid ?? wu.grid) as WindowUnit['grid'] | null | undefined;
      if (!raw || !(Number(raw.cols) > 0) || !(Number(raw.rows) > 0)) return undefined;
      return raw;
    })(),
    presetId: (row.selected_preset ?? wu.presetId) as string | undefined,
    measurementMode: wu.measurementMode as WindowUnit['measurementMode'],
    manufacturingWidth: row.overall_width_mm ?? undefined,
    manufacturingHeight: row.overall_height_mm ?? undefined,
    revision: row.qc_revision,
  } as WindowUnit;
}

export function persistenceErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message && err.message !== '[object Object]') {
    return err.message;
  }
  if (err && typeof err === 'object') {
    const rec = err as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const parts = [rec.message, rec.details, rec.hint, rec.code]
      .filter((v) => typeof v === 'string' && v.length > 0) as string[];
    if (parts.length) return parts.join(' — ');
    try {
      return JSON.stringify(err);
    } catch {
      return Object.prototype.toString.call(err);
    }
  }
  return String(err);
}

// Helper to validate UUID format
export const isFabricatorUuid = (id: string | undefined | null): boolean => {
  if (!id) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
};

const isUuid = isFabricatorUuid;

/** Dual-write trigger mirrors v2 positions onto v1 using the same project UUID. */
async function ensureLegacyProjectMirror(project: {
  id: string;
  owner_user_id: string;
  project_code: string;
  project_name: string;
  client_name: string;
  site_name: string | null;
  system_pack_id: string;
  status?: string;
}): Promise<void> {
  const { data: byId } = await supabase
    .from('fabricator_projects')
    .select('id')
    .eq('id', project.id)
    .maybeSingle();
  if (byId?.id) return;

  const payload = {
    id: project.id,
    owner_user_id: project.owner_user_id,
    project_code: project.project_code,
    project_name: project.project_name,
    client_name: project.client_name,
    site_name: project.site_name,
    currency: 'EGP',
    region: 'egypt',
    system_pack_id: project.system_pack_id,
    status: project.status ?? 'draft',
    meta: {},
  };

  const { error } = await supabase.from('fabricator_projects').insert(payload);
  if (!error) return;
  const isDup = error.code === '23505' || /duplicate|unique/i.test(error.message ?? '');
  if (!isDup) throw new Error(persistenceErrorMessage(error));

  const { error: retryErr } = await supabase.from('fabricator_projects').insert({
    ...payload,
    project_code: `${project.project_code}-V2`,
  });
  if (retryErr && retryErr.code !== '23505') {
    throw new Error(persistenceErrorMessage(retryErr));
  }
}

// ============================================================================
// Save identity & conflict helpers
// ============================================================================

export interface SavePoseExpected {
  positionId: string;
  projectId: string | null;
  revision: number;
}

export interface SavePoseResult {
  projectId: string | null;
  poseId: string;
  revision: number;
  /** Canonical persisted content (grid/selectedPreset/components as actually written). */
  content: PositionV2Update;
}

export type SavePoseOptions = {
  grid?: Record<string, unknown>;
  selectedPreset?: string;
  /** Explicit clear of manufacturing cut ledger + optimization. */
  clearCutLedger?: boolean;
} & (
  | { mode: 'create' }
  | { mode: 'update'; expected: SavePoseExpected }
);

/** Raised when an existing-position update matches zero rows (concurrent edit/deletion). */
export class PoseConflictError extends Error {
  constructor(message = 'Position unavailable or modified concurrently. Refresh and retry.') {
    super(message);
    this.name = 'PoseConflictError';
  }
}

type ExistingPoseSlice = {
  id: string;
  components: unknown;
  selected_preset: string | null;
  position_meta: Record<string, unknown> | null;
  optimization: Record<string, unknown> | null;
  overall_width_mm: number | null;
  overall_height_mm: number | null;
  type: string | null;
  system_pack_id: string | null;
  grid: Record<string, unknown> | null;
  quantity: number | null;
};

/** Build the content-only payload. Identity/ownership columns are deliberately excluded. */
function buildPositionContent(
  windowUnit: WindowUnit,
  existing: ExistingPoseSlice | null,
  options: { grid?: Record<string, unknown>; selectedPreset?: string; clearCutLedger?: boolean },
  projectCode: string,
  parentProjectId: string | null,
): PositionV2Update {
  const now = new Date().toISOString();
  const resolvedGrid: Record<string, unknown> | null =
    options.grid && Number(options.grid.cols) > 0 && Number(options.grid.rows) > 0
      ? options.grid
      : (windowUnit.grid && Number(windowUnit.grid.cols) > 0 && Number(windowUnit.grid.rows) > 0
        ? (windowUnit.grid as unknown as Record<string, unknown>)
        : null);
  const incomingDesignFingerprint = designFingerprintFromWindowUnit(
    {
      ...windowUnit,
      presetId: options.selectedPreset ?? windowUnit.presetId,
      grid: (resolvedGrid as unknown as WindowUnit['grid']) ?? windowUnit.grid,
    },
    resolvedGrid,
  );
  // Legacy rows lack complete semantic evidence; require review instead of guessing parity.
  const existingDesignFingerprint = existing ? readCutLedgerDesignFingerprint(existing.position_meta) : null;
  const existingComponents = Array.isArray(existing?.components)
    ? (existing.components as WindowComponent[])
    : [];
  const ledgerMerge = mergeComponentsForSave({
    incoming: windowUnit.components,
    existing: existingComponents,
    incomingDesignFingerprint,
    existingDesignFingerprint,
    intentionalClear: options.clearCutLedger === true,
  });
  const components = ledgerMerge.components;
  const selectedPreset = mergeSelectedPresetForSave(
    options.selectedPreset,
    existing?.selected_preset ?? null,
  );
  const positionMeta = withCutLedgerMeta(
    (windowUnit.positionMeta ?? existing?.position_meta ?? {}) as Record<string, unknown>,
    ledgerMerge.designFingerprint,
  );
  const quantityChanged = existing !== null && (existing.quantity ?? 1) !== (windowUnit.quantity ?? 1);
  const optimization = ledgerMerge.clearOptimization || quantityChanged
    ? null
    : (windowUnit.optimization ?? existing?.optimization ?? null);

  return {
    order_number: windowUnit.orderNumber,
    pos_number: windowUnit.posNumber,
    type: windowUnit.type,
    overall_width_mm: windowUnit.overallWidth,
    overall_height_mm: windowUnit.overallHeight,
    color: windowUnit.color,
    glazing: (windowUnit.glazing ?? {}) as any,
    system_pack_id: windowUnit.systemPackId ?? null,
    status: windowUnit.status ?? 'draft',
    quantity: windowUnit.quantity ?? 1,
    position_meta: positionMeta,
    meta: { poseId: windowUnit.id, projectCode, saved_at: now },
    optimization: optimization as any,
    grid: resolvedGrid,
    components,
    hardware: (windowUnit.hardware ?? {}) as unknown as Record<string, unknown>,
    selected_preset: selectedPreset,
    window_unit: {
      ...windowUnit,
      components,
      positionMeta,
      optimization,
      presetId: selectedPreset ?? windowUnit.presetId,
      createdAt: windowUnit.createdAt instanceof Date ? windowUnit.createdAt.toISOString() : windowUnit.createdAt,
      updatedAt: now,
      projectCode,
      projectId: parentProjectId,
    } as unknown as Record<string, unknown>,
    updated_at: now,
  };
}

async function updatePoseV2(
  windowUnit: WindowUnit,
  ownerUserId: string,
  expected: SavePoseExpected,
  options: { grid?: Record<string, unknown>; selectedPreset?: string; clearCutLedger?: boolean },
): Promise<SavePoseResult> {
  if (!isUuid(expected.positionId)) throw new Error('Invalid expected position id.');
  if (expected.projectId !== null && !isUuid(expected.projectId)) throw new Error('Invalid expected project id.');
  if (!Number.isInteger(expected.revision) || expected.revision < 1) throw new Error('Invalid expected revision.');

  // Reject conflicts between the submitted unit and the expected identity before writing.
  if (windowUnit.id !== expected.positionId) {
    throw new PoseConflictError('Submitted position id does not match the expected position.');
  }
  if ((windowUnit.projectId ?? null) !== expected.projectId) {
    throw new PoseConflictError('Submitted parent does not match the expected project.');
  }

  let existing: ExistingPoseSlice | null = null;
  const { data: byId, error: byIdErr } = await supabase
    .from('fabricator_positions_v2')
    .select('id, components, selected_preset, position_meta, optimization, overall_width_mm, overall_height_mm, type, system_pack_id, grid, quantity')
    .eq('id', expected.positionId)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();
  if (byIdErr) {
    throw new Error(`Failed to load existing pose for ledger merge: ${persistenceErrorMessage(byIdErr)}`);
  }
  if (byId?.id) existing = byId as ExistingPoseSlice;

  const projectCode = windowUnit.projectCode || windowUnit.orderNumber;
  const content = buildPositionContent(windowUnit, existing, options, projectCode, expected.projectId);

  let q = supabase
    .from('fabricator_positions_v2')
    .update(content)
    .eq('id', expected.positionId)
    .eq('owner_user_id', ownerUserId)
    .eq('qc_revision', expected.revision)
    .select('qc_revision');
  q = expected.projectId === null ? q.is('project_id', null) : q.eq('project_id', expected.projectId);
  const { data, error } = await q;
  if (error) throw new Error(persistenceErrorMessage(error));
  if (!Array.isArray(data) || data.length !== 1) {
    throw new PoseConflictError();
  }
  const revision = (data as Array<{ qc_revision: number }>)[0].qc_revision;
  return { projectId: expected.projectId, poseId: expected.positionId, revision, content };
}

async function createPoseV2(
  windowUnit: WindowUnit,
  ownerUserId: string,
  options: { grid?: Record<string, unknown>; selectedPreset?: string; clearCutLedger?: boolean },
): Promise<SavePoseResult> {
  const projectCode = windowUnit.projectCode || windowUnit.orderNumber;
  const siteName =
    (windowUnit.positionMeta as Record<string, unknown> | undefined)?.siteName as string
    ?? (windowUnit.positionMeta as Record<string, unknown> | undefined)?.elevation as string
    ?? null;
  const projectName =
    (windowUnit.positionMeta as Record<string, unknown> | undefined)?.projectName as string
    ?? projectCode;
  const baseProject: Omit<ProjectV2Insert, 'id'> = {
    owner_user_id: ownerUserId,
    project_code: projectCode,
    project_name: projectName,
    client_name: windowUnit.customer ?? 'Fabricator Client',
    site_name: siteName,
    currency: 'EGP',
    region: 'egypt',
    system_pack_id: windowUnit.systemPackId ?? 'rock60',
    status: windowUnit.status ?? 'draft',
    meta: {
      ...(windowUnit.customerId ? { customerId: windowUnit.customerId } : {}),
    },
  };

  const { data: existingProject } = await supabase
    .from('fabricator_projects_v2')
    .select('id')
    .eq('project_code', projectCode)
    .eq('owner_user_id', ownerUserId)
    .maybeSingle();

  let projectId: string;
  if (existingProject?.id) {
    projectId = existingProject.id;
  } else if (isUuid(windowUnit.projectId)) {
    const referencedProjectId = String(windowUnit.projectId);
    const { data: projectById } = await supabase
      .from('fabricator_projects_v2')
      .select('id')
      .eq('id', referencedProjectId)
      .eq('owner_user_id', ownerUserId)
      .maybeSingle();
    const adoptedProjectId = (projectById as { id?: string } | null)?.id;
    if (adoptedProjectId) {
      projectId = adoptedProjectId;
    } else {
      const { data: inserted, error: projErr } = await supabase
        .from('fabricator_projects_v2')
        .insert({ ...baseProject, id: windowUnit.projectId } as ProjectV2Insert)
        .select('id')
        .single();
      if (projErr || !inserted?.id) throw new Error(persistenceErrorMessage(projErr) || 'Failed to create project');
      projectId = inserted.id;
    }
  } else {
    const { data: v1ByCode } = await supabase
      .from('fabricator_projects')
      .select('id')
      .eq('project_code', projectCode)
      .eq('owner_user_id', ownerUserId)
      .maybeSingle();

    const insertRow: ProjectV2Insert = {
      ...baseProject,
      ...(v1ByCode?.id ? { id: v1ByCode.id } : {}),
    } as ProjectV2Insert;

    const { data: inserted, error: projErr } = await supabase
      .from('fabricator_projects_v2')
      .insert(insertRow)
      .select('id')
      .single();
    if (projErr || !inserted?.id) throw new Error(persistenceErrorMessage(projErr) || 'Failed to create project');
    projectId = inserted.id;
  }

  await ensureLegacyProjectMirror({
    id: projectId,
    owner_user_id: ownerUserId,
    project_code: projectCode,
    project_name: projectName,
    client_name: baseProject.client_name,
    site_name: siteName,
    system_pack_id: baseProject.system_pack_id,
    status: baseProject.status,
  });

  const content = buildPositionContent(windowUnit, null, options, projectCode, projectId);
  const insertPayload = {
    ...content,
    project_id: projectId,
    owner_user_id: ownerUserId,
  } as PositionV2Insert;
  if (isUuid(windowUnit.id)) {
    insertPayload.id = windowUnit.id;
  }

  const { data: insertedPos, error: insErr } = await supabase
    .from('fabricator_positions_v2')
    .insert(insertPayload)
    .select('id, qc_revision')
    .single();

  const inserted = insertedPos as { id: string; qc_revision: number } | null;
  if (insErr || !inserted?.id) throw new Error(persistenceErrorMessage(insErr) || 'Failed to save pose');
  return { projectId, poseId: inserted.id, revision: inserted.qc_revision, content };
}

export const fabricatorClientV2 = {
  async getUserId(): Promise<string> {
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) throw new Error('User not authenticated');
    return user.id;
  },

  async listProjects(ownerUserId: string): Promise<FabricatorProjectV2[]> {
    const { data, error } = await supabase
      .from('fabricator_projects_v2')
      .select('*')
      .eq('owner_user_id', ownerUserId)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as FabricatorProjectV2[];
  },

  async getProject(projectId: string, ownerUserId: string): Promise<FabricatorProjectV2 | null> {
    const resolved = await this.resolveProjectId(projectId, ownerUserId);
    if (!resolved) return null;

    const { data, error } = await supabase
      .from('fabricator_projects_v2')
      .select('*')
      .eq('id', resolved)
      .eq('owner_user_id', ownerUserId)
      .maybeSingle();
    if (error) throw error;
    return data as FabricatorProjectV2 | null;
  },

  /**
   * Resolve a route/legacy id or project code to the canonical v2 project UUID.
   * AICS-001: lookup is exact (id or project_code), never inferred.
   */
  async resolveProjectId(
    rawId: string | undefined | null,
    ownerUserId: string,
    fallbackCode?: string | null,
  ): Promise<string | null> {
    if (rawId && isUuid(rawId)) {
      const { data } = await supabase
        .from('fabricator_projects_v2')
        .select('id')
        .eq('id', rawId)
        .eq('owner_user_id', ownerUserId)
        .maybeSingle();
      if (data?.id) return data.id;
    }

    const codes = [rawId, fallbackCode].filter((c): c is string => !!c && !isUuid(c));
    for (const code of codes) {
      const { data } = await supabase
        .from('fabricator_projects_v2')
        .select('id')
        .eq('project_code', code)
        .eq('owner_user_id', ownerUserId)
        .maybeSingle();
      if (data?.id) return data.id;
    }

    return null;
  },

  async listPositions(ownerUserId: string, projectId?: string | null): Promise<PositionV2Row[]> {
    let q = supabase
      .from('fabricator_positions_v2')
      .select('*')
      .eq('owner_user_id', ownerUserId)
      .order('pos_number', { ascending: true });

    if (projectId) {
      const resolved = await this.resolveProjectId(projectId, ownerUserId, projectId);
      if (!resolved) return [];
      q = q.eq('project_id', resolved);
    }

    const { data, error } = await q;
    if (error) throw error;
    return (data ?? []) as PositionV2Row[];
  },

  async getPose(poseId: string, ownerUserId: string): Promise<WindowUnit | null> {
    // Validate UUID
    if (!isUuid(poseId)) return null;

    const { data, error } = await supabase
      .from('fabricator_positions_v2')
      .select('*')
      .eq('id', poseId)
      .eq('owner_user_id', ownerUserId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return mapPositionRowToWindowUnit(data as PositionV2Row);
  },

  async getAuthoritativePosition(projectId: string, positionId: string, ownerUserId: string): Promise<{ identity: AuthoritativePositionIdentity; position: WindowUnit; review?: VerifiedReview }> {
    if (!isUuid(projectId) || !isUuid(positionId)) throw new Error('Authoritative project and position IDs are required.');
    const { data, error } = await supabase.from('fabricator_positions_v2').select('*')
      .eq('id', positionId).eq('project_id', projectId).eq('owner_user_id', ownerUserId).maybeSingle();
    if (error) throw new Error(persistenceErrorMessage(error));
    if (!data) throw new Error('Position was not found for this owner and project.');
    const position = mapPositionRowToWindowUnit(data as PositionV2Row);
    if (!position || !Number.isFinite(position.overallWidth) || position.overallWidth <= 0 || !Number.isFinite(position.overallHeight) || position.overallHeight <= 0 || !Number.isInteger(data.qc_revision) || data.qc_revision < 1) throw new Error('Authoritative position dimensions, source, or revision are unavailable.');
    if (position.id !== positionId || position.projectId !== projectId || data.owner_user_id !== ownerUserId) throw new Error('Authoritative position identity does not match the requested route.');
    const identity: AuthoritativePositionIdentity = { ownerUserId, projectId, positionId, source: 'v2', revision: data.qc_revision };
    const [bom,optimizationResult] = await Promise.all([
      loadReviewSnapshot(identity,position),loadSavedOptimizationEvidence(identity,position),
    ]);
    return { identity, position, review: {bom,optimizationResult} };
  },

  /** Identity-guarded save. `mode` is explicit: 'update' requires a valid `expected` identity. */
  async savePose(
    windowUnit: WindowUnit,
    ownerUserId: string,
    options?: SavePoseOptions
  ): Promise<SavePoseResult> {
    if (!options?.mode) {
      throw new Error('savePose requires an explicit mode: "create" or "update".');
    }
    const { grid, selectedPreset, clearCutLedger } = options;
    if (options.mode === 'update') {
      return updatePoseV2(windowUnit, ownerUserId, options.expected, { grid, selectedPreset, clearCutLedger });
    }
    return createPoseV2(windowUnit, ownerUserId, { grid, selectedPreset, clearCutLedger });
  },

  async deletePose(poseId: string, ownerUserId: string): Promise<void> {
    if (!isUuid(poseId)) return; // Can't delete non-existent UUID

    const { error } = await supabase
      .from('fabricator_positions_v2')
      .delete()
      .eq('id', poseId)
      .eq('owner_user_id', ownerUserId);
    if (error) throw error;
  },

  /** Update project-level metadata (name, customer, site, status, meta). */
  async updateProject(
    projectId: string,
    ownerUserId: string,
    updates: {
      project_name?: string;
      client_name?: string;
      site_name?: string;
      status?: string;
      meta?: Record<string, unknown>;
    },
  ): Promise<FabricatorProjectV2 | null> {
    if (!isUuid(projectId)) return null;

    const { data, error } = await supabase
      .from('fabricator_projects_v2')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', projectId)
      .eq('owner_user_id', ownerUserId)
      .select()
      .maybeSingle();
    if (error) throw error;
    return data as FabricatorProjectV2 | null;
  },

  async deleteProject(projectId: string, ownerUserId: string): Promise<void> {
    if (!isUuid(projectId)) return;

    const { error } = await supabase
      .from('fabricator_projects_v2')
      .delete()
      .eq('id', projectId)
      .eq('owner_user_id', ownerUserId);
    if (error) throw error;
  },
};
