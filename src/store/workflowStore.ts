import type { VerifiedReview } from '@/lib/fabricator/reviewSnapshot';
import type { CompleteBOM } from '@/lib/fabricator/PresetAwareBOMGenerator';
import {
  validateOptimizationInputs,
  validateOptimizationReconciliation,
} from '@/lib/fabricator/validation/WorkflowValidator';
import type { MeasurementData, OptimizationResult, WindowUnit } from '@/types/fabricator';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Workflow quote - supports minimal (FabricatorQuoteService) and full (origin) shapes */
export interface WorkflowQuote {
  total: number;
  currency: string;
  subtotal?: number;
  tax?: number;
  lineItems?: Array<{ description: string; quantity: number; unitPrice: number; total: number }>;
  /** Extended fields (optional) */
  id?: string;
  bomCost?: {
    materialCost: number;
    laborCost: number;
    hardwareCost: number;
    glazingCost: number;
    accessoriesCost: number;
    totalCost: number;
  };
  markupPercentage?: number;
  markup?: number;
  taxPercentage?: number;
  discountPercentage?: number;
  discount?: number;
  finalPrice?: number;
  customerName?: string;
  projectTitle?: string;
  createdAt?: string;
  validUntil?: string;
  /** FP-029 W1-B provenance */
  sourceBomHash?: string;
  sourceOptimizationHash?: string;
  catalogueVersion?: string;
  ruleVersion?: string;
  priceRevision?: number;
  priceAsOf?: string;
  moneyRounding?: { policy: 'half-away-from-zero'; decimals: number };
}

export interface CutSheetItem {
  id: string;
  profileRole: string;
  profileName: string;
  length: number;
  angle: number;
  quantity: number;
  stockBarId: string;
  stockBarLength: number;
  positionOnBar: number;
  /** Physical-cut identity when available (FP-017) */
  cutId?: string;
  componentId?: string;
}

export interface LabelData {
  id: string;
  positionCode: string;
  profileRole: string;
  length: number;
  angle: number;
  stockBarId: string;
  projectCode: string;
  qrPayload: string;
}

export interface ProductionDocuments {
  cutSheets: CutSheetItem[];
  labels: LabelData[];
  generatedAt: string;
}

export interface QualityApprovalAcknowledgement {
  approvalId: string;
  projectId: string;
  positionId: string;
  revision: number;
  inspectorId: string;
  approvedAt: string;
}

export interface WorkflowIdentity {
  ownerUserId: string;
  projectId: string;
  positionId: string;
  source: 'v1' | 'v2';
  revision: number;
}

function samePoseIdentity(a: WorkflowIdentity | null, b: WorkflowIdentity): boolean {
  return Boolean(
    a &&
      a.ownerUserId === b.ownerUserId &&
      a.projectId === b.projectId &&
      a.positionId === b.positionId &&
      a.source === b.source,
  );
}

export interface StockReservationEvidence {
  identity: WorkflowIdentity;
  profileIds: string[];
  metersByProfile: Record<string, number>;
  reservedAt: string;
  /** Soft availability check only — does not deduct stock. */
  availabilityOk: boolean;
  /** BOM fingerprint at acknowledgement time (stale when BOM changes). */
  bomFingerprint: string;
  /** Owned profile stock_version snapshot (stale after intake/consumption). */
  stockVersionByProfile: Record<string, number>;
  /**
   * @deprecated Metres quotient — never treat as production inventory.
   * Retained only for reading legacy acknowledgements; production must use
   * barsByCatalogueLength + physicalBarBinding === 'physical'.
   */
  barsByCatalogueProfile?: Record<string, number>;
  /**
   * Physical owned bars keyed by `${catalogueOrProfileId}|${stockLengthMm}`.
   * Established only from piece/bar intake lots — never floor(metres/length).
   */
  barsByCatalogueLength?: Record<string, number>;
  /** How bar counts were established at acknowledgement. */
  physicalBarBinding?: 'physical' | 'unbound' | 'metres_only';
  /**
   * Verified stock_version fingerprint from the physical-bar snapshot used at ack.
   * Production readiness revalidates against current owned versions.
   */
  physicalStockVersionFingerprint?: string;
}

/** UP-18: frozen release fingerprint acknowledgement. */
export interface PositionReleaseEvidence {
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

/** UP-20: server delivery acknowledgement. */
export interface DeliveryAcknowledgementEvidence {
  acknowledgementId: string;
  projectId: string;
  positionId: string;
  revision: number;
  ownerUserId: string;
  acknowledgedAt: string;
}

export interface WorkflowState {
  // Project data
  currentProject: WindowUnit | null;
  measurementData: MeasurementData | null;
  designData: WindowUnit | null;
  optimizationResult: OptimizationResult | null;
  bom: CompleteBOM | null;
  quote: WorkflowQuote | null;
  productionDocuments: ProductionDocuments | null;
  qualityApproval: QualityApprovalAcknowledgement | null;
  workflowIdentity: WorkflowIdentity | null;
  workflowDraftDirty: boolean;
  /** Monotonic counter bumped on every local dirtying edit (runtime-only, never persisted). */
  editGeneration: number;
  /** Editing-session token, bumped on each authoritative (re)hydration (runtime-only). */
  editSessionId: number;
  /** UP-10: revision-bound stock acknowledgement (no double deduction). */
  stockReservation: StockReservationEvidence | null;
  /** UP-18: revision-bound release freeze. */
  positionRelease: PositionReleaseEvidence | null;
  /** UP-20: revision-bound delivery acknowledgement. */
  deliveryAcknowledgement: DeliveryAcknowledgementEvidence | null;

  // Progress tracking
  completedSteps: Set<string>;
  activeStep: string;

  // Actions
  setMeasurementData: (data: MeasurementData) => void;
  setDesignData: (data: WindowUnit) => void;
  setOptimizationResult: (result: OptimizationResult | null) => void;
  setBOM: (bom: CompleteBOM | null) => void;
  setQuote: (quote: WorkflowQuote | null) => void;
  setProductionDocuments: (docs: ProductionDocuments | null) => void;
  setQualityApproval: (approval: QualityApprovalAcknowledgement | null) => void;
  setStockReservation: (reservation: StockReservationEvidence | null) => void;
  setPositionRelease: (release: PositionReleaseEvidence | null) => void;
  setDeliveryAcknowledgement: (ack: DeliveryAcknowledgementEvidence | null) => void;
  invalidateStep: (step: string) => void;
  completeStep: (step: string) => boolean;
  setActiveStep: (step: string) => void;
  canAccessStep: (step: string) => boolean;
  clearWorkflow: () => void;
  setCurrentProject: (project: WindowUnit | null) => void;
  /** Soft align for shell header — same pose merges, a different pose invalidates downstream like setCurrentProject. */
  alignShellProject: (project: WindowUnit | null) => void;
  hydrateAuthoritativePosition: (identity: WorkflowIdentity, project: WindowUnit, review?: VerifiedReview) => void;
  markWorkflowDraftSaved: () => void;
  /** Advance the acknowledged revision in place without clobbering content or newer dirty edits. */
  acknowledgePoseRevision: (args: { positionId: string; ownerUserId: string; revision: number; submittedGeneration: number; submittedSessionId: number }) => void;
}

const WORKFLOW_STEPS = [
  'measuring',
  'design', 
  'preview3d',
  'bom',
  'optimization',
  'commercial',
  'production',
  'quality-control'
];

const downstreamFrom = (completed: Set<string>, step: string): Set<string> => {
  const index = WORKFLOW_STEPS.indexOf(step);
  if (index < 0) return new Set(completed);
  return new Set([...completed].filter(item => WORKFLOW_STEPS.indexOf(item) < index));
};

const identityKey = (identity: WorkflowIdentity | null): string | null => identity
  ? `${identity.ownerUserId}:${identity.projectId}:${identity.positionId}:${identity.source}:${identity.revision}`
  : null;

export const workflowIdentityMatches = (
  actual: WorkflowIdentity | null,
  expected: WorkflowIdentity,
): boolean => identityKey(actual) === identityKey(expected);

const assertHydrationIdentity = (identity: WorkflowIdentity, project: WindowUnit): void => {
  const recordProjectId = (project as WindowUnit & { projectId?: string }).projectId;
  if (identity.positionId !== project.id || (recordProjectId && identity.projectId !== recordProjectId)) {
    throw new Error('Authoritative position identity does not match the position record.');
  }
};

type CompletionState = Pick<WorkflowState, 'measurementData' | 'currentProject' | 'optimizationResult' | 'qualityApproval'>;

export function canCompleteWorkflowStep(state: CompletionState, step: string): boolean {
  if (step === 'measuring') {
    const width = Number(state.measurementData?.width);
    const height = Number(state.measurementData?.height);
    return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0;
  }
  if (step === 'design' || step === 'preview3d' || step === 'bom') return validateOptimizationInputs(state.currentProject).valid;
  if (step === 'optimization' || step === 'commercial' || step === 'inventory' || step === 'production') {
    return validateOptimizationReconciliation(state.optimizationResult, state.currentProject).valid;
  }
  if (step === 'quality-control') {
    const approval = state.qualityApproval;
    return validateOptimizationReconciliation(state.optimizationResult, state.currentProject).valid && Boolean(
      approval?.approvalId && approval.projectId && approval.positionId === state.currentProject?.id &&
      Number.isInteger(approval.revision) && approval.revision > 0 && approval.inspectorId && approval.approvedAt
    );
  }
  return false;
}

export function revalidateCompletedSteps(state: CompletionState, completed: Iterable<string>): Set<string> {
  const valid = new Set<string>();
  for (const step of WORKFLOW_STEPS) {
    if (!new Set(completed).has(step) || !canCompleteWorkflowStep(state, step)) break;
    valid.add(step);
  }
  return valid;
}

export const useWorkflowStore = create<WorkflowState>()(
  persist(
    (set, get) => ({
      // Initial state
      currentProject: null,
      measurementData: null,
      designData: null,
      optimizationResult: null,
      bom: null,
      quote: null,
      productionDocuments: null,
      qualityApproval: null,
      workflowIdentity: null,
      workflowDraftDirty: false,
      editGeneration: 0,
      editSessionId: 0,
      stockReservation: null,
      positionRelease: null,
      deliveryAcknowledgement: null,
      completedSteps: new Set(),
      activeStep: 'measuring',
      
      // Actions
      setMeasurementData: (data) => {
        set(state => ({ measurementData: data, workflowDraftDirty: true, editGeneration: state.editGeneration + 1, designData: null, bom: null, optimizationResult: null, quote: null, productionDocuments: null, stockReservation: null, positionRelease: null, deliveryAcknowledgement: null, completedSteps: downstreamFrom(state.completedSteps, 'measuring'), qualityApproval: null }));
      },
      
      setDesignData: (data) => {
        set(state => ({ designData: data, currentProject: data, workflowDraftDirty: true, editGeneration: state.editGeneration + 1, bom: null, optimizationResult: null, quote: null, productionDocuments: null, stockReservation: null, positionRelease: null, deliveryAcknowledgement: null, completedSteps: downstreamFrom(state.completedSteps, 'design'), qualityApproval: null }));
      },
      
      setOptimizationResult: (result) => {
        set(state => ({ optimizationResult: result, quote: null, productionDocuments: null, positionRelease: null, deliveryAcknowledgement: null, completedSteps: downstreamFrom(state.completedSteps, 'optimization'), qualityApproval: null }));
      },

      setBOM: (bom) => {
        set(state => ({ bom, optimizationResult: null, quote: null, productionDocuments: null, stockReservation: null, positionRelease: null, deliveryAcknowledgement: null, completedSteps: downstreamFrom(state.completedSteps, 'bom'), qualityApproval: null }));
      },

      setQuote: (quote) => {
        set(state => ({ quote, productionDocuments: null, completedSteps: downstreamFrom(state.completedSteps, 'commercial'), qualityApproval: null }));
      },

      setProductionDocuments: (docs) => {
        set({ productionDocuments: docs });
      },

      setQualityApproval: (qualityApproval) => set({ qualityApproval }),

      setStockReservation: (stockReservation) => set({ stockReservation }),

      setPositionRelease: (positionRelease) => set({ positionRelease }),

      setDeliveryAcknowledgement: (deliveryAcknowledgement) => set({ deliveryAcknowledgement }),

      invalidateStep: (step) => set(state => ({
        completedSteps: downstreamFrom(state.completedSteps, step),
        ...(step === 'optimization' ? { optimizationResult: null, qualityApproval: null, positionRelease: null, deliveryAcknowledgement: null } : {}),
        ...(step === 'quality-control' ? { qualityApproval: null, deliveryAcknowledgement: null } : {}),
        ...(step === 'bom' ? { bom: null, stockReservation: null, optimizationResult: null, positionRelease: null, deliveryAcknowledgement: null } : {}),
        ...(step === 'production' ? { positionRelease: null, deliveryAcknowledgement: null } : {}),
      })),

      completeStep: (step) => {
        if (!canCompleteWorkflowStep(get(), step)) return false;
        set((state) => ({
          completedSteps: new Set([...state.completedSteps, step]),
        }));
        return true;
      },
      
      setActiveStep: (step) => {
        set({ activeStep: step });
      },
      
      canAccessStep: (step: string) => {
        const state = get();
        const completedSteps = revalidateCompletedSteps(state, state.completedSteps);
        const stepIndex = WORKFLOW_STEPS.findIndex(s => s === step);
        
        // Always allow measuring (first step)
        if (stepIndex === 0) return true;
        
        // Check if previous step is completed
        const previousStep = WORKFLOW_STEPS[stepIndex - 1];
        return completedSteps.has(previousStep);
      },
      
      clearWorkflow: () => {
        set({
          currentProject: null,
          measurementData: null,
          designData: null,
          optimizationResult: null,
          bom: null,
          quote: null,
          productionDocuments: null,
          qualityApproval: null,
          workflowIdentity: null,
          workflowDraftDirty: false,
          // editGeneration / editSessionId are intentionally NOT reset here: they
          // must stay monotonic so an outstanding save cannot match a token that is
          // reused after clearWorkflow + reopen.
          stockReservation: null, positionRelease: null, deliveryAcknowledgement: null,
          completedSteps: new Set(),
          activeStep: 'measuring',
        });
      },
      
      setCurrentProject: (project) => {
        set(state => ({ currentProject: project, workflowDraftDirty: project !== null, editGeneration: state.editGeneration + (project !== null ? 1 : 0), designData: null, bom: null, optimizationResult: null, quote: null, productionDocuments: null, stockReservation: null, positionRelease: null, deliveryAcknowledgement: null, completedSteps: downstreamFrom(state.completedSteps, 'design'), qualityApproval: null }));
      },

      alignShellProject: (project) => {
        if (!project) {
          set({
            currentProject: null,
            measurementData: null,
            designData: null,
            optimizationResult: null,
            bom: null,
            quote: null,
            productionDocuments: null,
            qualityApproval: null,
            workflowIdentity: null,
            workflowDraftDirty: false,
            stockReservation: null, positionRelease: null, deliveryAcknowledgement: null,
            completedSteps: new Set(),
            activeStep: 'measuring',
          });
          return;
        }
        set((state) => {
          if (state.currentProject?.id === project.id) {
            return {
              currentProject: project,
              designData:
                state.designData?.id === project.id
                  ? { ...state.designData, ...project }
                  : state.designData,
            };
          }
          return { currentProject: project, workflowDraftDirty: true, editGeneration: state.editGeneration + 1, editSessionId: state.editSessionId + 1, designData: null, bom: null, optimizationResult: null, quote: null, productionDocuments: null, stockReservation: null, positionRelease: null, deliveryAcknowledgement: null, completedSteps: downstreamFrom(state.completedSteps, 'design'), qualityApproval: null };
        });
      },

      hydrateAuthoritativePosition: (identity, project, review) => {
        assertHydrationIdentity(identity, project);
        set(state => {
        const sameRevision = workflowIdentityMatches(state.workflowIdentity, identity);
        if (sameRevision && state.workflowDraftDirty) return {};
        if (sameRevision) return { currentProject: project, designData: project, bom: state.bom ?? review?.bom ?? null, optimizationResult: state.optimizationResult ?? review?.optimizationResult ?? null };

        // Ignore late responses for an older revision of the active pose.
        if (samePoseIdentity(state.workflowIdentity, identity) &&
            identity.revision < state.workflowIdentity!.revision) return {};

        // Dirty draft on the same pose: a newer server revision (e.g. a save from an
        // older editing session that committed after A→B→A reopen) must not replace
        // local content or stamp that revision onto the unsaved draft. Server-list
        // caches may advance independently; the next save uses the draft's known
        // revision and conflict-detects if it is stale.
        if (samePoseIdentity(state.workflowIdentity, identity) && state.workflowDraftDirty) {
          return {};
        }

        return {
          workflowIdentity: identity,
          currentProject: project,
          workflowDraftDirty: false,
          editSessionId: state.editSessionId + 1,
          measurementData: {
            ...project.positionMeta,
            width: String(project.overallWidth),
            height: String(project.overallHeight),
            manufacturingWidth: project.overallWidth,
            manufacturingHeight: project.overallHeight,
            windowType: project.type,
            systemPackId: project.systemPackId,
            measurementMode: project.measurementMode ?? 'manufacturing',
            glazingType: (project.glazing as { type?: string })?.type,
            glassColor: (project.glazing as { color?: string })?.color,
            color: project.color,
            grid: project.grid,
            presetId: project.presetId,
          } as MeasurementData,
          designData: null,
          bom: review?.bom ?? null,
          optimizationResult: review?.optimizationResult ?? null,
          quote: null,
          productionDocuments: null,
          qualityApproval: null,
          stockReservation: null, positionRelease: null, deliveryAcknowledgement: null,
          completedSteps: new Set<string>(),
          activeStep: 'measuring',
        };
      });
      },

      markWorkflowDraftSaved: () => set({ workflowDraftDirty: false }),

      acknowledgePoseRevision: ({ positionId, ownerUserId, revision, submittedGeneration, submittedSessionId }) => {
        set((state) => {
          const next: Partial<WorkflowState> = {};
          // A stale acknowledgement must not apply to a different editing session
          // (e.g. A→B→A re-entry), even if the response carries a higher revision.
          if (state.editSessionId !== submittedSessionId) return next;
          const wi = state.workflowIdentity;
          if (wi && wi.positionId === positionId && wi.ownerUserId === ownerUserId && wi.source === 'v2' && revision > wi.revision) {
            next.workflowIdentity = { ...wi, revision };
          }
          const cp = state.currentProject;
          if (cp && cp.id === positionId && revision > (cp.revision ?? 0)) {
            next.currentProject = { ...cp, revision };
          }
          if (state.editGeneration === submittedGeneration) {
            next.workflowDraftDirty = false;
          }
          return next;
        });
      },
    }),
    {
      name: 'fabricator-workflow-draft-v2',
      version: 2,
      // Only persist specific fields
      partialize: (state) => ({
        currentProject: state.currentProject,
        measurementData: state.measurementData,
        designData: state.designData,
        optimizationResult: state.optimizationResult,
        bom: state.bom,
        quote: state.quote,
        productionDocuments: state.productionDocuments,
        qualityApproval: state.qualityApproval,
        workflowIdentity: state.workflowIdentity,
        workflowDraftDirty: state.workflowDraftDirty,
        stockReservation: state.stockReservation,
        positionRelease: state.positionRelease,
        deliveryAcknowledgement: state.deliveryAcknowledgement,
        completedSteps: Array.from(state.completedSteps),
        activeStep: state.activeStep,
      }),
      // On rehydrate, convert array back to Set and ensure new fields exist
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.completedSteps = new Set(state.completedSteps as unknown as string[]);
          if (state.bom === undefined) state.bom = null;
          if (state.quote === undefined) state.quote = null;
          if (state.stockReservation === undefined) state.stockReservation = null;
          if (state.positionRelease === undefined) state.positionRelease = null;
          if (state.deliveryAcknowledgement === undefined) state.deliveryAcknowledgement = null;
          if (state.productionDocuments === undefined) state.productionDocuments = null;
          if (state.qualityApproval === undefined) state.qualityApproval = null;
          if (state.workflowIdentity === undefined) state.workflowIdentity = null;
          if (state.workflowDraftDirty === undefined) state.workflowDraftDirty = false;
          state.completedSteps = revalidateCompletedSteps(state, state.completedSteps);
        }
      },
    }
  )
);

/**
 * FP-STUDIO-001 — When Profile/System Studio persists a pack adjustment
 * (customProfileAdded / systemPackTuned), invalidate open-pose engineering
 * outputs so stale BOM/opt/quote cannot appear current. Pack catalog cache is
 * already busted by useEngineeringSystemPacks; this bridges the workflow store gap.
 */
export function invalidateWorkflowEngineeringFromStudioEvent(): void {
  useWorkflowStore.setState((state) => ({
    bom: null,
    optimizationResult: null,
    quote: null,
    productionDocuments: null,
    stockReservation: null,
    positionRelease: null,
    deliveryAcknowledgement: null,
    qualityApproval: null,
    workflowDraftDirty: true,
    editGeneration: state.editGeneration + 1,
    completedSteps: downstreamFrom(state.completedSteps, 'design'),
  }));
}

let studioInvalidationBound = false;

export function bindStudioPackWorkflowInvalidation(): void {
  if (studioInvalidationBound || typeof window === 'undefined') return;
  studioInvalidationBound = true;
  const onStudioPackChange = () => {
    invalidateWorkflowEngineeringFromStudioEvent();
  };
  window.addEventListener('customProfileAdded', onStudioPackChange);
  window.addEventListener('systemPackTuned', onStudioPackChange);
}

if (typeof window !== 'undefined') {
  bindStudioPackWorkflowInvalidation();
}
