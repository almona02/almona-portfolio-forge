/**
 * FP-029 W4-B — Controller-import acceptance status for ALM 6510.
 *
 * Binary encoder + Table1 schema exist. Acceptance remains PENDING until the
 * witnessed checklist in docs/plans/ALM6510_CONTROLLER_ACCEPTANCE.md is signed.
 * Controllers are extended only when orderDemand is active|nominated.
 */

export type ControllerTransportFormat = 'mdb-json-intermediate' | 'mdb-binary-jet';

export type ControllerAcceptanceStatus = {
  readonly machineModel: 'ALM-6510';
  readonly orderDemand: 'active' | 'nominated' | 'none';
  readonly binaryEncoder: 'present';
  readonly schemaRef: string;
  readonly jsonFormat: ControllerTransportFormat;
  readonly binaryFormat: ControllerTransportFormat;
  readonly controllerImportAcceptance: 'pending' | 'accepted';
  readonly checklistRef: string;
  readonly mayClaimMachineReady: false;
  readonly notes: string;
};

export const ALM6510_ACCEPTANCE: ControllerAcceptanceStatus = Object.freeze({
  machineModel: 'ALM-6510',
  orderDemand: 'active',
  binaryEncoder: 'present',
  schemaRef: 'python_backend/services/alm6510_mdb_writer.py#TABLE1_COLUMNS',
  jsonFormat: 'mdb-json-intermediate',
  binaryFormat: 'mdb-binary-jet',
  controllerImportAcceptance: 'pending',
  checklistRef: 'docs/plans/ALM6510_CONTROLLER_ACCEPTANCE.md',
  mayClaimMachineReady: false,
  notes:
    'JSON path is intermediate/debug. Binary .mdb may be generated on workshop hosts with Access ODBC; do not claim machine-ready until checklist sign-off.',
});

/** Only demand-backed controllers appear here — do not invent models. */
export const CONTROLLERS_BY_ORDER_DEMAND: readonly ControllerAcceptanceStatus[] = Object.freeze([
  ALM6510_ACCEPTANCE,
]);

export function assertJsonLabeledIntermediate(format: string): void {
  if (format !== 'mdb-json-intermediate') {
    throw new Error(`Expected mdb-json-intermediate, got ${format}`);
  }
}
