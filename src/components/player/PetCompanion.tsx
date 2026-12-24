import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PET_INFO } from '../../config/world';
import {
  actionTriggerRef,
  activeCabinAABBsRef,
  activePropAABBsRef,
  climaxAnimRef,
  companionPosRef,
  dioramaZonesRef,
  finaleSkirmishRef,
  freezeStateRef,
  loungeSeatsRef,
  playerPosRef,
  useGameStore,
} from '../../stores/useGameStore';
import { createRadialGlowTexture, sanitizeRootBounce } from '../../utils/geometryUtils';
import { findGridPath, isSegmentBlocked, resolveActorObstacles } from '../world/PhysicalMiniGames';

function angleLerp(current: number, target: number, t: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * t;
}

export function PetCompanion() {
  const gameMode = useGameStore((s) => s.gameMode);
  const species = useGameStore((s) => s.companionSpecies);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);

  const info = PET_INFO[species];
  const { scene, animations } = useGLTF(info.url);

  const blobTex = useMemo(
    () => createRadialGlowTexture('rgba(10, 18, 35, 0.45)', 'rgba(10, 18, 35, 0.14)'),
    []
  );
  useEffect(() => () => blobTex.dispose(), [blobTex]);

  const groupRef = useRef<THREE.Group | null>(null);
  const stateRef = useRef({
    x: 2.2,
    z: 6.2,
    y: 0,
    yaw: Math.PI,
    targetX: 2.2,
    targetZ: 6.2,
    waitUntil: 1.8,
    anim: 'idle',
    wasPlayerSitting: false,
    claimedSeatId: null as string | null,
    path: [] as Array<[number, number]>,
    lastPathKey: '',
    lastPathAt: 0,
  });

  const clonedScene = useMemo(() => {
    const c = skeletonClone(scene);
    c.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
      }
    });
    return c;
  }, [scene]);

  const sanitizedClips = useMemo(
    () => sanitizeRootBounce(animations, { walk: 0.35, run: 0.25 }),
    [animations]
  );

  const { mixer, actions } = useMemo(() => {
    const m = new THREE.AnimationMixer(clonedScene);
    const map: Record<string, THREE.AnimationAction> = {};
    for (const clip of sanitizedClips) map[clip.name] = m.clipAction(clip);
    return { mixer: m, actions: map };
  }, [clonedScene, sanitizedClips]);

  useEffect(() => {
    stateRef.current.anim = '';
    const idle = actions['idle'];
    if (idle) {
      idle.reset().fadeIn(0.18).play();
      stateRef.current.anim = 'idle';
    }
    return () => {
      mixer.stopAllAction();
    };
  }, [mixer, actions]);

  const setAnim = (name: 'idle' | 'walk' | 'run' | 'dance') => {
    if (stateRef.current.anim === name) return;
    const prev = actions[stateRef.current.anim];
    const next = actions[name] ?? actions['gesture-positive'] ?? actions['idle'];
    if (!next) return;
    prev?.fadeOut(0.16);
    next.reset().fadeIn(0.16).play();
    stateRef.current.anim = name;
  };

  useFrame((_, delta) => {
    if (gameMode === 'title') return;
    const g = groupRef.current;
    if (!g) return;
    const dt = Math.min(delta, 0.05);

    if (sandboxFreezeActive) {
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0.22, 1 - Math.exp(-12 * dt));
      return;
    }
    g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0, 1 - Math.exp(-10 * dt));

    mixer.update(dt);

    const st = stateRef.current;

    // Finale Greeting Card: gather happily right beside the player at the Grand Christmas Tree!
    if (useGameStore.getState().cardOpen) {
      st.x = 1.25;
      st.y = 0;
      st.z = 4.45;
      st.yaw = Math.atan2(-1.25, -4.45);
      st.path = [];
      g.position.set(st.x, 0, st.z);
      g.rotation.y = st.yaw;
      companionPosRef.x = st.x;
      companionPosRef.z = st.z;
      setAnim('dance');
      return;
    }

    // Act 3 Freeze Beat 2: pet darts toward hallway light & gets pulled back behind gifts!
    if (freezeStateRef.active) {
      if (freezeStateRef.beat === 1) {
        st.x = THREE.MathUtils.lerp(st.x, 1.4, 1 - Math.exp(-8 * dt));
        st.z = THREE.MathUtils.lerp(st.z, 4.9, 1 - Math.exp(-8 * dt));
        st.yaw = angleLerp(st.yaw, Math.PI, 1 - Math.exp(-8 * dt));
        setAnim('idle');
      } else if (freezeStateRef.beat === 2) {
        const targetX = THREE.MathUtils.lerp(0.1, 2.2, freezeStateRef.pullProgress);
        const targetZ = THREE.MathUtils.lerp(2.1, 5.3, freezeStateRef.pullProgress);
        st.x = THREE.MathUtils.lerp(st.x, targetX, 1 - Math.exp(-6 * dt));
        st.z = THREE.MathUtils.lerp(st.z, targetZ, 1 - Math.exp(-6 * dt));
        st.yaw = angleLerp(st.yaw, freezeStateRef.pullProgress > 0.5 ? 0.4 : Math.PI, 1 - Math.exp(-10 * dt));
        setAnim('run');
      } else {
        st.x = THREE.MathUtils.lerp(st.x, 2.2, 1 - Math.exp(-8 * dt));
        st.z = THREE.MathUtils.lerp(st.z, 5.3, 1 - Math.exp(-8 * dt));
        setAnim('idle');
      }
      g.position.set(st.x, 0, st.z);
      g.rotation.y = st.yaw;
      companionPosRef.x = st.x;
      companionPosRef.z = st.z;
      return;
    }

    // Act 4 Climax ('pet' method): leaps in 3 hops up to treetop!
    if (climaxAnimRef.active && climaxAnimRef.method === 'pet' && !climaxAnimRef.litTriggered) {
      const p = climaxAnimRef.t;
      const hop = Math.abs(Math.sin(p * Math.PI * 3)) * 1.15;
      g.position.set(
        THREE.MathUtils.lerp(0.6, 0, p),
        THREE.MathUtils.lerp(0, 4.85, p) + hop,
        THREE.MathUtils.lerp(4.6, 0, p)
      );
      g.rotation.y = Math.PI + p * Math.PI * 2;
      setAnim('run');
      return;
    }

    const playerSitting = Boolean(useGameStore.getState().sittingSeat);
    if (playerSitting && !st.wasPlayerSitting) {
      st.wasPlayerSitting = true;
      // Pet randomly decides whether it feels like hopping onto a free nearby armchair!
      if (Math.random() < 0.68) {
        const freeSeats = loungeSeatsRef.current.filter(
          (s) => s.claimedBy === null && Math.hypot(s.x - st.x, s.z - st.z) < 12
        );
        if (freeSeats.length > 0) {
          const picked = freeSeats[Math.floor(Math.random() * freeSeats.length)];
          picked.claimedBy = 'starter_companion';
          st.claimedSeatId = picked.id;
        }
      }
    } else if (!playerSitting && st.wasPlayerSitting) {
      st.wasPlayerSitting = false;
      st.claimedSeatId = null;
    }

    const activeSeat = st.claimedSeatId
      ? loungeSeatsRef.current.find((s) => s.id === st.claimedSeatId) ?? null
      : null;

    const gs = useGameStore.getState();
    const nowMs = performance.now();
    const bossHideActive = Boolean(gs.bossHud?.active && dioramaZonesRef.current?.snowfield);
    const dancing = actionTriggerRef.companionReactUntil > nowMs;

    const steerCompanion = (goalX: number, goalZ: number, speed: number) => {
      const [safeGx, safeGz] = resolveActorObstacles(
        goalX,
        goalZ,
        0.36,
        activePropAABBsRef.current
      );
      const totalDist = Math.hypot(safeGx - st.x, safeGz - st.z);
      if (totalDist < 0.04) return;
      let tx = safeGx;
      let tz = safeGz;
      if (
        totalDist > 1.3 &&
        isSegmentBlocked(st.x, st.z, safeGx, safeGz, activeCabinAABBsRef.current, 0.42, 0.6)
      ) {
        const gKey = `${Math.round(safeGx)}_${Math.round(safeGz)}`;
        if (st.lastPathKey !== gKey || st.path.length === 0 || nowMs - st.lastPathAt > 850) {
          st.lastPathKey = gKey;
          st.lastPathAt = nowMs;
          st.path = findGridPath(st.x, st.z, safeGx, safeGz, activePropAABBsRef.current);
        }
        while (
          st.path.length > 1 &&
          Math.hypot(st.path[0][0] - st.x, st.path[0][1] - st.z) < 0.75
        ) {
          st.path.shift();
        }
        if (st.path.length > 0) {
          [tx, tz] = st.path[0];
        }
      } else {
        st.path = [];
      }
      const dx = tx - st.x;
      const dz = tz - st.z;
      const d = Math.hypot(dx, dz) || 1;
      const step = Math.min(d, speed * dt);
      const [nx, nz] = resolveActorObstacles(
        st.x + (dx / d) * step,
        st.z + (dz / d) * step,
        0.36,
        activePropAABBsRef.current
      );
      if (Math.hypot(nx - st.x, nz - st.z) > 0.001) {
        st.yaw = angleLerp(st.yaw, Math.atan2(nx - st.x, nz - st.z), 1 - Math.exp(-9 * dt));
      }
      st.x = nx;
      st.z = nz;
    };

    if (finaleSkirmishRef.active) {
      // Join the 4 heroes down on the snowy streets, harassing the 5th ambush villain (Zombie)!
      const [skX, skZ] = finaleSkirmishRef.heroPos.pet;
      st.x = skX;
      st.z = skZ;
      st.y = 0;
      st.path = [];
      st.yaw = angleLerp(st.yaw, finaleSkirmishRef.heroYaw.pet, 1 - Math.exp(-12 * dt));
      const petClip = finaleSkirmishRef.heroClips.pet;
      setAnim(petClip === 'run' ? 'run' : petClip === 'walk' ? 'walk' : 'dance');
    } else if (bossHideActive && dioramaZonesRef.current?.snowfield) {
      // Huddle safely behind Knight's scouting rock during the Snowfield Boss Heist so pet never gets underfoot!
      const zc = dioramaZonesRef.current.snowfield;
      const fx = Math.sin(zc.rotY);
      const fz = Math.cos(zc.rotY);
      const rx = Math.cos(zc.rotY);
      const rz = -Math.sin(zc.rotY);
      const hideX = zc.x + 8.3 * rx + 10.3 * fx;
      const hideZ = zc.z + 8.3 * rz + 10.3 * fz;
      const dist = Math.hypot(hideX - st.x, hideZ - st.z);
      st.y = THREE.MathUtils.lerp(st.y, 0, 1 - Math.exp(-10 * dt));
      if (dist > 0.45) {
        steerCompanion(hideX, hideZ, dist > 4 ? 7.2 : 4.2);
        setAnim(dist > 4 ? 'run' : 'walk');
      } else {
        // Peek toward the lair beside Knight
        st.yaw = angleLerp(st.yaw, zc.rotY + Math.PI - 0.3, 1 - Math.exp(-6 * dt));
        setAnim('idle');
      }
    } else if (dancing) {
      const toPlayerYaw = Math.atan2(playerPosRef.x - st.x, playerPosRef.z - st.z);
      st.yaw = angleLerp(st.yaw, toPlayerYaw, 1 - Math.exp(-10 * dt));
      st.y = THREE.MathUtils.lerp(st.y, 0, 1 - Math.exp(-10 * dt));
      setAnim('dance');
    } else if (activeSeat) {
      const dx = activeSeat.x - st.x;
      const dz = activeSeat.z - st.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.16) {
        const step = Math.min(dist, 3.6 * dt);
        st.x += (dx / dist) * step;
        st.z += (dz / dist) * step;
        st.yaw = angleLerp(st.yaw, Math.atan2(dx, dz), 1 - Math.exp(-9 * dt));
        const hopLift = dist < 1.1 ? activeSeat.cushionY + Math.sin((1 - dist / 1.1) * Math.PI) * 0.35 : 0;
        st.y = THREE.MathUtils.lerp(st.y, hopLift, 1 - Math.exp(-10 * dt));
        setAnim('walk');
      } else {
        st.x = activeSeat.x;
        st.z = activeSeat.z;
        st.y = THREE.MathUtils.lerp(st.y, activeSeat.cushionY, 1 - Math.exp(-12 * dt));
        st.yaw = angleLerp(st.yaw, activeSeat.rotY, 1 - Math.exp(-8 * dt));
        setAnim('idle');
      }
    } else {
      st.y = THREE.MathUtils.lerp(st.y, 0, 1 - Math.exp(-10 * dt));
      // When the player is seated in an armchair, rest calmly on the open carpet in front instead of behind the backrest!
      const rawX = playerSitting
        ? playerPosRef.x + Math.sin(playerPosRef.yaw) * 0.95 + Math.cos(playerPosRef.yaw) * 0.72
        : playerPosRef.x - Math.sin(playerPosRef.yaw) * 1.55 - Math.cos(playerPosRef.yaw) * 1.05;
      const rawZ = playerSitting
        ? playerPosRef.z + Math.cos(playerPosRef.yaw) * 0.95 - Math.sin(playerPosRef.yaw) * 0.72
        : playerPosRef.z - Math.cos(playerPosRef.yaw) * 1.55 + Math.sin(playerPosRef.yaw) * 1.05;
      const [desiredX, desiredZ] = resolveActorObstacles(
        rawX,
        rawZ,
        0.36,
        activePropAABBsRef.current
      );
      const dist = Math.hypot(desiredX - st.x, desiredZ - st.z);

      if (dist > 22) {
        // Catch up cleanly if the player teleported or hopped off the express train far away
        st.x = desiredX;
        st.z = desiredZ;
        st.path = [];
        st.yaw = playerPosRef.yaw;
        setAnim('idle');
      } else if (dist > 0.75) {
        const speed = dist > 5.0 ? 8.2 : dist > 2.4 ? 5.6 : 3.2;
        steerCompanion(desiredX, desiredZ, speed);
        setAnim(speed > 4.6 ? 'run' : 'walk');
      } else {
        const toPlayerYaw = Math.atan2(playerPosRef.x - st.x, playerPosRef.z - st.z);
        st.yaw = angleLerp(st.yaw, toPlayerYaw, 1 - Math.exp(-5 * dt));
        setAnim('idle');
      }
    }

    g.position.set(st.x, st.y, st.z);
    g.rotation.y = st.yaw;
    companionPosRef.x = st.x;
    companionPosRef.z = st.z;
  });

  if (gameMode === 'title') return null;

  return (
    <group ref={groupRef} position={[companionPosRef.x, 0, companionPosRef.z]}>
      <primitive object={clonedScene} scale={info.scale} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.026, 0]}>
        <planeGeometry args={[0.95, 0.95]} />
        <meshBasicMaterial map={blobTex} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}
