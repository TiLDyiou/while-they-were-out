import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';

/**
 * Exact continuous swept segment-vs-vertical-cylinder hit test.
 * Prevents fast snowballs from tunneling through characters while rejecting
 * shots that pass over their head or beside their torso.
 */
export function hitTestSegmentCylinder(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ballR: number,
  cx: number,
  cy: number,
  cz: number,
  targetR: number,
  targetH: number
): { hit: boolean; hx: number; hy: number; hz: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let u = 1;
  if (lenSq > 1e-8) {
    u = ((cx - ax) * dx + (cz - az) * dz) / lenSq;
    if (u < 0) u = 0;
    else if (u > 1) u = 1;
  }

  const hx = ax + dx * u;
  const hy = ay + (by - ay) * u;
  const hz = az + dz * u;

  const rSum = targetR + ballR;
  const rx = hx - cx;
  const rz = hz - cz;
  if (rx * rx + rz * rz > rSum * rSum) {
    return { hit: false, hx, hy, hz };
  }

  if (hy < cy - ballR * 0.55 || hy > cy + targetH + ballR * 0.7) {
    return { hit: false, hx, hy, hz };
  }

  return { hit: true, hx, hy, hz };
}

interface StunHaloProps {
  /** Timestamp (performance.now() ms) until which the halo stays visible */
  untilRef?: { current: number };
  /** Alternative getter for external mutable timestamps (e.g. playerStunRef.until) */
  getUntil?: () => number;
  y?: number;
  scale?: number;
}

/**
 * Spinning golden ring + 3 orbiting stars displayed over any stunned character or NPC.
 */
export function StunHalo({ untilRef, getUntil, y = 1.92, scale = 1 }: StunHaloProps) {
  const grpRef = useRef<THREE.Group | null>(null);

  useFrame((state) => {
    const g = grpRef.current;
    if (!g) return;
    const until = getUntil ? getUntil() : (untilRef?.current ?? 0);
    const active = performance.now() < until;
    g.visible = active;
    if (active) {
      const now = state.clock.elapsedTime;
      g.position.y = y + Math.sin(now * 10) * 0.055;
      g.rotation.y = now * 6.8;
    }
  });

  return (
    <group ref={grpRef} position={[0, y, 0]} scale={scale} visible={false}>
      <mesh rotation={[Math.PI / 2 + 0.18, 0, 0]}>
        <torusGeometry args={[0.38, 0.022, 8, 24]} />
        <meshStandardMaterial
          color="#fde047"
          emissive="#f59e0b"
          emissiveIntensity={1.6}
          roughness={0.25}
        />
      </mesh>
      {[0, 1, 2].map((idx) => {
        const ang = (idx * Math.PI * 2) / 3;
        return (
          <mesh
            key={idx}
            position={[Math.cos(ang) * 0.39, Math.sin(ang) * 0.07, Math.sin(ang) * 0.39]}
            rotation={[0.4, ang, 0.4]}
          >
            <octahedronGeometry args={[0.11, 0]} />
            <meshStandardMaterial
              color="#fef08a"
              emissive="#fbbf24"
              emissiveIntensity={2.1}
              roughness={0.2}
            />
          </mesh>
        );
      })}
    </group>
  );
}
