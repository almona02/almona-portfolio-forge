# FP-029 W3-D — Route chunks, virtualization, warnings

Measured from production Vite build output (Wave 2 close build, reconfirmed shape on this branch). Not a speedup claim.

## Large vendor / app chunks (honest)

| Chunk | Approx size | Notes |
|-------|-------------|-------|
| `vendor-3d-react-*.js` | ~1.77 MB | React Three Fiber stack — lazy route territory |
| `ammo-*.js` | ~1.36 MB | Physics — must not enter startup |
| `main-*.js` | ~1.35 MB | App shell; continue splitting operational screens |
| `vendor-pdf-*.js` | ~1.18 MB | PDF export — lazy |
| `index-*.js` | ~1.09 MB | Entry residual |
| `vendor-excel-*.js` | ~0.94 MB | Spreadsheet — lazy |
| `vendor-ui-*.js` | ~0.89 MB | UI kit |
| `vendor-3d-core-*.js` | ~0.80 MB | three.js core |

Vite warns when chunks exceed 1000 kB. **Addressed by:** keeping heavy libs off the entry closure (startup audit: 0 three/tf/pdf/xlsx hits from `main.tsx`/`App.tsx` import walk) and documenting remaining large *lazy* vendor chunks rather than inventing a false “fixed” claim. Further splits are Wave 5+ budget work.

## Virtualization

- `src/components/fabricator/PositionsGrid.tsx` — `@tanstack/react-virtual` for large pose/job lists.
- `ProjectActivityTimeline`, `MultiSelectGrid`, Products machine grid — existing virtualizers.

## `node:crypto` externalization

`src/lib/fabricator/commercial/validateOptimizationEvidencePayload.ts` (`sha256Hex`) prefers `globalThis.crypto.subtle` and only dynamic-imports `node:crypto` when subtle is absent (Node/vitest). Browser builds with SubtleCrypto never need the Node builtin. Treat Rollup “externalized node:crypto” notices as expected for the dual-runtime fallback, not as a browser dependency.

## Commands

```bash
npm run build:analyze   # rollup visualizer when ANALYZE=true
npm run audit:startup-imports
```
