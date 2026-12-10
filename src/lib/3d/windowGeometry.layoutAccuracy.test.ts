/**
 * Layout accuracy for the operator-critical Egyptian patterns:
 * sliding 1–4, casement / tilt-turn, openable 2, balcony sliding + french doors.
 */
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { getPatternById } from '@/lib/fabricator/presetUtils';
import type { WindowUnit } from '@/types/fabricator';
import { generateModelGeometries, generateProfileCrossSection } from './windowGeometry';

function unitFromPattern(
  patternId: string,
  size: { w: number; h: number },
  overrides?: Partial<WindowUnit>,
): { unit: WindowUnit; pattern: NonNullable<ReturnType<typeof getPatternById>> } {
  const pattern = getPatternById(patternId);
  if (!pattern) throw new Error(`Missing pattern ${patternId}`);
  const unit = {
    id: patternId,
    type: pattern.type === 'door'
      ? (pattern.openingMechanism?.type === 'sliding' ? 'sliding_door' : 'french_door')
      : pattern.type === 'tilt_turn'
        ? 'tilt-turn'
        : pattern.type,
    overallWidth: size.w,
    overallHeight: size.h,
    systemPackId: 'caluminium-ps',
    presetId: patternId,
    grid: {
      rows: pattern.gridSpec.rows,
      cols: pattern.gridSpec.cols,
      colWidths: pattern.gridSpec.colWidths ?? Array(pattern.gridSpec.cols).fill(1),
      rowHeights: pattern.gridSpec.rowHeights ?? Array(pattern.gridSpec.rows).fill(1),
      cells: pattern.gridSpec.cells.map((c) => ({
        id: `${c.row}-${c.col}`,
        row: c.row,
        col: c.col,
        type: c.type,
        openingDirection: c.openingDirection,
      })),
    },
    components: [],
    glazing: { type: 'double', thickness: 24 },
    hardware: [],
    ...overrides,
  } as WindowUnit;
  return { unit, pattern };
}

function sashZs(geometry: ReturnType<typeof generateModelGeometries>): number[] {
  return geometry.sashes
    .filter((s) => s.sashKind !== 'screen')
    .map((sash) => {
      const top = sash.parts.find((p) => p.partRef?.includes('|top|'));
      if (!top) return 0;
      return new Vector3().setFromMatrixPosition(top.matrix).z;
    });
}

describe('3D layout accuracy — sliding family', () => {
  it('sliding-1s: one operable leaf + fixed panel + tracks', () => {
    const { unit, pattern } = unitFromPattern('sliding-1s', { w: 1400, h: 1500 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    expect(geometry.sashes.filter((s) => s.sashKind !== 'screen')).toHaveLength(1);
    expect(geometry.fixedGlass.length).toBeGreaterThan(0);
    const tracks = geometry.fixedSpacers.map((g) => g.userData.partRef).filter((r) => String(r).startsWith('track|'));
    expect(tracks.length).toBeGreaterThanOrEqual(2);
  });

  it('sliding-2s: two leaves on opposing Z rails + centre interlock', () => {
    const { unit, pattern } = unitFromPattern('sliding-2s', { w: 1500, h: 1800 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const glazed = geometry.sashes.filter((s) => s.sashKind !== 'screen');
    expect(glazed).toHaveLength(2);
    const zs = sashZs(geometry);
    expect(Math.abs(zs[0] - zs[1])).toBeGreaterThan(0.01);
    const interlocks = (geometry.muntins as import('three').BufferGeometry[])
      .map((g) => g.userData.partRef)
      .filter((r) => String(r).startsWith('interlock|'));
    expect(interlocks.length).toBeGreaterThanOrEqual(1);
  });

  it('sliding-3s-center-fixed: two sliding leaves + fixed centre, unequal proportions', () => {
    const { unit, pattern } = unitFromPattern('sliding-3s-center-fixed', { w: 2400, h: 1800 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const glazed = geometry.sashes.filter((s) => s.sashKind !== 'screen');
    expect(glazed).toHaveLength(2);
    expect(geometry.fixedGlass.length).toBeGreaterThan(0);
    // Centre fixed is wider → left sash centre further left than equal thirds.
    const left = glazed.find((s) => s.cellId === '0-0')!;
    expect(left.openingPath.position.x).toBeLessThan(-0.35);
    const zs = sashZs(geometry);
    expect(Math.abs(zs[0] - zs[1])).toBeGreaterThan(0.01);
  });

  it('sliding-4s: four leaves, meeting-pair Z rails, interlocks not structural mullions', () => {
    const { unit, pattern } = unitFromPattern('sliding-4s', { w: 3000, h: 1800 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const glazed = geometry.sashes.filter((s) => s.sashKind !== 'screen');
    expect(glazed).toHaveLength(4);
    const zs = sashZs(geometry);
    // Meeting-pair topology 0,1,1,0 → outer leaves share a rail, inners share the other.
    expect(Math.abs(zs[0] - zs[3])).toBeLessThan(0.005);
    expect(Math.abs(zs[1] - zs[2])).toBeLessThan(0.005);
    expect(Math.abs(zs[0] - zs[1])).toBeGreaterThan(0.01);
    const mullions = (geometry.muntins as import('three').BufferGeometry[])
      .map((g) => g.userData.partRef)
      .filter((r) => String(r).startsWith('mullion|'));
    const interlocks = (geometry.muntins as import('three').BufferGeometry[])
      .map((g) => g.userData.partRef)
      .filter((r) => String(r).startsWith('interlock|'));
    expect(mullions).toHaveLength(0);
    expect(interlocks.length).toBeGreaterThanOrEqual(3);
  });
});

describe('3D layout accuracy — casement / tilt-turn / openable 2', () => {
  it('tilt-turn: single operable sash with glass thickness from glazing', () => {
    const { unit, pattern } = unitFromPattern('tilt-turn', { w: 900, h: 1400 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const glazed = geometry.sashes.filter((s) => s.sashKind !== 'screen');
    expect(glazed).toHaveLength(1);
    glazed[0].glass[0].computeBoundingBox();
    const size = glazed[0].glass[0].boundingBox!.getSize(new Vector3());
    expect(size.z).toBeCloseTo(0.024, 3);
  });

  it('casement-2sash: two openable leaves with centre mullion', () => {
    const { unit, pattern } = unitFromPattern('casement-2sash', { w: 1600, h: 1600 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    expect(geometry.sashes.filter((s) => s.sashKind !== 'screen')).toHaveLength(2);
    // Casement leaves stay coplanar (no opposing Z rails).
    const zs = sashZs(geometry);
    expect(Math.abs(zs[0] - zs[1])).toBeLessThan(0.01);
  });
});

describe('3D layout accuracy — balcony doors', () => {
  it('sliding-door-2p: two sliding door leaves + threshold', () => {
    const { unit, pattern } = unitFromPattern('sliding-door-2p', { w: 2200, h: 2200 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    expect(geometry.sashes.filter((s) => s.sashKind !== 'screen')).toHaveLength(2);
    const thresholds = geometry.fixedSpacers
      .map((g) => g.userData.partRef)
      .filter((r) => String(r).startsWith('threshold|'));
    expect(thresholds.length).toBeGreaterThanOrEqual(1);
    const zs = sashZs(geometry);
    expect(Math.abs(zs[0] - zs[1])).toBeGreaterThan(0.01);
  });

  it('french-door: two side-by-side hinged leaves + threshold', () => {
    const { unit, pattern } = unitFromPattern('french-door', { w: 1800, h: 2200 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const glazed = geometry.sashes.filter((s) => s.sashKind !== 'screen');
    expect(glazed).toHaveLength(2);
    expect(glazed[0].openingPath.position.x).toBeLessThan(0);
    expect(glazed[1].openingPath.position.x).toBeGreaterThan(0);
    const thresholds = geometry.fixedSpacers
      .map((g) => g.userData.partRef)
      .filter((r) => String(r).startsWith('threshold|'));
    expect(thresholds.length).toBeGreaterThanOrEqual(1);
  });
});

describe('3D scale accuracy — meters vs overall mm', () => {
  it('sliding-2s frame bar lengths match overall meters', () => {
    const { unit, pattern } = unitFromPattern('sliding-2s', { w: 1500, h: 1800 });
    const geometry = generateModelGeometries(unit, pattern, { forceRegenerate: true });
    const top = geometry.frame.parts.find((p) => p.metadata?.type === 'top_bar');
    const left = geometry.frame.parts.find((p) => p.metadata?.type === 'left_bar');
    expect(top?.length).toBeCloseTo(1.5, 6);
    expect(geometry.frame.profile.width).toBeGreaterThan(0.02);
    expect(geometry.frame.profile.width).toBeLessThan(0.15);
    // Side bars sit between top/bottom faces.
    expect(left?.length).toBeCloseTo(1.8 - geometry.frame.profile.width * 2, 5);
  });

  it('default 50 mm frame profile section is ~0.05 m after generateProfileCrossSection', () => {
    const section = generateProfileCrossSection({
      id: 'frame',
      name: 'Frame',
      width: 50,
      height: 50,
      material: 'aluminum',
      color: '#ccc',
      costPerMeter: 0,
      cuttingAllowance: 0,
      stockQuantity: 0,
      minStockLevel: 0,
      supplier: '',
    });
    expect(section.width).toBeCloseTo(0.05, 6);
    expect(section.depth).toBeCloseTo(0.05, 6);
  });
});
