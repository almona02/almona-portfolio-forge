import { describe, expect, it } from 'vitest';
import { BIMExporter } from './BIMExporter';
import type { WindowUnit } from '@/types/fabricator';

function unit(overrides: Partial<WindowUnit> = {}): WindowUnit {
  return {
    id: 'pose-1',
    projectCode: 'P-100',
    overallWidth: 1200,
    overallHeight: 1400,
    frameDepth: 70,
    ...overrides,
  } as WindowUnit;
}

describe('BIMExporter (W4-C)', () => {
  it('rejects non-positive dimensions', () => {
    expect(() => BIMExporter.generateIFC4(unit({ overallWidth: 0 }))).toThrow(/overallWidth/);
  });

  it('emits unique GUIDs (not the historical fixed GUID)', () => {
    let n = 0;
    const ifc = BIMExporter.generateIFC4(unit(), {
      randomBytes: () => {
        const buf = new Uint8Array(16);
        for (let i = 0; i < 16; i += 1) buf[i] = (n + i) % 256;
        n += 17;
        return buf;
      },
    });
    expect(ifc).not.toContain('3$r$08j$4321ABcdEFgh$');
    const validation = BIMExporter.validateIFCStructure(ifc);
    expect(validation).toEqual({ ok: true });
  });

  it('includes extruded rectangle geometry for viewer/schema checks', () => {
    const ifc = BIMExporter.generateIFC4(unit());
    expect(ifc).toContain('IFCEXTRUDEDAREASOLID');
    expect(ifc).toContain('IFCRECTANGLEPROFILEDEF');
    expect(ifc).toContain('1.200000'); // 1200 mm → m
    expect(ifc).toContain('1.400000');
    const validation = BIMExporter.validateIFCStructure(ifc);
    expect(validation.ok).toBe(true);
  });

  it('two exports do not share GUIDs', () => {
    const a = BIMExporter.generateIFC4(unit());
    const b = BIMExporter.generateIFC4(unit());
    const guids = (s: string) =>
      [...s.matchAll(/IFCWINDOW\('([^']+)'/g)].map((m) => m[1]!);
    expect(guids(a)[0]).not.toEqual(guids(b)[0]);
  });
});
