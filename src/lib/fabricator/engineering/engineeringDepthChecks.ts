/**
 * FP-029 W4-A — Continuous engineering depth checks (G7/G8 + acoustic + hardware-fit).
 *
 * Fail-closed: thermal/acoustic/load claims require approved inputs.
 * Assumed Ug/Psi/wind/sash weight never elevate authority to verified.
 */

import { ThermalEngine, type ThermalParams } from '@/lib/physics/ThermalEngine';
import {
  assessPhysicsAuthority,
  engineeringBayAssumptionInputs,
  type PhysicsAuthorityAssessment,
} from '@/lib/fabricator/engineering/physicsAuthorityStatus';
import { validateHardwareFit, type ValidationResult } from '@/lib/fabricator/hardwareValidator';
import type { EgyptianHardware } from '@/data/egyptian-hardware-database';

export type PlausibilitySeverity = 'error' | 'warning' | 'info';

export type PlausibilityFinding = {
  readonly code: string;
  readonly severity: PlausibilitySeverity;
  readonly message: string;
  readonly evidenceBacked: boolean;
};

export type ThermalSummary = {
  readonly uw: number | null;
  readonly params: ThermalParams | null;
  readonly geometryKind: 'derived' | 'estimate' | 'rejected';
  readonly geometryReason: string | null;
  readonly authority: PhysicsAuthorityAssessment;
  readonly ugSource: 'approved' | 'assumed';
  readonly psiSource: 'approved' | 'assumed';
};

export type AcousticSummary = {
  readonly rwDb: number | null;
  readonly status: 'evidence_backed' | 'unavailable';
  readonly reason: string;
};

export type EngineeringDepthReport = {
  readonly thermal: ThermalSummary;
  readonly acoustic: AcousticSummary;
  readonly plausibility: readonly PlausibilityFinding[];
  readonly hardwareFit: ValidationResult | null;
};

export type ApprovedThermalInputs = {
  readonly ug?: number | null;
  readonly psi?: number | null;
  readonly uf?: number | null;
};

export type ApprovedAcousticInput = {
  readonly rwDb: number;
  readonly sourceUri: string;
  readonly testedAt: string;
};

const DIM_MIN_MM = 300;
const DIM_MAX_MM = 6000;

/**
 * Continuous design-time plausibility (G7): dimension limits + geometry.
 * Does not invent building-code pass/fail without approved loads.
 */
export function runPlausibilityChecks(args: {
  readonly widthMm: number | null | undefined;
  readonly heightMm: number | null | undefined;
  readonly frameFaceWidthMm: number | null | undefined;
  readonly hasApprovedSystemPack: boolean;
}): PlausibilityFinding[] {
  const findings: PlausibilityFinding[] = [];
  const w = Number(args.widthMm);
  const h = Number(args.heightMm);
  const f = Number(args.frameFaceWidthMm);

  if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) {
    findings.push({
      code: 'DIM_REQUIRED',
      severity: 'error',
      message: 'Overall width and height must be finite and positive.',
      evidenceBacked: true,
    });
    return findings;
  }

  if (w < DIM_MIN_MM || h < DIM_MIN_MM) {
    findings.push({
      code: 'DIM_BELOW_MIN',
      severity: 'error',
      message: `Opening below workshop minimum ${DIM_MIN_MM} mm (${w}×${h}).`,
      evidenceBacked: true,
    });
  }
  if (w > DIM_MAX_MM || h > DIM_MAX_MM) {
    findings.push({
      code: 'DIM_ABOVE_MAX',
      severity: 'error',
      message: `Opening above workshop maximum ${DIM_MAX_MM} mm (${w}×${h}).`,
      evidenceBacked: true,
    });
  }

  if (!Number.isFinite(f) || f <= 0) {
    findings.push({
      code: 'FRAME_FACE_REQUIRED',
      severity: 'warning',
      message: 'Frame face width missing — thermal geometry cannot be derived.',
      evidenceBacked: true,
    });
  } else {
    const geo = ThermalEngine.estimateFromDimensions(w, h, f);
    if (!geo.ok) {
      findings.push({
        code: 'GEO_REJECTED',
        severity: 'error',
        message: geo.reason,
        evidenceBacked: true,
      });
    }
  }

  if (!args.hasApprovedSystemPack) {
    findings.push({
      code: 'SYSTEM_PACK_MISSING',
      severity: 'warning',
      message: 'No nominated system pack selected — catalogue/compatibility checks incomplete.',
      evidenceBacked: true,
    });
  }

  return findings;
}

/**
 * G8 thermal summary — ISO 10077-1 arithmetic only when geometry is valid.
 * Assumed Ug/Psi keep authority at estimate_only.
 */
export function buildThermalSummary(args: {
  readonly widthMm: number;
  readonly heightMm: number;
  readonly frameFaceWidthMm: number;
  readonly activeSystemPackId: string | null | undefined;
  readonly hasProfilePhysics: boolean;
  readonly profileUf: number | null | undefined;
  readonly approved?: ApprovedThermalInputs;
}): ThermalSummary {
  const authority = assessPhysicsAuthority(
    engineeringBayAssumptionInputs({
      activeSystemPackId: args.activeSystemPackId,
      hasProfilePhysics: args.hasProfilePhysics,
    }),
  );

  const derived = ThermalEngine.estimateFromDimensions(
    args.widthMm,
    args.heightMm,
    args.frameFaceWidthMm,
  );
  if (!derived.ok) {
    return {
      uw: null,
      params: null,
      geometryKind: 'rejected',
      geometryReason: derived.reason,
      authority,
      ugSource: 'assumed',
      psiSource: 'assumed',
    };
  }

  const ugApproved =
    typeof args.approved?.ug === 'number' &&
    Number.isFinite(args.approved.ug) &&
    args.approved.ug >= 0;
  const psiApproved =
    typeof args.approved?.psi === 'number' &&
    Number.isFinite(args.approved.psi) &&
    args.approved.psi >= 0;

  const uf =
    (typeof args.approved?.uf === 'number' && args.approved.uf > 0
      ? args.approved.uf
      : null) ??
    (typeof args.profileUf === 'number' && args.profileUf > 0 ? args.profileUf : 2.4);

  const params: ThermalParams = {
    Ag: derived.value.Ag,
    Af: derived.value.Af,
    Ug: ugApproved ? args.approved!.ug! : 1.1,
    Uf: uf,
    Lg: derived.value.Lg,
    Psi: psiApproved ? args.approved!.psi! : 0.04,
  };

  return {
    uw: ThermalEngine.calculateUw(params),
    params,
    geometryKind: derived.kind,
    geometryReason: null,
    authority,
    ugSource: ugApproved ? 'approved' : 'assumed',
    psiSource: psiApproved ? 'approved' : 'assumed',
  };
}

/**
 * Acoustic Rw — unavailable unless a dated supplier/test fixture is provided.
 * EN14351 glazing-type heuristics must not be treated as evidence.
 */
export function buildAcousticSummary(
  approved: ApprovedAcousticInput | null | undefined,
): AcousticSummary {
  if (
    !approved ||
    !Number.isFinite(approved.rwDb) ||
    approved.rwDb <= 0 ||
    !approved.sourceUri ||
    !approved.testedAt
  ) {
    return {
      rwDb: null,
      status: 'unavailable',
      reason:
        'Acoustic Rw unavailable — no dated supplier/test fixture. Heuristic EN14351 estimates are not evidence.',
    };
  }
  return {
    rwDb: approved.rwDb,
    status: 'evidence_backed',
    reason: `Rw from ${approved.sourceUri} (${approved.testedAt})`,
  };
}

/**
 * Hardware-fit with optional approved sash mass. Without approved mass,
 * roller load capacity is not asserted (no assumed density loads).
 */
export function runHardwareFitCheck(args: {
  readonly hardware: EgyptianHardware;
  readonly profile: { width?: number; height?: number; thickness?: number };
  readonly chamber: { width: number; depth: number };
  readonly approvedSashMassKg?: number | null;
}): ValidationResult {
  return validateHardwareFit(args.hardware, args.profile, args.chamber, {
    approvedSashMassKg: args.approvedSashMassKg ?? null,
    allowAssumedLoads: false,
  });
}

export function buildEngineeringDepthReport(args: {
  readonly widthMm: number | null | undefined;
  readonly heightMm: number | null | undefined;
  readonly frameFaceWidthMm: number | null | undefined;
  readonly activeSystemPackId: string | null | undefined;
  readonly hasProfilePhysics: boolean;
  readonly profileUf?: number | null;
  readonly approvedThermal?: ApprovedThermalInputs;
  readonly approvedAcoustic?: ApprovedAcousticInput | null;
  readonly hardware?: {
    item: EgyptianHardware;
    profile: { width?: number; height?: number; thickness?: number };
    chamber: { width: number; depth: number };
    approvedSashMassKg?: number | null;
  } | null;
}): EngineeringDepthReport {
  const plausibility = runPlausibilityChecks({
    widthMm: args.widthMm,
    heightMm: args.heightMm,
    frameFaceWidthMm: args.frameFaceWidthMm,
    hasApprovedSystemPack: Boolean(args.activeSystemPackId),
  });

  const w = Number(args.widthMm);
  const h = Number(args.heightMm);
  const f = Number(args.frameFaceWidthMm);
  const thermal =
    Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0 && Number.isFinite(f) && f > 0
      ? buildThermalSummary({
          widthMm: w,
          heightMm: h,
          frameFaceWidthMm: f,
          activeSystemPackId: args.activeSystemPackId,
          hasProfilePhysics: args.hasProfilePhysics,
          profileUf: args.profileUf,
          approved: args.approvedThermal,
        })
      : {
          uw: null,
          params: null,
          geometryKind: 'rejected' as const,
          geometryReason: 'Dimensions unavailable for thermal summary.',
          authority: assessPhysicsAuthority(
            engineeringBayAssumptionInputs({
              activeSystemPackId: args.activeSystemPackId,
              hasProfilePhysics: args.hasProfilePhysics,
            }),
          ),
          ugSource: 'assumed' as const,
          psiSource: 'assumed' as const,
        };

  const acoustic = buildAcousticSummary(args.approvedAcoustic);
  const hardwareFit = args.hardware
    ? runHardwareFitCheck({
        hardware: args.hardware.item,
        profile: args.hardware.profile,
        chamber: args.hardware.chamber,
        approvedSashMassKg: args.hardware.approvedSashMassKg,
      })
    : null;

  return { thermal, acoustic, plausibility, hardwareFit };
}
