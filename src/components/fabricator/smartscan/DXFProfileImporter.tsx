import React, { useMemo, useState } from 'react';
import { Input } from '@/shared/ui/ui/input';
import { Button } from '@/shared/ui/ui/button';
import { Alert, AlertDescription } from '@/shared/ui/ui/alert';
import { Badge } from '@/shared/ui/ui/badge';
import { FileText, UploadCloud } from 'lucide-react';
import { parseProfileFromDXF } from '@/lib/imports/ProfileDXFImporter';
import { toast } from 'sonner';
import { autoConfigureFromDXF, mergeAutoConfigIntoProfile, type DXFImportData, type AutoConfigOptions } from '@/lib/fabricator/autoConfigFromDXF';
import { extractMultipleProfilesFromDXF } from '@/lib/fabricator/multiProfileDXFExtractor';
import type { Profile } from '@/types/fabricator';

export interface ImportedProfile {
  id: string;
  fileName: string;
  name?: string;
  widthMm?: number;
  heightMm?: number;
  areaMm2?: number;
  perimeterMm?: number;
  weightKgPerM?: number;
  isThermalBreak?: boolean;
  warnings?: string[];
  previewUrl?: string;
  svgPreview?: string;
  metadata?: {
    source?: string;
    units?: string;
    hasSvgPreview?: boolean;
    isMultiProfile?: boolean;
    totalProfiles?: number;
    apiResponse?: any;
    detectedRole?: string;
    profileIndex?: number;
    center?: unknown;
    boundingBox?: unknown;
    /** FP-DXF-001 contour extract payload (operator confirmation required). */
    contourExtract?: Record<string, unknown>;
    contourCandidateCount?: number;
    contourSelectionPolicy?: string;
    manufacturingAuthorityStatus?: string;
    /** Explicit human confirmation — distinct from automatic discovery. */
    contourOperatorConfirmed?: boolean;
    contourBlockingDiagnostics?: string[];
    contourPendingOperatorReview?: boolean;
  };
}

interface DXFProfileImporterProps {
  onImported: (profiles: ImportedProfile[]) => void;
  selectedProfileId?: string | null;
  onSelectProfile?: (id: string) => void;
  userId?: string;
  onProfileSaved?: (profileId: string) => void;
  // Auto-configuration options
  defaultRole?: AutoConfigOptions['role'];
  defaultWindowType?: AutoConfigOptions['windowType'];
  defaultSystemPack?: string;
  enableAutoConfig?: boolean; // Default: true
  extractMultipleProfiles?: boolean; // Extract multiple profiles from single DXF (for system packs)
}

// Get API base URL - use env var if set, otherwise use relative path for same-origin
const getApiBase = (): string => {
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  if (envUrl) {
    // Remove trailing slash if present
    return envUrl.replace(/\/$/, '');
  }
  if (import.meta.env.DEV) {
    return "http://localhost:8003";
  }
  // Production fallback - but this should not happen if VITE_API_URL is set
  console.error(
    "⚠️ VITE_API_URL not set in production! DXF import will fail. " +
    "Please set VITE_API_URL in your deployment environment variables."
  );
  return typeof window !== 'undefined' ? window.location.origin : '';
};

const API_BASE = getApiBase();

/** FP-DXF-001 — contour candidates (operator must confirm; not manufacturing truth). */
async function extractContoursViaApi(
  file: File,
  unitOverrideMmFactor?: number,
): Promise<Record<string, unknown> | null> {
  try {
    const formData = new FormData();
    formData.append('file', file);
    if (unitOverrideMmFactor != null && Number.isFinite(unitOverrideMmFactor)) {
      formData.append('unit_override_mm_factor', String(unitOverrideMmFactor));
    }
    const res = await fetch(`${API_BASE}/api/v2/profile-import/extract-contours`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function ingestProfileViaApi(file: File): Promise<ImportedProfile> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('source_type', 'dxf');
  formData.append('material_type', 'aluminium');

  const res = await fetch(`${API_BASE}/api/v2/profile-import/ingest`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `HTTP ${res.status}`);
  }

  const json = await res.json();
  const metrics = json?.profile_metrics || {};
  const allProfiles = json?.all_profiles || [];
  
  // If backend returned multiple profiles, return the full response for multi-profile extraction
  if (allProfiles.length > 1) {
    // Return the full API response so multi-profile extractor can use it
    return {
      id: `${file.name}-multi-${Date.now()}`,
      fileName: file.name,
      name: file.name.replace(/\.(dxf|dwg)$/i, ''),
      widthMm: undefined, // Will be extracted from all_profiles
      heightMm: undefined,
      areaMm2: metrics.area_mm2,
      perimeterMm: metrics.perimeter_mm,
      weightKgPerM: metrics.weight_kg_per_m,
      isThermalBreak: metrics.is_thermal_break,
      warnings: json?.validation_warnings,
      svgPreview: json?.svg_preview,
      metadata: {
        source: 'backend',
        units: 'mm',
        hasSvgPreview: Boolean(json?.svg_preview),
        isMultiProfile: true,
        totalProfiles: allProfiles.length,
        apiResponse: json, // Store full response for multi-profile extraction
      },
    };
  }
  
  // Single profile extraction (legacy behavior)
  // Prefer actual profile dimensions over full bounding box
  // (bounding box includes text labels, etc.)
  let width: number | undefined;
  let height: number | undefined;
  
  // Try profile_width_mm/profile_height_mm first (from largest polygon)
  if (metrics.profile_width_mm != null && Number.isFinite(metrics.profile_width_mm)) {
    width = Number(metrics.profile_width_mm);
  }
  if (metrics.profile_height_mm != null && Number.isFinite(metrics.profile_height_mm)) {
    height = Number(metrics.profile_height_mm);
  }
  
  // Fallback to bounding box if profile dimensions not available
  if (width == null || height == null) {
    const bbox = metrics.bounding_box;
    if (Array.isArray(bbox) && bbox.length >= 4) {
      // bounding_box format: [min_x, min_y, max_x, max_y]
      const bboxWidth = bbox[2] - bbox[0];
      const bboxHeight = bbox[3] - bbox[1];
      if (width == null && Number.isFinite(bboxWidth)) width = bboxWidth;
      if (height == null && Number.isFinite(bboxHeight)) height = bboxHeight;
    }
  }
  
  // Debug logging in development
  if (import.meta.env.DEV) {
    console.log('DXF Import Response:', {
      profile_width_mm: metrics.profile_width_mm,
      profile_height_mm: metrics.profile_height_mm,
      bounding_box: metrics.bounding_box,
      extracted_width: width,
      extracted_height: height,
      has_svg: Boolean(json?.svg_preview),
      total_profiles: allProfiles.length,
      all_profiles: allProfiles.length > 0 ? `${allProfiles.length} profiles detected` : 'single profile',
    });
  }

  return {
    id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fileName: file.name,
    name: file.name.replace(/\.(dxf|dwg)$/i, ''),
    widthMm: width,
    heightMm: height,
    areaMm2: json?.profile_metrics?.area_mm2,
    perimeterMm: json?.profile_metrics?.perimeter_mm,
    weightKgPerM: json?.profile_metrics?.weight_kg_per_m,
    isThermalBreak: json?.profile_metrics?.is_thermal_break,
    warnings: json?.validation_warnings,
    svgPreview: json?.svg_preview,
    metadata: {
      source: 'backend',
      units: 'mm',
      hasSvgPreview: Boolean(json?.svg_preview),
      isMultiProfile: allProfiles.length > 1,
      totalProfiles: allProfiles.length,
      apiResponse: json, // Store full response for potential multi-profile extraction
    },
  };
}

export const DXFProfileImporter: React.FC<DXFProfileImporterProps> = ({
  onImported,
  selectedProfileId,
  onSelectProfile,
  userId,
  onProfileSaved,
  defaultRole = 'frame',
  defaultWindowType = 'sliding',
  defaultSystemPack,
  enableAutoConfig = true,
  extractMultipleProfiles = false, // Set to true for system pack DXF files
}) => {
  const [error, setError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<ImportedProfile[]>([]);
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [profileToSave, setProfileToSave] = useState<ImportedProfile | null>(null);
  const [showSaveConfirm, setShowSaveConfirm] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setIsParsing(true);
    const imported: ImportedProfile[] = [];

    for (const file of Array.from(files)) {
      try {
        if (API_BASE) {
          const prof = await ingestProfileViaApi(file);
          // Contour extraction runs alongside legacy metrics ingest (best-effort).
          const contourExtract = await extractContoursViaApi(file);
          if (contourExtract) {
            const blocking = Array.isArray(contourExtract.blocking_diagnostics)
              ? (contourExtract.blocking_diagnostics as Array<{ category?: string; count?: number }>).map(
                  (b) => `${b.category ?? 'warn'}×${b.count ?? 1}`,
                )
              : [];
            prof.metadata = {
              ...(prof.metadata ?? {}),
              contourExtract,
              contourCandidateCount: Number(contourExtract.candidate_count ?? 0),
              contourSelectionPolicy: String(contourExtract.selection_policy ?? ''),
              manufacturingAuthorityStatus: 'unavailable',
              contourOperatorConfirmed: false,
              contourPendingOperatorReview: true,
              contourBlockingDiagnostics: blocking,
            };
            if (contourExtract.status === 'needs_unit_confirmation') {
              toast.message('DXF units unknown — confirm millimetre scale before applying contours.');
            } else if (blocking.length > 0) {
              toast.message(
                `DXF transform/OCS warnings require review before contour acceptance: ${blocking.slice(0, 3).join(', ')}`,
              );
            } else if (Number(contourExtract.candidate_count ?? 0) > 1) {
              toast.message(
                `${contourExtract.candidate_count} contour candidates found — select intended profile (largest is not manufacturing truth). Pending operator review.`,
              );
            } else if (Number(contourExtract.candidate_count ?? 0) === 1) {
              toast.message(
                'One contour candidate discovered — pending operator confirmation (not commercial approval).',
              );
            }
          }
          
          // Check if we should extract multiple profiles
          // Auto-detect if backend returned multiple profiles OR if filename suggests system pack
          const isMultiProfileFile = prof.metadata?.isMultiProfile || 
                                    (prof.metadata?.totalProfiles ?? 0) > 1 ||
                                    extractMultipleProfiles || 
                                    file.name.toLowerCase().includes('system') || 
                                    file.name.toLowerCase().includes('pack') ||
                                    file.name.toLowerCase().includes('tango') ||
                                    file.name.toLowerCase().includes('rock') ||
                                    file.name.toLowerCase().includes('jumbo');
          
          if (isMultiProfileFile && prof.metadata?.apiResponse) {
            try {
              // Use full API response for accurate multi-profile extraction
              const multiProfileResult = await extractMultipleProfilesFromDXF(
                file.name,
                prof.metadata.apiResponse, // Full API response with all_profiles array
                defaultWindowType,
                defaultSystemPack || file.name.replace(/\.(dxf|dwg)$/i, '').replace(/\s*(new|v2|v3)\s*/i, '').trim()
              );
              
              // Add all extracted profiles
              imported.push(...multiProfileResult.profiles);
              
              // Show notification
              if (multiProfileResult.profiles.length > 1) {
                toast.success(
                  `Extracted ${multiProfileResult.profiles.length} profiles from DXF file. Roles auto-detected.`
                );
              }
              
              // Show system pack notification if created
              if (multiProfileResult.systemPack) {
                toast.info(
                  `System pack "${multiProfileResult.systemPack.name}" created with ${multiProfileResult.profiles.length} profiles.`
                );
              }
            } catch (multiError) {
              console.warn('Multi-profile extraction failed, using single profile:', multiError);
              imported.push(prof);
            }
          } else {
            imported.push(prof);
          }
        } else {
          throw new Error('API base not configured');
        }
      } catch (e) {
        // Fallback to lightweight parser
        console.warn('DXF API ingest failed, falling back to local parser:', e);
        const parsed = await parseProfileFromDXF(file);
        imported.push({
          id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fileName: file.name,
          name: parsed.name,
          widthMm: parsed.width,
          heightMm: parsed.height,
          areaMm2: parsed.specifications?.area_mm2,
          perimeterMm: parsed.specifications?.perimeter_mm,
          warnings: parsed.specifications ? [parsed.specifications.dxfPreviewSnippet ? 'Preview available' : ''] : [],
        });
      }
    }

    setProfiles(imported);
    onImported(imported);
    setIsParsing(false);
  };

  const selected = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId),
    [profiles, selectedProfileId],
  );

  const renderPreview = (p: ImportedProfile) => {
    if (p.svgPreview) {
      return (
        <div className="mt-2 border bg-card rounded p-2 overflow-auto max-h-96 flex items-center justify-center">
          <div
            className="w-full"
            style={{ maxHeight: '384px' }}
            dangerouslySetInnerHTML={{ __html: p.svgPreview }}
          />
        </div>
      );
    }
    return (
      <div className="mt-2 text-[11px] text-muted-foreground">
        No preview available. Dimensions: {p.widthMm || '?'} × {p.heightMm || '?'} mm
      </div>
    );
  };

  const handleSaveProfileClick = (profile: ImportedProfile) => {
    if (!userId) {
      setError('User ID required to save profile');
      return;
    }
    
    // Show confirmation dialog
    setProfileToSave(profile);
    setShowSaveConfirm(true);
  };

  const _handleSaveProfile = async (profile: ImportedProfile, _preserveExisting: boolean = false) => {
    if (!userId) {
      setError('User ID required to save profile');
      return;
    }

    setIsSaving(true);
    setError(null);
    setShowSaveConfirm(false);

    try {
      // Base profile data
      const baseProfileData: Partial<Profile> = {
        userId: userId,
        name: profile.name || profile.fileName.replace(/\.(dxf|dwg)$/i, ''),
        material: 'aluminum' as const,
        width: profile.widthMm || 50,
        height: profile.heightMm || 50,
        thickness: 1.5, // Will be refined by auto-config
        color: '#C0C0C0',
        costPerMeter: 0,
        cuttingAllowance: 3,
        stockQuantity: 0,
        minStockLevel: 0,
        maxStockLevel: 1000,
        supplier: 'Imported from DXF',
        systemBrand: defaultSystemPack || 'Custom',
        profileRole: defaultRole as any,
        systemType: defaultWindowType as any,
        specifications: {
          importSource: 'dxf',
          dxfFileName: profile.fileName,
          areaMm2: profile.areaMm2,
          perimeterMm: profile.perimeterMm,
          weightKgPerM: profile.weightKgPerM,
          isThermalBreak: profile.isThermalBreak,
          svgPreview: profile.svgPreview,
          profileWidthMm: profile.widthMm,
          profileHeightMm: profile.heightMm,
          importDate: new Date().toISOString(),
          ...(profile.metadata || {}),
        },
        // Note: thumbnail_url will be set when user saves geometry in Profile Tuning Studio
      };

      // Auto-configure if enabled
      let finalProfileData = baseProfileData;
      if (enableAutoConfig && profile.widthMm && profile.heightMm) {
        const dxfData: DXFImportData = {
          widthMm: profile.widthMm,
          heightMm: profile.heightMm,
          areaMm2: profile.areaMm2,
          perimeterMm: profile.perimeterMm,
          weightKgPerM: profile.weightKgPerM,
          isThermalBreak: profile.isThermalBreak,
          svgPreview: profile.svgPreview,
        };

        const autoConfigOptions: AutoConfigOptions = {
          role: (profile.metadata?.detectedRole as any) || defaultRole,
          windowType: defaultWindowType,
          systemPack: defaultSystemPack,
        };

        const autoConfig = autoConfigureFromDXF(dxfData, autoConfigOptions);
        finalProfileData = mergeAutoConfigIntoProfile(baseProfileData as Profile, autoConfig);
        
        // Update thickness from auto-config if available
        if (autoConfig.geometryConfig?.wallThicknessMm) {
          finalProfileData.thickness = autoConfig.geometryConfig.wallThicknessMm;
        }
      }

      const profileData = finalProfileData;

      const { supabase } = await import('@/lib/supabase');
      
      // Verify user session and get authenticated user ID
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.user) {
        throw new Error('User not authenticated. Please log in again.');
      }
      
      // Ensure user_id matches authenticated user (RLS policy requirement)
      const authenticatedUserId = session.user.id;
      if (userId !== authenticatedUserId) {
        console.warn('userId prop does not match authenticated user, using authenticated user ID');
      }
      
      // Use authenticated user ID to satisfy RLS policy
      (profileData as any).user_id = authenticatedUserId;

      const specs = {
        ...(typeof profileData.specifications === 'object' && profileData.specifications ? profileData.specifications : {}),
        profileRole: defaultRole,
        systemBrand: defaultSystemPack || 'Custom',
        systemType: defaultWindowType,
      };
      const insertRow = {
        user_id: authenticatedUserId,
        name: String(profileData.name || profile.fileName.replace(/\.(dxf|dwg)$/i, '')),
        material: 'aluminum',
        width: Number(profileData.width || profile.widthMm || 50),
        height: profileData.height ?? profile.heightMm ?? null,
        thickness: Number(profileData.thickness || 1.5),
        specifications: specs,
      };

      const { data, error: saveError } = await supabase
        .from('fabricator_profiles')
        .insert(insertRow)
        .select()
        .single();

      if (saveError) {
        console.error('Supabase insert error:', saveError);
        // Provide more helpful error message
        if (saveError.code === '42501' || saveError.message?.includes('row-level security')) {
          throw new Error('Permission denied: Unable to save profile. Please ensure you are logged in and have the correct permissions.');
        }
        throw saveError;
      }

      if (data && onProfileSaved && data.id) {
        onProfileSaved(data.id);
      }

      // Show success message
      toast.success(`Profile "${profile.name}" saved to library`);
    } catch (err: any) {
      console.error('Error saving profile:', err);
      setError(err.message || 'Failed to save profile');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Input
          type="file"
          accept=".dxf,.dwg"
          multiple
          onChange={(e) => void handleFiles(e.target.files)}
          className="bg-card border-border"
        />
        <Button
          variant="outline"
          className="border-border text-xs"
          onClick={() => setProfiles([])}
        >
          Clear
        </Button>
      </div>

      {isParsing && (
        <Alert className="bg-background/60 border-border text-xs card-dark">
          <AlertDescription>Parsing DXF…</AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive" className="bg-red-900/20 border-red-600">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {profiles.map((p) => {
          const active = selectedProfileId === p.id;
          return (
            <button
              key={p.id}
              onClick={() => onSelectProfile && onSelectProfile(p.id)}
              className={`w-full text-left rounded border px-3 py-2 bg-background/40 transition ${
                active ? 'border-amber-500 shadow-[0_0_8px_rgba(249,115,22,0.2)]' : 'border-border hover:border-border'
              }`}
            >
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" />
                <div>
                  <div className="text-sm text-foreground font-semibold">{p.name}</div>
                  <div className="text-[11px] text-muted-foreground">{p.fileName}</div>
                </div>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <Badge variant="outline" className="border-blue-500 text-blue-200">
                  {p.widthMm} × {p.heightMm} mm
                </Badge>
                {p.areaMm2 && (
                  <Badge variant="outline" className="border-teal-500 text-teal-200">
                    Area {p.areaMm2.toFixed(1)} mm²
                  </Badge>
                )}
                {p.metadata?.hasSvgPreview && (
                  <Badge variant="outline" className="border-green-500 text-green-200">
                    SVG Preview
                  </Badge>
                )}
              </div>
              {p.warnings && p.warnings.length > 0 && (
                <div className="mt-1 text-[11px] text-warning">
                  {p.warnings.join('; ')}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="mt-3 rounded border border-border bg-background /60 p-4 text-sm text-foreground flex flex-col gap-3 card-dark">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UploadCloud className="h-4 w-4 text-warning" />
              <div>
                <div className="font-semibold text-foreground">{selected.name}</div>
                <div className="text-xs text-muted-foreground">
                  {selected.widthMm} × {selected.heightMm} mm
                </div>
              </div>
            </div>
            {userId && (
              <div className="flex flex-col items-end gap-2">
                <Button
                  onClick={() => handleSaveProfileClick(selected)}
                  disabled={isSaving}
                  className="btn-primary"
                  size="sm"
                >
                  {isSaving ? 'Saving...' : 'Save to Library'}
                </Button>
                {showSaveConfirm && profileToSave?.id === selected.id && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => { setShowSaveConfirm(false); setProfileToSave(null); }}>
                      Cancel
                    </Button>
                    <Button size="sm" onClick={() => void _handleSaveProfile(profileToSave)} disabled={isSaving}>
                      Confirm save
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
          
          {/* Enhanced Preview Section */}
          <div className="border-t border-border pt-3">
            <div className="text-xs font-medium text-foreground mb-2">Profile Preview</div>
            {renderPreview(selected)}
          </div>

          {/* Profile Details */}
          <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground border-t border-border pt-3">
            {selected.areaMm2 && (
              <div>
                <span className="text-muted-foreground">Area:</span>{' '}
                <span className="text-foreground">{selected.areaMm2.toFixed(1)} mm²</span>
              </div>
            )}
            {selected.perimeterMm && (
              <div>
                <span className="text-muted-foreground">Perimeter:</span>{' '}
                <span className="text-foreground">{selected.perimeterMm.toFixed(1)} mm</span>
              </div>
            )}
            {selected.weightKgPerM && (
              <div>
                <span className="text-muted-foreground">Weight:</span>{' '}
                <span className="text-foreground">{selected.weightKgPerM.toFixed(4)} kg/m</span>
              </div>
            )}
            {selected.isThermalBreak !== undefined && (
              <div>
                <span className="text-muted-foreground">Type:</span>{' '}
                <span className="text-foreground">
                  {selected.isThermalBreak ? 'Thermal Break' : 'Solid'}
                </span>
              </div>
            )}
            {selected.metadata?.hasSvgPreview && (
              <div>
                <span className="text-success">✓ SVG Preview Available</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

