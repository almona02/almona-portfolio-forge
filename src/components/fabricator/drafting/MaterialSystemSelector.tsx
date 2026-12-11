// src/components/fabricator/drafting/MaterialSystemSelector.tsx

/**
 * Material & System Pack Selector
 * Uses the same engineering catalog as Engineering Bay / Profile Studio
 * (built-ins + owner-saved packs). ProfileRegistry remains optional spec enrichment.
 */

import { useEngineeringSystemPacks } from '@/hooks/fabricator/useEngineeringSystemPacks';
import type { SystemPack } from '@/types/fabricator';
import { Info, Layers } from 'lucide-react';
import React, { useMemo } from 'react';
import { packMatchesMaterial } from './packMaterial';
import { ProfileRegistry } from './services/ProfileRegistry';
import type { MaterialType } from './types/materialAware';

interface MaterialSystemSelectorProps {
  selectedMaterial: MaterialType;
  selectedSystemPackId?: string;
  onMaterialChange: (material: MaterialType) => void;
  onSystemPackChange: (systemPackId: string) => void;
  /** Optional override — defaults to useEngineeringSystemPacks(). */
  packs?: SystemPack[];
}

export const MaterialSystemSelector: React.FC<MaterialSystemSelectorProps> = ({
  selectedMaterial,
  selectedSystemPackId,
  onMaterialChange,
  onSystemPackChange,
  packs: packsProp,
}) => {
  const engineeringPacks = useEngineeringSystemPacks();
  const catalog = packsProp ?? engineeringPacks;

  const compatibleSystemPacks = useMemo(
    () => catalog.filter((pack) => packMatchesMaterial(pack, selectedMaterial)),
    [catalog, selectedMaterial],
  );

  const effectiveSystemPack = useMemo(() => {
    if (selectedSystemPackId && catalog.some((pack) => pack.meta.id === selectedSystemPackId)) {
      return selectedSystemPackId;
    }
    if (selectedSystemPackId) return selectedSystemPackId;
    return compatibleSystemPacks[0]?.meta.id ?? '';
  }, [selectedSystemPackId, catalog, compatibleSystemPacks]);

  const selectedPackIsInMaterialList = compatibleSystemPacks.some(
    (pack) => pack.meta.id === effectiveSystemPack,
  );
  const selectedPackInCatalog = catalog.some((pack) => pack.meta.id === effectiveSystemPack);

  // ProfileRegistry remains enrichment for systems it knows — never the pack list source.
  const materialSpec = useMemo(
    () => ProfileRegistry.getInstance().getSpecs(effectiveSystemPack),
    [effectiveSystemPack],
  );

  const selectedPack = catalog.find((pack) => pack.meta.id === effectiveSystemPack);

  return (
    <div className="space-y-3">
      <div>
        <h3 className="typography-h3 mb-2 flex items-center gap-2 text-foreground">
          <Layers size={16} />
          Material & System Pack
        </h3>

        <div className="mb-3">
          <label className="typography-label text-sm text-muted-foreground block mb-2">
            Material Type
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onMaterialChange('aluminum')}
              className={`flex-1 px-3 py-2 rounded text-sm font-medium transition-colors ${selectedMaterial === 'aluminum'
                ? 'bg-blue-600 text-white'
                : 'bg-card text-foreground hover:bg-muted'
                }`}
            >
              Aluminum
            </button>
            <button
              type="button"
              onClick={() => onMaterialChange('upvc')}
              className={`flex-1 px-3 py-2 rounded text-sm font-medium transition-colors ${selectedMaterial === 'upvc'
                ? 'bg-blue-600 text-white'
                : 'bg-card text-foreground hover:bg-muted'
                }`}
            >
              UPVC
            </button>
          </div>
        </div>

        <div>
          <label className="typography-label text-sm text-muted-foreground block mb-2">
            System Pack
          </label>
          <select
            value={effectiveSystemPack}
            onChange={(e) => onSystemPackChange(e.target.value)}
            className="w-full border border-border bg-background rounded px-2 py-1 text-sm text-foreground focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
          >
            {!selectedPackInCatalog && effectiveSystemPack && (
              <option value={effectiveSystemPack} className="bg-background text-warning">
                {effectiveSystemPack} (unavailable to this owner)
              </option>
            )}
            {selectedPackInCatalog && !selectedPackIsInMaterialList && selectedPack && (
              <option value={selectedPack.meta.id} className="bg-background text-warning">
                {selectedPack.meta.name} (other material)
              </option>
            )}
            {compatibleSystemPacks.map((pack) => (
              <option key={pack.meta.id} value={pack.meta.id} className="bg-background text-foreground">
                {pack.meta.name}
                {pack.meta.brands?.[0] ? ` (${pack.meta.brands[0]})` : ''}
              </option>
            ))}
          </select>
          {compatibleSystemPacks.length === 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              No {selectedMaterial} packs in the engineering catalog for this owner.
            </p>
          )}
        </div>

        {materialSpec && (
          <div className="mt-3 p-3 bg-blue-500/10 rounded border border-blue-500/20">
            <div className="flex items-start gap-2 mb-2">
              <Info size={14} className="text-info mt-0.5" />
              <div className="flex-1 text-xs text-info space-y-1">
                <div className="flex justify-between">
                  <span className="text-info/80">Profile Depth:</span>
                  <span className="font-medium">{materialSpec.profileDepth}mm</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-info/80">Glazing Pocket:</span>
                  <span className="font-medium">
                    {materialSpec.glazingPocket.depth}×{materialSpec.glazingPocket.width}mm
                  </span>
                </div>
                {materialSpec.thermalBreak && (
                  <div className="flex justify-between">
                    <span className="text-info/80">Thermal Break:</span>
                    <span className="font-medium">{materialSpec.thermalBreak.width}mm</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-info/80">Max Span:</span>
                  <span className="font-medium">{materialSpec.maxSpanWithoutMullion}mm</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-info/80">Corner Connection:</span>
                  <span className="font-medium">
                    {materialSpec.cornerConnection === 'miter' ? '45° Miter' :
                      materialSpec.cornerConnection === 'welded' ? 'Welded (3mm)' :
                        'Corner Key'}
                  </span>
                </div>
                {materialSpec.requiresReinforcementAbove && (
                  <div className="flex justify-between">
                    <span className="text-info/80">Reinforcement:</span>
                    <span className="font-medium">
                      Required above {materialSpec.requiresReinforcementAbove}mm
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
