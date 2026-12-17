import { EgyptianHardware, EGYPTIAN_HARDWARE_DB } from '@/data/egyptian-hardware-database';

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
  suggestions: string[];
}

interface ProfileDims {
  width?: number;
  height?: number;
  thickness?: number;
}

export type HardwareFitOptions = {
  /**
   * Dated / measured sash mass. Required for roller load capacity checks
   * when allowAssumedLoads is false (W4-A).
   */
  approvedSashMassKg?: number | null;
  /** Default false — do not invent sash weight from density heuristics. */
  allowAssumedLoads?: boolean;
};

export const validateHardwareFit = (
  hardware: EgyptianHardware,
  profile: ProfileDims,
  chamber: { width: number; depth: number },
  options: HardwareFitOptions = {},
): ValidationResult => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const suggestions: string[] = [];
  const allowAssumedLoads = options.allowAssumedLoads === true;

  // Chamber width/depth fit
  if (hardware.dimensions.width > chamber.width) {
    errors.push(`Hardware width ${hardware.dimensions.width}mm > chamber ${chamber.width}mm.`);
  }
  if (hardware.dimensions.depth > chamber.depth) {
    warnings.push(
      `Hardware depth ${hardware.dimensions.depth}mm close to chamber depth ${chamber.depth}mm.`,
    );
  }

  // Axis rule for KALE
  if (hardware.supplier === 'KALE' && hardware.dimensions.axis === 13) {
    suggestions.push('Ensure eurogroove supports 13mm axis (KALE standard).');
  }

  // Clearance rule for hinges/handles
  if (hardware.dimensions.clearance && hardware.category === 'hinge') {
    suggestions.push(`Requires clearance ${hardware.dimensions.clearance}mm to avoid binding.`);
  }

  // Thickness compatibility
  if (profile.thickness && hardware.compatibleProfileThickness) {
    const ok = hardware.compatibleProfileThickness.some(
      (t) => Math.abs(t - profile.thickness!) <= 0.1,
    );
    if (!ok) {
      warnings.push(
        `Profile thickness ${profile.thickness}mm not in ${hardware.compatibleProfileThickness.join(
          '/',
        )}mm`,
      );
    }
  }

  // Load capacity for rollers — W4-A: no assumed density loads
  if (hardware.category === 'roller' && hardware.maxLoadKg) {
    const approved =
      typeof options.approvedSashMassKg === 'number' &&
      Number.isFinite(options.approvedSashMassKg) &&
      options.approvedSashMassKg > 0
        ? options.approvedSashMassKg
        : null;

    if (approved != null) {
      if (approved > hardware.maxLoadKg) {
        errors.push(
          `Approved sash mass ${approved.toFixed(1)}kg > roller capacity ${hardware.maxLoadKg}kg`,
        );
        suggestions.push('Select a higher-capacity roller kit with supplier evidence.');
      }
    } else if (allowAssumedLoads && profile.width && profile.height) {
      const estWeight = calculateSashWeightAssumed(profile);
      if (estWeight > hardware.maxLoadKg) {
        warnings.push(
          `Estimated sash weight ${estWeight.toFixed(1)}kg > roller capacity ${hardware.maxLoadKg}kg (assumed density — not evidence)`,
        );
        suggestions.push('Provide approved sash mass; do not rely on density heuristics.');
      }
    } else {
      warnings.push(
        'Roller load capacity not checked — approved sash mass required (no assumed loads).',
      );
    }
  }

  // Security level guidance
  if (hardware.securityLevel && hardware.securityLevel < 2) {
    warnings.push('Security level <2; avoid for ground/commercial openings.');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    suggestions,
  };
};

export const findCompatibleHardware = (
  profile: ProfileDims,
  chamber: { width: number; depth: number },
  category?: EgyptianHardware['category'],
): EgyptianHardware[] => {
  const supplierPriority: Record<string, number> = {
    Local: 1,
    KALE: 2,
    'Kin Long': 3,
    Domus: 4,
    Apex: 5,
  };

  return EGYPTIAN_HARDWARE_DB.filter((hw) => {
    if (category && hw.category !== category) return false;
    const fitsWidth = hw.dimensions.width <= chamber.width;
    const fitsDepth = hw.dimensions.depth <= chamber.depth;
    const thicknessOk =
      !hw.compatibleProfileThickness ||
      (profile.thickness !== undefined &&
        hardwareThicknessOk(hw, profile.thickness));
    return fitsWidth && fitsDepth && thicknessOk;
  }).sort(
    (a, b) => (supplierPriority[a.supplier] || 99) - (supplierPriority[b.supplier] || 99),
  );
};

function hardwareThicknessOk(hw: EgyptianHardware, thickness: number): boolean {
  return (
    !hw.compatibleProfileThickness ||
    hw.compatibleProfileThickness.some((t) => Math.abs(t - thickness) <= 0.1)
  );
}

/** Legacy heuristic — only used when allowAssumedLoads is explicitly true. */
const calculateSashWeightAssumed = (profile: ProfileDims): number => {
  const density = 2.7; // aluminum g/cm^3; simplified — NOT evidence
  const width = profile.width || 0;
  const height = profile.height || 0;
  const perimeterM = (2 * (width + height)) / 1000;
  const thicknessMm = profile.thickness || 1.4;
  const weightPerM = thicknessMm * density * 0.001; // kg/m approx
  return perimeterM * weightPerM;
};
