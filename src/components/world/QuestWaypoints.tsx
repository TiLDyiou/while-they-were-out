import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  dioramaZonesRef,
  storyActorsRef,
  useGameStore,
  type ZoneId,
} from '../../stores/useGameStore';

const ZONE_ORDER: readonly ZoneId[] = ['mageCorner', 'railPond', 'snowfield'];
const MAX_CHEVRONS = 14;
const MAX_TOTAL_CHEVRONS = ZONE_ORDER.length * MAX_CHEVRONS;
const CHEVRON_SPACING = 2.6;
const DUMMY = new THREE.Object3D();
const TMP_COLOR = new THREE.Color();

interface TrailSample {
  x: number;
  z: number;
  yaw: number;
}

function sampleSmoothCurve(
  pts: ReadonlyArray<readonly [number, number]>,
  spacing: number,
  maxCount: number
): TrailSample[] {
  if (pts.length < 2) return [];
  const curve = new THREE.CatmullRomCurve3(
    pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
    0.5
  );
  const totalLen = curve.getLength();
  if (totalLen < 0.05) return [];
  const count = Math.min(maxCount, Math.max(2, Math.floor(totalLen / spacing) + 1));
  const out: TrailSample[] = [];
  for (let i = 0; i < count; i++) {
    const u = count === 1 ? 0 : i / (count - 1);
    const p = curve.getPointAt(u);
    const tan = curve.getTangentAt(u);
    out.push({ x: p.x, z: p.z, yaw: Math.atan2(tan.x, tan.z) });
  }
  return out;
}

const ZONE_COLORS: Record<ZoneId, { color: string; emissive: string; base: THREE.Color }> = {
  snowfield: { color: '#7dd3fc', emissive: '#38bdf8', base: new THREE.Color('#56c8ff') },
  mageCorner: { color: '#fde047', emissive: '#f59e0b', base: new THREE.Color('#ffcb3d') },
  railPond: { color: '#86efac', emissive: '#22c55e', base: new THREE.Color('#4ade80') },
};

export function QuestWaypoints() {
  const gameMode = useGameStore((s) => s.gameMode);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const freezeActive = useGameStore((s) => s.freezeActive);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);
  const zonesDone = useGameStore((s) => s.zonesDone);
  const zoneBranches = useGameStore((s) => s.zoneBranches);
  const giftsMissingDiscovered = useGameStore((s) => s.giftsMissingDiscovered);
  const missionGuide = useGameStore((s) => s.missionGuide);

  const chevronInstRef = useRef<THREE.InstancedMesh | null>(null);
  const beaconRefs = useRef<Array<THREE.Group | null>>([]);
  const treeBeaconRef = useRef<THREE.Group | null>(null);
  const trailCacheRef = useRef<Record<string, TrailSample[]>>({});
  const idleHiddenRef = useRef(false);

  const { chevronGeo, chevronMat } = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.72);
    shape.lineTo(0.76, -0.22);
    shape.lineTo(0.38, -0.22);
    shape.lineTo(0, 0.24);
    shape.lineTo(-0.38, -0.22);
    shape.lineTo(-0.76, -0.22);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0.04, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      toneMapped: false,
    });
    return { chevronGeo: geo, chevronMat: mat };
  }, []);

  useEffect(() => {
    return () => {
      chevronGeo.dispose();
      chevronMat.dispose();
    };
  }, [chevronGeo, chevronMat]);

  useFrame((state) => {
    const zones = dioramaZonesRef.current;
    const allZonesDone =
      zonesDone.mageCorner && zonesDone.railPond && zonesDone.snowfield && giftsMissingDiscovered;
    const show =
      !allZonesDone &&
      gameMode === 'play' &&
      activeCutscene === null &&
      missionGuide === null &&
      !freezeActive &&
      !sandboxFreezeActive &&
      !!zones;

    const inst = chevronInstRef.current;
    if (!show) {
      if (!idleHiddenRef.current) {
        idleHiddenRef.current = true;
        if (treeBeaconRef.current) treeBeaconRef.current.visible = false;
        if (inst) {
          inst.count = 0;
          inst.visible = false;
        }
        for (let i = 0; i < ZONE_ORDER.length; i++) {
          const b = beaconRefs.current[i];
          if (b) b.visible = false;
        }
      }
      return;
    }
    idleHiddenRef.current = false;

    const t = state.clock.elapsedTime;

    const isZoneUnlocked = (id: ZoneId) => {
      if (id === 'mageCorner') return true;
      if (id === 'railPond') return zonesDone.mageCorner;
      return zonesDone.mageCorner && zonesDone.railPond && giftsMissingDiscovered;
    };

    if (treeBeaconRef.current) {
      const showTreeNudge = show && zonesDone.mageCorner && zonesDone.railPond && !giftsMissingDiscovered;
      treeBeaconRef.current.visible = showTreeNudge;
      if (showTreeNudge) {
        treeBeaconRef.current.position.set(0, 7.4 + Math.sin(t * 3.2) * 0.28, 0);
        treeBeaconRef.current.rotation.y = t * 1.6;
      }
    }

    let instCount = 0;
    for (let i = 0; i < ZONE_ORDER.length; i++) {
      const id = ZONE_ORDER[i];
      const active = show && isZoneUnlocked(id) && !zonesDone[id] && zoneBranches[id] === null;
      const beacon = beaconRefs.current[i];

      if (!active || !zones) {
        if (beacon) beacon.visible = false;
        continue;
      }

      const zc = zones[id];
      const giver = storyActorsRef.current.find(
        (a) => a.zoneId === id && a.id.startsWith('story_')
      );
      const bx = giver ? giver.x : zc.x;
      const bz = giver ? giver.z : zc.z;

      const cacheKey = `${id}:${zc.slot}:${Math.round(bx)}:${Math.round(bz)}`;
      let samples = trailCacheRef.current[cacheKey];
      if (!samples) {
        if (zc.slot === 'ne_corner') {
          const endX = bx - 2.6;
          const endZ = bz + 2.4;
          samples = sampleSmoothCurve(
            [
              [0, -9.2],
              [0, -15.6],
              [4.8, -19.6],
              [18.8, -19.6],
              [endX, endZ],
            ],
            CHEVRON_SPACING,
            MAX_CHEVRONS
          );
        } else {
          const len = Math.hypot(zc.x, zc.z) || 1;
          const dirX = zc.x / len;
          const dirZ = zc.z / len;
          samples = sampleSmoothCurve(
            [
              [dirX * 9.0, dirZ * 9.0],
              [dirX * Math.max(12.0, len - 4.2), dirZ * Math.max(12.0, len - 4.2)],
            ],
            CHEVRON_SPACING,
            MAX_CHEVRONS
          );
        }
        trailCacheRef.current[cacheKey] = samples;
      }

      const baseCol = ZONE_COLORS[id].base;
      if (inst) {
        for (let k = 0; k < samples.length && instCount < MAX_TOTAL_CHEVRONS; k++) {
          const sp = samples[k];
          const wave = 0.5 + 0.5 * Math.sin(t * 5.2 - k * 0.72);
          const pulseScale = 0.92 + wave * 0.2;
          DUMMY.position.set(sp.x, 0.095, sp.z);
          DUMMY.rotation.set(0, sp.yaw, 0);
          DUMMY.scale.set(pulseScale, 1, pulseScale);
          DUMMY.updateMatrix();
          inst.setMatrixAt(instCount, DUMMY.matrix);
          TMP_COLOR.copy(baseCol).multiplyScalar(0.85 + wave * 1.15);
          inst.setColorAt(instCount, TMP_COLOR);
          instCount += 1;
        }
      }

      if (beacon) {
        beacon.visible = true;
        beacon.position.set(bx, 3.55 + Math.sin(t * 3.4 + i) * 0.22, bz);
        beacon.rotation.y = t * 1.8 + i;
      }
    }

    if (inst) {
      inst.count = instCount;
      inst.visible = instCount > 0;
      if (instCount > 0) {
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
    }
  });

  return (
    <group name="quest-waypoints">
      <instancedMesh
        ref={chevronInstRef}
        args={[chevronGeo, chevronMat, MAX_TOTAL_CHEVRONS]}
        frustumCulled={false}
        visible={false}
      />

      {ZONE_ORDER.map((id, i) => {
        const pal = ZONE_COLORS[id];
        return (
          <group
            key={id}
            ref={(el) => {
              beaconRefs.current[i] = el;
            }}
            visible={false}
          >
            <mesh rotation={[Math.PI, 0, 0]}>
              <coneGeometry args={[0.56, 1.15, 4]} />
              <meshStandardMaterial
                color={pal.color}
                emissive={pal.emissive}
                emissiveIntensity={2.6}
                roughness={0.25}
              />
            </mesh>
          </group>
        );
      })}

      <group ref={treeBeaconRef} visible={false}>
        <mesh rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.78, 1.55, 4]} />
          <meshStandardMaterial
            color="#fde047"
            emissive="#f59e0b"
            emissiveIntensity={2.6}
            roughness={0.25}
          />
        </mesh>
      </group>
    </group>
  );
}
