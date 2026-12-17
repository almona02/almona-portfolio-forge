# FP-STUDIO-001R Addendum — Preview Authority Clarifications

| Field | Value |
| --- | --- |
| Document | Additive clarification (does **not** replace `FP-STUDIO-001R-3d-synchronization.md`) |
| Date (UTC) | 2026-12-14T23:55:00Z |
| Parent | FP-STUDIO-001R CONDITIONAL PASS findings (Muse Spark) |

## Disclosures

1. **Unresolved / mismatched geometry** currently continues to render using the WindowUnit component profile or a default preview profile (`fallbackProfile`). That shape is a **non-authoritative simplified preview**, not an exact resolved pack profile.

2. **`FrameGeometry` is not manufacturing authority.** Fabrication/cutting/export paths do not treat `FrameGeometry` as the production cutting ledger. Dual-output fabrication remains a separate contract; Wave-1 manufacturing authority remains unavailable.

3. **Binding-aware 3D** uses `resolveEngineeringPackForGeometry`. **Live BOM estimation** previously accepted a caller-supplied `SystemPack` (risk of newer overlay). FP-STUDIO-002 applies a bounded BOM pack resolution aligned with the binding-aware helper where the unit carries a Studio binding. **Catalog-only cutting / production authority** remains separate and catalog-gated.

4. **`assemblyClearanceMm` / `CuttingCalibration.variations.assemblyClearance`** adjusts **cut length** in `EnhancedCalibrationManager`, not 3D track/sash geometry. It is **not** operationally consumed as a geometric assembly offset.
