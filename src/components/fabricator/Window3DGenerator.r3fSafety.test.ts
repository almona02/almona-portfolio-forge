/**
 * Guard: design-error a11y must never mount raw DOM inside the R3F scene tree.
 * (Muse FAIL: DesignErrorLiveRegion <div> → "Div is not part of the THREE namespace".)
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const sourcePath = join(dirname(fileURLToPath(import.meta.url)), 'Window3DGenerator.tsx');
const source = readFileSync(sourcePath, 'utf8');

describe('Window3DGenerator R3F DOM safety', () => {
  it('does not define DesignErrorLiveRegion (removed after Muse FAIL)', () => {
    expect(source).not.toMatch(/function DesignErrorLiveRegion/);
  });

  it('keeps design-error live region outside the real Canvas element tree', () => {
    // Real R3F mount is multi-line JSX with props — not a bare "<Canvas>" in a comment.
    const canvasIdx = source.search(/<Canvas\s+[\s\S]*?shadows=/);
    const canvasClose = source.indexOf('</Canvas>', canvasIdx);
    expect(canvasIdx).toBeGreaterThan(-1);
    expect(canvasClose).toBeGreaterThan(canvasIdx);
    const insideCanvas = source.slice(canvasIdx, canvasClose);
    expect(insideCanvas).not.toMatch(/role="alert"/);
    expect(insideCanvas).not.toMatch(/design errors detected/);
    expect(insideCanvas).not.toMatch(/<div className="sr-only"/);

    const beforeCanvas = source.slice(0, canvasIdx);
    expect(beforeCanvas).toMatch(/design errors detected/);
    expect(beforeCanvas).toMatch(/role="alert"/);
  });
});
