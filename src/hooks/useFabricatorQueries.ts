/**
 * React Query hooks for Fabricator v2 (canonical data layer).
 * Use when FeatureFlags.FABRICATOR_READ_V2 is true.
 */

import { useAuth } from '@/context/AuthContext';
import {
  clearActiveProjectIfPoseDeleted,
  clearActiveProjectIfProjectDeleted,
  publishActiveProject,
} from '@/lib/fabricator/activeProjectBridge';
import {
  fabricatorClientV2,
  mapPositionRowToWindowUnit,
  type SavePoseExpected,
  type SavePoseResult,
} from '@/lib/supabase/fabricatorClientV2';
import { supabase } from '@/lib/supabase';
import type { WindowUnit } from '@/types/fabricator';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useLayoutEffect, useMemo } from 'react';
import { useWorkflowStore, workflowIdentityMatches, type WorkflowIdentity } from '@/store/workflowStore';

const FABRICATOR_KEY = ['fabricator', 'v2'] as const;

/**
 * Cache tuning constants.
 *
 * staleTime  — How long data is considered "fresh" before a background
 *              refetch is triggered.  For fabricator data that changes
 *              only on explicit user saves, 30s is a safe default.
 *
 * gcTime     — How long inactive cache entries are kept in memory.
 *              5 minutes prevents redundant network fetches when users
 *              navigate back and forth between views.
 */
const STALE_TIME = 30_000;   // 30 seconds
const GC_TIME   = 300_000;   // 5 minutes

export function useProjects() {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...FABRICATOR_KEY, 'projects', user?.id ?? ''],
    queryFn: () => fabricatorClientV2.listProjects(user!.id),
    enabled: !!user?.id,
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  });
}

export function useProject(projectId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...FABRICATOR_KEY, 'project', projectId ?? '', user?.id ?? ''],
    queryFn: () => fabricatorClientV2.getProject(projectId!, user!.id),
    enabled: !!user?.id && !!projectId,
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  });
}

export function usePositions(projectId: string | undefined | null) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...FABRICATOR_KEY, 'positions', projectId ?? 'all', user?.id ?? ''],
    queryFn: () => fabricatorClientV2.listPositions(user!.id, projectId ?? undefined),
    enabled: !!user?.id,
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  });
}

export function usePose(poseId: string | undefined) {
  const { user } = useAuth();
  return useQuery({
    queryKey: [...FABRICATOR_KEY, 'pose', poseId ?? '', user?.id ?? ''],
    queryFn: () => fabricatorClientV2.getPose(poseId!, user!.id),
    enabled: !!user?.id && !!poseId,
    staleTime: STALE_TIME,
    gcTime: GC_TIME,
  });
}

export function useAuthoritativePosition(projectId: string | undefined, positionId: string | undefined) {
  const { user } = useAuth();
  const hydrate = useWorkflowStore(state => state.hydrateAuthoritativePosition);
  const workflowIdentity = useWorkflowStore(state => state.workflowIdentity);
  const currentProject = useWorkflowStore(state => state.currentProject);
  const clearWorkflow = useWorkflowStore(state => state.clearWorkflow);
  useLayoutEffect(() => {
    if (!workflowIdentity) return;
    if (!user?.id || workflowIdentity.ownerUserId !== user.id || workflowIdentity.projectId !== projectId || workflowIdentity.positionId !== positionId) clearWorkflow();
  }, [clearWorkflow, positionId, projectId, user?.id, workflowIdentity]);
  const query = useQuery({
    queryKey: [...FABRICATOR_KEY, 'authoritative-position', user?.id ?? '', projectId ?? '', positionId ?? '', 'v2'],
    queryFn: () => fabricatorClientV2.getAuthoritativePosition(projectId!, positionId!, user!.id),
    enabled: Boolean(user?.id && projectId && positionId),
    staleTime: 0,
    gcTime: GC_TIME,
  });
  useLayoutEffect(() => {
    if (!query.data || query.data.identity.ownerUserId !== user?.id || query.data.identity.projectId !== projectId || query.data.identity.positionId !== positionId) return;
    const identity: WorkflowIdentity = {
      ownerUserId: query.data.identity.ownerUserId,
      projectId: query.data.identity.projectId,
      positionId: query.data.identity.positionId,
      source: query.data.identity.source,
      revision: query.data.identity.revision,
    };
    hydrate(identity, query.data.position, query.data.review);
  }, [hydrate, query.data, user?.id, projectId, positionId]);
  const expectedIdentity = query.data?.identity ?? null;
  const isHydrated = Boolean(
    expectedIdentity &&
    workflowIdentityMatches(workflowIdentity, { ...expectedIdentity, revision: workflowIdentity?.revision ?? expectedIdentity.revision }) &&
    (workflowIdentity?.revision ?? 0) >= expectedIdentity.revision &&
    currentProject?.id === expectedIdentity.positionId &&
    (currentProject as (WindowUnit & { projectId?: string }) | null)?.projectId === expectedIdentity.projectId,
  );
  // The workspace must consume the acknowledged store projection, not an older
  // query response that hydration correctly refused to install.
  const data = isHydrated && query.data && currentProject && workflowIdentity
    ? { ...query.data, identity: workflowIdentity, position: currentProject,
        review: workflowIdentityMatches(workflowIdentity, query.data.identity) ? query.data.review : undefined }
    : query.data;
  return { ...query, data, isHydrated };
}

export type UpsertPosePayload = {
  windowUnit: WindowUnit;
  grid?: Record<string, unknown>;
  selectedPreset?: string;
  clearCutLedger?: boolean;
} & (
  | { mode: 'create' }
  | { mode: 'update'; expected: SavePoseExpected }
);

/** Immutable tokens captured synchronously at the mutate call site. */
type UpsertPoseSubmission = UpsertPosePayload & {
  submittedGeneration: number;
  submittedSessionId: number;
};

export type UpsertPoseReceipt = SavePoseResult & {
  submittedGeneration: number;
  submittedSessionId: number;
};

/** Merge the application write payload + acknowledged revision into a WindowUnit for callers. */
export function windowUnitFromSaveReceipt(
  submitted: WindowUnit,
  receipt: Pick<SavePoseResult, 'projectId' | 'poseId' | 'revision' | 'content'>,
): WindowUnit {
  const content = receipt.content ?? {};
  const embedded = (content.window_unit ?? {}) as Partial<WindowUnit>;
  return {
    ...submitted,
    ...embedded,
    id: receipt.poseId,
    projectId: receipt.projectId ?? submitted.projectId,
    revision: receipt.revision,
    overallWidth: Number(content.overall_width_mm ?? embedded.overallWidth ?? submitted.overallWidth),
    overallHeight: Number(content.overall_height_mm ?? embedded.overallHeight ?? submitted.overallHeight),
    grid: (content.grid as WindowUnit['grid'] | undefined) ?? embedded.grid ?? submitted.grid,
    presetId: (typeof content.selected_preset === 'string' ? content.selected_preset : undefined)
      ?? embedded.presetId
      ?? submitted.presetId,
    components: (Array.isArray(content.components)
      ? content.components
      : embedded.components ?? submitted.components) as WindowUnit['components'],
    positionMeta: (content.position_meta as WindowUnit['positionMeta'] | undefined)
      ?? embedded.positionMeta
      ?? submitted.positionMeta,
    status: (content.status as WindowUnit['status'] | undefined) ?? embedded.status ?? submitted.status,
    quantity: (typeof content.quantity === 'number' ? content.quantity : undefined)
      ?? embedded.quantity
      ?? submitted.quantity,
    color: (content.color as string | undefined) ?? embedded.color ?? submitted.color,
    systemPackId: (content.system_pack_id as string | undefined) ?? embedded.systemPackId ?? submitted.systemPackId,
    updatedAt: new Date(),
  };
}

function applyMonotonicPoseCache(
  queryClient: ReturnType<typeof useQueryClient>,
  receipt: Pick<SavePoseResult, 'poseId' | 'revision' | 'content'>,
) {
  const content = receipt.content ?? {};
  // Server-list/detail caches track committed rows. A response from an older
  // editing session may still advance these monotonically — that is server truth.
  queryClient.setQueriesData<unknown>({ queryKey: [...FABRICATOR_KEY, 'pose', receipt.poseId] }, (old: unknown) => {
    if (!old || typeof old !== 'object') return old;
    const rec = old as Record<string, unknown>;
    if (typeof rec.revision === 'number' && rec.revision >= receipt.revision) return old;
    return {
      ...rec,
      ...(content.window_unit ?? {}),
      revision: receipt.revision,
      grid: content.grid,
      presetId: content.selected_preset,
    };
  });
  queryClient.setQueriesData<unknown[]>({ queryKey: [...FABRICATOR_KEY, 'positions'] }, (old: unknown[] | undefined) => {
    if (!Array.isArray(old)) return old;
    return old.map((row) => {
      if (!row || typeof row !== 'object' || (row as { id?: string }).id !== receipt.poseId) return row;
      const rec = row as Record<string, unknown>;
      if (typeof rec.qc_revision === 'number' && rec.qc_revision >= receipt.revision) return row;
      return { ...rec, ...content, qc_revision: receipt.revision };
    });
  });
}

export function useUpsertPose() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const acknowledgePoseRevision = useWorkflowStore(state => state.acknowledgePoseRevision);

  // Capture edit tokens at the call site so an edit that lands before mutationFn
  // starts cannot be mistaken for the submitted generation.
  const scope = useCallback((input: UpsertPosePayload): UpsertPoseSubmission => {
    const store = useWorkflowStore.getState();
    return {
      ...input,
      submittedGeneration: store.editGeneration,
      submittedSessionId: store.editSessionId,
    };
  }, []);

  const mutation = useMutation({
    mutationFn: async (payload: UpsertPoseSubmission): Promise<UpsertPoseReceipt> => {
      if (!user?.id) throw new Error('Not authenticated');
      const result = await fabricatorClientV2.savePose(
        payload.windowUnit,
        user.id,
        payload.mode === 'update'
          ? {
              mode: 'update',
              expected: payload.expected,
              grid: payload.grid,
              selectedPreset: payload.selectedPreset,
              clearCutLedger: payload.clearCutLedger,
            }
          : {
              mode: 'create',
              grid: payload.grid,
              selectedPreset: payload.selectedPreset,
              clearCutLedger: payload.clearCutLedger,
            },
      );
      return {
        ...result,
        submittedGeneration: payload.submittedGeneration,
        submittedSessionId: payload.submittedSessionId,
      };
    },
    onSuccess: async (result) => {
      const { data: { user: authenticatedOwner } } = await supabase.auth.getUser();
      if (!user?.id || authenticatedOwner?.id !== user.id) return;
      const state = useWorkflowStore.getState();
      const active = state.currentProject;
      const sessionMatches = state.editSessionId === result.submittedSessionId;
      // Delayed-response guard: only advance the acknowledged draft revision while
      // still on the same pose *and* the same editing session.
      if (sessionMatches && (!active || active.id === result.poseId)) {
        acknowledgePoseRevision({
          positionId: result.poseId,
          ownerUserId: user.id,
          revision: result.revision,
          submittedGeneration: result.submittedGeneration,
          submittedSessionId: result.submittedSessionId,
        });
      }

      // Server caches always accept a monotonic committed revision. Drafts are
      // reconciled separately (session-guarded ack + dirty-preserving hydrate).
      applyMonotonicPoseCache(queryClient, result);

      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'projects'] });
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'positions'] });
      void queryClient.invalidateQueries({
        queryKey: [...FABRICATOR_KEY, 'pose', result.poseId],
      });

      // Skip authoritative invalidation when a dirty draft for this pose belongs to
      // a newer editing session: refetch+hydrate must not replace that draft. The
      // hydrate guard is the backstop; skipping avoids a pointless race.
      const dirtySamePose = Boolean(
        state.workflowDraftDirty
        && state.currentProject?.id === result.poseId
        && !sessionMatches,
      );
      if (!dirtySamePose) {
        void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'authoritative-position'] });
      }
    },
  });

  const { mutate, mutateAsync } = mutation;
  return {
    ...mutation,
    mutate: useCallback(
      (input: UpsertPosePayload, options?: Parameters<typeof mutate>[1]) => mutate(scope(input), options),
      [mutate, scope],
    ),
    mutateAsync: useCallback(
      (input: UpsertPosePayload, options?: Parameters<typeof mutateAsync>[1]) => mutateAsync(scope(input), options),
      [mutateAsync, scope],
    ),
  };
}

export function useDeletePose() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (poseId: string) => {
      if (!user?.id) throw new Error('Not authenticated');
      return fabricatorClientV2.deletePose(poseId, user.id);
    },
    onSuccess: (_data, poseId) => {
      clearActiveProjectIfPoseDeleted(poseId);
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'projects'] });
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'positions'] });
      void queryClient.invalidateQueries({
        queryKey: [...FABRICATOR_KEY, 'pose', poseId],
      });
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'authoritative-position'] });
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (projectId: string) => {
      if (!user?.id) throw new Error('Not authenticated');
      return fabricatorClientV2.deleteProject(projectId, user.id);
    },
    onSuccess: (_data, projectId) => {
      clearActiveProjectIfProjectDeleted(projectId);
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'projects'] });
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'positions'] });
      void queryClient.invalidateQueries({
        queryKey: [...FABRICATOR_KEY, 'project', projectId],
      });
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'authoritative-position'] });
    },
  });
}

// ─── Convenience hooks (Phase 2 — Data Pipeline Unification) ──────

/**
 * Load all positions for a project as mapped WindowUnit[].
 *
 * This is the hook ProjectStudio, EngineeringBayWrapper, and PoseSwitcher
 * should use when they need sibling positions ready for display.
 */
export function useProjectPositions(projectId: string | undefined) {
  const { data: rows = [] } = usePositions(projectId ?? null);

  return useMemo(
    () => rows
      .map((row) => mapPositionRowToWindowUnit(row))
      .filter((wu): wu is WindowUnit => wu !== null)
      .sort((a, b) => String(a.posNumber).localeCompare(String(b.posNumber), undefined, { numeric: true })),
    [rows],
  );
}

/**
 * Update project-level metadata (name, customer, site, status, meta).
 * Used by the Project Header Editor (Phase 3e).
 */
export function useUpdateProject() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (payload: {
      projectId: string;
      updates: {
        project_name?: string;
        client_name?: string;
        site_name?: string;
        status?: string;
        meta?: Record<string, unknown>;
      };
    }) => {
      if (!user?.id) throw new Error('Not authenticated');
      return fabricatorClientV2.updateProject(
        payload.projectId,
        user.id,
        payload.updates
      );
    },
    onSuccess: (_data, variables) => {
      const active = useWorkflowStore.getState().currentProject;
      const activeProjectId = (active as (WindowUnit & { projectId?: string }) | null)?.projectId;
      if (active && activeProjectId === variables.projectId) {
        publishActiveProject({
          ...active,
          customer: variables.updates.client_name ?? active.customer,
          status: (variables.updates.status as WindowUnit['status']) ?? active.status,
          updatedAt: new Date(),
        });
      }
      void queryClient.invalidateQueries({ queryKey: [...FABRICATOR_KEY, 'projects'] });
      void queryClient.invalidateQueries({
        queryKey: [...FABRICATOR_KEY, 'project', variables.projectId],
      });
    },
  });
}
