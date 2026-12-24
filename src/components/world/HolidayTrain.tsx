import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { MODEL_URLS } from '../../config/world';
import {
  activeTrainCarsRef,
  trainRideAnchorRef,
  useGameStore,
} from '../../stores/useGameStore';
import type { ChunkData } from '../../utils/chunkGenerator';
import {
  createRadialGlowTexture,
  extractMergedGeometry,
  extractSplitKayKitGeometry,
} from '../../utils/geometryUtils';
import { sampleRailLoop, setCustomRailGridPath } from '../../utils/railNetwork';

interface HolidayTrainProps {
  chunks: ChunkData[];
}

const TRAIN_SCALE = 2.18;
// Tight bumper-to-bumper spacing scaled proportionally to TRAIN_SCALE = 2.18
const CAR_SPACING_M = [0, 1.84, 3.55, 5.26] as const;
// Exact scaled half-extents [hx, hy, hz, cy] for solid train car colliders
const CAR_COLLIDERS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.52, 0.77, 0.94, 0.77],
  [0.52, 0.65, 0.73, 0.65],
  [0.52, 0.61, 0.73, 0.61],
  [0.52, 0.80, 0.73, 0.80],
];
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const tmpTrainQuat = new THREE.Quaternion();
const COUPLER_COUNT = 3;
const STEAM_COUNT = 28;

export function HolidayTrain(_props: HolidayTrainProps) {
  const gameMode = useGameStore((s) => s.gameMode);
  const quality = useGameStore((s) => s.quality);
  const trainDone = useGameStore((s) => s.zonesDone.railPond);
  const trainBoostUntil = useGameStore((s) => s.trainBoostUntil);
  const freezeActive = useGameStore((s) => s.freezeActive);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);
  const trainRunning = (gameMode === 'title' || trainDone) && !freezeActive && !sandboxFreezeActive;

  const locoGltf = useGLTF(MODEL_URLS.kkTrainLoco);
  const coalGltf = useGLTF(MODEL_URLS.kkTrainCoal);
  const wagonGltf = useGLTF(MODEL_URLS.kkTrainEmpty);
  const presentsGltf = useGLTF(MODEL_URLS.kkTrainPresents);

  const assets = useMemo(() => {
    const loco = extractSplitKayKitGeometry(locoGltf.scene);
    const coal = extractMergedGeometry(coalGltf.scene);
    const wagon = extractMergedGeometry(wagonGltf.scene);
    const presents = extractMergedGeometry(presentsGltf.scene);

    const steamPos = new Float32Array(STEAM_COUNT * 3);
    const steamGeo = new THREE.BufferGeometry();
    steamGeo.setAttribute('position', new THREE.BufferAttribute(steamPos, 3));
    const steamTex = createRadialGlowTexture(
      'rgba(242, 247, 255, 0.92)',
      'rgba(224, 238, 255, 0.28)'
    );
    const steamMat = new THREE.PointsMaterial({
      color: '#f2f7ff',
      map: steamTex,
      size: 0.62,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    return { loco, coal, wagon, presents, steamGeo, steamTex, steamMat };
  }, [locoGltf.scene, coalGltf.scene, wagonGltf.scene, presentsGltf.scene]);

  useEffect(() => {
    return () => {
      assets.loco.body.dispose();
      assets.loco.glow?.dispose();
      assets.loco.bodyMat.dispose();
      assets.loco.glowMat?.dispose();
      assets.coal.dispose();
      assets.wagon.dispose();
      assets.presents.dispose();
      assets.steamGeo.dispose();
      assets.steamTex.dispose();
      assets.steamMat.dispose();
    };
  }, [assets]);

  const carRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const carBodyRefs = useRef<Array<RapierRigidBody | null>>([null, null, null, null]);
  const couplerRefs = useRef<Array<THREE.Group | null>>([null, null, null]);
  const distRef = useRef(0);
  const speedRef = useRef(0);
  const stationarySyncedRef = useRef(false);
  const lastRailVersionRef = useRef(-1);

  const steamData = useRef(
    Array.from({ length: STEAM_COUNT }, () => ({
      age: 10,
      x: 0,
      y: -20,
      z: 0,
    }))
  );
  const spawnIdxRef = useRef(0);
  const spawnTimerRef = useRef(0);

  // Ensure Title screen ALWAYS runs the locomotive on the default scenic loop matching WorldInstances tracks
  useEffect(() => {
    if (gameMode === 'title') {
      setCustomRailGridPath(null);
      stationarySyncedRef.current = false;
    } else if (gameMode === 'play' && !trainDone) {
      distRef.current = 0;
      speedRef.current = 0;
      stationarySyncedRef.current = false;
    }
  }, [gameMode, trainDone]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const nowMs = performance.now();
    const boosted = trainRunning && trainBoostUntil > nowMs;
    const targetSpeed = !trainRunning ? 0 : boosted ? 14.5 : 8.4;

    const railVersion = useGameStore.getState().railVersion;
    if (railVersion !== lastRailVersionRef.current) {
      lastRailVersionRef.current = railVersion;
      stationarySyncedRef.current = false;
    }

    speedRef.current = THREE.MathUtils.lerp(speedRef.current, targetSpeed, 1 - Math.exp(-3.2 * dt));
    if (!trainRunning && speedRef.current < 0.002) {
      speedRef.current = 0;
    }
    distRef.current += speedRef.current * dt;

    if (activeTrainCarsRef.current.length !== 4) {
      activeTrainCarsRef.current = [
        { x: 0, y: 0.55, z: 0, active: false },
        { x: 0, y: 0.55, z: 0, active: false },
        { x: 0, y: 0.55, z: 0, active: false },
        { x: 0, y: 0.55, z: 0, active: false },
      ];
    }

    // Full 4-car holiday train stays assembled at South Station ready to depart once tracks are built!
    const visibleCars = 4;
    const movingOrUnsynced = speedRef.current > 0 || !stationarySyncedRef.current;

    if (movingOrUnsynced) {
      let allRefsReady = true;
      for (let i = 0; i < 4; i++) {
        const car = carRefs.current[i];
        const rb = carBodyRefs.current[i];
        if (!car || !rb) {
          allRefsReady = false;
          if (!car) continue;
        }
        const sample = sampleRailLoop(distRef.current - CAR_SPACING_M[i]);
        const show = i < visibleCars;
        car.visible = show;
        car.position.set(sample.x, 0.09, sample.z);
        car.rotation.set(0, sample.rotY, 0);

        if (rb) {
          if (show) {
            rb.setNextKinematicTranslation({ x: sample.x, y: 0.09, z: sample.z });
            tmpTrainQuat.setFromAxisAngle(Y_AXIS, sample.rotY);
            rb.setNextKinematicRotation({
              x: tmpTrainQuat.x,
              y: tmpTrainQuat.y,
              z: tmpTrainQuat.z,
              w: tmpTrainQuat.w,
            });
          } else {
            rb.setNextKinematicTranslation({ x: 0, y: -20, z: 0 });
          }
        }

        const target = activeTrainCarsRef.current[i];
        target.x = sample.x;
        target.y = 0.55;
        target.z = sample.z;
        target.active = show;

        if (i === 2) {
          trainRideAnchorRef.x = sample.x;
          trainRideAnchorRef.y = 0.77;
          trainRideAnchorRef.z = sample.z;
          trainRideAnchorRef.rotY = sample.rotY;
          trainRideAnchorRef.active = show && trainDone;
        }
      }

      // Connect each pair of visible cars with a pivoting dark-iron coupler link + brass hitch pins
      for (let i = 0; i < COUPLER_COUNT; i++) {
        const link = couplerRefs.current[i];
        const front = carRefs.current[i];
        const back = carRefs.current[i + 1];
        if (!link || !front || !back) {
          allRefsReady = false;
          continue;
        }
        const showLink = i + 1 < visibleCars;
        link.visible = showLink;
        if (showLink) {
          const mx = (front.position.x + back.position.x) * 0.5;
          const mz = (front.position.z + back.position.z) * 0.5;
          const dx = front.position.x - back.position.x;
          const dz = front.position.z - back.position.z;
          const dist = Math.hypot(dx, dz);
          link.position.set(mx, 0.40, mz);
          link.rotation.set(0, Math.atan2(dx, dz), 0);
          link.scale.set(1, 1, Math.max(0.2, dist * 0.55));
        }
      }

      if (speedRef.current === 0 && allRefsReady) {
        stationarySyncedRef.current = true;
      }
    } else {
      trainRideAnchorRef.active = trainDone;
    }

    const locoCar = carRefs.current[0];
    let steamDirty = false;
    if (locoCar && trainRunning) {
      const head = sampleRailLoop(distRef.current);
      spawnTimerRef.current += dt * (boosted ? 22 : 10);
      while (spawnTimerRef.current >= 1) {
        spawnTimerRef.current -= 1;
        const p = steamData.current[spawnIdxRef.current];
        spawnIdxRef.current = (spawnIdxRef.current + 1) % STEAM_COUNT;
        p.age = 0;
        p.x = locoCar.position.x + head.tx * 0.53;
        p.y = locoCar.position.y + 1.68;
        p.z = locoCar.position.z + head.tz * 0.53;
        steamDirty = true;
      }
    }

    const attr = assets.steamGeo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < STEAM_COUNT; i++) {
      const p = steamData.current[i];
      if (p.age > 1.65) {
        if (arr[i * 3 + 1] !== -20) {
          arr[i * 3 + 1] = -20;
          steamDirty = true;
        }
        continue;
      }
      p.age += dt;
      steamDirty = true;
      if (p.age > 1.65) {
        arr[i * 3 + 1] = -20;
      } else {
        // Rise briskly upward from the chimney so steam arcs well above passengers' heads
        p.y += dt * (boosted ? 4.4 : 3.2);
        p.x += dt * 0.35;
        arr[i * 3] = p.x;
        arr[i * 3 + 1] = p.y;
        arr[i * 3 + 2] = p.z;
      }
    }
    if (steamDirty) attr.needsUpdate = true;
  });

  const castShadow = quality === 'high';

  return (
    <group name="holiday-train">
      <group ref={(el) => { carRefs.current[0] = el; }} scale={TRAIN_SCALE}>
        <mesh geometry={assets.loco.body} material={assets.loco.bodyMat} castShadow={castShadow} />
        {assets.loco.glow && assets.loco.glowMat && (
          <mesh geometry={assets.loco.glow} material={assets.loco.glowMat} />
        )}
      </group>
      <group ref={(el) => { carRefs.current[1] = el; }} scale={TRAIN_SCALE}>
        <mesh geometry={assets.coal} material={assets.loco.bodyMat} castShadow={castShadow} />
      </group>
      <group ref={(el) => { carRefs.current[2] = el; }} scale={TRAIN_SCALE}>
        <mesh geometry={assets.wagon} material={assets.loco.bodyMat} castShadow={castShadow} />
      </group>
      <group ref={(el) => { carRefs.current[3] = el; }} scale={TRAIN_SCALE}>
        <mesh geometry={assets.presents} material={assets.loco.bodyMat} castShadow={castShadow} />
      </group>
      {/* Solid kinematic Rapier colliders synced to each visible train car so player cannot walk through the train */}
      {CAR_COLLIDERS.map(([hx, hy, hz, cy], idx) => (
        <RigidBody
          key={`train_col_${idx}`}
          ref={(el) => {
            carBodyRefs.current[idx] = el;
          }}
          type="kinematicPosition"
          colliders={false}
          position={[0, -20, 0]}
        >
          <CuboidCollider args={[hx, hy, hz]} position={[0, cy, 0]} />
        </RigidBody>
      ))}
      {/* Pivoting wrought-iron & brass coupler links joining each consecutive train car */}
      {[0, 1, 2].map((idx) => (
        <group
          key={`coupler_${idx}`}
          ref={(el) => {
            couplerRefs.current[idx] = el;
          }}
        >
          <mesh>
            <boxGeometry args={[0.14, 0.08, 1.0]} />
            <meshStandardMaterial color="#2c3038" metalness={0.65} roughness={0.38} />
          </mesh>
          <mesh position={[0, 0.04, 0]}>
            <cylinderGeometry args={[0.075, 0.075, 0.12, 8]} />
            <meshStandardMaterial color="#d4a038" metalness={0.6} roughness={0.32} />
          </mesh>
        </group>
      ))}
      <points geometry={assets.steamGeo} material={assets.steamMat} frustumCulled={false} />
    </group>
  );
}
