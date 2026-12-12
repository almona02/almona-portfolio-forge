/**
 * ThermalEngine.ts
 * Physics engine for calculating Window U-Values (Uw) based on ISO 10077-1.
 * Essential for Green Building / LEED certifications.
 *
 * FP-029 W1-D: require finite positive dimensions; reject negative-perimeter geometry.
 */

export interface ThermalParams {
    Ag: number; // Area of Glass (m2)
    Af: number; // Area of Frame (m2)
    Ug: number; // U-value of Glass (W/m2K)
    Uf: number; // U-value of Frame (W/m2K)
    Lg: number; // Perimeter of Glass (m) (Linear thermal bridge)
    Psi: number; // Psi-value of spacer (W/mK)
}

export type DimensionEstimate = {
    Ag: number;
    Af: number;
    Lg: number;
};

export type DimensionEstimateResult =
    | { ok: true; value: DimensionEstimate; kind: 'derived' | 'estimate' }
    | { ok: false; reason: string };

function isFinitePositive(n: number): boolean {
    return Number.isFinite(n) && n > 0;
}

export class ThermalEngine {
    /**
     * Calculates the overall Window U-Value (Uw).
     * Formula: Uw = (Ag*Ug + Af*Uf + Lg*Psi) / (Ag + Af)
     * Rejects non-finite or negative geometry/property inputs (W1-D).
     */
    static calculateUw(params: ThermalParams): number {
        const { Ag, Af, Ug, Uf, Lg, Psi } = params;

        for (const [name, value] of Object.entries({ Ag, Af, Ug, Uf, Lg, Psi })) {
            if (!Number.isFinite(value) || value < 0) {
                throw new Error(`ThermalEngine.calculateUw: ${name} must be finite and >= 0`);
            }
        }

        const totalArea = Ag + Af;
        if (!(totalArea > 0)) {
            throw new Error('ThermalEngine.calculateUw: Ag + Af must be > 0');
        }

        const heatTransfer_Glass = Ag * Ug;
        const heatTransfer_Frame = Af * Uf;
        const heatTransfer_Edge = Lg * Psi;

        const totalHeatTransfer = heatTransfer_Glass + heatTransfer_Frame + heatTransfer_Edge;
        const Uw = totalHeatTransfer / totalArea;

        return parseFloat(Uw.toFixed(2));
    }

    /**
     * Estimate Ag/Af/Lg from overall dimensions.
     * Fails closed when dimensions are not finite positive or when the frame
     * face would produce a negative glass perimeter (2f >= min(w,h)).
     */
    static estimateFromDimensions(
        widthMm: number,
        heightMm: number,
        frameFaceWidthMm: number,
    ): DimensionEstimateResult {
        if (!isFinitePositive(widthMm) || !isFinitePositive(heightMm) || !isFinitePositive(frameFaceWidthMm)) {
            return {
                ok: false,
                reason: 'Width, height, and frame face width must be finite and positive.',
            };
        }

        const w = widthMm / 1000; // m
        const h = heightMm / 1000; // m
        const f = frameFaceWidthMm / 1000; // m

        // Negative-perimeter geometry when frame eats the clear opening.
        if (2 * f >= Math.min(w, h)) {
            return {
                ok: false,
                reason:
                    `Frame face width ${frameFaceWidthMm} mm produces a negative glass perimeter ` +
                    `for ${widthMm}×${heightMm} mm — geometry rejected.`,
            };
        }

        const totalArea = w * h;
        // Af ~= 2*w*f + 2*h*f - 4*f^2
        const Af = (2 * w * f) + (2 * h * f) - (4 * f * f);
        const Ag = totalArea - Af;
        // Lg = 2*(w-2f) + 2*(h-2f)
        const Lg = 2 * (w - 2 * f) + 2 * (h - 2 * f);

        if (!(Ag > 0) || !(Af > 0) || !(Lg > 0)) {
            return {
                ok: false,
                reason: 'Derived glass/frame areas or perimeter are not positive.',
            };
        }

        return {
            ok: true,
            kind: 'estimate',
            value: {
                Ag: parseFloat(Ag.toFixed(4)),
                Af: parseFloat(Af.toFixed(4)),
                Lg: parseFloat(Lg.toFixed(4)),
            },
        };
    }
}
