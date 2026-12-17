/**
 * Hardware Placeholder System
 * 
 * Provides simple box geometries for hardware components (handles, hinges, locks)
 * positioned using absolute coordinates from Egyptian manufacturing standards.
 * 
 * This is a pragmatic MVP approach - hardware is represented as simple boxes
 * with correct positioning rather than detailed 3D models.
 */

import { partRefKey } from '@/lib/fabricator/assembly/partRef';
import { normalizeOpeningType } from '@/lib/fabricator/openingType';
import {
  isDoorUnit,
  isOperableLeaf,
  isSlidingLeaf,
  resolveCellBounds,
} from './layoutGeometryHelpers';
import { WindowUnit } from '@/types/fabricator';
import { BoxGeometry, BufferGeometry, Vector3 } from 'three';

export interface HardwarePlaceholder {
  geometry: BufferGeometry;
  position: Vector3;
  type: 'handle' | 'hinge' | 'lock' | 'roller';
  label: string;
  userData?: Record<string, any>;
}

export interface HardwarePosition {
  x?: number | string; // Absolute position or expression like 'sash_right_edge-0.03'
  y?: number | string; // Absolute position or expression like 'sash_height/2'
  z?: number | string;
}

/**
 * Standard hardware dimensions (in meters)
 */
export const HARDWARE_DIMENSIONS = {
  handle: {
    width: 0.02,   // 20mm
    height: 0.12,  // 120mm
    depth: 0.015  // 15mm
  },
  hinge: {
    width: 0.01,   // 10mm
    height: 0.08,  // 80mm
    depth: 0.02    // 20mm
  },
  lock: {
    width: 0.015,  // 15mm
    height: 0.03,  // 30mm
    depth: 0.01    // 10mm
  },
  roller: {
    width: 0.025,  // 25mm
    height: 0.025, // 25mm
    depth: 0.02    // 20mm
  }
};

/**
 * Standard hardware colors (dark metallic)
 */
export const HARDWARE_COLORS = {
  handle: 0x2d2d2d,  // Dark gray
  hinge: 0x555555,   // Medium gray
  lock: 0x3a3a3a,    // Dark gray
  roller: 0x444444   // Medium-dark gray
};

/**
 * Generate hardware placeholders for a window unit
 * 
 * @param windowUnit The window unit to generate hardware for
 * @returns Array of hardware placeholder objects
 */
export function generateHardwarePlaceholders(windowUnit: WindowUnit): HardwarePlaceholder[] {
  const placeholders: HardwarePlaceholder[] = [];
  
  if (!windowUnit.grid || !windowUnit.grid.cells) {
    return placeholders;
  }
  
  const width = windowUnit.overallWidth / 1000; // Convert mm to meters
  const height = windowUnit.overallHeight / 1000;
  // Saved sliding designs often store operable cells as plain 'sash' (e.g. CALUMINIUM PS
  // 2-sash saves); the opening type of the unit decides sliding vs casement hardware.
  const unitIsSliding = normalizeOpeningType(windowUnit.type, windowUnit.grid) === 'sliding';
  // Deterministic occurrence index per (cell, hardware type) → assembly part ref.
  const refFor = (cellId: string, type: HardwarePlaceholder['type'], index: number) =>
    partRefKey({ kind: 'hardware', cellId, placement: type, index });
  
  const door = isDoorUnit(windowUnit);
  // Process each cell
  windowUnit.grid.cells.forEach((cell, _index) => {
    if (cell.type === 'empty') return;
    
    const isOperable = isOperableLeaf(cell);
    const isSliding = isOperable && (isSlidingLeaf(cell, windowUnit) || unitIsSliding);
    const isCasement = isOperable && !isSliding;
    
    // Calculate cell dimensions using proportional grid (colWidths/rowHeights)
    const grid = windowUnit.grid;
    const cols = grid?.cols || 1;
    const rows = grid?.rows || 1;
    const colWidths = grid?.colWidths && grid.colWidths.length === cols
      ? grid.colWidths
      : Array(cols).fill(1);
    const rowHeights = grid?.rowHeights && grid.rowHeights.length === rows
      ? grid.rowHeights
      : Array(rows).fill(1);
    
    // Calculate proportional sizes
    const colTotal = colWidths.reduce((a, b) => a + b, 0) || cols;
    const rowTotal = rowHeights.reduce((a, b) => a + b, 0) || rows;
    const colSizes = colWidths.map((v) => (v / colTotal) * width);
    const rowSizes = rowHeights.map((v) => (v / rowTotal) * height);
    
    // Calculate column/row start positions
    const colStarts: number[] = [];
    const rowStarts: number[] = [];
    colSizes.reduce((acc, w) => {
      colStarts.push(acc);
      return acc + w;
    }, -width / 2);
    rowSizes.reduce((acc, h) => {
      rowStarts.push(acc);
      return acc - h; // Subtract because we're going DOWN from top
    }, height / 2);
    
    const bounds = resolveCellBounds(cell, colStarts, rowStarts, colSizes, rowSizes);
    if (!bounds) return;
    const { width: cellW, height: cellH, centerX: cellX, centerY: cellY } = bounds;
    // Door handles sit ~1050 mm above finished floor (Egyptian residential standard).
    const doorHandleY = -height / 2 + Math.min(1.05, Math.max(0.9, cellH * 0.45));
    
    if (isSliding) {
      // Sliding windows: rollers at bottom, handle on meeting stile
      const rollerGeom = new BoxGeometry(
        HARDWARE_DIMENSIONS.roller.width,
        HARDWARE_DIMENSIONS.roller.height,
        HARDWARE_DIMENSIONS.roller.depth
      );
      // Two rollers per sash (left and right); doors get heavier visual spacing
      const rollerX1 = cellX - cellW / 4;
      const rollerX2 = cellX + cellW / 4;
      const rollerY = cellY - cellH / 2 + HARDWARE_DIMENSIONS.roller.height / 2;
      const rollerZ = 0.01; // Slightly above frame
      
      placeholders.push({
        geometry: rollerGeom,
        position: new Vector3(rollerX1, rollerY, rollerZ),
        type: 'roller',
        label: door ? 'Heavy Roller' : 'Roller',
        userData: { cellId: cell.id, partRef: refFor(cell.id, 'roller', 0) }
      });
      
      placeholders.push({
        geometry: rollerGeom.clone(),
        position: new Vector3(rollerX2, rollerY, rollerZ),
        type: 'roller',
        label: door ? 'Heavy Roller' : 'Roller',
        userData: { cellId: cell.id, partRef: refFor(cell.id, 'roller', 1) }
      });
      
      // Handle on the meeting-stile side (towards the window centre)
      const handleGeom = new BoxGeometry(
        HARDWARE_DIMENSIONS.handle.width,
        HARDWARE_DIMENSIONS.handle.height,
        HARDWARE_DIMENSIONS.handle.depth
      );
      const towardsCentre = cellX <= 0 ? 1 : -1;
      const handleX = cellX + towardsCentre * (cellW / 2 - HARDWARE_DIMENSIONS.handle.depth / 2 - HARDWARE_DIMENSIONS.handle.width);
      const handleY = door ? doorHandleY : cellY;
      const handleZ = 0.01;
      
      placeholders.push({
        geometry: handleGeom,
        position: new Vector3(handleX, handleY, handleZ),
        type: 'handle',
        label: 'Handle',
        userData: { cellId: cell.id, partRef: refFor(cell.id, 'handle', 0) }
      });

      // Sliding lock sits on the meeting stile below the handle.
      const slidingLockGeom = new BoxGeometry(
        HARDWARE_DIMENSIONS.lock.width,
        HARDWARE_DIMENSIONS.lock.height,
        HARDWARE_DIMENSIONS.lock.depth
      );
      placeholders.push({
        geometry: slidingLockGeom,
        position: new Vector3(handleX, handleY - HARDWARE_DIMENSIONS.handle.height, handleZ),
        type: 'lock',
        label: 'Lock',
        userData: { cellId: cell.id, partRef: refFor(cell.id, 'lock', 0) }
      });
      
    } else if (isCasement) {
      // Casement windows: hinges position depends on opening direction
      // Opening right = hinges on RIGHT side (attached to right frame)
      // Opening left = hinges on LEFT side (attached to left frame)
      // Standard: 2 hinges per sash (top and bottom) - these are the pivot reference
      const hingeGeom = new BoxGeometry(
        HARDWARE_DIMENSIONS.hinge.width,
        HARDWARE_DIMENSIONS.hinge.height,
        HARDWARE_DIMENSIONS.hinge.depth
      );
      
      // Get opening direction from cell (each sash has its own opening direction)
      const openingDirection = (cell as any)?.openingDirection || 'right';
      
      // Hinge positions: top and bottom (150mm from top)
      const hingeZ = 0.01;
      
      // CRITICAL: Hinges on the side where sash is attached (this is the pivot reference)
      // Opening right → hinges on RIGHT side (sash attached to right frame/transom)
      // Opening left → hinges on LEFT side (sash attached to left frame/transom)
      let hingeX: number;
      if (openingDirection === 'right') {
        // Opening right: hinges on RIGHT edge (sash attached to right frame/transom)
        hingeX = cellX + cellW / 2 - HARDWARE_DIMENSIONS.hinge.depth / 2;
      } else {
        // Opening left: hinges on LEFT edge (sash attached to left frame/transom)
        hingeX = cellX - cellW / 2 + HARDWARE_DIMENSIONS.hinge.depth / 2;
      }
      
      // Top hinge (150mm from top)
      placeholders.push({
        geometry: hingeGeom,
        position: new Vector3(hingeX, cellY + cellH / 2 - 0.15, hingeZ),
        type: 'hinge',
        label: `Hinge (Top) - ${openingDirection} opening`,
        userData: { cellId: cell.id, openingDirection, partRef: refFor(cell.id, 'hinge', 0) } // Store for animation reference
      });
      
      // Bottom hinge (150mm from bottom)
      placeholders.push({
        geometry: hingeGeom.clone(),
        position: new Vector3(hingeX, cellY - cellH / 2 + 0.15, hingeZ),
        type: 'hinge',
        label: `Hinge (Bottom) - ${openingDirection} opening`,
        userData: { cellId: cell.id, openingDirection, partRef: refFor(cell.id, 'hinge', 1) } // Store for animation reference
      });

      // Tall balcony / french door leaves get a third centre hinge.
      if (door || cellH >= 1.8) {
        placeholders.push({
          geometry: hingeGeom.clone(),
          position: new Vector3(hingeX, cellY, hingeZ),
          type: 'hinge',
          label: `Hinge (Middle) - ${openingDirection} opening`,
          userData: { cellId: cell.id, openingDirection, partRef: refFor(cell.id, 'hinge', 2) },
        });
      }
      
      // Handle on opposite side from hinges (where you grab to open)
      const handleGeom = new BoxGeometry(
        HARDWARE_DIMENSIONS.handle.width,
        HARDWARE_DIMENSIONS.handle.height,
        HARDWARE_DIMENSIONS.handle.depth
      );
      let handleX: number;
      if (openingDirection === 'right') {
        // Opening right: handle on LEFT side (opposite from hinges)
        handleX = cellX - cellW / 2 + HARDWARE_DIMENSIONS.handle.depth / 2;
      } else {
        // Opening left: handle on RIGHT side (opposite from hinges)
        handleX = cellX + cellW / 2 - HARDWARE_DIMENSIONS.handle.depth / 2;
      }
      const handleY = door ? doorHandleY : cellY;
      const handleZ = 0.01;
      
      placeholders.push({
        geometry: handleGeom,
        position: new Vector3(handleX, handleY, handleZ),
        type: 'handle',
        label: 'Handle',
        userData: { cellId: cell.id, partRef: refFor(cell.id, 'handle', 0) }
      });
      
      // Lock at center bottom
      const lockGeom = new BoxGeometry(
        HARDWARE_DIMENSIONS.lock.width,
        HARDWARE_DIMENSIONS.lock.height,
        HARDWARE_DIMENSIONS.lock.depth
      );
      const lockX = cellX;
      const lockY = cellY - cellH / 2 + 0.05; // 50mm from bottom
      const lockZ = 0.01;
      
      placeholders.push({
        geometry: lockGeom,
        position: new Vector3(lockX, lockY, lockZ),
        type: 'lock',
        label: 'Lock',
        userData: { cellId: cell.id, partRef: refFor(cell.id, 'lock', 0) }
      });
    }
  });

  // Drafting / ledger accessories without a mesh stay visible as labelled unmodelled markers
  // instead of being silently omitted (FP-028 credibility).
  const savedHardware = Array.isArray(windowUnit.hardware) ? windowUnit.hardware : [];
  savedHardware.forEach((item, index) => {
    const type = String(item.type ?? '').toLowerCase();
    if (!type || type === 'handle' || type === 'hinge' || type === 'lock' || type === 'roller') {
      return;
    }
    const marker = new BoxGeometry(0.02, 0.02, 0.02);
    placeholders.push({
      geometry: marker,
      position: new Vector3(0, height / 2 - 0.05 - index * 0.03, 0.04),
      type: 'lock',
      label: `Unmodelled: ${item.name || item.type || 'accessory'}`,
      userData: {
        unmodelled: true,
        reason: 'No mesh for accessory SKU',
        partRef: partRefKey({
          kind: 'hardware',
          cellId: null,
          placement: type || 'accessory',
          index,
        }),
      },
    });
  });
  
  return placeholders;
}

/**
 * Get material color for hardware type
 */
export function getHardwareColor(type: HardwarePlaceholder['type']): number {
  return HARDWARE_COLORS[type] || 0x444444;
}
