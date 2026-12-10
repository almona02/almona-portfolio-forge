/**
 * Material matching for system packs in the drafting sidebar.
 * Prefer pack metadata/category over brittle ID substrings so custom packs stay visible.
 */

import type { SystemPack } from '@/types/fabricator';
import type { MaterialType } from './types/materialAware';

const UPVC_TOKENS = [
  'upvc',
  'u-pvc',
  'pvc',
  'wintech',
  'kompen',
  'veka',
  'rehau',
  'emapen',
  'foxywin',
];

export function packLooksUpvc(pack: SystemPack): boolean {
  const category = `${pack.meta.category ?? ''} ${pack.category ?? ''}`.toLowerCase();
  if (category.includes('upvc') || category.includes('pvc')) return true;
  if (category.includes('aluminum') || category.includes('aluminium')) return false;

  const haystack = [
    pack.meta.id,
    pack.meta.name,
    ...(pack.meta.brands ?? []),
    pack.brand ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return UPVC_TOKENS.some((token) => haystack.includes(token));
}

export function packMatchesMaterial(pack: SystemPack, material: MaterialType): boolean {
  return material === 'upvc' ? packLooksUpvc(pack) : !packLooksUpvc(pack);
}
