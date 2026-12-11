import { describe, expect, it } from 'vitest';
import type { EgyptianTemplate, Geometry2D } from '../types/drafting';
import { extractDraftingSaveSnapshot } from './extractDraftingSaveSnapshot';

const template: EgyptianTemplate = {
  id: 'tpl-2cell',
  name: '2 cell',
  rows: 1,
  cols: 2,
  colWidthRatios: [1, 1],
  rowHeightRatios: [1],
  cellTypes: [['sliding', 'sliding']],
  constraints: { minWidth: 400, maxWidth: 3000, minHeight: 400, maxHeight: 3000 },
};

const emptyGeometry = (): Geometry2D => ({
  rectangles: [],
  points: [],
  lines: [],
  circles: [],
  arcs: [],
  polygons: [],
  splines: [],
});

describe('extractDraftingSaveSnapshot', () => {
  it('converts authoritative geometry and clears empty template id', () => {
    const geometry: Geometry2D = {
      ...emptyGeometry(),
      rectangles: [
        {
          id: 'r0',
          x: 0,
          y: 0,
          width: 600,
          height: 1400,
          sourceCellId: '0-0',
          sourceCellType: 'sliding',
          sourceRow: 0,
          sourceCol: 0,
        },
        {
          id: 'r1',
          x: 600,
          y: 0,
          width: 600,
          height: 1400,
          sourceCellId: '0-1',
          sourceCellType: 'sliding',
          sourceRow: 0,
          sourceCol: 1,
        },
      ],
    };

    const snapshot = extractDraftingSaveSnapshot({
      positionId: 'pose-1',
      geometry,
      template,
      activeTemplateId: '',
      systemPackId: 'rock60',
      materialWindowGrids: {},
      materialAwareWindows: [],
    });

    expect(snapshot).not.toBeNull();
    expect(snapshot!.grid.cells).toHaveLength(2);
    expect(snapshot!.presetId).toBeNull();
    expect(snapshot!.systemPackId).toBe('rock60');
    expect(snapshot!.overallWidth).toBeCloseTo(1200, 5);
    expect(snapshot!.overallHeight).toBeCloseTo(1400, 5);
  });

  it('returns null without geometry', () => {
    expect(extractDraftingSaveSnapshot({
      positionId: 'pose-1',
      geometry: emptyGeometry(),
      template,
      activeTemplateId: 'tpl-2cell',
      systemPackId: 'rock60',
      materialWindowGrids: {},
      materialAwareWindows: [],
    })).toBeNull();
  });

  it('prefers material-frame system pack over drafting preference', () => {
    const geometry: Geometry2D = {
      ...emptyGeometry(),
      rectangles: [
        {
          id: 'r0',
          x: 0,
          y: 0,
          width: 600,
          height: 1400,
          sourceCellId: '0-0',
          sourceCellType: 'sliding',
          sourceRow: 0,
          sourceCol: 0,
        },
        {
          id: 'r1',
          x: 600,
          y: 0,
          width: 600,
          height: 1400,
          sourceCellId: '0-1',
          sourceCellType: 'sliding',
          sourceRow: 0,
          sourceCol: 1,
        },
      ],
    };

    const snapshot = extractDraftingSaveSnapshot({
      positionId: 'pose-1',
      geometry,
      template,
      activeTemplateId: 'tpl-2cell',
      systemPackId: 'rock60',
      materialWindowGrids: {},
      materialAwareWindows: [
        {
          id: 'frame-1',
          x: 0,
          y: 0,
          width: 1200,
          height: 1400,
          material: 'aluminum',
          systemPackId: 'caluminium-ps',
          profileDepth: 50,
          glazingPocket: { depth: 20, width: 20, clearance: 2 },
          constraints: { minWidth: 400, maxWidth: 3000, minHeight: 400, maxHeight: 3000 },
        },
      ],
      fallbackProject: { overallWidth: 1200, overallHeight: 1400, systemPackId: 'rock60' },
    });

    expect(snapshot?.systemPackId).toBe('caluminium-ps');
  });
});
