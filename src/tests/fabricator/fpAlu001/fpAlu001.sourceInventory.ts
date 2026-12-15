/**
 * FP-ALU-001 — Authorized in-repo commercial source inventory (facts only).
 * Do not fabricate DXF geometry or invent supplier specifications here.
 */

export const FP_ALU_001_STATUS = 'SOURCE_DATA_BLOCKED' as const;

export const DXF_CHECKPOINT_SHA = 'a80f19d8964d293cf631b568afceb63352fa3d04';
export const FP_DXF_002_CLOSE_CHECKSUM =
  'e7bd8b837df9a3ed602ffcb1b0f2b01f5e1b87c7821c4ae2e60f00fffd5f5126';
export const GOLDEN_KOMPEN_FINGERPRINT =
  '7a6d715e49edbc2636b0899a3b3fa325dca90cdfc46a452de1741edb76b880eb';

/**
 * DWG native files exist beside DXF exports.
 * Conversion / geometry inspection via a DWG-capable qualified toolchain was
 * **not** performed. No converter was installed under this authorization.
 */
export const ALU_DWG_CONVERSION_STATUS = Object.freeze({
  performed: false,
  classification: 'BLOCKED_UNVERIFIED' as const,
  note:
    'DWG bytes inventoried (SHA-256 + header version only). No ODA/Teigha/AutoCAD/ezdxf-DWG conversion or geometry inspection executed with a qualified toolchain.',
});

/** Commercial / supplier-facing in-repo artifacts (not synthetic test fixtures). */
export const ALU_SOURCE_ARTIFACTS = Object.freeze([
  Object.freeze({
    path: 'public/PROFILES/MC 103.dxf',
    sha256: '72edd4d0ab546946488c1d4ea4ea22003cae6c56dc4951b505198e9ae2b36962',
    kind: 'dxf_die_drawing',
    commercialUse: 'blocked_sheet_scale_or_unlinked',
    notes: 'FP-DXF-001/CLOSE: not OEM extrusion for commercial sliding system.',
  }),
  Object.freeze({
    path: 'public/PROFILES/MC 103.dwg',
    sha256: '4d64680eb5fb7dd02e1480f8419d0fcdf03fddf29c1093219166f88f07de703b',
    kind: 'dwg_die_drawing',
    dwgVersionHeader: 'AC1032',
    commercialUse: 'blocked_unverified_dwg',
    notes:
      'Native DWG companion to MC 103.dxf. Header AC1032 detected. Geometry not inspected via qualified DWG toolchain. BLOCKED / UNVERIFIED for commercial ALU.',
  }),
  Object.freeze({
    path: 'public/PROFILES/MC 1250 .dxf',
    sha256: 'e71c6a8cd7e514da65dc302ecfdd19b49c4fc851e7fa6448d4790ac007a55823',
    kind: 'dxf_die_drawing',
    commercialUse: 'blocked_unlinked_die_drawing',
    notes:
      'Extrusion title block present; STANDARD CODE / system role empty; largest loop sheet-scale; no catalogue system binding.',
  }),
  Object.freeze({
    path: 'public/PROFILES/MC 1250 .dwg',
    sha256: '2383c44e4e60727b72c80b8a8a1e873202c8bcc77b953b381f57924334add7d1',
    kind: 'dwg_die_drawing',
    dwgVersionHeader: 'AC1032',
    commercialUse: 'blocked_unverified_dwg',
    notes:
      'Native DWG companion to MC 1250 .dxf. Header AC1032 detected. Geometry not inspected via qualified DWG toolchain. BLOCKED / UNVERIFIED for commercial ALU.',
  }),
  Object.freeze({
    path: 'public/PROFILES/tg-60-40.dxf',
    sha256: '093150cd27b1f9c774e2351936c2fa9b89541edace59cffad4ceaeac46d57870',
    kind: 'dxf_non_profile',
    commercialUse: 'blocked_not_profile_section',
    notes:
      'Measured modelspace extents (ezdxf.bbox): extmin≈(106.088, 68.343, 0), extmax≈(210.400, 312.682, 0); size≈104.312 × 244.339 drawing units; $INSUNITS=0 (unitless); AC1021; 1954 ARC + 157 LINE. Prior ~5e5 span claim was an overstated naive ARC center±radius envelope — withdrawn. Still not a commercial extrusion cross-section with pack codes.',
  }),
  Object.freeze({
    path: 'public/PROFILES/ELSHERIF GENERAL CATALOGUE - 2024 (1)1-5.pdf',
    sha256: 'bccb916c23006db09b4f051026dc64264bfda0fddbab460a1c20ac9987b555f8',
    kind: 'catalogue_pdf_scanned',
    commercialUse: 'dimensions_only_no_dxf',
    notes: 'Elsherif systems (ROCK/JUMBO/TANGO/…); image-heavy; no vector DXF for codes.',
  }),
  Object.freeze({
    path: 'public/documents/ALUMINIUM-KATALOG.pdf',
    sha256: '54546b6c4ebfe6ca5c0bd8b9fba48742b68f32c1d5d201c33e654670ba1402b0',
    kind: 'machine_catalogue_pdf',
    commercialUse: 'not_profile_geometry',
    notes: 'Yılmaz machine catalogue — not aluminium window profile geometry.',
  }),
  Object.freeze({
    path: 'public/PROFILES/JUMBO 100/profile_sample.jpg',
    sha256: '2a0f85804f733011002000804606f294651330540af4b6bccf63b97ecaed7f46',
    kind: 'raster_preview',
    commercialUse: 'insufficient_geometry',
    notes: 'Single JPEG sample; not extractable contour source.',
  }),
] as const);

/**
 * Synthetic / harness DXF fixtures — not commercial supplier sources.
 * Kept separate so test geometry cannot be mistaken for OEM drawings.
 */
export const ALU_SYNTHETIC_TEST_FIXTURES = Object.freeze([
  Object.freeze({
    path: 'python_backend/tests/fixtures/fp_dxf_001_synthetic.dxf',
    sha256: 'e9d2d7386d512ae1aa875be626aca5657c3bdf66648b288d7967d75e20b62423',
    kind: 'synthetic_test_fixture',
    commercialUse: 'not_commercial',
    notes: 'FP-DXF-001 Fixture A analytical synthetic (immutable checked-in).',
  }),
  Object.freeze({
    path: 'python_backend/tests/test_egyptian_60mm.dxf',
    sha256: '6fcdc9bcca02016320e0f99ff959881cffb1ae5ff44d065906cc177b6fbb555d',
    kind: 'synthetic_test_fixture',
    commercialUse: 'not_commercial',
    notes: 'Backend test polyline 60×30 — not a supplier profile.',
  }),
  Object.freeze({
    path: 'python_backend/tests/test_square.dxf',
    sha256: '0e4c6427bdefdf789b8dadeb66acaf6d053618bddc44e5b1c1ece9b38922fa20',
    kind: 'synthetic_test_fixture',
    commercialUse: 'not_commercial',
    notes: 'Backend unit-test square fixture.',
  }),
  Object.freeze({
    path: 'python_backend/tests/test_invalid.dxf',
    sha256: 'efbd908153b2c1b79cf6e31913cd09f365185c6e4c31b0f06a2b4ff6c34937f0',
    kind: 'synthetic_test_fixture',
    commercialUse: 'not_commercial',
    notes: 'Intentionally invalid DXF for negative tests.',
  }),
] as const);

/** Missing artifacts required before commercial geometry qualification may proceed. */
export const ALU_MISSING_SOURCE_INVENTORY = Object.freeze([
  'Original supplier DXF (or authorized vector) for a named Egyptian Al sliding frame profile code that matches a catalogue page',
  'Matching sash (and preferably interlock/track) DXF with identifiable profile codes',
  'Documented mapping: DXF profile code ↔ system pack role (frame/sash/bead/track/interlock)',
  'Independent reference dimensions for those codes (catalogue page or certified drawing) usable as oracle — not extraction self-check',
  'Assembly / mating section evidence for track positions, interlock, glass seating (or explicit unresolved markers)',
  'Physical sample / measurement evidence (optional but preferred); absent → cannot claim physically measured class',
  'If DWG-only supplier masters are authoritative: authorized conversion + geometry inspection on a qualified DWG toolchain (not performed under FP-ALU-001)',
] as const);

export const ALU_PREFERRED_SYSTEM_CANDIDATES = Object.freeze([
  Object.freeze({
    id: 'jumbo100',
    label: 'ELSHERIF JUMBO 100 Sliding',
    hasPackInApp: true,
    hasCataloguePdf: true,
    hasSupplierDxfForPackCodes: false,
    selection: 'preferred_but_blocked_missing_dxf',
  }),
  Object.freeze({
    id: 'rock60',
    label: 'ROCK 60',
    hasPackInApp: true,
    hasCataloguePdf: true,
    hasSupplierDxfForPackCodes: false,
    selection: 'blocked_missing_dxf',
  }),
  Object.freeze({
    id: 'caluminium-ps',
    label: 'CALUMINIUM PS (Wave-1 aluminium)',
    hasPackInApp: true,
    hasCataloguePdf: false,
    hasSupplierDxfForPackCodes: false,
    selection: 'blocked_name_exists_without_source_dxf',
  }),
] as const);
