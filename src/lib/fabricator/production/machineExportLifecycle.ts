/**
 * FP-029 / F01 — Machine-export lifecycle states.
 *
 * Distinct phases for generated → downloaded → transmitted → accepted →
 * completed. Direct machine send cannot advance past `downloaded` until a
 * real transport supplies an acknowledgement. File-download paths may reach
 * `downloaded` only; claiming `transmitted` / `accepted` / `completed`
 * without a controller ack is a false-success path.
 */

export const MACHINE_EXPORT_LIFECYCLE_STATES = [
  'generated',
  'downloaded',
  'transmitted',
  'accepted',
  'completed',
] as const;

export type MachineExportLifecycleState = (typeof MACHINE_EXPORT_LIFECYCLE_STATES)[number];

/** States that require a real transport acknowledgement. */
export const TRANSPORT_ACK_REQUIRED_STATES: readonly MachineExportLifecycleState[] = [
  'transmitted',
  'accepted',
  'completed',
];

export interface MachineExportLifecycleRecord {
  state: MachineExportLifecycleState;
  format: 'gcode' | 'mdb-json-intermediate' | 'mdb-binary' | 'pdf' | 'splitpo';
  /** ISO timestamp when this state was recorded. */
  at: string;
  /** Optional operator-facing note (e.g. intermediate-format reminder). */
  note?: string;
}

/**
 * True when advancing to `next` would claim a transport ack that does not exist.
 * Download/generate paths may only reach `generated` or `downloaded`.
 */
export function requiresTransportAcknowledgement(
  state: MachineExportLifecycleState
): boolean {
  return (TRANSPORT_ACK_REQUIRED_STATES as readonly string[]).includes(state);
}

/**
 * Fail-closed: refuse to record transmitted/accepted/completed without a
 * transport acknowledgement flag. Returns the record when allowed.
 */
export function advanceMachineExportLifecycle(
  state: MachineExportLifecycleState,
  format: MachineExportLifecycleRecord['format'],
  options: { transportAcknowledged?: boolean; note?: string; at?: string } = {}
): MachineExportLifecycleRecord {
  if (requiresTransportAcknowledgement(state) && !options.transportAcknowledged) {
    throw new Error(
      `Cannot advance machine export to '${state}' without a real transport acknowledgement.`
    );
  }
  return {
    state,
    format,
    at: options.at ?? new Date().toISOString(),
    note: options.note,
  };
}
