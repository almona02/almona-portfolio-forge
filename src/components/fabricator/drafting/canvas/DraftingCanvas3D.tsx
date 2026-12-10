import { Bounds, Environment, Grid, OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import React, { useMemo } from 'react';
import { mmToM } from '@/lib/3d/layoutGeometryHelpers';
import { ProfileRegistry } from '../services/ProfileRegistry';
import type { Rectangle } from '../types/drafting';

interface DraftingCanvas3DProps {
    rectangles: Rectangle[];
    systemId: string;
}

/** Convert drafting mm sizes into Three.js meters (shared with Window3DGenerator). */
export function draftingRectToMeters(rect: Pick<Rectangle, 'width' | 'height' | 'x' | 'y'>): {
    widthM: number;
    heightM: number;
    xM: number;
    yM: number;
} {
    const width = typeof rect.width === 'number' && rect.width > 0 ? rect.width : 600;
    const height = typeof rect.height === 'number' && rect.height > 0 ? rect.height : 1200;
    const rx = typeof rect.x === 'number' ? rect.x : 0;
    const ry = typeof rect.y === 'number' ? rect.y : 0;
    return {
        widthM: mmToM(width),
        heightM: mmToM(height),
        xM: mmToM(rx + width / 2),
        yM: -mmToM(ry + height / 2),
    };
}

const FrameMember3D = ({
    position,
    size,
}: {
    position: [number, number, number],
    size: [number, number, number],
}) => {
    return (
        <mesh position={position}>
            <boxGeometry args={size} />
            <meshStandardMaterial
                color="#e2e8f0"
                roughness={0.3}
                metalness={0.8}
            />
        </mesh>
    );
};

const WindowUnit3D = ({ rect, systemId }: { rect: Rectangle, systemId: string }) => {
    const profileSpec = useMemo(() => ProfileRegistry.getInstance().getSpecs(systemId) || {} as Record<string, unknown>, [systemId]);
    const { widthM, heightM, xM, yM } = draftingRectToMeters(rect);
    const frameWidth = mmToM(Number(profileSpec.frameWidth ?? profileSpec.profileDepth ?? 50));
    const frameDepth = mmToM(Number(profileSpec.frameDepth ?? profileSpec.profileDepth ?? 60));

    const topPos: [number, number, number] = [xM, yM + heightM / 2 - frameWidth / 2, 0];
    const topSize: [number, number, number] = [widthM, frameWidth, frameDepth];
    const botPos: [number, number, number] = [xM, yM - heightM / 2 + frameWidth / 2, 0];
    const botSize: [number, number, number] = [widthM, frameWidth, frameDepth];
    const leftPos: [number, number, number] = [xM - widthM / 2 + frameWidth / 2, yM, 0];
    const rightPos: [number, number, number] = [xM + widthM / 2 - frameWidth / 2, yM, 0];
    const glassThickness = mmToM(5);

    return (
        <group>
            <FrameMember3D position={topPos} size={topSize} />
            <FrameMember3D position={botPos} size={botSize} />
            <FrameMember3D position={leftPos} size={[frameWidth, heightM - 2 * frameWidth, frameDepth]} />
            <FrameMember3D position={rightPos} size={[frameWidth, heightM - 2 * frameWidth, frameDepth]} />
            <mesh position={[xM, yM, 0]}>
                <boxGeometry args={[widthM - 2 * frameWidth, heightM - 2 * frameWidth, glassThickness]} />
                <meshPhysicalMaterial
                    color="#a5f3fc"
                    transparent
                    opacity={0.3}
                    transmission={0.9}
                    roughness={0}
                    metalness={0}
                    thickness={glassThickness}
                />
            </mesh>
        </group>
    );
};

export const DraftingCanvas3D: React.FC<DraftingCanvas3DProps> = ({
    rectangles,
    systemId
}) => {
    const validRects = useMemo(() =>
        rectangles.filter(
            r => typeof r.width === 'number' && r.width > 0 && typeof r.height === 'number' && r.height > 0
        ),
        [rectangles]
    );

    const boundsKey = useMemo(
        () => validRects.map((r) => `${r.id ?? ''}:${r.width}x${r.height}`).join('|'),
        [validRects],
    );

    return (
        <div className="w-full h-full bg-background relative">
            <Canvas
                shadows
                dpr={[1, 1.5]}
                frameloop="demand"
                camera={{ position: [0, 0, 3], fov: 50 }}
            >
                <OrbitControls makeDefault enableDamping dampingFactor={0.1} />
                <Environment preset="city" />
                <ambientLight intensity={0.55} />
                <directionalLight position={[4, 6, 4]} intensity={1.1} castShadow />

                <Bounds key={boundsKey} fit clip observe margin={1.2}>
                    <group>
                        {validRects.map((rect, index) => (
                            <WindowUnit3D key={rect.id ?? `rect-${index}`} rect={rect} systemId={systemId} />
                        ))}
                    </group>
                </Bounds>

                <Grid
                    infiniteGrid
                    fadeDistance={20}
                    sectionSize={1}
                    cellSize={0.1}
                    sectionColor="#475569"
                    cellColor="#1e293b"
                />
            </Canvas>
            <div className="absolute bottom-4 left-4 bg-black/50 p-2 rounded text-xs text-foreground backdrop-blur">
                <p>Orbit: Left Click | Pan: Right Click | Zoom: Scroll</p>
                <p>Simple preview — apply a sash template for full Window3D fidelity</p>
            </div>
        </div>
    );
};
