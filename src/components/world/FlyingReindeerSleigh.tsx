import { useEffect, useMemo, useRef, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_URLS, PET_INFO } from '../../config/world';
import {
  activeCabinAABBsRef,
  activePropAABBsRef,
  applyPlayerStun,
  cabinGiftArrivalRef,
  celebrationTriggerRef,
  FINALE_SKIRMISH_PAIRS,
  finaleFailReasonRef,
  finaleSkirmishRef,
  inputRef,
  particleBurstQueueRef,
  physicalInteractablesRef,
  playerPosRef,
  playerStunRef,
  playerTeleportRef,
  sleighRideAnchorRef,
  useGameStore,
} from '../../stores/useGameStore';
import { sanitizeRootBounce } from '../../utils/geometryUtils';
import { useKayKitClips } from '../../utils/kayKitAnimations';
import { CABIN_CHECKPOINTS, GIFT_DELIVERY_STOPS } from '../../utils/railNetwork';
import {
  playBellSfx,
  playClimaxFanfareSfx,
  playGiftOpenSfx,
  playSnowballHitSfx,
  playSnowballThrowSfx,
  playToyClackSfx,
} from '../../utils/soundEffects';

const FINALE_ATTEMPT_SECONDS = [90, 60, 45, 30] as const;
const FINALE_MAX_HITS = 5;
const MAX_AA_SHOTS = 10;
const MAX_SKIRMISH_BALLS = 10;

// 5 open-avenue skirmish positions where awakened villains battle the 4 heroes + pet & hurl opportunistic snowballs upward!
const AMBUSH_SPOTS: ReadonlyArray<readonly [number, number, number]> = FINALE_SKIRMISH_PAIRS.map(
  (p) => [p.villain[0], 0, p.villain[1]] as const
);

interface SkirmishSnowball {
  active: boolean;
  fromHero: boolean;
  magic: boolean;
  pairIdx: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  dur: number;
}

interface VillainDuelState {
  x: number;
  z: number;
  yaw: number;
  clip: string;
  actionClip: string;
  actionUntil: number;
  staggerUntil: number;
  aimAtSleighUntil: number;
  heroActionClip: string;
  heroActionUntil: number;
  nextExchangeAt: number;
  heroTurn: boolean;
  strafePhase: number;
}

interface AntiAirSnowball {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  trailAt: number;
}

interface SleighHomePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const MAX_DROPS = 24;

interface FallingSkyGift {
  state: 'idle' | 'falling' | 'landed';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotY: number;
  landedAt: number;
}

const dropFrustum = new THREE.Frustum();
const dropProjMatrix = new THREE.Matrix4();
const dropSphere = new THREE.Sphere(new THREE.Vector3(), 0.95);

const SLEIGH_PROBE_OFFSETS = [-0.9, 0.0, 2.7] as const;

function isOwnHomeBox(
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
  home: SleighHomePose
): boolean {
  return (
    Math.abs((b.minX + b.maxX) * 0.5 - home.x) < 0.25 &&
    Math.abs((b.minZ + b.maxZ) * 0.5 - home.z) < 0.25
  );
}

/**
 * Returns safe minimum floor height under the full sleigh+reindeer footprint.
 * IMPORTANT: Only surfaces we are ALREADY above (`currentY >= topY - 0.35`) act as a floor,
 * so flying horizontally into a house wall NEVER pops or teleports the sleigh up onto the roof!
 */
function computeSleighFloor(
  x: number,
  z: number,
  yaw: number,
  currentY: number,
  home: SleighHomePose
): { floorY: number; openSnow: boolean } {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  let maxFloor = 0;
  let hasObstacleUnder = false;

  const cabins = activeCabinAABBsRef.current;
  const cabinRoofPad = 1.45;
  for (let p = 0; p < SLEIGH_PROBE_OFFSETS.length; p++) {
    const px = x + fx * SLEIGH_PROBE_OFFSETS[p];
    const pz = z + fz * SLEIGH_PROBE_OFFSETS[p];
    for (let i = 0; i < cabins.length; i++) {
      const b = cabins[i];
      if (
        px > b.minX - cabinRoofPad &&
        px < b.maxX + cabinRoofPad &&
        pz > b.minZ - cabinRoofPad &&
        pz < b.maxZ + cabinRoofPad
      ) {
        hasObstacleUnder = true;
        const roofY = Math.max(b.maxY + 1.15, 6.4);
        if (currentY >= roofY - 0.35) {
          maxFloor = Math.max(maxFloor, roofY);
        }
      }
    }
    // Central Grand Christmas Tree
    if (Math.hypot(px, pz) < 3.25) {
      hasObstacleUnder = true;
      if (currentY >= 7.8 - 0.35) {
        maxFloor = Math.max(maxFloor, 7.8);
      }
    }
  }

  const props = activePropAABBsRef.current;
  const propRoofPad = 0.85;
  for (let p = 0; p < SLEIGH_PROBE_OFFSETS.length; p++) {
    const px = x + fx * SLEIGH_PROBE_OFFSETS[p];
    const pz = z + fz * SLEIGH_PROBE_OFFSETS[p];
    for (let i = 0; i < props.length; i++) {
      const b = props[i];
      if (isOwnHomeBox(b, home)) continue;
      if (
        px > b.minX - propRoofPad &&
        px < b.maxX + propRoofPad &&
        pz > b.minZ - propRoofPad &&
        pz < b.maxZ + propRoofPad
      ) {
        hasObstacleUnder = true;
        const propY = b.maxY + 0.55;
        if (currentY >= propY - 0.35) {
          maxFloor = Math.max(maxFloor, propY);
        }
      }
    }
  }

  return { floorY: maxFloor, openSnow: !hasObstacleUnder };
}

/**
 * Resolves 3D horizontal wall collisions against every cabin, tree, and prop taller than the sleigh's
 * current altitude across the full length of the sleigh + harnessed reindeer so nothing can ever fly through a house!
 */
function resolveSleighHorizontalCollisions(
  fl: { x: number; y: number; z: number; vx: number; vz: number; yaw: number },
  home: SleighHomePose
): void {
  const fx = Math.sin(fl.yaw);
  const fz = Math.cos(fl.yaw);
  const cabins = activeCabinAABBsRef.current;
  const props = activePropAABBsRef.current;
  const eps = 0.015;

  for (let iter = 0; iter < 3; iter++) {
    for (let p = 0; p < SLEIGH_PROBE_OFFSETS.length; p++) {
      // 1. Solid cabin walls & 2-story roofs (wallPad 1.75m > roofPad 1.45m)
      const pad = 1.75;
      for (let i = 0; i < cabins.length; i++) {
        const b = cabins[i];
        const roofTop = Math.max(b.maxY + 1.15, 6.4);
        if (fl.y >= roofTop - 0.1) continue;
        const px = fl.x + fx * SLEIGH_PROBE_OFFSETS[p];
        const pz = fl.z + fz * SLEIGH_PROBE_OFFSETS[p];
        const minX = b.minX - pad;
        const maxX = b.maxX + pad;
        const minZ = b.minZ - pad;
        const maxZ = b.maxZ + pad;
        if (px > minX && px < maxX && pz > minZ && pz < maxZ) {
          const dLeft = px - minX;
          const dRight = maxX - px;
          const dTop = pz - minZ;
          const dBot = maxZ - pz;
          const m = Math.min(dLeft, dRight, dTop, dBot);
          if (m === dLeft) {
            fl.x -= dLeft + eps;
            if (fl.vx > 0) fl.vx = 0;
          } else if (m === dRight) {
            fl.x += dRight + eps;
            if (fl.vx < 0) fl.vx = 0;
          } else if (m === dTop) {
            fl.z -= dTop + eps;
            if (fl.vz > 0) fl.vz = 0;
          } else {
            fl.z += dBot + eps;
            if (fl.vz < 0) fl.vz = 0;
          }
        }
      }

      // 2. Central Grand Christmas Tree cylinder
      const treeR = 3.55;
      if (fl.y < 7.7) {
        const curPx = fl.x + fx * SLEIGH_PROBE_OFFSETS[p];
        const curPz = fl.z + fz * SLEIGH_PROBE_OFFSETS[p];
        const dist = Math.hypot(curPx, curPz);
        if (dist > 0.001 && dist < treeR) {
          const nx = curPx / dist;
          const nz = curPz / dist;
          const push = treeR - dist + eps;
          fl.x += nx * push;
          fl.z += nz * push;
          const vn = fl.vx * nx + fl.vz * nz;
          if (vn < 0) {
            fl.vx -= vn * nx;
            fl.vz -= vn * nz;
          }
        }
      }

      // 3. Tall solid props (trees, lanterns, snowmen, rocks) when flying low
      const propPad = 1.12;
      for (let i = 0; i < props.length; i++) {
        const b = props[i];
        if (isOwnHomeBox(b, home)) continue;
        if (b.maxX - b.minX >= 4.0 && b.maxZ - b.minZ >= 4.0) continue;
        const propTop = b.maxY + 0.55;
        if (fl.y >= propTop - 0.1) continue;
        const curPx = fl.x + fx * SLEIGH_PROBE_OFFSETS[p];
        const curPz = fl.z + fz * SLEIGH_PROBE_OFFSETS[p];
        const minX = b.minX - propPad;
        const maxX = b.maxX + propPad;
        const minZ = b.minZ - propPad;
        const maxZ = b.maxZ + propPad;
        if (curPx > minX && curPx < maxX && curPz > minZ && curPz < maxZ) {
          const dLeft = curPx - minX;
          const dRight = maxX - curPx;
          const dTop = curPz - minZ;
          const dBot = maxZ - curPz;
          const m = Math.min(dLeft, dRight, dTop, dBot);
          if (m === dLeft) {
            fl.x -= dLeft + eps;
            if (fl.vx > 0) fl.vx = 0;
          } else if (m === dRight) {
            fl.x += dRight + eps;
            if (fl.vx < 0) fl.vx = 0;
          } else if (m === dTop) {
            fl.z -= dTop + eps;
            if (fl.vz > 0) fl.vz = 0;
          } else {
            fl.z += dBot + eps;
            if (fl.vz < 0) fl.vz = 0;
          }
        }
      }
    }
  }
}

export function FlyingReindeerSleigh({ home }: { home: SleighHomePose }) {
  const { scene: sledScene } = useGLTF(MODEL_URLS.sled);
  const { scene: deerScene, animations: deerAnims } = useGLTF(PET_INFO.deer.url);
  const { scene: giftRed } = useGLTF(MODEL_URLS.kkPresentRed);
  const giftBlue = giftRed;
  const { scene: giftYellow } = useGLTF(MODEL_URLS.kkPresentYellow);
  const { scene: giftGreen } = useGLTF(MODEL_URLS.kkPresentGreen);
  const { scene: bossVillainScene } = useGLTF(MODEL_URLS.npcRogueRedPink);
  const { scene: robotVillainScene, animations: robotAnims } = useGLTF(MODEL_URLS.miniRobot);
  const { scene: raiderVillainScene, animations: raiderAnims } = useGLTF(MODEL_URLS.miniRaider);
  const { scene: alienVillainScene, animations: alienAnims } = useGLTF(MODEL_URLS.miniAlien);
  const { scene: zombieVillainScene, animations: zombieAnims } = useGLTF(MODEL_URLS.miniZombie);
  const kayKitClips = useKayKitClips();

  const gameMode = useGameStore((s) => s.gameMode);
  const ridingSleigh = useGameStore((s) => s.ridingSleigh);
  const railBuilderOpen = useGameStore((s) => s.railBuilderOpen);
  const railBranch = useGameStore((s) => s.zoneBranches.railPond);
  const railDone = useGameStore((s) => s.zonesDone.railPond);
  const snowfieldDone = useGameStore((s) => s.zonesDone.snowfield);
  const railTracksBuilt = useGameStore((s) => s.railTracksBuilt);
  const finaleDeliveryActive = useGameStore((s) => s.finaleDeliveryActive);
  const finaleAmbushSeen = useGameStore((s) => s.finaleAmbushSeen);
  const finaleUnlocked = useGameStore((s) => s.finaleUnlocked);
  const giftsRecovered = snowfieldDone || finaleDeliveryActive || finaleUnlocked;
  const canDropGifts = !railBuilderOpen && giftsRecovered;
  const setRidingSleigh = useGameStore((s) => s.setRidingSleigh);
  const setRailBuilderOpen = useGameStore((s) => s.setRailBuilderOpen);
  const setFinaleDeliveryActive = useGameStore((s) => s.setFinaleDeliveryActive);
  const triggerCutscene = useGameStore((s) => s.triggerCutscene);
  const setSleighHud = useGameStore((s) => s.setSleighHud);
  const showToast = useGameStore((s) => s.showToast);

  const [parkPose, setParkPose] = useState<SleighHomePose>(home);

  const assets = useMemo(() => {
    const enableCastShadow = (root: THREE.Object3D) => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = true;
          obj.frustumCulled = false;
        }
      });
    };
    const sled = sledScene.clone();
    enableCastShadow(sled);
    const makeDeerRig = () => {
      const model = skeletonClone(deerScene);
      enableCastShadow(model);
      const clips = sanitizeRootBounce(deerAnims, { walk: 0.28, run: 0.18 });
      const mixer = new THREE.AnimationMixer(model);
      const actions: Record<string, THREE.AnimationAction> = {};
      for (const cl of clips) actions[cl.name] = mixer.clipAction(cl);
      return { model, mixer, actions };
    };
    const deerL = makeDeerRig();
    const deerR = makeDeerRig();
    const cargo = [giftRed.clone(), giftBlue.clone(), giftYellow.clone()];
    cargo.forEach(enableCastShadow);
    const dropModels = [giftRed, giftBlue, giftYellow, giftGreen];
    const dropBoxes = Array.from({ length: MAX_DROPS }, (_, i) => {
      const box = dropModels[i % dropModels.length].clone();
      enableCastShadow(box);
      return box;
    });
    const makeVillainRig = (
      src: THREE.Object3D,
      clips: THREE.AnimationClip[],
      scale: number,
      isKayKit: boolean
    ) => {
      const obj = skeletonClone(src);
      obj.traverse((o) => {
        if (o instanceof THREE.Mesh) o.frustumCulled = false;
      });
      const mixer = new THREE.AnimationMixer(obj);
      const actions: Record<string, THREE.AnimationAction> = {};
      for (const cl of clips) actions[cl.name] = mixer.clipAction(cl);
      const initIdle = actions[isKayKit ? 'Idle_B' : 'idle'] ?? Object.values(actions)[0];
      if (initIdle) {
        initIdle.reset().setEffectiveWeight(1).play();
        mixer.update(0.016);
      }
      return { obj, scale, mixer, actions, isKayKit };
    };
    const ambushModels = [
      makeVillainRig(bossVillainScene, kayKitClips, 0.9, true),
      makeVillainRig(robotVillainScene, robotAnims, 1.24, false),
      makeVillainRig(raiderVillainScene, raiderAnims, 1.45, false),
      makeVillainRig(alienVillainScene, alienAnims, 1.49, false),
      makeVillainRig(zombieVillainScene, zombieAnims, 1.55, false),
    ];
    return { sled, deerL, deerR, cargo, dropBoxes, ambushModels };
  }, [
    sledScene,
    deerScene,
    deerAnims,
    giftRed,
    giftBlue,
    giftYellow,
    giftGreen,
    bossVillainScene,
    kayKitClips,
    robotVillainScene,
    robotAnims,
    raiderVillainScene,
    raiderAnims,
    alienVillainScene,
    alienAnims,
    zombieVillainScene,
    zombieAnims,
  ]);

  useEffect(() => {
    return () => {
      assets.deerL.mixer.stopAllAction();
      assets.deerR.mixer.stopAllAction();
      assets.ambushModels.forEach((m) => m.mixer.stopAllAction());
      finaleSkirmishRef.active = false;
    };
  }, [assets]);

  const sleighRef = useRef<THREE.Group | null>(null);
  const deerLRef = useRef<THREE.Group | null>(null);
  const deerRRef = useRef<THREE.Group | null>(null);
  const parkRingRef = useRef<THREE.Mesh | null>(null);
  const questBeaconRef = useRef<THREE.Group | null>(null);
  const reticleGroupRef = useRef<THREE.Group | null>(null);
  const reticleRingRef = useRef<THREE.Mesh | null>(null);
  const reticleInnerRef = useRef<THREE.Mesh | null>(null);
  const targetBeamRefs = useRef<Array<THREE.Group | null>>([]);
  const targetArrowRefs = useRef<Array<THREE.Mesh | null>>([]);
  const dropGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const ambushGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const aaShotMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const skirmishBallRefs = useRef<Array<THREE.Mesh | null>>([]);
  const skirmishRef = useRef<{
    duels: VillainDuelState[];
    balls: SkirmishSnowball[];
    ballCursor: number;
  }>({
    duels: FINALE_SKIRMISH_PAIRS.map((p, i) => ({
      x: p.villain[0],
      z: p.villain[1],
      yaw: Math.atan2(p.hero[0] - p.villain[0], p.hero[1] - p.villain[1]),
      clip: i === 0 ? 'Idle_B' : 'idle',
      actionClip: '',
      actionUntil: 0,
      staggerUntil: 0,
      aimAtSleighUntil: 0,
      heroActionClip: '',
      heroActionUntil: 0,
      nextExchangeAt: 600 + i * 420,
      heroTurn: i % 2 === 0,
      strafePhase: i * 1.35,
    })),
    balls: Array.from({ length: MAX_SKIRMISH_BALLS }, (): SkirmishSnowball => ({
      active: false,
      fromHero: true,
      magic: false,
      pairIdx: 0,
      x: 0,
      y: -20,
      z: 0,
      tx: 0,
      tz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      dur: 0.3,
    })),
    ballCursor: 0,
  });

  const deerClipRef = useRef({ left: '', right: '' });

  const flightRef = useRef({
    x: home.x,
    y: home.y,
    z: home.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: home.yaw,
    yawVel: 0,
    pitch: 0,
    roll: 0,
    speed: 0,
    wasRiding: false,
    groundHoldTimer: 0,
    lastDropCount: sleighRideAnchorRef.dropCount,
    nextDropAt: 0,
    lastTrailAt: 0,
    lastHudSyncAt: 0,
    retryCount: 0,
    finaleTimerEndsAt: 0,
    hitCount: 0,
    stunUntil: 0,
    immuneUntil: 0,
    nextAaShotAt: 0,
    failLandingStartedAt: 0,
    failLandingPuffed: false,
    aaCursor: 0,
    aaShots: Array.from({ length: MAX_AA_SHOTS }, (): AntiAirSnowball => ({
      active: false,
      x: 0,
      y: -20,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      trailAt: 0,
    })),
    deliveredSet: new Set<number>(),
    celebratedAll: false,
    dropCursor: 0,
    drops: Array.from({ length: MAX_DROPS }, (): FallingSkyGift => ({
      state: 'idle',
      x: 0,
      y: -20,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rotY: 0,
      landedAt: 0,
    })),
  });

  // Reset sleigh back to runway home ONLY when map seed/home changes or returning to Title (NEVER on dismount!)
  useEffect(() => {
    setParkPose(home);
    flightRef.current.x = home.x;
    flightRef.current.y = home.y;
    flightRef.current.z = home.z;
    flightRef.current.yaw = home.yaw;
    sleighRideAnchorRef.x = home.x;
    sleighRideAnchorRef.y = home.y + 0.55;
    sleighRideAnchorRef.z = home.z;
    sleighRideAnchorRef.parkX = home.x;
    sleighRideAnchorRef.parkZ = home.z;
    sleighRideAnchorRef.yaw = home.yaw;
  }, [home.x, home.y, home.z, home.yaw, gameMode === 'title']);

  const isTracksQuestPending =
    gameMode === 'play' && !railDone && railBranch === 'tracks' && !railTracksBuilt;

  // Reset the 10-house checklist, anti-air hits & timer freshly whenever the timed Finale Delivery starts
  useEffect(() => {
    const fl = flightRef.current;
    if (finaleDeliveryActive) {
      fl.deliveredSet.clear();
      fl.celebratedAll = false;
      fl.retryCount = 0;
      fl.finaleTimerEndsAt = 0;
      fl.hitCount = 0;
      fl.stunUntil = 0;
      fl.immuneUntil = 0;
      fl.nextAaShotAt = 0;
      fl.aaShots.forEach((s) => (s.active = false));
      finaleFailReasonRef.remainingGifts = GIFT_DELIVERY_STOPS.length;
      finaleFailReasonRef.nextSeconds = FINALE_ATTEMPT_SECONDS[0];
    } else {
      fl.aaShots.forEach((s) => (s.active = false));
      fl.stunUntil = 0;
      fl.immuneUntil = 0;
      finaleSkirmishRef.active = false;
    }
  }, [finaleDeliveryActive]);

  // Register interactive prompt right where the sleigh is currently parked!
  useEffect(() => {
    const id = 'fly_reindeer_sleigh';
    sleighRideAnchorRef.parkX = parkPose.x;
    sleighRideAnchorRef.parkZ = parkPose.z;
    if (gameMode === 'play' && !ridingSleigh) {
      physicalInteractablesRef.current.set(id, {
        id,
        label: isTracksQuestPending
          ? 'Lên xe tuần lộc'
          : finaleDeliveryActive
            ? 'Lên xe tuần lộc giao quà'
            : finaleUnlocked
              ? 'Cưỡi xe tuần lộc bay phát quà'
              : 'Cưỡi xe tuần lộc',
        x: parkPose.x,
        z: parkPose.z,
        radius: 3.9,
        onInteract: () => {
          playBellSfx();
          sleighRideAnchorRef.x = parkPose.x;
          sleighRideAnchorRef.z = parkPose.z;
          sleighRideAnchorRef.yaw = parkPose.yaw;
          setRidingSleigh(true);
          if (isTracksQuestPending) {
            setRailBuilderOpen(true);
            if (!useGameStore.getState().seenCutscenes['rail_takeoff_intro']) {
              triggerCutscene('rail_takeoff_intro', true);
            }
          } else if (finaleDeliveryActive && !finaleAmbushSeen) {
            triggerCutscene('finale_sleigh_ambush', true);
          }
        },
      });
    } else {
      physicalInteractablesRef.current.delete(id);
    }
    return () => {
      physicalInteractablesRef.current.delete(id);
    };
  }, [
    gameMode,
    ridingSleigh,
    isTracksQuestPending,
    finaleDeliveryActive,
    finaleAmbushSeen,
    finaleUnlocked,
    setRidingSleigh,
    setRailBuilderOpen,
    triggerCutscene,
    parkPose.x,
    parkPose.z,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const now = performance.now();
    const fl = flightRef.current;

    // Handle real physical boarding & manual landing (ZERO mid-air teleport!)
    if (ridingSleigh && !fl.wasRiding) {
      fl.wasRiding = true;
      fl.vx = 0;
      fl.vy = 0;
      fl.vz = 0;
      fl.yawVel = 0;
      fl.speed = 0;
      fl.groundHoldTimer = 0;
      fl.lastDropCount = sleighRideAnchorRef.dropCount;
      if (finaleDeliveryActive) {
        if (fl.finaleTimerEndsAt > 0 && now >= fl.finaleTimerEndsAt) {
          fl.retryCount += 1;
          fl.finaleTimerEndsAt = 0;
        }
        if (fl.finaleTimerEndsAt === 0) {
          fl.hitCount = 0;
          fl.stunUntil = 0;
          fl.immuneUntil = 0;
          fl.nextAaShotAt = 0;
        }
      }
      // Start right where the sleigh is parked on the snow — player lifts off manually with Space!
      playerPosRef.aimYaw = fl.yaw;
      sleighRideAnchorRef.x = fl.x;
      sleighRideAnchorRef.y = fl.y + 0.55;
      sleighRideAnchorRef.z = fl.z;
      sleighRideAnchorRef.yaw = fl.yaw;
      sleighRideAnchorRef.vx = 0;
      sleighRideAnchorRef.vy = 0;
      sleighRideAnchorRef.vz = 0;
      sleighRideAnchorRef.speed = 0;
      sleighRideAnchorRef.landed = fl.y <= 0.45;
      sleighRideAnchorRef.canLandHere = true;
      sleighRideAnchorRef.beamActive = false;
      sleighRideAnchorRef.active = true;
      particleBurstQueueRef.current.push({
        x: fl.x,
        y: fl.y + 0.8,
        z: fl.z,
        kind: 'sparkle',
        count: 26,
      });
    } else if (!ridingSleigh && fl.wasRiding) {
      const externalTeleportPending = playerTeleportRef.pending;
      const wasMidAirCutscene = fl.y > 0.65 && useGameStore.getState().activeCutscene !== null;
      fl.wasRiding = false;
      if (wasMidAirCutscene || fl.failLandingStartedAt > 0 || externalTeleportPending) {
        // Cutscene auto-dismounted mid-air, emergency landing, or arena wipe teleport: return sleigh safely to runway snow!
        fl.x = home.x;
        fl.z = home.z;
        fl.yaw = home.yaw;
        fl.failLandingStartedAt = 0;
        fl.failLandingPuffed = false;
      }
      fl.y = 0;
      fl.vx = 0;
      fl.vy = 0;
      fl.vz = 0;
      fl.yawVel = 0;
      fl.pitch = 0;
      fl.roll = 0;
      fl.speed = 0;
      fl.groundHoldTimer = 0;
      sleighRideAnchorRef.vx = 0;
      sleighRideAnchorRef.vy = 0;
      sleighRideAnchorRef.vz = 0;
      sleighRideAnchorRef.speed = 0;
      sleighRideAnchorRef.landed = true;
      sleighRideAnchorRef.canLandHere = true;
      sleighRideAnchorRef.beamActive = false;
      sleighRideAnchorRef.active = false;
      sleighRideAnchorRef.parkX = fl.x;
      sleighRideAnchorRef.parkZ = fl.z;
      setParkPose({ x: fl.x, y: 0, z: fl.z, yaw: fl.yaw });
      setSleighHud(null);
      // Player steps out cleanly beside the parked sleigh (skip if finale_gift_cutscene or arena wipe already placed player!)
      if (useGameStore.getState().activeCutscene !== 'finale_gift_cutscene' && !externalTeleportPending) {
        const rx = Math.cos(fl.yaw);
        const rz = -Math.sin(fl.yaw);
        playerTeleportRef.x = THREE.MathUtils.clamp(fl.x + rx * 2.35, -39, 39);
        playerTeleportRef.y = 0.45;
        playerTeleportRef.z = THREE.MathUtils.clamp(fl.z + rz * 2.35, -39, 39);
        playerTeleportRef.yaw = fl.yaw;
        playerTeleportRef.pending = true;
      }
    }

    if (parkRingRef.current) {
      parkRingRef.current.visible = gameMode === 'play' && !ridingSleigh;
      if (parkRingRef.current.visible) {
        const sc = 0.94 + Math.sin(t * 3.5) * 0.08;
        parkRingRef.current.scale.set(sc, sc, 1);
      }
    }

    if (questBeaconRef.current) {
      questBeaconRef.current.visible = (isTracksQuestPending || finaleDeliveryActive) && !ridingSleigh;
      if (questBeaconRef.current.visible) {
        questBeaconRef.current.rotation.y = t * 1.8;
      }
    }

    const triggerFinaleEmergencyLanding = (reason: 'hits' | 'timeout') => {
      fl.retryCount += 1;
      const nextSec =
        FINALE_ATTEMPT_SECONDS[Math.min(fl.retryCount, FINALE_ATTEMPT_SECONDS.length - 1)];
      finaleFailReasonRef.reason = reason;
      finaleFailReasonRef.remainingGifts = Math.max(
        1,
        GIFT_DELIVERY_STOPS.length - fl.deliveredSet.size
      );
      finaleFailReasonRef.nextSeconds = nextSec;
      fl.hitCount = 0;
      fl.stunUntil = 0;
      fl.immuneUntil = 0;
      fl.finaleTimerEndsAt = 0;
      fl.nextAaShotAt = 0;
      playerStunRef.until = 0;
      playerStunRef.immuneUntil = 0;
      for (let k = 0; k < MAX_AA_SHOTS; k++) {
        fl.aaShots[k].active = false;
        const m = aaShotMeshRefs.current[k];
        if (m) m.visible = false;
      }
      for (let k = 0; k < MAX_DROPS; k++) {
        fl.drops[k].state = 'idle';
        const g = dropGroupRefs.current[k];
        if (g) g.visible = false;
      }
      const hfx = Math.sin(home.yaw);
      const hfz = Math.cos(home.yaw);
      fl.failLandingStartedAt = now;
      fl.failLandingPuffed = false;
      fl.x = home.x - hfx * 0.9;
      fl.y = 3.8;
      fl.z = home.z - hfz * 0.9;
      fl.yaw = home.yaw;
      fl.yawVel = 0;
      fl.vx = 0;
      fl.vy = -1.8;
      fl.vz = 0;
      fl.pitch = -0.1;
      fl.roll = 0;
      fl.speed = 2.4;
      sleighRideAnchorRef.x = home.x;
      sleighRideAnchorRef.y = 0.55;
      sleighRideAnchorRef.z = home.z;
      sleighRideAnchorRef.yaw = home.yaw;
      sleighRideAnchorRef.parkX = home.x;
      sleighRideAnchorRef.parkZ = home.z;
      setParkPose({ x: home.x, y: 0, z: home.z, yaw: home.yaw });
      setSleighHud(null);
      playToyClackSfx();
      triggerCutscene('finale_sleigh_fail_land', false);
    };

    if (ridingSleigh) {
      const gsNow = useGameStore.getState();
      if (gsNow.activeCutscene === 'finale_sleigh_fail_land') {
        const u = THREE.MathUtils.clamp((now - fl.failLandingStartedAt) / 1850, 0, 1);
        const ease = 1 - Math.pow(1 - u, 3);
        const hfx = Math.sin(home.yaw);
        const hfz = Math.cos(home.yaw);
        fl.x = home.x - hfx * 0.9 * (1 - ease);
        fl.z = home.z - hfz * 0.9 * (1 - ease);
        fl.y = 3.8 * Math.pow(1 - u, 2.2);
        fl.yaw = home.yaw;
        fl.yawVel = 0;
        fl.pitch = -0.11 * Math.sin(u * Math.PI) * (1 - u * 0.4);
        fl.roll = Math.sin(u * Math.PI * 2) * 0.05 * (1 - u);
        fl.vx = 0;
        fl.vy = u < 1 ? -1.8 * (1 - u) : 0;
        fl.vz = 0;
        fl.speed = u < 1 ? 2.4 * (1 - u) : 0;
        if (u >= 0.92 && !fl.failLandingPuffed) {
          fl.failLandingPuffed = true;
          playBellSfx();
          particleBurstQueueRef.current.push({
            x: home.x,
            y: 0.28,
            z: home.z,
            kind: 'snow',
            count: 28,
          });
        }
        sleighRideAnchorRef.x = fl.x;
        sleighRideAnchorRef.y = fl.y + 0.55;
        sleighRideAnchorRef.z = fl.z;
        sleighRideAnchorRef.yaw = fl.yaw;
        sleighRideAnchorRef.pitch = fl.pitch;
        sleighRideAnchorRef.roll = fl.roll;
        sleighRideAnchorRef.vx = 0;
        sleighRideAnchorRef.vy = fl.vy;
        sleighRideAnchorRef.vz = 0;
        sleighRideAnchorRef.speed = fl.speed;
        sleighRideAnchorRef.landed = u >= 0.95;
        sleighRideAnchorRef.canLandHere = true;
        sleighRideAnchorRef.active = true;
        if (reticleGroupRef.current) reticleGroupRef.current.visible = false;
      } else {
        // === TRUE HELICOPTER FLIGHT PHYSICS (Manual Takeoff with Space + Manual Touchdown with Shift!) ===
        const flightPaused = gsNow.activeCutscene !== null || gsNow.missionGuide !== null;
        const pointerLocked = gsNow.pointerLocked;
        const isHitStunned = now < fl.stunUntil || now < playerStunRef.until;
        const sleighStunned = flightPaused || isHitStunned;
        const lateralIn = sleighStunned ? 0 : inputRef.moveX;
        const forwardIn = sleighStunned ? 0 : inputRef.moveZ;
        const collectiveIn = sleighStunned ? 0 : (inputRef.jump ? 1 : 0) - (inputRef.sprint ? 1 : 0);

        const { openSnow: preOpenSnow } = computeSleighFloor(fl.x, fl.z, fl.yaw, fl.y, home);
        const airborne = fl.y > 0.65;

        // 1. Tail-Rotor Yaw (completely frozen during cutscenes, guides, or any stun!)
        if (sleighStunned) {
          fl.yawVel = 0;
          playerPosRef.aimYaw = fl.yaw;
        } else if (pointerLocked) {
          let diff = playerPosRef.aimYaw - fl.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const maxYawRate = airborne ? 3.8 : 1.4;
          const targetYawVel = THREE.MathUtils.clamp(diff * 5.8, -maxYawRate, maxYawRate);
          fl.yawVel = THREE.MathUtils.lerp(fl.yawVel, targetYawVel, 1 - Math.exp(-11 * dt));
        } else {
          const targetYawVel = -lateralIn * (airborne ? 2.15 : 1.1);
          fl.yawVel = THREE.MathUtils.lerp(fl.yawVel, targetYawVel, 1 - Math.exp(-8 * dt));
        }
        fl.yaw += fl.yawVel * dt;

        const fwdX = Math.sin(fl.yaw);
        const fwdZ = Math.cos(fl.yaw);
        const rightX = -Math.cos(fl.yaw);
        const rightZ = Math.sin(fl.yaw);

        // 2 & 3. Horizontal Thrust & Vertical Lift (crisp, complete freeze in place while stunned!)
        const maxAlt = 19.5;
        if (isHitStunned) {
          fl.vx = 0;
          fl.vy = 0;
          fl.vz = 0;
          fl.speed = 0;
        } else {
          const airPower = airborne ? 1.0 : 0.28;
          const strafeStrength = (pointerLocked ? 27.0 : 9.5) * airPower;
          const forwardThrust = (forwardIn > 0 ? forwardIn * 34.0 : forwardIn * 24.0) * airPower;
          const strafeThrust = lateralIn * strafeStrength;

          const ax = fwdX * forwardThrust + rightX * strafeThrust;
          const az = fwdZ * forwardThrust + rightZ * strafeThrust;

          const airDrag = !airborne
            ? 4.6
            : Math.abs(forwardIn) < 0.05 && Math.abs(lateralIn) < 0.05
              ? 2.45
              : 1.72;
          fl.vx += (ax - fl.vx * airDrag) * dt;
          fl.vz += (az - fl.vz * airDrag) * dt;

          const maxHorizSpeed = airborne ? 20.5 : 5.0;
          const curSpd = Math.hypot(fl.vx, fl.vz);
          if (curSpd > maxHorizSpeed) {
            const k = maxHorizSpeed / curSpd;
            fl.vx *= k;
            fl.vz *= k;
          }
          fl.speed = Math.hypot(fl.vx, fl.vz);

          if (collectiveIn !== 0) {
            const targetVy = collectiveIn > 0 ? 9.2 : -7.6;
            fl.vy = THREE.MathUtils.lerp(fl.vy, targetVy, 1 - Math.exp(-6.5 * dt));
          } else {
            fl.vy *= Math.exp(-5.4 * dt);
          }

          fl.x = THREE.MathUtils.clamp(fl.x + fl.vx * dt, -39, 39);
          fl.z = THREE.MathUtils.clamp(fl.z + fl.vz * dt, -39, 39);
        }
        resolveSleighHorizontalCollisions(fl, home);

        const { floorY: clampedFloor, openSnow } = computeSleighFloor(fl.x, fl.z, fl.yaw, fl.y, home);
        fl.y = THREE.MathUtils.clamp(fl.y + fl.vy * dt, clampedFloor, maxAlt);
        if ((fl.y <= clampedFloor + 0.01 && fl.vy < 0) || (fl.y >= maxAlt - 0.01 && fl.vy > 0)) {
          fl.vy = 0;
        }

        // 4. Gentle, natural Helicopter Tilt (subtle pitch & roll so sleigh + reindeer never over-bank!)
        const localFwdVel = fl.vx * fwdX + fl.vz * fwdZ;
        const localRightVel = fl.vx * rightX + fl.vz * rightZ;
        const tiltScale = THREE.MathUtils.clamp((fl.y - 0.15) / 1.4, 0, 1);
        const targetPitch =
          THREE.MathUtils.clamp(forwardIn * 0.10 + localFwdVel * 0.004 - fl.vy * 0.008, -0.14, 0.14) *
          tiltScale;
        const targetRoll =
          THREE.MathUtils.clamp(lateralIn * 0.14 + localRightVel * 0.006 - fl.yawVel * 0.055, -0.18, 0.18) *
          tiltScale;
        fl.pitch = THREE.MathUtils.lerp(fl.pitch, targetPitch, 1 - Math.exp(-7.5 * dt));
        fl.roll = THREE.MathUtils.lerp(fl.roll, targetRoll, 1 - Math.exp(-7.5 * dt));
        if (isHitStunned) {
          fl.pitch += Math.cos(t * 24) * 0.045;
          fl.roll += Math.sin(t * 30) * 0.075;
        }

        const canLandNow = openSnow && preOpenSnow;
        const isLanded = canLandNow && fl.y <= 0.35 && fl.speed <= 3.6;

        // Smooth manual touchdown: holding Shift gently once runners settle on snow dismounts cleanly (never while stunned!)
        if (!isHitStunned && isLanded && inputRef.sprint && !inputRef.jump) {
        fl.groundHoldTimer += dt;
        if (fl.groundHoldTimer >= 0.45) {
          fl.groundHoldTimer = 0;
          playBellSfx();
          setRidingSleigh(false);
        }
      } else {
        fl.groundHoldTimer = 0;
      }

      // Sync player seat anchor & live flight telemetry
      sleighRideAnchorRef.x = fl.x;
      sleighRideAnchorRef.y = fl.y + 0.55;
      sleighRideAnchorRef.z = fl.z;
      sleighRideAnchorRef.yaw = fl.yaw;
      sleighRideAnchorRef.pitch = fl.pitch;
      sleighRideAnchorRef.roll = fl.roll;
      sleighRideAnchorRef.vx = fl.vx;
      sleighRideAnchorRef.vy = fl.vy;
      sleighRideAnchorRef.vz = fl.vz;
      sleighRideAnchorRef.speed = fl.speed;
      sleighRideAnchorRef.landed = isLanded;
      sleighRideAnchorRef.canLandHere = openSnow;
      sleighRideAnchorRef.active = true;

      // Speed-reactive golden stardust trail while airborne
      const trailInterval = fl.speed > 9 ? 55 : 115;
      if (airborne && now - fl.lastTrailAt > trailInterval) {
        fl.lastTrailAt = now;
        const bx = fl.x - fwdX * 1.7;
        const bz = fl.z - fwdZ * 1.7;
        particleBurstQueueRef.current.push({
          x: bx,
          y: fl.y + 0.22,
          z: bz,
          kind: sleighRideAnchorRef.beamActive ? 'sparkle' : fl.speed > 11 ? 'snow' : 'sparkle',
          count: fl.speed > 11 ? 6 : 3,
        });
      }

      // Ground decorative snow reticle directly beneath the sleigh (only once gifts are recovered!)
      let overUndelivered = false;
      if (canDropGifts && airborne) {
        for (const stop of GIFT_DELIVERY_STOPS) {
          const cp = CABIN_CHECKPOINTS[stop.cabinIdx];
          const tx = cp ? cp.x : stop.targetX;
          const tz = cp ? cp.z : stop.targetZ;
          if (!fl.deliveredSet.has(stop.cabinIdx) && Math.hypot(fl.x - tx, fl.z - tz) < 5.2) {
            overUndelivered = true;
            break;
          }
        }
      }

      if (reticleGroupRef.current && reticleRingRef.current) {
        reticleGroupRef.current.visible = canDropGifts && airborne;
        if (reticleGroupRef.current.visible) {
          reticleGroupRef.current.position.set(fl.x, 0.14, fl.z);
          reticleGroupRef.current.rotation.y = fl.yaw;
          const mat = reticleRingRef.current.material as THREE.MeshBasicMaterial;
          const col = overUndelivered ? '#4ade80' : '#fef08a';
          mat.color.set(col);
          const pulse = overUndelivered ? 1.12 + Math.sin(t * 10) * 0.1 : 0.98 + Math.sin(t * 4) * 0.05;
          reticleRingRef.current.scale.set(pulse, pulse, 1);
          if (reticleInnerRef.current) {
            reticleInnerRef.current.rotation.z = t * (overUndelivered ? 2.4 : 0.9);
            (reticleInnerRef.current.material as THREE.MeshBasicMaterial).color.set(col);
          }
        }
      }

      // Trigger gift drop on Click or F ONLY after recovering the stolen gifts from the Snowfield Boss!
      if (canDropGifts && airborne && !sleighStunned && sleighRideAnchorRef.dropCount !== fl.lastDropCount) {
        fl.lastDropCount = sleighRideAnchorRef.dropCount;
        if (now >= fl.nextDropAt) {
          fl.nextDropAt = now + 340;
          // Prefer an idle slot; otherwise recycle the oldest landed gift
          let slot = fl.drops.find((g) => g.state === 'idle');
          if (!slot) {
            let oldestLanded: FallingSkyGift | undefined;
            for (const g of fl.drops) {
              if (g.state === 'landed' && (!oldestLanded || g.landedAt < oldestLanded.landedAt)) {
                oldestLanded = g;
              }
            }
            slot = oldestLanded ?? fl.drops[fl.dropCursor];
            fl.dropCursor = (fl.dropCursor + 1) % MAX_DROPS;
          }
          slot.state = 'falling';
          slot.x = fl.x;
          slot.y = fl.y - 0.35;
          slot.z = fl.z;
          slot.vx = fl.vx * 0.18;
          slot.vy = -1.2;
          slot.vz = fl.vz * 0.18;
          slot.rotY = fl.yaw;
          slot.landedAt = 0;
          playSnowballThrowSfx();
          particleBurstQueueRef.current.push({
            x: fl.x,
            y: fl.y - 0.2,
            z: fl.z,
            kind: 'sparkle',
            count: 10,
          });
        }
      } else {
        fl.lastDropCount = sleighRideAnchorRef.dropCount;
      }

      // Timed Finale 10-Gift Delivery countdown + Villain Anti-Air Snowballs from below!
      let timeLeftSec: number | null = null;
      if (finaleDeliveryActive && !railBuilderOpen && !flightPaused) {
        if (fl.finaleTimerEndsAt === 0) {
          const attemptSec =
            FINALE_ATTEMPT_SECONDS[Math.min(fl.retryCount, FINALE_ATTEMPT_SECONDS.length - 1)];
          fl.finaleTimerEndsAt = now + attemptSec * 1000;
          fl.nextAaShotAt = now + 2200;
        }
        const remMs = fl.finaleTimerEndsAt - now;
        if (remMs <= 0 && fl.deliveredSet.size < GIFT_DELIVERY_STOPS.length) {
          triggerFinaleEmergencyLanding('timeout');
        } else {
          timeLeftSec = Math.max(0, Math.ceil(remMs / 1000));
        }

        // Villains pinned down by heroes below only hurl opportunistic snowballs upward when free & player isn't recovering!
        if (fl.y > 1.8 && now >= fl.nextAaShotAt && now >= fl.stunUntil + 850) {
          let bestIdx = -1;
          let bestDist = 32;
          for (let ai = 0; ai < AMBUSH_SPOTS.length; ai++) {
            const duel = skirmishRef.current.duels[ai];
            if (duel && now < duel.staggerUntil) continue; // Currently staggered by a ground hero's snowball!
            const vx = duel ? duel.x : AMBUSH_SPOTS[ai][0];
            const vz = duel ? duel.z : AMBUSH_SPOTS[ai][2];
            const d = Math.hypot(fl.x - vx, fl.z - vz);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = ai;
            }
          }
          if (bestIdx >= 0) {
            const duel = skirmishRef.current.duels[bestIdx];
            const ax = duel ? duel.x : AMBUSH_SPOTS[bestIdx][0];
            const az = duel ? duel.z : AMBUSH_SPOTS[bestIdx][2];
            if (duel) {
              duel.actionClip = bestIdx === 0 ? 'Throw' : 'attack-melee-right';
              duel.actionUntil = now + 680;
              duel.aimAtSleighUntil = now + 820;
            }
            // Slight 0.22s lead so continuous movement dodges cleanly while hovering gets punished!
            const tx = THREE.MathUtils.clamp(fl.x + fl.vx * 0.22, -39, 39);
            const ty = fl.y + 0.55;
            const tz = THREE.MathUtils.clamp(fl.z + fl.vz * 0.22, -39, 39);
            const d3 = Math.hypot(tx - ax, ty - 1.3, tz - az);
            const tFlight = THREE.MathUtils.clamp(d3 / 17.5, 0.62, 1.5);
            const gravity = 8.5;
            const slot = fl.aaShots[fl.aaCursor];
            fl.aaCursor = (fl.aaCursor + 1) % MAX_AA_SHOTS;
            slot.active = true;
            slot.x = ax;
            slot.y = 1.35;
            slot.z = az;
            slot.vx = (tx - ax) / tFlight;
            slot.vy = (ty - 1.35 + 0.5 * gravity * tFlight * tFlight) / tFlight;
            slot.vz = (tz - az) / tFlight;
            slot.age = 0;
            slot.trailAt = 0;
            fl.nextAaShotAt = now + 1850 + Math.random() * 650;
            playSnowballThrowSfx();
            particleBurstQueueRef.current.push({ x: ax, y: 1.5, z: az, kind: 'snow', count: 14 });
          } else {
            fl.nextAaShotAt = now + 500;
          }
        }
      }

      if (
        !railBuilderOpen &&
        useGameStore.getState().activeCutscene !== 'finale_sleigh_fail_land' &&
        now - fl.lastHudSyncAt > 110
      ) {
        fl.lastHudSyncAt = now;
        setSleighHud({
          active: true,
          canDropGifts,
          delivered: fl.deliveredSet.size,
          total: GIFT_DELIVERY_STOPS.length,
          altitude: Math.round(fl.y),
          overTarget: overUndelivered,
          landed: isLanded,
          canLandHere: openSnow,
          timeLeftSec,
          hp: finaleDeliveryActive ? Math.max(0, FINALE_MAX_HITS - fl.hitCount) : null,
          maxHp: FINALE_MAX_HITS,
          stunned: isHitStunned,
        });
      }
      }
    } else {
      if (reticleGroupRef.current) reticleGroupRef.current.visible = false;
    }

    // Update sleigh 3D transform (gentle hover breathe only when airborne, zero jitter!)
    if (sleighRef.current) {
      const hoverBob = ridingSleigh && fl.y > 0.65 ? Math.sin(t * 2.6) * 0.06 : 0;
      sleighRef.current.position.set(fl.x, fl.y + hoverBob, fl.z);
      sleighRef.current.rotation.set(fl.pitch, fl.yaw, fl.roll, 'YXZ');
    }

    // Silky-smooth skeletal animated twin reindeer (real galloping legs, ZERO jittery statue bobbing!)
    const deerAirborne = ridingSleigh && fl.y > 0.45;
    const desiredClip = deerAirborne
      ? fl.speed > 4.2 || Math.abs(fl.vy) > 1.2
        ? 'run'
        : 'walk'
      : ridingSleigh && fl.speed > 0.8
        ? 'walk'
        : 'idle';
    const timeScale =
      desiredClip === 'run'
        ? THREE.MathUtils.clamp(0.55 + fl.speed * 0.02, 0.55, 0.95)
        : desiredClip === 'walk'
          ? 0.72
          : 0.65;

    const stepDeerRig = (
      rig: typeof assets.deerL,
      side: 'left' | 'right',
      grp: THREE.Group | null,
      phaseOffset: number
    ) => {
      if (deerClipRef.current[side] !== desiredClip) {
        const prev = rig.actions[deerClipRef.current[side]];
        const next = rig.actions[desiredClip] ?? rig.actions['idle'] ?? Object.values(rig.actions)[0];
        if (next) {
          if (prev && prev !== next) prev.fadeOut(0.22);
          next.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.22).play();
          if (phaseOffset > 0) next.time = phaseOffset;
          deerClipRef.current[side] = desiredClip;
        }
      }
      const curAction = rig.actions[deerClipRef.current[side]];
      if (curAction) curAction.setEffectiveTimeScale(timeScale);
      rig.mixer.update(dt);

      if (grp) {
        const targetY = deerAirborne ? 0.12 + Math.sin(t * 2.4 + phaseOffset) * 0.03 : 0;
        const targetPitch = deerAirborne ? THREE.MathUtils.clamp(-fl.vy * 0.01, -0.07, 0.07) : 0;
        const targetBank = deerAirborne ? fl.roll * 0.1 : 0;
        grp.position.y = THREE.MathUtils.lerp(grp.position.y, targetY, 1 - Math.exp(-8 * dt));
        grp.rotation.x = THREE.MathUtils.lerp(grp.rotation.x, targetPitch, 1 - Math.exp(-8 * dt));
        grp.rotation.z = THREE.MathUtils.lerp(grp.rotation.z, targetBank, 1 - Math.exp(-8 * dt));
      }
    };
    stepDeerRig(assets.deerL, 'left', deerLRef.current, 0);
    stepDeerRig(assets.deerR, 'right', deerRRef.current, 0.28);

    // Update 5 Ground Villain Ambushers + 4 Hero Allies & Companion Pet actively battling them on the streets!
    const gsAmbush = useGameStore.getState();
    const showAmbush =
      gameMode === 'play' &&
      !railBuilderOpen &&
      (gsAmbush.activeCutscene === 'finale_sleigh_ambush' ||
        (finaleDeliveryActive && gsAmbush.finaleAmbushSeen));
    finaleSkirmishRef.active = showAmbush;

    const sk = skirmishRef.current;
    const switchVillainClip = (idx: number, nextName: string, once = false) => {
      const duel = sk.duels[idx];
      const rig = assets.ambushModels[idx];
      if (!duel || !rig) return;
      const curAct = rig.actions[duel.clip];
      if (duel.clip === nextName && !once && curAct?.isRunning()) return;
      const next =
        rig.actions[nextName] ??
        rig.actions[rig.isKayKit ? 'Idle_B' : 'idle'] ??
        Object.values(rig.actions)[0];
      if (!next) return;
      if (curAct && curAct !== next) curAct.fadeOut(0.12);
      next.reset();
      if (once) {
        next.setLoop(THREE.LoopOnce, 1);
        next.clampWhenFinished = false;
      } else {
        next.setLoop(THREE.LoopRepeat, Infinity);
      }
      next.fadeIn(0.12).play();
      duel.clip = nextName;
    };

    for (let i = 0; i < AMBUSH_SPOTS.length; i++) {
      const grp = ambushGroupRefs.current[i];
      if (!grp) continue;
      grp.visible = showAmbush;
      if (!showAmbush) continue;

      const pair = FINALE_SKIRMISH_PAIRS[i];
      const duel = sk.duels[i];
      const rig = assets.ambushModels[i];
      const baseVx = pair.villain[0];
      const baseVz = pair.villain[1];
      const baseHx = pair.hero[0];
      const baseHz = pair.hero[1];
      const dirX = baseHx - baseVx;
      const dirZ = baseHz - baseVz;
      const dLen = Math.hypot(dirX, dirZ) || 1;
      const perpX = -dirZ / dLen;
      const perpZ = dirX / dLen;

      // Rhythmic lateral combat footwork for both the Villain and the Defending Hero
      const vWave = Math.sin(t * 1.9 + duel.strafePhase);
      const hWave = Math.sin(t * 2.1 + duel.strafePhase + 1.8);
      const vMoving = Math.abs(Math.cos(t * 1.9 + duel.strafePhase)) > 0.55 && now >= duel.staggerUntil;
      const hMoving = Math.abs(Math.cos(t * 2.1 + duel.strafePhase + 1.8)) > 0.55;

      const recoil = now < duel.staggerUntil ? 0.32 * ((duel.staggerUntil - now) / 620) : 0;
      duel.x = baseVx + perpX * vWave * 0.52 - (dirX / dLen) * recoil;
      duel.z = baseVz + perpZ * vWave * 0.52 - (dirZ / dLen) * recoil;
      const hx = baseHx + perpX * hWave * 0.52;
      const hz = baseHz + perpZ * hWave * 0.52;

      finaleSkirmishRef.heroPos[pair.actor][0] = hx;
      finaleSkirmishRef.heroPos[pair.actor][1] = hz;
      finaleSkirmishRef.heroYaw[pair.actor] = Math.atan2(duel.x - hx, duel.z - hz);

      // Trigger alternating snowball / spell exchanges between Hero and Villain!
      if (now >= duel.nextExchangeAt) {
        duel.nextExchangeAt = now + 1150 + ((i * 230) % 550);
        const fromHero = duel.heroTurn;
        duel.heroTurn = !duel.heroTurn;
        const sx0 = fromHero ? hx : duel.x;
        const sz0 = fromHero ? hz : duel.z;
        const tx0 = fromHero ? duel.x : hx;
        const tz0 = fromHero ? duel.z : hz;
        const flightDur = 0.28;
        const bSlot = sk.balls[sk.ballCursor];
        sk.ballCursor = (sk.ballCursor + 1) % MAX_SKIRMISH_BALLS;
        bSlot.active = true;
        bSlot.fromHero = fromHero;
        bSlot.magic = fromHero && pair.actor === 'mage';
        bSlot.pairIdx = i;
        bSlot.x = sx0;
        bSlot.y = fromHero && pair.actor === 'pet' ? 0.55 : 1.05;
        bSlot.z = sz0;
        bSlot.tx = tx0;
        bSlot.tz = tz0;
        bSlot.vx = (tx0 - sx0) / flightDur;
        bSlot.vy = 1.35;
        bSlot.vz = (tz0 - sz0) / flightDur;
        bSlot.age = 0;
        bSlot.dur = flightDur;

        if (fromHero) {
          duel.heroActionClip =
            pair.actor === 'mage'
              ? 'Ranged_Magic_Spellcasting'
              : pair.actor === 'pet'
                ? 'dance'
                : 'Throw';
          duel.heroActionUntil = now + 620;
        } else if (now >= duel.staggerUntil && now >= duel.aimAtSleighUntil) {
          duel.actionClip = rig.isKayKit ? 'Throw' : 'attack-melee-right';
          duel.actionUntil = now + 620;
        }
      }

      // Select Hero combat animation (Attack / Flinch -> Strafe -> Combat Idle)
      const heroAct =
        now < duel.heroActionUntil
          ? duel.heroActionClip
          : hMoving
            ? pair.actor === 'pet'
              ? 'run'
              : 'Walking_A'
            : pair.actor === 'mage'
              ? 'Ranged_Magic_Raise'
              : pair.actor === 'pet'
                ? 'dance'
                : 'Idle_B';
      finaleSkirmishRef.heroClips[pair.actor] = heroAct;

      // Select Villain skeletal animation (Hit Stagger -> Throw -> Strafe -> Combat Idle, ZERO T-pose!)
      const desiredVClip =
        now < duel.staggerUntil
          ? rig.isKayKit
            ? 'Hit_A'
            : 'emote-no'
          : now < duel.actionUntil
            ? duel.actionClip
            : vMoving
              ? rig.isKayKit
                ? 'Walking_A'
                : 'walk'
              : rig.isKayKit
                ? 'Idle_B'
                : 'idle';
      const isOnceClip = now < duel.staggerUntil || now < duel.actionUntil;
      switchVillainClip(i, desiredVClip, isOnceClip);
      rig.mixer.update(dt);

      const targetYaw =
        now < duel.aimAtSleighUntil
          ? Math.atan2(fl.x - duel.x, fl.z - duel.z)
          : Math.atan2(hx - duel.x, hz - duel.z);
      let yDiff = ((targetYaw - duel.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (yDiff < -Math.PI) yDiff += Math.PI * 2;
      duel.yaw += yDiff * (1 - Math.exp(-12 * dt));

      grp.position.set(duel.x, 0, duel.z);
      grp.rotation.y = duel.yaw;
    }

    // Step ground skirmish snowballs & magic bolts flying between Heroes and Villains
    for (let i = 0; i < MAX_SKIRMISH_BALLS; i++) {
      const sb = sk.balls[i];
      const mesh = skirmishBallRefs.current[i];
      if (!mesh) continue;
      if (!sb.active || !showAmbush) {
        sb.active = false;
        mesh.visible = false;
        continue;
      }
      sb.age += dt;
      sb.vy -= 9.5 * dt;
      sb.x += sb.vx * dt;
      sb.y += sb.vy * dt;
      sb.z += sb.vz * dt;
      if (sb.age >= sb.dur) {
        sb.active = false;
        mesh.visible = false;
        const duel = sk.duels[sb.pairIdx];
        const pair = FINALE_SKIRMISH_PAIRS[sb.pairIdx];
        if (duel && pair) {
          if (sb.fromHero) {
            duel.staggerUntil = now + 560;
            particleBurstQueueRef.current.push({
              x: duel.x,
              y: 1.0,
              z: duel.z,
              kind: sb.magic ? 'sparkle' : 'snow',
              count: 10,
            });
          } else {
            duel.heroActionClip = pair.actor === 'pet' ? 'run' : 'Hit_A';
            duel.heroActionUntil = now + 420;
            particleBurstQueueRef.current.push({
              x: sb.tx,
              y: 0.95,
              z: sb.tz,
              kind: 'snow',
              count: 8,
            });
          }
        }
        continue;
      }
      mesh.visible = true;
      mesh.position.set(sb.x, Math.max(0.25, sb.y), sb.z);
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.color.set(sb.magic ? '#fde047' : sb.fromHero ? '#e0f2fe' : '#ffe4e6');
      mat.emissive.set(sb.magic ? '#f59e0b' : sb.fromHero ? '#38bdf8' : '#f43f5e');
    }

    for (let i = 0; i < MAX_AA_SHOTS; i++) {
      const s = fl.aaShots[i];
      const mesh = aaShotMeshRefs.current[i];
      if (!mesh) continue;
      if (!s.active || !showAmbush) {
        s.active = false;
        mesh.visible = false;
        continue;
      }
      s.age += dt;
      s.vy -= 8.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      if (s.y < 0.2 || s.age > 3.2) {
        s.active = false;
        mesh.visible = false;
        continue;
      }

      if (now - s.trailAt > 90) {
        s.trailAt = now;
        particleBurstQueueRef.current.push({ x: s.x, y: s.y, z: s.z, kind: 'snow', count: 3 });
      }

      // Check direct aerial collision against the flying sleigh (with generous 2.7s post-hit grace immunity = ZERO stunlock!)
      if (ridingSleigh && Math.hypot(s.x - fl.x, s.y - (fl.y + 0.55), s.z - fl.z) < 1.55) {
        s.active = false;
        mesh.visible = false;
        if (now >= fl.immuneUntil && applyPlayerStun(560, 2100)) {
          fl.hitCount += 1;
          fl.stunUntil = playerStunRef.until;
          fl.immuneUntil = playerStunRef.immuneUntil;
          fl.nextAaShotAt = Math.max(fl.nextAaShotAt, now + 2300);
          // Clear any other already-in-flight AA snowballs close to the sleigh so recovery is 100% fair
          for (let k = 0; k < MAX_AA_SHOTS; k++) {
            const other = fl.aaShots[k];
            if (other.active && Math.hypot(other.x - fl.x, other.z - fl.z) < 15) {
              other.active = false;
              const om = aaShotMeshRefs.current[k];
              if (om) om.visible = false;
            }
          }
          fl.vx = 0;
          fl.vy = 0;
          fl.vz = 0;
          playSnowballHitSfx();
          playToyClackSfx();
          particleBurstQueueRef.current.push({
            x: fl.x,
            y: fl.y + 0.8,
            z: fl.z,
            kind: 'snow',
            count: 34,
          });

          if (
            fl.hitCount >= FINALE_MAX_HITS &&
            !fl.celebratedAll &&
            fl.deliveredSet.size < GIFT_DELIVERY_STOPS.length
          ) {
            triggerFinaleEmergencyLanding('hits');
            break;
          }
        } else {
          // Harmlessly deflect during post-hit grace window
          particleBurstQueueRef.current.push({ x: s.x, y: s.y, z: s.z, kind: 'snow', count: 10 });
        }
        continue;
      }

      mesh.visible = true;
      mesh.position.set(s.x, s.y, s.z);
    }

    // Update pulsing house target inverted-triangle arrows while flying in free gift-drop mode
    for (let i = 0; i < GIFT_DELIVERY_STOPS.length; i++) {
      const grp = targetBeamRefs.current[i];
      if (!grp) continue;
      const stop = GIFT_DELIVERY_STOPS[i];
      const show = ridingSleigh && canDropGifts && fl.y > 0.65 && !fl.deliveredSet.has(stop.cabinIdx);
      grp.visible = show;
      const arrow = targetArrowRefs.current[i];
      if (show && arrow) {
        arrow.position.y = 3.65 + Math.sin(t * 3.8 + i) * 0.3;
        arrow.rotation.y = t * 1.9 + i;
      }
    }

    // Step falling sky gifts & keep landed gifts on the snow until completely out of camera view!
    let hasActiveDrops = false;
    for (let i = 0; i < MAX_DROPS; i++) {
      if (fl.drops[i].state !== 'idle') {
        hasActiveDrops = true;
        break;
      }
    }
    if (!hasActiveDrops) return;

    state.camera.updateMatrixWorld();
    dropProjMatrix.multiplyMatrices(state.camera.projectionMatrix, state.camera.matrixWorldInverse);
    dropFrustum.setFromProjectionMatrix(dropProjMatrix);

    for (let i = 0; i < MAX_DROPS; i++) {
      const d = fl.drops[i];
      const grp = dropGroupRefs.current[i];
      if (!grp) continue;
      if (d.state === 'idle') {
        grp.visible = false;
        continue;
      }

      if (d.state === 'landed') {
        grp.visible = true;
        grp.position.set(d.x, d.y, d.z);
        grp.rotation.set(0, d.rotY, 0);
        // Clear once outside camera frustum or gently after 7.5s so stray drops never litter the road
        const ageLanded = now - d.landedAt;
        if (ageLanded > 7500) {
          d.state = 'idle';
          grp.visible = false;
        } else if (ageLanded > 1200) {
          dropSphere.center.set(d.x, d.y + 0.35, d.z);
          if (!dropFrustum.intersectsSphere(dropSphere)) {
            d.state = 'idle';
            grp.visible = false;
          }
        }
        continue;
      }

      // Gently slow-falling sky gift
      d.vy = Math.max(-6.4, d.vy - 9.2 * dt);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.vx *= Math.exp(-2.0 * dt);
      d.vz *= Math.exp(-2.0 * dt);
      d.rotY += dt * 1.6;

      grp.visible = true;
      grp.position.set(d.x, d.y, d.z);
      grp.rotation.set(Math.sin(t * 5 + i) * 0.12, d.rotY, Math.cos(t * 4.5 + i) * 0.12);

      if (d.y <= 0.018) {
        d.state = 'landed';
        d.y = 0.018;
        d.landedAt = now;
        grp.position.set(d.x, d.y, d.z);
        grp.rotation.set(0, d.rotY, 0);

        // Check if this gift landed at any of the 10 village cabins' open front-door pads!
        let hitStop: (typeof GIFT_DELIVERY_STOPS)[number] | null = null;
        let hitX = d.x;
        let hitZ = d.z;
        let bestD = 5.4;
        for (const stop of GIFT_DELIVERY_STOPS) {
          const cp = CABIN_CHECKPOINTS[stop.cabinIdx];
          const tx = cp ? cp.x : stop.targetX;
          const tz = cp ? cp.z : stop.targetZ;
          const dist = Math.min(
            Math.hypot(d.x - tx, d.z - tz),
            Math.hypot(d.x - stop.targetX, d.z - stop.targetZ)
          );
          if (dist < bestD) {
            bestD = dist;
            hitStop = stop;
            hitX = tx;
            hitZ = tz;
          }
        }

        if (hitStop) {
          // Open that cabin's front door so the resident steps out and waves up at you!
          cabinGiftArrivalRef.current[hitStop.cabinIdx] = performance.now();
          const wasNew = !fl.deliveredSet.has(hitStop.cabinIdx);
          if (wasNew) {
            fl.deliveredSet.add(hitStop.cabinIdx);
            finaleFailReasonRef.remainingGifts = Math.max(
              0,
              GIFT_DELIVERY_STOPS.length - fl.deliveredSet.size
            );
          }
          playBellSfx();
          playGiftOpenSfx();
          particleBurstQueueRef.current.push({
            x: hitX,
            y: 0.75,
            z: hitZ,
            kind: 'sparkle',
            count: wasNew ? 38 : 20,
          });

          if (wasNew && fl.deliveredSet.size >= GIFT_DELIVERY_STOPS.length && !fl.celebratedAll) {
            fl.celebratedAll = true;
            celebrationTriggerRef.count += 1;
            playClimaxFanfareSfx();
            if (useGameStore.getState().finaleDeliveryActive) {
              fl.finaleTimerEndsAt = 0;
              for (let k = 0; k < MAX_DROPS; k++) {
                fl.drops[k].state = 'idle';
                const dg = dropGroupRefs.current[k];
                if (dg) dg.visible = false;
              }
              setFinaleDeliveryActive(false);
              setSleighHud(null);
              triggerCutscene('finale_gift_cutscene', true);
            } else {
              showToast({
                kind: 'milestone',
                icon: '',
                title: 'Hoàn thành phát quà trên trời!',
                message: 'Cả mười ngôi nhà trong thị trấn đều đã nhận quà từ cỗ xe tuần lộc bay của bạn!',
              });
            }
          }
        } else {
          particleBurstQueueRef.current.push({
            x: d.x,
            y: 0.35,
            z: d.z,
            kind: 'snow',
            count: 14,
          });
        }
      }
    }
  });

  return (
    <group name="flying-reindeer-sleigh">
      {/* Solid collider at the sleigh's current parked position (removed while flying!) */}
      {!ridingSleigh && (
        <RigidBody
          key={`sleigh_park_${parkPose.x.toFixed(1)}_${parkPose.z.toFixed(1)}`}
          type="fixed"
          colliders={false}
          position={[parkPose.x, 0, parkPose.z]}
          rotation={[0, parkPose.yaw, 0]}
        >
          <CuboidCollider args={[0.95, 0.7, 1.25]} position={[0, 0.7, -0.1]} restitution={0} />
          <CuboidCollider args={[1.05, 0.75, 0.95]} position={[0, 0.75, 2.55]} restitution={0} />
        </RigidBody>
      )}

      {/* Ground glowing ring & cyan quest beacon when parked */}
      <mesh
        ref={parkRingRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[parkPose.x, 0.055, parkPose.z]}
      >
        <ringGeometry args={[1.6, 1.95, 28]} />
        <meshBasicMaterial
          color={isTracksQuestPending ? '#38bdf8' : '#fde047'}
          transparent
          opacity={0.78}
          depthWrite={false}
        />
      </mesh>
      <group
        ref={questBeaconRef}
        position={[parkPose.x, 0, parkPose.z]}
        visible={false}
      >
        <mesh position={[0, 4.45, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.78, 1.55, 3]} />
          <meshStandardMaterial color="#7dd3fc" emissive="#38bdf8" emissiveIntensity={2.6} />
        </mesh>
      </group>

      {/* The Flying Sleigh + Twin Rigged Animated Reindeer Team + Stacked Presents */}
      <group
        ref={sleighRef}
        position={[parkPose.x, parkPose.y, parkPose.z]}
        rotation={[0, parkPose.yaw, 0]}
      >
        <primitive object={assets.sled} scale={1.75} />

        {/* Festive gift cargo tucked snugly behind the driver's seat (only visible once gifts are recovered!) */}
        {(gameMode === 'title' || giftsRecovered) && (
          <>
            <primitive object={assets.cargo[0]} position={[-0.18, 0.42, -0.72]} scale={0.55} />
            <primitive object={assets.cargo[1]} position={[0.18, 0.42, -0.72]} scale={0.55} />
            <primitive object={assets.cargo[2]} position={[0.0, 0.70, -0.72]} rotation={[0, 0.22, 0]} scale={0.5} />
          </>
        )}

        {/* Twin Animated Reindeer harnessed ahead of the sleigh */}
        <group ref={deerLRef} position={[-0.64, 0, 2.55]}>
          <primitive object={assets.deerL.model} scale={0.72} />
        </group>
        <group ref={deerRRef} position={[0.64, 0, 2.55]}>
          <primitive object={assets.deerR.model} scale={0.72} />
        </group>

        {/* Subtle golden harness reins connecting sleigh to both reindeer (castShadow enabled!) */}
        <mesh castShadow position={[-0.45, 0.72, 1.45]} rotation={[Math.PI / 2, 0, 0.1]}>
          <cylinderGeometry args={[0.035, 0.035, 2.2, 6]} />
          <meshStandardMaterial color="#facc15" emissive="#f59e0b" emissiveIntensity={0.6} />
        </mesh>
        <mesh castShadow position={[0.45, 0.72, 1.45]} rotation={[Math.PI / 2, 0, -0.1]}>
          <cylinderGeometry args={[0.035, 0.035, 2.2, 6]} />
          <meshStandardMaterial color="#facc15" emissive="#f59e0b" emissiveIntensity={0.6} />
        </mesh>

        {/* Warm magical sleigh headlamp */}
        <pointLight position={[0, 1.15, 1.2]} color="#fde047" intensity={2.4} distance={9} />
      </group>

      {/* Decorative Snow Ground Target Reticle directly beneath the flying sleigh (no sky beam) */}
      <group ref={reticleGroupRef} visible={false}>
        <mesh ref={reticleRingRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[1.55, 1.88, 36]} />
          <meshBasicMaterial color="#fef08a" transparent opacity={0.88} depthWrite={false} />
        </mesh>
        <mesh ref={reticleInnerRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <ringGeometry args={[0.92, 1.12, 4]} />
          <meshBasicMaterial color="#fef08a" transparent opacity={0.72} depthWrite={false} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <circleGeometry args={[0.28, 16]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.92} depthWrite={false} />
        </mesh>
        {/* 4 crisp directional crosshair ticks */}
        {[
          [0, 2.05, 0.14, 0.55],
          [0, -2.05, 0.14, 0.55],
          [2.05, 0, 0.55, 0.14],
          [-2.05, 0, 0.55, 0.14],
        ].map(([tx, tz, w, h], idx) => (
          <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[tx, 0.015, tz]}>
            <planeGeometry args={[w, h]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.85} depthWrite={false} />
          </mesh>
        ))}
      </group>

      {/* 10 Floating Inverted Triangle Arrows over each cabin's open front-door yard (zero house clipping!) */}
      {GIFT_DELIVERY_STOPS.map((stop, i) => {
        const cp = CABIN_CHECKPOINTS[stop.cabinIdx];
        const tx = cp ? cp.x : stop.targetX;
        const tz = cp ? cp.z : stop.targetZ;
        return (
          <group
            key={`sky_target_${stop.id}`}
            ref={(el) => {
              targetBeamRefs.current[i] = el;
            }}
            position={[tx, 0.12, tz]}
            visible={false}
          >
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[1.25, 1.62, 32]} />
              <meshBasicMaterial color="#fbbf24" transparent opacity={0.82} depthWrite={false} />
            </mesh>
            <mesh
              ref={(el) => {
                targetArrowRefs.current[i] = el;
              }}
              position={[0, 3.65, 0]}
              rotation={[Math.PI, 0, 0]}
            >
              <coneGeometry args={[0.76, 1.5, 3]} />
              <meshStandardMaterial color="#fef08a" emissive="#f59e0b" emissiveIntensity={2.6} />
            </mesh>
          </group>
        );
      })}

      {/* Gently slow-falling sky gifts (no parachute) */}
      {assets.dropBoxes.map((box, i) => (
        <group
          key={`sky_drop_${i}`}
          ref={(el) => {
            dropGroupRefs.current[i] = el;
          }}
          visible={false}
        >
          <primitive object={box} scale={0.78} />
        </group>
      ))}

      {/* 5 Awakened Villain Ambushers hurling snowballs upward during the Finale 10-Gift Delivery */}
      {AMBUSH_SPOTS.map(([ax, , az], i) => (
        <group
          key={`aa_villain_${i}`}
          ref={(el) => {
            ambushGroupRefs.current[i] = el;
          }}
          position={[ax, 0, az]}
          visible={false}
        >
          <primitive object={assets.ambushModels[i].obj} scale={assets.ambushModels[i].scale} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
            <ringGeometry args={[0.7, 0.95, 20]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.55} depthWrite={false} />
          </mesh>
        </group>
      ))}

      {/* Ground Skirmish Snowballs & Magic Bolts traded between Heroes and Villains */}
      {Array.from({ length: MAX_SKIRMISH_BALLS }, (_, i) => (
        <mesh
          key={`skirmish_ball_${i}`}
          ref={(el) => {
            skirmishBallRefs.current[i] = el;
          }}
          visible={false}
        >
          <sphereGeometry args={[0.2, 8, 6]} />
          <meshStandardMaterial
            color="#e0f2fe"
            emissive="#38bdf8"
            emissiveIntensity={1.6}
            roughness={0.3}
          />
        </mesh>
      ))}

      {/* Crimson-frost Anti-Air Snowballs hurled upward from below at the flying sleigh */}
      {Array.from({ length: MAX_AA_SHOTS }, (_, i) => (
        <mesh
          key={`aa_shot_${i}`}
          ref={(el) => {
            aaShotMeshRefs.current[i] = el;
          }}
          visible={false}
        >
          <sphereGeometry args={[0.42, 10, 8]} />
          <meshStandardMaterial
            color="#ffe4e6"
            emissive="#f43f5e"
            emissiveIntensity={2.2}
            roughness={0.25}
          />
        </mesh>
      ))}
    </group>
  );
}

useGLTF.preload(MODEL_URLS.sled);
useGLTF.preload(PET_INFO.deer.url);
