import { describe, expect, it } from 'vitest';
import { draftingRectToMeters } from './DraftingCanvas3D';

describe('DraftingCanvas3D meter world', () => {
  it('maps 1800×1200 mm rect into 1.8×1.2 m world units', () => {
    const meters = draftingRectToMeters({ x: 0, y: 0, width: 1800, height: 1200 });
    expect(meters.widthM).toBeCloseTo(1.8, 6);
    expect(meters.heightM).toBeCloseTo(1.2, 6);
    expect(meters.xM).toBeCloseTo(0.9, 6);
    expect(meters.yM).toBeCloseTo(-0.6, 6);
  });
});
