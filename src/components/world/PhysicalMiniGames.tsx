import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_URLS } from '../../config/world';
import {
  activePropAABBsRef,
  activeTrainCarsRef,
  conductorPosRef,
  dioramaZonesRef,
  physicalInteractablesRef,
  playerPosRef,
  sleighRideAnchorRef,
  snowballChargeRef,
  useGameStore,
  type ZoneCenterInfo,
} from '../../stores/useGameStore';
import { useKayKitClips } from '../../utils/kayKitAnimations';
import { playMagicCastSfx } from '../../utils/soundEffects';
import { RailBuilderGame } from './RailBuilderGame';
import { SnowfieldBossGame } from './SnowfieldBossGame';

function localToWorld(zc: ZoneCenterInfo, lx: number, ly: number, lz: number): [number, number, number] {
  const c = Math.cos(zc.rotY);
  const s = Math.sin(zc.rotY);
  return [zc.x + lx * c + lz * s, ly, zc.z - lx * s + lz * c];
}

/* ============================================================================
 * 2A. ZONE B (BRANCH 1) — FLOATING SPELLBOOK PEDESTAL OPENING MAGIC PIANO TILES
 * ========================================================================== */
function MagicRhythmPhysicalGame({ zc }: { zc: ZoneCenterInfo }) {
  const gameMode = useGameStore((s) => s.gameMode);
  const mageDone = useGameStore((s) => s.zonesDone.mageCorner);
  const mageBranch = useGameStore((s) => s.zoneBranches.mageCorner);
  const { scene: bookOpenGltf } = useGLTF(MODEL_URLS.propSpellbook);
  const { scene: bookClosedGltf } = useGLTF(MODEL_URLS.propSpellbookClosed);
  const bookOpenModel = useMemo(() => bookOpenGltf.clone(), [bookOpenGltf]);
  const bookClosedModel = useMemo(() => bookClosedGltf.clone(), [bookClosedGltf]);
  const bookRef = useRef<THREE.Group | null>(null);
  const ringRef = useRef<THREE.Mesh | null>(null);
  const bookWorld = useMemo(() => localToWorld(zc, -0.35, 1.35, 2.3), [zc]);

  useEffect(() => {
    const mageAccepted = mageBranch === 'magic' || mageDone;
    if (gameMode === 'play' && mageAccepted) {
      physicalInteractablesRef.current.set('magic_rhythm', {
        id: 'magic_rhythm',
        label: mageDone ? 'Mở lại cuốn sách' : 'Mở cuốn sách',
        x: bookWorld[0],
        z: bookWorld[2],
        radius: 4.5,
        onInteract: () => {
          playMagicCastSfx();
          useGameStore.getState().setMagicTilesOpen(true);
        },
      });
    } else {
      physicalInteractablesRef.current.delete('magic_rhythm');
    }
    return () => {
      physicalInteractablesRef.current.delete('magic_rhythm');
    };
  }, [gameMode, mageBranch, mageDone, bookWorld]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const isClosed = useGameStore.getState().zonesDone.mageCorner;
    if (bookRef.current) {
      bookRef.current.position.y = isClosed
        ? 1.12 + Math.sin(t * 1.8) * 0.06
        : 1.35 + Math.sin(t * 2.6) * 0.14;
      bookRef.current.rotation.y = Math.sin(t * (isClosed ? 0.55 : 0.9)) * (isClosed ? 0.22 : 0.35);
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * (isClosed ? 0.45 : 0.9);
      const mat = ringRef.current.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = isClosed ? 0.95 + Math.sin(t * 2.4) * 0.25 : 1.8 + Math.sin(t * 4.2) * 0.65;
    }
  });

  if (gameMode === 'title') return null;

  return (
    <group position={[zc.x, 0, zc.z]} rotation={[0, zc.rotY, 0]}>
      <mesh ref={ringRef} position={[-0.35, 0.06, 2.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.72, 0.96, 36]} />
        <meshStandardMaterial
          color="#38bdf8"
          emissive="#f59e0b"
          emissiveIntensity={mageDone ? 1.0 : 2.1}
          toneMapped={false}
        />
      </mesh>
      <group ref={bookRef} position={[-0.35, mageDone ? 1.12 : 1.35, 2.3]}>
        <primitive
          object={mageDone ? bookClosedModel : bookOpenModel}
          scale={1.15}
          rotation={[mageDone ? 0.32 : 0.45, 0, 0]}
        />
        <pointLight color="#fde047" intensity={mageDone ? 1.2 : 2.4} distance={5.2} />
      </group>
    </group>
  );
}

const SNOWBALL_ARC_DOTS = 9;

function getSnowballGravity(power: number): number {
  return 17.0 - THREE.MathUtils.clamp(power, 0, 1) * 4.5;
}

/**
 * Pitch-locked ballistic solver: camera pitch sets exact horizontal landing distance (3.0m .. 17.2m),
 * while charge power (0 .. 1) flattens & speeds up the bowling arc WITHOUT shifting the aimed target spot.
 */
export function solveSnowballThrow(aimPitch: number, power: number, y0 = 1.06) {
  const pwr = THREE.MathUtils.clamp(power, 0, 1);
  const loft = 1 - THREE.MathUtils.clamp((aimPitch - 0.16) / 0.69, 0, 1);
  const dist = 3.0 + Math.pow(loft, 1.08) * 14.2;
  const grav = getSnowballGravity(pwr);
  const speed = (10.6 + (dist / 17.2) * 5.6) * (1 + pwr * 0.16);
  const tFlight = dist / speed;
  const vy0 = (0.14 - y0 + 0.5 * grav * tFlight * tFlight) / tFlight;
  return { dist, speed, vy0, grav, tFlight };
}

/* ============================================================================
 * SMOOTH, LOW-CLUTTER 3D SNOWBALL AIM ARC & CONCENTRIC LOCK-IN RETICLE
 * ========================================================================== */
function SnowballAimArc({ zones }: { zones: Record<'snowfield' | 'mageCorner' | 'railPond', ZoneCenterInfo> }) {
  const groupRef = useRef<THREE.Group | null>(null);
  const dotRefs = useRef<Array<THREE.Mesh | null>>([]);
  const ringRef = useRef<THREE.Mesh | null>(null);
  const chargeFillRef = useRef<THREE.Mesh | null>(null);
  const splashRingRef = useRef<THREE.Mesh | null>(null);
  const smoothAimRef = useRef({ initialized: false, yaw: Math.PI, pitch: 0.27 });

  useFrame((state, delta) => {
    const grp = groupRef.current;
    if (!grp) return;
    const dt = Math.min(delta, 0.05);
    const s = useGameStore.getState();
    const blocked =
      s.gameMode !== 'play' ||
      s.activeCutscene !== null ||
      s.freezeActive ||
      s.sandboxFreezeActive ||
      s.cardOpen;
    if (blocked) {
      grp.visible = false;
      smoothAimRef.current.initialized = false;
      return;
    }

    const px = playerPosRef.x;
    const pz = playerPosRef.z;
    const nowPerf = performance.now();
    const onCooldown = nowPerf < playerPosRef.throwCooldownUntil;
    const inSnowballArena =
      !s.zonesDone.snowfield &&
      s.zoneBranches.snowfield === 'boss' &&
      Boolean(s.bossHud?.active) &&
      snowballChargeRef.canChargeGiant &&
      (!snowballChargeRef.limitedAmmo || snowballChargeRef.ammo > 0) &&
      Math.hypot(px - zones.snowfield.x, pz - zones.snowfield.z) < 19.5;

    if (!inSnowballArena || onCooldown) {
      grp.visible = false;
      if (!inSnowballArena) smoothAimRef.current.initialized = false;
      return;
    }

    grp.visible = true;
    const sa = smoothAimRef.current;
    if (!sa.initialized) {
      sa.initialized = true;
      sa.yaw = playerPosRef.aimYaw;
      sa.pitch = playerPosRef.aimPitch;
    } else {
      const k = 1 - Math.exp(-24 * dt);
      let dyaw = ((playerPosRef.aimYaw - sa.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (dyaw < -Math.PI) dyaw += Math.PI * 2;
      sa.yaw += dyaw * k;
      sa.pitch = THREE.MathUtils.lerp(sa.pitch, playerPosRef.aimPitch, k);
    }

    const aimYaw = sa.yaw;
    const isCharging =
      snowballChargeRef.charging &&
      snowballChargeRef.canChargeGiant &&
      nowPerf >= playerPosRef.throwCooldownUntil;
    const pwr = isCharging ? snowballChargeRef.power : 0;
    const fx = Math.sin(aimYaw);
    const fz = Math.cos(aimYaw);
    const rx = Math.cos(aimYaw);
    const rz = -Math.sin(aimYaw);
    // Exact match with right-hand spawn point in Player.tsx!
    const x0 = px + fx * 0.68 + rx * 0.2;
    const y0 = playerPosRef.y + 1.06;
    const z0 = pz + fz * 0.68 + rz * 0.2;
    const { dist, speed, vy0, grav, tFlight } = solveSnowballThrow(sa.pitch, pwr, y0);
    const vx = fx * speed;
    const vz = fz * speed;

    // Calm & unobtrusive while roaming; crisp concentric lock-in feedback while charging!
    const giantReady = pwr >= 0.55;
    const baseOpacity = isCharging ? 0.52 + pwr * 0.28 : 0.2;
    const dotColor = giantReady ? '#38bdf8' : isCharging ? '#fbbf24' : '#bae6fd';

    const landX = x0 + fx * dist;
    const landZ = z0 + fz * dist;

    for (let i = 0; i < SNOWBALL_ARC_DOTS; i++) {
      const m = dotRefs.current[i];
      if (!m) continue;
      const u = (i + 1) / (SNOWBALL_ARC_DOTS + 1);
      const t = tFlight * u;
      const sx = x0 + vx * t;
      const sy = y0 + vy0 * t - 0.5 * grav * t * t;
      const sz = z0 + vz * t;
      m.visible = true;
      m.position.set(sx, sy, sz);
      const sc = (0.82 + pwr * 0.34) * (1.04 - u * 0.32);
      m.scale.setScalar(sc);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(dotColor);
      mat.opacity = baseOpacity * (0.5 + u * 0.5);
    }

    const lockPulse = giantReady ? 1 + Math.sin(state.clock.elapsedTime * 7) * 0.035 : 1;
    if (ringRef.current) {
      ringRef.current.position.set(landX, 0.064, landZ);
      ringRef.current.scale.setScalar(lockPulse);
      const rMat = ringRef.current.material as THREE.MeshBasicMaterial;
      rMat.color.set(giantReady ? '#38bdf8' : isCharging ? '#fbbf24' : '#7dd3fc');
      rMat.opacity = giantReady ? 0.92 : isCharging ? 0.78 : 0.34;
    }
    if (chargeFillRef.current) {
      chargeFillRef.current.visible = isCharging;
      if (isCharging) {
        chargeFillRef.current.position.set(landX, 0.06, landZ);
        // Concentric inner gauge fills smoothly from center to meet outer target ring at 55% Giant lock-in
        const fillProgress = THREE.MathUtils.clamp(pwr / 0.55, 0.12, 1);
        chargeFillRef.current.scale.setScalar(fillProgress * lockPulse);
        const fMat = chargeFillRef.current.material as THREE.MeshBasicMaterial;
        fMat.color.set(giantReady ? '#38bdf8' : '#f59e0b');
        fMat.opacity = giantReady ? 0.3 + (pwr - 0.55) * 0.14 : 0.22;
      }
    }
    if (splashRingRef.current) {
      splashRingRef.current.visible = isCharging && pwr > 0.22;
      if (splashRingRef.current.visible) {
        splashRingRef.current.position.set(landX, 0.056, landZ);
        const sMat = splashRingRef.current.material as THREE.MeshBasicMaterial;
        sMat.color.set(giantReady ? '#38bdf8' : '#fde047');
        sMat.opacity = giantReady
          ? 0.34 + Math.sin(state.clock.elapsedTime * 6) * 0.05
          : ((pwr - 0.22) / 0.33) * 0.16;
      }
    }
  });

  return (
    <group ref={groupRef} visible={false}>
      {Array.from({ length: SNOWBALL_ARC_DOTS }).map((_, i) => (
        <mesh
          key={`sb_arc_${i}`}
          ref={(el) => {
            dotRefs.current[i] = el;
          }}
        >
          <sphereGeometry args={[0.06, 6, 6]} />
          <meshBasicMaterial color="#bae6fd" transparent opacity={0.24} depthWrite={false} />
        </mesh>
      ))}
      <mesh ref={chargeFillRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <circleGeometry args={[0.56, 32]} />
        <meshBasicMaterial color="#f59e0b" transparent opacity={0.22} depthWrite={false} />
      </mesh>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.56, 0.67, 36]} />
        <meshBasicMaterial color="#7dd3fc" transparent opacity={0.34} depthWrite={false} />
      </mesh>
      {/* Fixed-radius 3.8m Giant AoE splash boundary (fades in smoothly without competing scale motion) */}
      <mesh ref={splashRingRef} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[3.68, 3.8, 48]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.32} depthWrite={false} />
      </mesh>
    </group>
  );
}

const railLiveHintRef = {
  title: '',
  hint: '',
};

/* ============================================================================
 * 3. ZONE C — AERIAL 3D RAIL ARCHITECT & CONDUCTOR COMPANION QUEST
 *    Trưởng Toa leads the player to the Reindeer Sleigh Park -> fly up to draw
 *    a closed railway across all 10 front-door checkpoints -> pull South Station whistle!
 * ========================================================================== */

const GRID_STEP = 1.0;
const GRID_HALF = 38; // covers [-38, +38] in 1.0m cells
const GRID_N = GRID_HALF * 2 + 1; // 77 x 77 = 5929 cells

/**
 * Exact 2D slab segment-vs-expanded-AABB test (zero discrete-step tunneling across corners or thin props).
 */
export function isSegmentBlocked(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  boxes: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>,
  padSmall = 0.45,
  padLarge = 0.65
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const pad = b.maxX - b.minX >= 3.5 || b.maxZ - b.minZ >= 3.5 ? padLarge : padSmall;
    const minX = b.minX - pad;
    const maxX = b.maxX + pad;
    const minZ = b.minZ - pad;
    const maxZ = b.maxZ + pad;
    let t0 = 0;
    let t1 = 1;
    if (Math.abs(dx) < 1e-6) {
      if (ax < minX || ax > maxX) continue;
    } else {
      let s0 = (minX - ax) / dx;
      let s1 = (maxX - ax) / dx;
      if (s0 > s1) {
        const tmp = s0;
        s0 = s1;
        s1 = tmp;
      }
      if (s0 > t0) t0 = s0;
      if (s1 < t1) t1 = s1;
      if (t0 > t1) continue;
    }
    if (Math.abs(dz) < 1e-6) {
      if (az < minZ || az > maxZ) continue;
    } else {
      let s0 = (minZ - az) / dz;
      let s1 = (maxZ - az) / dz;
      if (s0 > s1) {
        const tmp = s0;
        s0 = s1;
        s1 = tmp;
      }
      if (s0 > t0) t0 = s0;
      if (s1 < t1) t1 = s1;
      if (t0 > t1) continue;
    }
    return true;
  }
  return false;
}

/**
 * Fast 2-pass circle-vs-AABB push-out so no NPC or pet can ever step inside a cabin wall, window sill, or solid prop.
 */
export function resolveActorObstacles(
  x: number,
  z: number,
  radius: number,
  boxes: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>
): [number, number] {
  let nx = THREE.MathUtils.clamp(x, -42.5, 42.5);
  let nz = THREE.MathUtils.clamp(z, -42.5, 42.5);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (nx <= b.minX - radius || nx >= b.maxX + radius || nz <= b.minZ - radius || nz >= b.maxZ + radius) {
        continue;
      }
      const cx = Math.max(b.minX, Math.min(b.maxX, nx));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, nz));
      const dx = nx - cx;
      const dz = nz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = radius - d + 0.005;
        nx += (dx / d) * push;
        nz += (dz / d) * push;
      } else {
        // Center is strictly inside the box: push out through the nearest face
        const dL = nx - b.minX;
        const dR = b.maxX - nx;
        const dT = nz - b.minZ;
        const dB = b.maxZ - nz;
        const m = Math.min(dL, dR, dT, dB);
        if (m === dL) nx = b.minX - radius - 0.01;
        else if (m === dR) nx = b.maxX + radius + 0.01;
        else if (m === dT) nz = b.minZ - radius - 0.01;
        else nz = b.maxZ + radius + 0.01;
      }
    }
  }
  return [nx, nz];
}

/**
 * Guaranteed obstacle-free 1m-resolution 2D Grid BFS pathfinder around ALL solid objects
 * in the town (cabins, trees, benches, lanterns, snowmen, chairs, rocks, fences, sleigh, train cars).
 */
export function findGridPath(
  sx: number,
  sz: number,
  gx: number,
  gz: number,
  boxes: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>
): Array<[number, number]> {
  const toCell = (v: number) =>
    Math.max(0, Math.min(GRID_N - 1, Math.round(v / GRID_STEP) + GRID_HALF));
  const toWorld = (c: number) => (c - GRID_HALF) * GRID_STEP;

  const blocked = new Uint8Array(GRID_N * GRID_N);
  // Stamp every solid collider directly onto grid cells (O(totalCellsInsideBoxes), ultra-fast!)
  const stampBox = (minX: number, maxX: number, minZ: number, maxZ: number, pad: number) => {
    const x0 = toCell(minX - pad);
    const x1 = toCell(maxX + pad);
    const z0 = toCell(minZ - pad);
    const z1 = toCell(maxZ + pad);
    for (let cz = z0; cz <= z1; cz++) {
      const row = cz * GRID_N;
      for (let cx = x0; cx <= x1; cx++) {
        blocked[row + cx] = 1;
      }
    }
  };

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const isLarge = b.maxX - b.minX >= 3.5 || b.maxZ - b.minZ >= 3.5;
    stampBox(b.minX, b.maxX, b.minZ, b.maxZ, isLarge ? 0.85 : 0.55);
  }
  for (const car of activeTrainCarsRef.current) {
    if (car.active) stampBox(car.x - 0.65, car.x + 0.65, car.z - 0.65, car.z + 0.65, 0.55);
  }

  let startX = toCell(sx);
  let startZ = toCell(sz);
  let goalX = toCell(gx);
  let goalZ = toCell(gz);

  // If start or goal falls on a padded edge cell, snap to nearest clear neighbor cell
  const snapFree = (cx0: number, cz0: number): [number, number] => {
    if (!blocked[cz0 * GRID_N + cx0]) return [cx0, cz0];
    for (let r = 1; r <= 3; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = cx0 + dx;
          const nz = cz0 + dz;
          if (nx >= 0 && nx < GRID_N && nz >= 0 && nz < GRID_N && !blocked[nz * GRID_N + nx]) {
            return [nx, nz];
          }
        }
      }
    }
    return [cx0, cz0];
  };
  [startX, startZ] = snapFree(startX, startZ);
  [goalX, goalZ] = snapFree(goalX, goalZ);

  const startIdx = startZ * GRID_N + startX;
  const goalIdx = goalZ * GRID_N + goalX;
  if (startIdx === goalIdx) return [[gx, gz]];

  const parent = new Int32Array(GRID_N * GRID_N).fill(-1);
  const visited = new Uint8Array(GRID_N * GRID_N);
  const queue = new Int32Array(GRID_N * GRID_N);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  // 8-directional BFS (forbid diagonal corner-cutting across blocked cells!)
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  let found = false;
  while (head < tail) {
    const cur = queue[head++];
    if (cur === goalIdx) {
      found = true;
      break;
    }
    const cx = cur % GRID_N;
    const cz = (cur / GRID_N) | 0;
    for (let d = 0; d < dirs.length; d++) {
      const [dx, dz] = dirs[d];
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nx >= GRID_N || nz < 0 || nz >= GRID_N) continue;
      const nIdx = nz * GRID_N + nx;
      if (visited[nIdx] || blocked[nIdx]) continue;
      if (dx !== 0 && dz !== 0) {
        if (blocked[cz * GRID_N + nx] || blocked[nz * GRID_N + cx]) continue;
      }
      visited[nIdx] = 1;
      parent[nIdx] = cur;
      queue[tail++] = nIdx;
    }
  }

  if (!found) return [[gx, gz]];

  const raw: Array<[number, number]> = [];
  let cur = goalIdx;
  while (cur !== -1 && cur !== startIdx) {
    const cx = cur % GRID_N;
    const cz = (cur / GRID_N) | 0;
    raw.push([toWorld(cx), toWorld(cz)]);
    cur = parent[cur];
  }
  raw.reverse();
  if (raw.length > 0) raw[raw.length - 1] = [gx, gz];
  return raw;
}

function CompanionConductor({
  startX,
  startZ,
  cheerUntilRef,
  guideTargetRef,
}: {
  startX: number;
  startZ: number;
  cheerUntilRef: React.MutableRefObject<number>;
  guideTargetRef: React.MutableRefObject<{ x: number; z: number; active: boolean }>;
}) {
  const { scene } = useGLTF(MODEL_URLS.npcRanger);
  const clips = useKayKitClips();
  const groupRef = useRef<THREE.Group | null>(null);
  const arrowRef = useRef<THREE.Mesh | null>(null);
  const posRef = useRef({
    x: startX,
    z: startZ,
    yaw: 0,
    anim: '',
    waitingForPlayer: false,
    path: [] as Array<[number, number]>,
    lastPathGoalKey: '',
    lastPathAt: 0,
  });

  const cloned = useMemo(() => {
    const c = skeletonClone(scene);
    c.traverse((o) => {
      if (o instanceof THREE.Mesh) o.frustumCulled = false;
    });
    return c;
  }, [scene]);

  const { mixer, actions } = useMemo(() => {
    const m = new THREE.AnimationMixer(cloned);
    const map: Record<string, THREE.AnimationAction> = {};
    for (const cl of clips) map[cl.name] = m.clipAction(cl);
    return { mixer: m, actions: map };
  }, [cloned, clips]);

  useEffect(() => {
    if (conductorPosRef.initialized) {
      posRef.current.x = conductorPosRef.x;
      posRef.current.z = conductorPosRef.z;
      posRef.current.yaw = conductorPosRef.yaw;
    } else {
      posRef.current.x = startX;
      posRef.current.z = startZ;
      conductorPosRef.x = startX;
      conductorPosRef.z = startZ;
      conductorPosRef.yaw = 0;
      conductorPosRef.initialized = true;
    }
    return () => {
      mixer.stopAllAction();
      posRef.current.anim = '';
    };
  }, [mixer, startX, startZ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const gs = useGameStore.getState();
    const frozen =
      gs.freezeActive ||
      gs.sandboxFreezeActive ||
      gs.storyPoseMode === 'freeze_ok' ||
      gs.storyPoseMode === 'freeze_dead';
    if (frozen) return;

    mixer.update(dt);
    const st = posRef.current;
    const px = playerPosRef.x;
    const pz = playerPosRef.z;

    if (arrowRef.current) {
      arrowRef.current.visible = gs.activeCutscene === null;
      arrowRef.current.position.y = 3.45 + Math.sin(state.clock.elapsedTime * 4.5) * 0.18;
      arrowRef.current.rotation.y = state.clock.elapsedTime * 2.2;
    }

    // Hold cleanly in place facing the player during the post-choice briefing cutscene
    // so Trưởng Toa visibly begins jogging ONLY after the cutscene finishes (never teleports ahead!).
    if (gs.activeCutscene !== null) {
      st.yaw = Math.atan2(px - st.x, pz - st.z);
      const cutClip = 'Cheering';
      if (st.anim !== cutClip) {
        actions[st.anim]?.fadeOut(0.16);
        actions[cutClip]?.reset().fadeIn(0.16).play();
        st.anim = cutClip;
      }
      if (groupRef.current) {
        groupRef.current.position.set(st.x, 0, st.z);
        groupRef.current.rotation.y = st.yaw;
      }
      return;
    }

    const goal = guideTargetRef.current;

    // Move COMPLETELY INDEPENDENTLY straight toward the next objective (stop 1.8m beside it & wave for player!)
    const gdx = goal.x - st.x;
    const gdz = goal.z - st.z;
    const distToGoal = Math.hypot(gdx, gdz) || 1;
    const targetStop = 1.85;
    const moveRemaining = goal.active ? Math.max(0, distToGoal - targetStop) : 0;

    const distToPlayer = Math.hypot(px - st.x, pz - st.z);

    // Pause mid-journey only if far ahead of the player (>14m), resume once player closes within 10.5m
    if (distToPlayer > 14.0) st.waitingForPlayer = true;
    else if (distToPlayer < 10.5) st.waitingForPlayer = false;

    let clip = 'Idle_A';
    if (performance.now() < cheerUntilRef.current) {
      clip = 'Cheering';
      st.yaw = Math.atan2(px - st.x, pz - st.z);
    } else if (st.waitingForPlayer && moveRemaining > 0.5) {
      // Far ahead along the route -> pause, turn back toward player, and wave!
      clip = 'Waving';
      st.yaw = Math.atan2(px - st.x, pz - st.z);
    } else if (moveRemaining > 0.35) {
      const nowMs = performance.now();
      const goalKey = `${Math.round(goal.x)}_${Math.round(goal.z)}`;
      if (st.lastPathGoalKey !== goalKey || st.path.length === 0 || nowMs - st.lastPathAt > 900) {
        st.lastPathGoalKey = goalKey;
        st.lastPathAt = nowMs;
        st.path = findGridPath(st.x, st.z, goal.x, goal.z, activePropAABBsRef.current);
      }
      while (st.path.length > 1 && Math.hypot(st.path[0][0] - st.x, st.path[0][1] - st.z) < 0.75) {
        st.path.shift();
      }
      const [steerX, steerZ] = st.path.length > 0 ? st.path[0] : [goal.x, goal.z];
      const sdx = steerX - st.x;
      const sdz = steerZ - st.z;
      const sDist = Math.hypot(sdx, sdz) || 1;
      const speed = distToPlayer < 4.5 ? 5.6 : 4.5;
      const step = Math.min(sDist, speed * dt);
      const [nx, nz] = resolveActorObstacles(
        st.x + (sdx / sDist) * step,
        st.z + (sdz / sDist) * step,
        0.45,
        activePropAABBsRef.current
      );

      const movedX = nx - st.x;
      const movedZ = nz - st.z;
      st.x = nx;
      st.z = nz;
      if (Math.hypot(movedX, movedZ) > 0.001) {
        let diff = ((Math.atan2(movedX, movedZ) - st.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (diff < -Math.PI) diff += Math.PI * 2;
        st.yaw += diff * (1 - Math.exp(-10 * dt));
      }
      clip = speed > 4.8 ? 'Running_A' : 'Walking_A';
    } else {
      // Arrived at the objective -> turn toward player and wave!
      clip = 'Waving';
      st.yaw = Math.atan2(px - st.x, pz - st.z);
    }

    if (st.anim !== clip) {
      const prev = actions[st.anim];
      const next = actions[clip] ?? actions['Idle_A'];
      if (next) {
        prev?.fadeOut(0.16);
        next.reset().fadeIn(0.16).play();
        st.anim = clip;
      }
    }

    conductorPosRef.x = st.x;
    conductorPosRef.z = st.z;
    conductorPosRef.yaw = st.yaw;
    conductorPosRef.initialized = true;

    if (groupRef.current) {
      groupRef.current.position.set(st.x, 0, st.z);
      groupRef.current.rotation.y = st.yaw;
    }
  });

  return (
    <group ref={groupRef} position={[startX, 0, startZ]}>
      <primitive object={cloned} scale={0.72} />
      {/* Floating green guide arrow above Trưởng Toa's head so he's always unmistakable across town */}
      <mesh ref={arrowRef} position={[0, 3.45, 0]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[0.54, 1.1, 4]} />
        <meshStandardMaterial
          color="#86efac"
          emissive="#22c55e"
          emissiveIntensity={2.5}
          roughness={0.25}
        />
      </mesh>
    </group>
  );
}

function RailDeliveryPhysicalGame({ zc }: { zc: ZoneCenterInfo }) {
  const gameMode = useGameStore((s) => s.gameMode);
  const railBranch = useGameStore((s) => s.zoneBranches.railPond);
  const railDone = useGameStore((s) => s.zonesDone.railPond);
  const railTracksBuilt = useGameStore((s) => s.railTracksBuilt);
  const railBuilderOpen = useGameStore((s) => s.railBuilderOpen);

  const cheerUntilRef = useRef(0);
  const guideTargetRef = useRef({ x: 0, z: 0, active: false });

  useEffect(() => {
    if (railDone || gameMode === 'title') {
      railLiveHintRef.title = '';
      railLiveHintRef.hint = '';
    }
  }, [railDone, gameMode]);

  const depotStart = useMemo(() => localToWorld(zc, -2.0, 0, 0.6), [zc]);

  useFrame(() => {
    const isTracksActive = gameMode === 'play' && !railDone && railBranch === 'tracks' && !railTracksBuilt;

    if (isTracksActive && !railBuilderOpen) {
      railLiveHintRef.title = '';
      railLiveHintRef.hint = 'Đi theo Trưởng Toa ra Bãi Xe Tuần Lộc';
    }

    if (isTracksActive) {
      guideTargetRef.current.x = sleighRideAnchorRef.parkX;
      guideTargetRef.current.z = sleighRideAnchorRef.parkZ;
      guideTargetRef.current.active = true;
    } else {
      guideTargetRef.current.active = false;
    }
  });

  const showCompanion = !railDone && railBranch !== null && !railBuilderOpen;

  return (
    <group name="rail-delivery-game">
      {/* Aerial 3D Rail Architect Puzzle + Permanent Custom Drawn Railway */}
      <RailBuilderGame />

      {/* Companion Trưởng Toa leading the way ahead of the player */}
      {showCompanion && (
        <CompanionConductor
          startX={depotStart[0]}
          startZ={depotStart[2]}
          cheerUntilRef={cheerUntilRef}
          guideTargetRef={guideTargetRef}
        />
      )}
    </group>
  );
}

/* ============================================================================
 * PROXIMITY CUTSCENE TRIGGER + CLEAR ZONE OBJECTIVE BANNER
 * ========================================================================== */
export function PhysicalMiniGames({
  zoneCenters,
}: {
  zoneCenters: Record<'snowfield' | 'mageCorner' | 'railPond', ZoneCenterInfo>;
}) {
  const gameMode = useGameStore((s) => s.gameMode);
  const setZoneBanner = useGameStore((s) => s.setZoneBanner);
  const zones = zoneCenters ?? dioramaZonesRef.current;

  useFrame(() => {
    if (gameMode !== 'play' || !zones) return;
    const {
      activeCutscene,
      missionGuide,
      freezeActive,
      sandboxFreezeActive,
      railBuilderOpen: rbOpen,
      ridingSleigh,
      ridingTrain,
      zonesDone: done,
      zoneBranches: br,
      giftsMissingDiscovered,
      triggerCutscene,
    } = useGameStore.getState();
    if (activeCutscene || missionGuide || freezeActive || sandboxFreezeActive || rbOpen) {
      setZoneBanner(null);
      return;
    }

    const px = playerPosRef.x;
    const pz = playerPosRef.z;

    // After completing Phù Thủy + Trưởng Toa, strolling near the Grand Christmas Tree triggers the missing-gifts discovery!
    if (
      done.mageCorner &&
      done.railPond &&
      !giftsMissingDiscovered &&
      !ridingSleigh &&
      !ridingTrain &&
      Math.hypot(px, pz) < 8.0
    ) {
      triggerCutscene('tree_missing_gifts', true);
      setZoneBanner(null);
      return;
    }

    const checkBanner = (
      id: 'snowfield' | 'mageCorner' | 'railPond',
      text: string,
      hint: string
    ) => {
      if (done[id]) return false;
      const zc = zones[id];
      const fx = Math.sin(zc.rotY);
      const fz = Math.cos(zc.rotY);
      const zdx = px - zc.x;
      const zdz = pz - zc.z;
      const distZone = Math.hypot(zdx, zdz);
      const zoneFrontDot = zdx * fx + zdz * fz;
      if (distZone < 8.8 && zoneFrontDot > -1.2) {
        setZoneBanner({ zone: id, text, hint });
        return true;
      }
      return false;
    };

    const snowUnlocked = done.mageCorner && done.railPond && giftsMissingDiscovered;
    const railUnlocked = done.mageCorner;

    const snowHint = !snowUnlocked
      ? ''
      : br.snowfield === 'boss'
        ? 'Ôm 5 hộp quà phát sáng về vòng xanh chỗ Hiệp Sĩ; ném cầu nhỏ đánh lạc hướng hoặc giữ chuột / F nén cầu tuyết khổng lồ'
        : '';

    const mageHint =
      br.mageCorner === 'magic'
        ? 'Mở cuốn sách đang bay cạnh Phù Thủy'
        : '';

    const railHint = !railUnlocked
      ? ''
      : br.railPond === 'tracks'
        ? railLiveHintRef.hint || 'Đi theo Trưởng Toa ra Bãi Xe Tuần Lộc'
        : '';

    const inAny =
      (mageHint !== '' && checkBanner('mageCorner', '', mageHint)) ||
      (railHint !== '' && checkBanner('railPond', '', railHint)) ||
      (snowHint !== '' && checkBanner('snowfield', '', snowHint));

    if (!inAny) {
      if (!done.mageCorner) {
        setZoneBanner({
          zone: 'mageCorner',
          text: '',
          hint:
            br.mageCorner === 'magic'
              ? 'Mở cuốn sách đang bay cạnh Phù Thủy'
              : 'Tìm Phù Thủy theo dấu ! trên bản đồ để hỏi sao thị trấn tối om',
        });
      } else if (!done.railPond) {
        setZoneBanner({
          zone: 'railPond',
          text: '',
          hint:
            br.railPond && railHint
              ? railHint
              : 'Tìm Trưởng Toa theo dấu ! trên bản đồ để giúp sắp xếp lại đường ray',
        });
      } else if (!giftsMissingDiscovered) {
        setZoneBanner({
          zone: 'mageCorner',
          text: '',
          hint: 'Dạo lại gần gốc cây thông giữa quảng trường xem mọi thứ ổn chưa',
        });
      } else if (!done.snowfield) {
        setZoneBanner({
          zone: 'snowfield',
          text: '',
          hint:
            br.snowfield === 'boss'
              ? 'Lấy lại 5 hộp quà phát sáng đưa về vòng xanh chỗ Hiệp Sĩ'
              : 'Gặp Hiệp Sĩ ngoài Bãi Tuyết theo dấu ! trên bản đồ để lấy lại đống quà',
        });
      } else {
        setZoneBanner(null);
      }
    }
  });

  if (!zones) return null;

  return (
    <group name="physical-mini-games">
      <SnowfieldBossGame zc={zones.snowfield} />
      <MagicRhythmPhysicalGame zc={zones.mageCorner} />
      <RailDeliveryPhysicalGame zc={zones.railPond} />
      <SnowballAimArc zones={zones} />
    </group>
  );
}
