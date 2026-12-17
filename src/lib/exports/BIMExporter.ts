/**
 * BIMExporter.ts — FP-029 W4-C (F11)
 * IFC4 text export with unique IFC GUIDs and measurable extruded geometry.
 * Not a Revit round-trip; schema/viewer tests gate structural validity.
 */

import type { WindowUnit } from '@/types/fabricator';

const IFC_GUID_CHARS =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

function bytesToIfcGuid(bytes: Uint8Array): string {
  // IFC compressed GUID: 22 chars from 16 random bytes (base64-like IFC alphabet).
  let num = 0n;
  for (let i = 0; i < 16; i += 1) {
    num = (num << 8n) | BigInt(bytes[i]!);
  }
  let out = '';
  for (let i = 0; i < 22; i += 1) {
    const idx = Number(num % 64n);
    out = IFC_GUID_CHARS[idx]! + out;
    num /= 64n;
  }
  return out;
}

export type BIMExportOptions = {
  /** Injectable entropy for tests; production uses crypto.getRandomValues. */
  randomBytes?: () => Uint8Array;
};

export class BIMExporter {
  static generateGUID(randomBytes?: () => Uint8Array): string {
    const fill =
      randomBytes ??
      (() => {
        const buf = new Uint8Array(16);
        if (typeof globalThis.crypto?.getRandomValues === 'function') {
          globalThis.crypto.getRandomValues(buf);
        } else {
          for (let i = 0; i < 16; i += 1) buf[i] = Math.floor(Math.random() * 256);
        }
        return buf;
      });
    return bytesToIfcGuid(fill());
  }

  /**
   * Generates IFC4 STEP content for a window unit.
   * Requires finite positive overall dimensions — fail closed otherwise.
   */
  static generateIFC4(unit: WindowUnit, options: BIMExportOptions = {}): string {
    const widthMm = Number(unit.overallWidth);
    const heightMm = Number(unit.overallHeight);
    if (!Number.isFinite(widthMm) || widthMm <= 0 || !Number.isFinite(heightMm) || heightMm <= 0) {
      throw new Error(
        'BIMExporter.generateIFC4: overallWidth/overallHeight must be finite and positive',
      );
    }

    const maybeDepth = (unit as { frameDepth?: number }).frameDepth;
    const depthMm =
      typeof maybeDepth === 'number' && Number.isFinite(maybeDepth) && maybeDepth > 0
        ? maybeDepth
        : 70;

    const widthM = widthMm / 1000;
    const heightM = heightMm / 1000;
    const depthM = depthMm / 1000;

    const timestamp = new Date().toISOString();
    const windowGuid = this.generateGUID(options.randomBytes);
    const bodyGuid = this.generateGUID(options.randomBytes);
    const projectCode = String(unit.projectCode || unit.id || 'AlmonaWindow').replace(/'/g, "''");
    const unitId = String(unit.id || 'unit').replace(/'/g, "''");
    const nowSec = Math.floor(Date.now() / 1000);

    // Entity graph: placement → rectangle profile → extrusion → shape → product definition → window
    const ifcData = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('${projectCode}_${unitId}.ifc','${timestamp}',('AlmonaFabricatorUser'),('AlmonaFabricator'),'Almona Portfolio Forge','Almona BIM Engine','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPERSON($,'Almona','User',$,$,$,$,$);
#2=IFCORGANIZATION($,'Almona Fabricator',$,$,$);
#3=IFCPERSONANDORGANIZATION(#1,#2,$);
#4=IFCAPPLICATION(#2,'1.0','AlmonaFabricator','AlmonaFabricator');
#5=IFCOWNERHISTORY(#3,#4,$,.ADDED.,$,$,$,${nowSec});
#6=IFCCARTESIANPOINT((0.,0.,0.));
#7=IFCDIRECTION((0.,0.,1.));
#8=IFCDIRECTION((1.,0.,0.));
#9=IFCAXIS2PLACEMENT3D(#6,#7,#8);
#10=IFCLOCALPLACEMENT($,#9);
#11=IFCCARTESIANPOINT((0.,0.));
#12=IFCAXIS2PLACEMENT2D(#11,$);
#13=IFCRECTANGLEPROFILEDEF(.AREA.,'WindowOpening',#12,${widthM.toFixed(6)},${depthM.toFixed(6)});
#14=IFCDIRECTION((0.,0.,1.));
#15=IFCEXTRUDEDAREASOLID(#13,#9,#14,${heightM.toFixed(6)});
#16=IFCSHAPEREPRESENTATION(#17,'Body','SweptSolid',(#15));
#17=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.0E-05,#9,$);
#18=IFCPRODUCTDEFINITIONSHAPE($,$,(#16));
#19=IFCWINDOW('${windowGuid}',#5,'${projectCode}',$,'Window',#10,#18,'${unitId}',.WINDOW.,.NOTDEFINED.,$);
#20=IFCBUILDINGELEMENTPROXY('${bodyGuid}',#5,'WindowBody',$,$,#10,#18,$);
ENDSEC;
END-ISO-10303-21;`;

    return ifcData;
  }

  /** Structural checks used by schema/viewer tests (no external IFC kit required). */
  static validateIFCStructure(ifc: string): { ok: true } | { ok: false; errors: string[] } {
    const errors: string[] = [];
    if (!ifc.startsWith('ISO-10303-21;')) errors.push('Missing ISO-10303-21 header');
    if (!ifc.includes("FILE_SCHEMA(('IFC4'))")) errors.push('Missing IFC4 schema');
    if (!ifc.includes('IFCEXTRUDEDAREASOLID')) errors.push('Missing extruded solid geometry');
    if (!ifc.includes('IFCRECTANGLEPROFILEDEF')) errors.push('Missing rectangle profile');
    if (!ifc.includes('IFCWINDOW')) errors.push('Missing IFCWINDOW');
    if (!ifc.includes('END-ISO-10303-21;')) errors.push('Missing STEP trailer');

    const guids = [...ifc.matchAll(/IFCWINDOW\('([^']+)'/g)].map((m) => m[1]!);
    const proxyGuids = [...ifc.matchAll(/IFCBUILDINGELEMENTPROXY\('([^']+)'/g)].map((m) => m[1]!);
    const all = [...guids, ...proxyGuids];
    if (all.length < 2) errors.push('Expected unique GUIDs on window and proxy');
    if (new Set(all).size !== all.length) errors.push('Duplicate GUIDs detected');
    if (all.some((g) => g === '3$r$08j$4321ABcdEFgh$')) {
      errors.push('Fixed historical GUID must not appear');
    }
    if (all.some((g) => g.length !== 22)) errors.push('IFC GUID must be 22 characters');

    return errors.length === 0 ? { ok: true } : { ok: false, errors };
  }
}
