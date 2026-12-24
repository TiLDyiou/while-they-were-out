import { useEffect, useMemo, useRef, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  CHUNK_SIZE,
  NPC_INFO,
  PET_INFO,
  type NpcVariant,
  type PetSpecies,
} from '../../config/world';
import {
  activeBeingsRegistryRef,
  activeCabinAABBsRef,
  activePropAABBsRef,
  cookieDropsRef,
  dioramaZonesRef,
  loungeSeatsRef,
  playerPosRef,
  useGameStore,
  type ActiveBeingEntry,
} from '../../stores/useGameStore';
import type { BeingSpawnDef, ChunkData } from '../../utils/chunkGenerator';
import { applyDuplicateNpcPalette } from '../../utils/characterRecolor';
import { createRadialGlowTexture, sanitizeRootBounce } from '../../utils/geometryUtils';
import { useKayKitClips } from '../../utils/kayKitAnimations';
import { findGridPath, isSegmentBlocked, resolveActorObstacles } from './PhysicalMiniGames';

const NPC_CLIP_MAP: Record<string, string> = {
  idle: 'Idle_A',
  walk: 'Walking_A',
  'emote-yes': 'Waving',
};

const BLOB_DUMMY = new THREE.Object3D();
const MAX_BEINGS = 12;

interface ResolvedBeing extends BeingSpawnDef {
  homeX: number;
  homeZ: number;
  paletteSlot: number;
}

function angleLerp(current: number, target: number, t: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * t;
}

function BeingActor({
  being,
  registry,
  gatherIndex,
  gatherTotal,
}: {
  being: ResolvedBeing;
  registry: Map<string, ActiveBeingEntry>;
  gatherIndex: number;
  gatherTotal: number;
}) {
  const isPet = being.kind === 'pet';
  const species: PetSpecies = being.species ?? 'dog';
  const npcVariant: NpcVariant = being.npcVariant ?? 'soldier';
  const url = isPet ? PET_INFO[species].url : NPC_INFO[npcVariant].url;
  const scale = isPet ? PET_INFO[species].scale : 0.72;
  const label = isPet ? `${PET_INFO[species].emoji} ${PET_INFO[species].label}` : NPC_INFO[npcVariant].label;

  const { scene, animations } = useGLTF(url);
  const kayKitClips = useKayKitClips();
  const wrapRef = useRef<THREE.Group | null>(null);
  const modelRef = useRef<THREE.Group | null>(null);

  const { clonedScene, createdTextures, createdMaterials } = useMemo(() => {
    const c = skeletonClone(scene);
    c.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
      }
    });
    // All 4 KayKit story NPC models already appear in StoryActors -> recolor every town resident
    // with a distinct winter outfit & hair color so no two characters of the same model ever match!
    if (!isPet) {
      const { textures, materials } = applyDuplicateNpcPalette(c, npcVariant, being.paletteSlot);
      return { clonedScene: c, createdTextures: textures, createdMaterials: materials };
    }
    return { clonedScene: c, createdTextures: [] as THREE.CanvasTexture[], createdMaterials: [] as THREE.Material[] };
  }, [scene, isPet, npcVariant, being.paletteSlot]);

  useEffect(() => {
    return () => {
      createdTextures.forEach((t) => t.dispose());
      createdMaterials.forEach((m) => m.dispose());
    };
  }, [createdTextures, createdMaterials]);

  const sanitizedPetClips = useMemo(
    () => (isPet ? sanitizeRootBounce(animations, { walk: 0.35, run: 0.25 }) : []),
    [animations, isPet]
  );

  // Dedicated AnimationMixer per clonedScene (safe under React 19 StrictMode).
  const { mixer, actions } = useMemo(() => {
    const m = new THREE.AnimationMixer(clonedScene);
    const clips = isPet ? sanitizedPetClips : kayKitClips;
    const map: Record<string, THREE.AnimationAction> = {};
    for (const clip of clips) map[clip.name] = m.clipAction(clip);
    return { mixer: m, actions: map };
  }, [clonedScene, isPet, sanitizedPetClips, kayKitClips]);

  const aiRef = useRef({
    x: being.homeX,
    y: 0,
    z: being.homeZ,
    yaw: being.rotY,
    targetX: being.homeX,
    targetZ: being.homeZ,
    waitUntil: 1.5 + Math.random() * 2.5,
    reactUntil: 0,
    moving: false,
    anim: '',
    wasPlayerSitting: false,
    claimedSeatId: null as string | null,
    seatStage: 'none' as 'none' | 'orbit' | 'approach' | 'hop' | 'seated' | 'hop_off',
    seatTimer: 0,
    hopT: 0,
    hopStartX: 0,
    hopStartZ: 0,
    hopEndX: 0,
    hopEndZ: 0,
    hopStartY: 0,
    hopEndY: 0,
    path: [] as Array<[number, number]>,
    lastPathKey: '',
    lastPathAt: 0,
    wasCardGathered: false,
  });

  const resolveClip = (logical: string) =>
    isPet
      ? actions[logical] ?? actions['gesture-positive'] ?? actions['emote-yes'] ?? actions['idle']
      : actions[NPC_CLIP_MAP[logical] ?? logical] ?? actions['Idle_A'];

  const setAnim = (name: string) => {
    if (aiRef.current.anim === name) return;
    const prev = resolveClip(aiRef.current.anim);
    const next = resolveClip(name);
    if (!next) return;
    prev?.fadeOut(0.18);
    next.reset().fadeIn(0.18).play();
    aiRef.current.anim = name;
  };

  useEffect(() => {
    setAnim('idle');
    const entry: ActiveBeingEntry = {
      id: being.id,
      kind: being.kind,
      species: isPet ? species : undefined,
      npcVariant: isPet ? undefined : npcVariant,
      isMoving: false,
      label,
      x: aiRef.current.x,
      z: aiRef.current.z,
      onInteract: () => {
        aiRef.current.reactUntil = performance.now() + 2600;
      },
    };
    registry.set(being.id, entry);
    return () => {
      registry.delete(being.id);
      mixer.stopAllAction();
    };
  }, [mixer, actions, being.id, being.kind, isPet, species, npcVariant, label, registry]);

  useFrame((state, delta) => {
    const g = wrapRef.current;
    if (!g) return;
    const dt = Math.min(delta, 0.05);
    const gs = useGameStore.getState();
    const isFrozen =
      gs.freezeActive ||
      gs.sandboxFreezeActive ||
      gs.storyPoseMode === 'freeze_ok' ||
      gs.storyPoseMode === 'freeze_dead';
    if (isFrozen) {
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0.18, 1 - Math.exp(-12 * dt));
      return;
    }
    g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0, 1 - Math.exp(-10 * dt));
    mixer.update(dt);
    const nowSec = state.clock.elapsedTime;
    const nowMs = performance.now();
    const ai = aiRef.current;

    // Finale Greeting Card: gather every villager & pet in a joyful circle around the Grand Christmas Tree!
    if (gs.cardOpen) {
      ai.wasCardGathered = true;
      ai.moving = false;
      ai.path = [];
      ai.y = 0;
      const u = (gatherIndex + 0.5) / Math.max(1, gatherTotal);
      const az = 0.44 + u * (Math.PI * 2 - 0.88);
      const radius = 5.25 + (gatherIndex % 2) * 0.5;
      ai.x = Math.sin(az) * radius;
      ai.z = Math.cos(az) * radius;
      ai.yaw = Math.atan2(-ai.x, -ai.z);
      if (isPet) {
        const wave = Math.floor(nowSec * 0.45 + gatherIndex) % 3;
        setAnim(wave === 0 ? 'idle' : 'dance');
      } else {
        const cycle = ['Cheering', 'Waving', 'Idle_B'];
        const clip = cycle[(Math.floor(nowSec * 0.35) + gatherIndex) % cycle.length];
        setAnim(clip);
      }
      g.position.set(ai.x, 0, ai.z);
      g.rotation.y = ai.yaw;
      const entry = registry.get(being.id);
      if (entry) {
        entry.x = ai.x;
        entry.z = ai.z;
        if (!isPet) entry.isMoving = false;
      }
      return;
    } else if (ai.wasCardGathered) {
      ai.wasCardGathered = false;
      ai.x = being.homeX;
      ai.y = 0;
      ai.z = being.homeZ;
      ai.yaw = being.rotY;
      ai.targetX = being.homeX;
      ai.targetZ = being.homeZ;
      ai.moving = false;
      ai.path = [];
    }

    const recruitIdx = isPet ? gs.recruitedPetIds.indexOf(being.id) : -1;
    const playerSitting = Boolean(gs.sittingSeat);

    if (recruitIdx >= 0 && playerSitting && !ai.wasPlayerSitting) {
      ai.wasPlayerSitting = true;
      // Recruited pet randomly decides whether it feels like hopping onto a free nearby armchair!
      if (Math.random() < 0.68) {
        const freeSeats = loungeSeatsRef.current.filter(
          (s) => s.claimedBy === null && Math.hypot(s.x - ai.x, s.z - ai.z) < 12
        );
        if (freeSeats.length > 0) {
          const picked = freeSeats[Math.floor(Math.random() * freeSeats.length)];
          picked.claimedBy = being.id;
          ai.claimedSeatId = picked.id;
          ai.seatStage = 'orbit';
          ai.seatTimer = 0;
          ai.hopT = 0;
        }
      }
    } else if ((!playerSitting || recruitIdx < 0) && ai.wasPlayerSitting) {
      ai.wasPlayerSitting = false;
      const prevSeat = ai.claimedSeatId
        ? loungeSeatsRef.current.find((s) => s.id === ai.claimedSeatId) ?? null
        : null;
      ai.claimedSeatId = null;
      if (prevSeat && (ai.seatStage === 'seated' || ai.seatStage === 'hop')) {
        // Hop cleanly forward off the armchair cushion onto the carpet instead of clipping through the backrest!
        const fx = Math.sin(prevSeat.rotY);
        const fz = Math.cos(prevSeat.rotY);
        ai.seatStage = 'hop_off';
        ai.hopT = 0;
        ai.hopStartX = ai.x;
        ai.hopStartZ = ai.z;
        ai.hopStartY = ai.y;
        ai.hopEndX = prevSeat.x + fx * 0.92;
        ai.hopEndZ = prevSeat.z + fz * 0.92;
        ai.hopEndY = 0;
      } else {
        ai.seatStage = 'none';
      }
    }

    const claimedSeat = ai.claimedSeatId
      ? loungeSeatsRef.current.find((s) => s.id === ai.claimedSeatId) ?? null
      : null;

    const actorR = isPet ? 0.36 : 0.45;
    const steerAroundObstacles = (goalX: number, goalZ: number, speed: number): boolean => {
      const [safeGx, safeGz] = resolveActorObstacles(
        goalX,
        goalZ,
        actorR,
        activePropAABBsRef.current
      );
      const totalDist = Math.hypot(safeGx - ai.x, safeGz - ai.z);
      if (totalDist < 0.05) return false;
      let tx = safeGx;
      let tz = safeGz;
      if (
        totalDist > 1.3 &&
        isSegmentBlocked(ai.x, ai.z, safeGx, safeGz, activeCabinAABBsRef.current, 0.45, 0.65)
      ) {
        const gKey = `${Math.round(safeGx)}_${Math.round(safeGz)}`;
        if (ai.lastPathKey !== gKey || ai.path.length === 0 || nowMs - ai.lastPathAt > 900) {
          ai.lastPathKey = gKey;
          ai.lastPathAt = nowMs;
          ai.path = findGridPath(ai.x, ai.z, safeGx, safeGz, activePropAABBsRef.current);
        }
        while (
          ai.path.length > 1 &&
          Math.hypot(ai.path[0][0] - ai.x, ai.path[0][1] - ai.z) < 0.75
        ) {
          ai.path.shift();
        }
        if (ai.path.length > 0) {
          [tx, tz] = ai.path[0];
        }
      } else {
        ai.path = [];
      }
      const dx = tx - ai.x;
      const dz = tz - ai.z;
      const d = Math.hypot(dx, dz) || 1;
      const step = Math.min(d, speed * dt);
      const [nx, nz] = resolveActorObstacles(
        ai.x + (dx / d) * step,
        ai.z + (dz / d) * step,
        actorR,
        activePropAABBsRef.current
      );
      const moved = Math.hypot(nx - ai.x, nz - ai.z);
      if (moved > 0.001) {
        ai.yaw = angleLerp(ai.yaw, Math.atan2(nx - ai.x, nz - ai.z), 1 - Math.exp(-8 * dt));
      }
      ai.x = nx;
      ai.z = nz;
      return moved >= step * 0.25;
    };

    if (ai.reactUntil > nowMs) {
      const toPlayerYaw = Math.atan2(playerPosRef.x - ai.x, playerPosRef.z - ai.z);
      ai.yaw = angleLerp(ai.yaw, toPlayerYaw, 1 - Math.exp(-10 * dt));
      ai.y = THREE.MathUtils.lerp(ai.y, 0, 1 - Math.exp(-10 * dt));
      ai.moving = false;
      setAnim(isPet ? 'dance' : 'emote-yes');
    } else if (isPet && useGameStore.getState().petDancePartyUntil > nowMs) {
      ai.y = THREE.MathUtils.lerp(ai.y, 0, 1 - Math.exp(-10 * dt));
      // Big bell rung 3 times -> pets rush around buildings to Central Plaza and dance!
      const px = Math.cos(being.rotY) * 6.5;
      const pz = Math.sin(being.rotY) * 6.5;
      const d = Math.hypot(px - ai.x, pz - ai.z);
      if (d > 1.2) {
        steerAroundObstacles(px, pz, 3.6);
        setAnim('walk');
      } else {
        setAnim('dance');
      }
    } else if (isPet && cookieDropsRef.current.length > 0) {
      // Walk to nearest dropped cookie and eat it!
      let nearest = null;
      let bestD2 = 11 * 11;
      for (const ck of cookieDropsRef.current) {
        const d2 = (ck.x - ai.x) ** 2 + (ck.z - ai.z) ** 2;
        if (d2 < bestD2) {
          bestD2 = d2;
          nearest = ck;
        }
      }
      if (nearest) {
        const d = Math.hypot(nearest.x - ai.x, nearest.z - ai.z);
        if (d > 0.7) {
          steerAroundObstacles(nearest.x, nearest.z, 2.5);
          setAnim('walk');
        } else {
          setAnim('eat');
        }
      } else {
        setAnim('idle');
      }
    } else if (ai.seatStage === 'hop_off') {
      ai.hopT = Math.min(1, ai.hopT + dt / 0.36);
      const u = ai.hopT;
      ai.x = THREE.MathUtils.lerp(ai.hopStartX, ai.hopEndX, u);
      ai.z = THREE.MathUtils.lerp(ai.hopStartZ, ai.hopEndZ, u);
      ai.y = THREE.MathUtils.lerp(ai.hopStartY, ai.hopEndY, u) + Math.sin(u * Math.PI) * 0.32;
      ai.yaw = angleLerp(
        ai.yaw,
        Math.atan2(ai.hopEndX - ai.hopStartX, ai.hopEndZ - ai.hopStartZ),
        1 - Math.exp(-12 * dt)
      );
      setAnim('walk');
      if (u >= 1) {
        ai.y = 0;
        ai.seatStage = 'none';
      }
    } else if (recruitIdx >= 0 && claimedSeat) {
      // Compute lounge table center (cx, cz) and open front-entrance direction from the 3 armchairs!
      const allSeats = loungeSeatsRef.current;
      let cx = claimedSeat.x + Math.sin(claimedSeat.rotY) * 1.45;
      let cz = claimedSeat.z + Math.cos(claimedSeat.rotY) * 1.45;
      let openX = Math.sin(claimedSeat.rotY);
      let openZ = Math.cos(claimedSeat.rotY);
      if (allSeats.length >= 2) {
        let sx = 0;
        let sz = 0;
        let ox = 0;
        let oz = 0;
        for (const s of allSeats) {
          sx += s.x + Math.sin(s.rotY) * 1.45;
          sz += s.z + Math.cos(s.rotY) * 1.45;
        }
        cx = sx / allSeats.length;
        cz = sz / allSeats.length;
        for (const s of allSeats) {
          ox += s.x - cx;
          oz += s.z - cz;
        }
        const oLen = Math.hypot(ox, oz) || 1;
        openX = -ox / oLen;
        openZ = -oz / oLen;
      }

      const seatFx = Math.sin(claimedSeat.rotY);
      const seatFz = Math.cos(claimedSeat.rotY);
      const approachX = claimedSeat.x + seatFx * 0.74;
      const approachZ = claimedSeat.z + seatFz * 0.74;
      const entryX = cx + openX * 2.55;
      const entryZ = cz + openZ * 2.55;

      if (ai.seatStage === 'orbit') {
        ai.seatTimer += dt;
        ai.y = THREE.MathUtils.lerp(ai.y, 0, 1 - Math.exp(-12 * dt));
        // Check if pet is already cleanly on the open-front side of the lounge (no chairs blocking!)
        const relX = ai.x - cx;
        const relZ = ai.z - cz;
        const relDist = Math.hypot(relX, relZ) || 0.01;
        const alignFront = (relX / relDist) * openX + (relZ / relDist) * openZ;

        if (
          ai.seatTimer > 3.2 ||
          (relDist < 2.25 && alignFront > 0.25) ||
          Math.hypot(ai.x - entryX, ai.z - entryZ) < 0.78
        ) {
          ai.seatStage = 'approach';
          ai.seatTimer = 0;
        } else {
          // Orbit smoothly around the OUTER perimeter (R = 2.85m) toward the wide-open front entrance!
          const curAng = Math.atan2(relZ, relX);
          const goalAng = Math.atan2(openZ, openX);
          let diff = goalAng - curAng;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const stepAng = curAng + Math.sign(diff || 1) * Math.min(Math.abs(diff), 0.52);
          const orbitR = Math.max(2.85, Math.min(relDist, 3.4));
          const wpX = Math.abs(diff) < 0.45 ? entryX : cx + Math.cos(stepAng) * orbitR;
          const wpZ = Math.abs(diff) < 0.45 ? entryZ : cz + Math.sin(stepAng) * orbitR;

          const dx = wpX - ai.x;
          const dz = wpZ - ai.z;
          const dist = Math.hypot(dx, dz) || 0.01;
          const step = Math.min(dist, 3.8 * dt);
          ai.x += (dx / dist) * step;
          ai.z += (dz / dist) * step;
          ai.yaw = angleLerp(ai.yaw, Math.atan2(dx, dz), 1 - Math.exp(-9 * dt));
          setAnim('walk');
        }
      } else if (ai.seatStage === 'approach') {
        ai.seatTimer += dt;
        ai.y = THREE.MathUtils.lerp(ai.y, 0, 1 - Math.exp(-12 * dt));
        const dx = approachX - ai.x;
        const dz = approachZ - ai.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.28 || ai.seatTimer > 2.6) {
          ai.seatStage = 'hop';
          ai.hopT = 0;
          ai.hopStartX = ai.x;
          ai.hopStartZ = ai.z;
          ai.hopStartY = 0;
          ai.hopEndX = claimedSeat.x;
          ai.hopEndZ = claimedSeat.z;
          ai.hopEndY = claimedSeat.cushionY;
        } else {
          let dirX = dx / dist;
          let dirZ = dz / dist;

          // Smooth tangential steering around the center cocoa table (never reverses radially, zero oscillation!)
          const tx = ai.x - cx;
          const tz = ai.z - cz;
          const tDist = Math.hypot(tx, tz) || 0.01;
          if (tDist < 0.82) {
            const rx = tx / tDist;
            const rz = tz / tDist;
            const tan1X = -rz;
            const tan1Z = rx;
            const side = tan1X * dirX + tan1Z * dirZ >= 0 ? 1 : -1;
            dirX = dirX * 0.35 + tan1X * side * 0.85 + rx * 0.22;
            dirZ = dirZ * 0.35 + tan1Z * side * 0.85 + rz * 0.22;
            const dLen = Math.hypot(dirX, dirZ) || 1;
            dirX /= dLen;
            dirZ /= dLen;
          }

          const step = Math.min(dist, 3.3 * dt);
          ai.x += dirX * step;
          ai.z += dirZ * step;
          ai.yaw = angleLerp(ai.yaw, Math.atan2(dirX, dirZ), 1 - Math.exp(-9 * dt));
          setAnim('walk');
        }
      } else if (ai.seatStage === 'hop') {
        ai.hopT = Math.min(1, ai.hopT + dt / 0.42);
        const u = ai.hopT;
        ai.x = THREE.MathUtils.lerp(ai.hopStartX, ai.hopEndX, u);
        ai.z = THREE.MathUtils.lerp(ai.hopStartZ, ai.hopEndZ, u);
        ai.y = THREE.MathUtils.lerp(ai.hopStartY, ai.hopEndY, u) + Math.sin(u * Math.PI) * 0.4;
        ai.yaw = angleLerp(ai.yaw, claimedSeat.rotY, 1 - Math.exp(-8 * dt));
        setAnim('walk');
        if (u >= 1) {
          ai.seatStage = 'seated';
        }
      } else {
        ai.x = claimedSeat.x;
        ai.z = claimedSeat.z;
        ai.y = THREE.MathUtils.lerp(ai.y, claimedSeat.cushionY, 1 - Math.exp(-12 * dt));
        ai.yaw = angleLerp(ai.yaw, claimedSeat.rotY, 1 - Math.exp(-8 * dt));
        setAnim('idle');
      }
    } else if (recruitIdx >= 0 && gs.bossHud?.active && dioramaZonesRef.current?.snowfield) {
      // Recruited town pets also huddle neatly behind Knight's rock during the Snowfield Boss Heist!
      const zc = dioramaZonesRef.current.snowfield;
      const fx = Math.sin(zc.rotY);
      const fz = Math.cos(zc.rotY);
      const rx = Math.cos(zc.rotY);
      const rz = -Math.sin(zc.rotY);
      const lx = 7.4 + ((recruitIdx % 3) - 1) * 1.15;
      const lz = 11.1 + Math.floor(recruitIdx / 3) * 1.05;
      const hideX = zc.x + lx * rx + lz * fx;
      const hideZ = zc.z + lx * rz + lz * fz;
      const dist = Math.hypot(hideX - ai.x, hideZ - ai.z);
      ai.y = THREE.MathUtils.lerp(ai.y, 0, 1 - Math.exp(-10 * dt));
      if (dist > 0.45) {
        steerAroundObstacles(hideX, hideZ, dist > 4 ? 7.2 : 4.2);
        setAnim(dist > 4 ? 'run' : 'walk');
      } else {
        ai.yaw = angleLerp(ai.yaw, zc.rotY + Math.PI - 0.3, 1 - Math.exp(-6 * dt));
        setAnim('idle');
      }
    } else if (recruitIdx >= 0) {
      ai.y = THREE.MathUtils.lerp(ai.y, 0, 1 - Math.exp(-10 * dt));
      // Recruited town pet: follows the player in a staggered parade formation with obstacle avoidance!
      const slot = recruitIdx + 1;
      const row = Math.floor(slot / 2);
      const side = slot % 2 === 1 ? 1 : -1;
      const backDist = 1.65 + row * 1.2;
      const sideDist = side * (1.05 + row * 0.3);
      const fwdX = Math.sin(playerPosRef.yaw);
      const fwdZ = Math.cos(playerPosRef.yaw);
      const rightX = Math.cos(playerPosRef.yaw);
      const rightZ = -Math.sin(playerPosRef.yaw);
      const [desiredX, desiredZ] = resolveActorObstacles(
        playerPosRef.x - fwdX * backDist + rightX * sideDist,
        playerPosRef.z - fwdZ * backDist + rightZ * sideDist,
        actorR,
        activePropAABBsRef.current
      );
      const dist = Math.hypot(desiredX - ai.x, desiredZ - ai.z);

      if (dist > 24) {
        ai.x = desiredX;
        ai.z = desiredZ;
        ai.path = [];
        ai.yaw = playerPosRef.yaw;
        setAnim('idle');
      } else if (dist > 0.7) {
        const speed = dist > 5.0 ? 8.2 : dist > 2.4 ? 5.6 : 3.2;
        steerAroundObstacles(desiredX, desiredZ, speed);
        setAnim(speed > 4.6 ? 'run' : 'walk');
      } else {
        const toPlayerYaw = Math.atan2(playerPosRef.x - ai.x, playerPosRef.z - ai.z);
        ai.yaw = angleLerp(ai.yaw, toPlayerYaw, 1 - Math.exp(-5 * dt));
        setAnim('idle');
      }
    } else if (ai.moving) {
      const dist = Math.hypot(ai.targetX - ai.x, ai.targetZ - ai.z);
      if (dist < 0.25) {
        ai.moving = false;
        ai.waitUntil = nowSec + 2.2 + Math.random() * 3.0;
        setAnim('idle');
      } else {
        const speed = isPet ? 1.45 : 1.15;
        const ok = steerAroundObstacles(ai.targetX, ai.targetZ, speed);
        if (!ok) {
          ai.moving = false;
          ai.waitUntil = nowSec + 2.0 + Math.random() * 2.4;
          setAnim('idle');
        } else {
          setAnim('walk');
        }
      }
    } else if (nowSec >= ai.waitUntil) {
      let picked = false;
      for (let attempt = 0; attempt < 6; attempt++) {
        const a = Math.random() * Math.PI * 2;
        const r = (0.35 + Math.random() * 0.65) * being.patrolRadius;
        const candX = being.homeX + Math.cos(a) * r;
        const candZ = being.homeZ + Math.sin(a) * r;
        if (
          !isSegmentBlocked(
            ai.x,
            ai.z,
            candX,
            candZ,
            activePropAABBsRef.current,
            actorR + 0.08,
            actorR + 0.2
          )
        ) {
          ai.targetX = candX;
          ai.targetZ = candZ;
          ai.moving = true;
          picked = true;
          break;
        }
      }
      if (!picked) {
        ai.waitUntil = nowSec + 2.4;
      }
    }

    g.position.set(ai.x, ai.y, ai.z);
    g.rotation.y = ai.yaw;

    const entry = registry.get(being.id);
    if (entry) {
      entry.x = ai.x;
      entry.z = ai.z;
      if (!isPet) entry.isMoving = ai.moving;
    }
  });

  return (
    <group ref={wrapRef} position={[being.homeX, 0, being.homeZ]}>
      <group ref={modelRef}>
        <primitive object={clonedScene} scale={scale} />
      </group>
    </group>
  );
}

interface LivingBeingsProps {
  chunks: ChunkData[];
}

export function LivingBeings({ chunks }: LivingBeingsProps) {
  const quality = useGameStore((s) => s.quality);
  const recruitedPetIds = useGameStore((s) => s.recruitedPetIds);
  const cardOpen = useGameStore((s) => s.cardOpen);

  const registryRef = useRef<Map<string, ActiveBeingEntry>>(new Map());
  const activeListRef = useRef<ActiveBeingEntry[]>([]);
  const shadowInstRef = useRef<THREE.InstancedMesh | null>(null);
  const maxActive = quality === 'low' ? 8 : 12;
  const [activeIds, setActiveIds] = useState<ResolvedBeing[]>([]);

  const blobAssets = useMemo(() => {
    const geo = new THREE.PlaneGeometry(0.95, 0.95);
    geo.rotateX(-Math.PI / 2);
    const tex = createRadialGlowTexture('rgba(10, 18, 35, 0.42)', 'rgba(10, 18, 35, 0.12)');
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    return { geo, tex, mat };
  }, []);
  useEffect(() => {
    return () => {
      blobAssets.geo.dispose();
      blobAssets.tex.dispose();
      blobAssets.mat.dispose();
    };
  }, [blobAssets]);

  const allBeings = useMemo<ResolvedBeing[]>(() => {
    const list: ResolvedBeing[] = [];
    const variantCounts: Record<string, number> = {};
    for (const c of chunks) {
      const ox = c.cx * CHUNK_SIZE;
      const oz = c.cz * CHUNK_SIZE;
      for (const b of c.beings) {
        let slot = 0;
        if (b.kind === 'npc' && b.npcVariant) {
          slot = variantCounts[b.npcVariant] ?? 0;
          variantCounts[b.npcVariant] = slot + 1;
        }
        list.push({ ...b, homeX: ox + b.x, homeZ: oz + b.z, paletteSlot: slot });
      }
    }
    return list;
  }, [chunks]);

  useEffect(() => {
    const select = () => {
      const px = playerPosRef.x;
      const pz = playerPosRef.z;
      const recruitedSet = new Set(recruitedPetIds);
      const picked = allBeings
        .map((b) => ({
          b,
          recruited: recruitedSet.has(b.id),
          d2: (b.homeX - px) ** 2 + (b.homeZ - pz) ** 2,
        }))
        .filter((x) => cardOpen || x.recruited || x.d2 <= 42 * 42)
        .sort((a, b) => (a.recruited !== b.recruited ? (a.recruited ? -1 : 1) : a.d2 - b.d2))
        .slice(0, maxActive)
        .map((x) => x.b);
      setActiveIds(picked);
    };
    select();
  }, [allBeings, maxActive, recruitedPetIds, cardOpen]);

  useFrame(() => {
    const list = activeListRef.current;
    list.length = 0;
    for (const v of registryRef.current.values()) {
      list.push(v);
    }
    activeBeingsRegistryRef.current = list;
    const gs = useGameStore.getState();
    if (
      gs.freezeActive ||
      gs.sandboxFreezeActive ||
      gs.storyPoseMode === 'freeze_ok' ||
      gs.storyPoseMode === 'freeze_dead'
    ) {
      return;
    }
    const sm = shadowInstRef.current;
    if (!sm) return;
    let idx = 0;
    for (let i = 0; i < list.length && idx < MAX_BEINGS; i++) {
      const b = list[i];
      BLOB_DUMMY.position.set(b.x, 0.025, b.z);
      BLOB_DUMMY.rotation.set(0, 0, 0);
      BLOB_DUMMY.scale.set(1, 1, 1);
      BLOB_DUMMY.updateMatrix();
      sm.setMatrixAt(idx++, BLOB_DUMMY.matrix);
    }
    sm.count = idx;
    sm.instanceMatrix.needsUpdate = true;
  });

  return (
    <group name="living-beings">
      {activeIds.map((b, idx) => (
        <BeingActor
          key={b.id}
          being={b}
          registry={registryRef.current}
          gatherIndex={idx}
          gatherTotal={activeIds.length}
        />
      ))}
      <instancedMesh
        ref={shadowInstRef}
        args={[blobAssets.geo, blobAssets.mat, MAX_BEINGS]}
        frustumCulled={false}
      />
    </group>
  );
}

useGLTF.preload(NPC_INFO.soldier.url);
useGLTF.preload(NPC_INFO.maleB.url);
useGLTF.preload(NPC_INFO.mage.url);
useGLTF.preload(NPC_INFO.rogue.url);
