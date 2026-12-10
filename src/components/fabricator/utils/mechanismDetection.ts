/**
 * Opening Mechanism Detection
 * 
 * Determines the opening mechanism type for a window cell with clear priority order.
 * Constitutional: Pure deterministic logic, no advisory inference.
 */

import { SYSTEM_PACKS } from '@/data/systemPacks';
import type { EgyptianPattern } from '@/lib/fabricator/presetUtils';
import type { GridCell, WindowUnit } from '@/types/fabricator';

export type OpeningMechanism = 'casement' | 'sliding' | 'fixed' | 'tilt-turn';

/**
 * Detect opening mechanism with clear priority order:
 * 1. Pattern (most reliable for preset patterns)
 * 2. WindowUnit / cell type (explicit operator intent)
 * 3. System Pack (from profile definitions) — never overrides tilt-turn/door cell intent
 * 4. Fallback
 */
export function detectOpeningMechanism(
  windowUnit: WindowUnit,
  cell?: GridCell | null,
  pattern?: EgyptianPattern | null,
  systemPackId?: string | null
): OpeningMechanism {
  // Priority 1: Pattern (most reliable for preset patterns)
  if (pattern?.openingMechanism?.type) {
    const patternType = pattern.openingMechanism.type;
    if (patternType === 'sliding' || patternType === 'casement' || patternType === 'fixed' || patternType === 'tilt-turn') {
      return patternType;
    }
  }
  // EgyptianPattern.type uses underscore form (`tilt_turn`); openingMechanism uses hyphen.
  if (pattern?.type === 'tilt_turn') {
    return 'tilt-turn';
  }

  // Priority 2: Explicit unit / cell intent before pack fallback
  const windowType = (windowUnit.type || '').toLowerCase();
  if (windowType.includes('tilt') || windowType.includes('turn')) return 'tilt-turn';
  if (windowType.includes('sliding')) return 'sliding';
  if (windowType.includes('casement')) return 'casement';
  if (windowType.includes('fixed')) return 'fixed';

  if (cell) {
    if (cell.type === 'sliding') return 'sliding';
    if (cell.type === 'fixed' || cell.type === 'panel') return 'fixed';
    if (cell.type === 'sash') {
      // Bare sash stays casement unless pattern/unit already said tilt-turn above.
      return 'casement';
    }
  }
  
  // Priority 3: System Pack (from profile definitions)
  if (systemPackId || windowUnit.systemPackId) {
    const packId = systemPackId || windowUnit.systemPackId;
    const systemPack = SYSTEM_PACKS.find(p => p.meta.id === packId);
    
    if (systemPack?.windowSystemSpec?.aluminum_profiles) {
      const frameProfile = (systemPack.windowSystemSpec.aluminum_profiles as any[]).find(
        (p: any) => p.role === 'frame'
      );
      if (frameProfile?.system_type) {
        const systemType = frameProfile.system_type.toLowerCase();
        if (systemType === 'sliding' || systemType === 'casement' || systemType.includes('tilt')) {
          return systemType.includes('tilt') ? 'tilt-turn' : systemType;
        }
      }
    }
  }
  
  // Default: casement (safest assumption for most windows)
  return 'casement';
}

