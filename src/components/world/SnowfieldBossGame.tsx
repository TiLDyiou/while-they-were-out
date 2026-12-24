import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import {
  CuboidCollider,
  CylinderCollider,
  RigidBody,
  type RapierRigidBody,
} from '@react-three/rapier';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_URLS, PLAYER_SPRINT_SPEED } from '../../config/world';
import {
  applyPlayerStun,
  particleBurstQueueRef,
  playerKnockbackRef,
  playerPosRef,
  playerStunRef,
  playerTeleportRef,
  snowballChargeRef,
  snowballHitListenersRef,
  snowballTargetsRef,
  snowfieldGiftHaulRef,
  useGameStore,
  type ZoneCenterInfo,
} from '../../stores/useGameStore';
import { useKayKitClips } from '../../utils/kayKitAnimations';
import { RAIL_TOTAL_LENGTH, sampleRailLoop } from '../../utils/railNetwork';
import {
  playBellSfx,
  playClimaxFanfareSfx,
  playGiftOpenSfx,
  playMagicCastSfx,
  playSnowballHitSfx,
  playToyClackSfx,
  playTrainWhistleSfx,
} from '../../utils/soundEffects';
import { hitTestSegmentCylinder, StunHalo } from './StunHalo';

function localToWorld(
  zc: ZoneCenterInfo,
  lx: number,
  ly: number,
  lz: number
): [number, number, number] {
  const c = Math.cos(zc.rotY);
  const s = Math.sin(zc.rotY);
  return [zc.x + lx * c + lz * s, ly, zc.z - lx * s + lz * c];
}

function worldToLocal(zc: ZoneCenterInfo, wx: number, wz: number): [number, number] {
  const c = Math.cos(-zc.rotY);
  const s = Math.sin(-zc.rotY);
  const dx = wx - zc.x;
  const dz = wz - zc.z;
  return [dx * c + dz * s, -dx * s + dz * c];
}

function worldDirToLocal(zc: ZoneCenterInfo, vx: number, vz: number): [number, number] {
  const c = Math.cos(-zc.rotY);
  const s = Math.sin(-zc.rotY);
  return [vx * c + vz * s, -vx * s + vz * c];
}

function angleLerp(cur: number, target: number, alpha: number): number {
  let diff = ((target - cur + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return cur + diff * alpha;
}

interface BossShot {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

const MAX_BOSS_SHOTS = 14;
const BOSS_VANTAGE_POINTS: ReadonlyArray<readonly [number, number]> = [
  [-4.4, -3.05],
  [0, -2.75],
  [4.4, -3.05],
];

type GuardKind = 'robot' | 'raider' | 'alien';

interface GuardState {
  kind: GuardKind;
  unlockAtGifts: number;
  lx: number;
  lz: number;
  kvx: number;
  kvz: number;
  wx: number;
  wz: number;
  yaw: number;
  waypoints: ReadonlyArray<readonly [number, number]>;
  wpIdx: number;
  pauseUntil: number;
  stunUntil: number;
  alertUntil: number;
  reactUntil: number;
  distractLx: number;
  distractLz: number;
  distractUntil: number;
  hitFlashUntil: number;
  anim: string;
}

type HaulHelperStage =
  | 'to_pile'
  | 'pick_pause'
  | 'to_corridor_out'
  | 'to_wagon'
  | 'drop_pause'
  | 'to_corridor_back'
  | 'cheer';

interface HaulHelperState {
  lx: number;
  lz: number;
  yaw: number;
  corridorX: number;
  cheerLx: number;
  cheerLz: number;
  queue: number[];
  curBox: number;
  carrying: boolean;
  pauseUntil: number;
  stage: HaulHelperStage;
  anim: string;
}

const GIFTS_TO_RESCUE = 5;
const PLAYER_MAX_HP = 5;
const SAFE_ZONE_LOCAL: readonly [number, number] = [3.2, 9.0];
const SAFE_ZONE_RADIUS = 2.15;

const SAFE_STACK_SLOTS: ReadonlyArray<readonly [number, number, number]> = [
  [1.85, 0, 9.35],
  [2.52, 0, 9.8],
  [3.2, 0, 9.95],
  [3.88, 0, 9.8],
  [4.55, 0, 9.35],
];

const WAGON_GIFT_SLOTS: ReadonlyArray<{ pos: [number, number, number]; rot: number; sc: number }> = [
  { pos: [-0.24, 0.5, -0.26], rot: 0.2, sc: 0.42 },
  { pos: [0.24, 0.5, -0.26], rot: -0.35, sc: 0.42 },
  { pos: [-0.24, 0.5, 0.24], rot: 0.5, sc: 0.42 },
  { pos: [0.24, 0.5, 0.24], rot: -0.45, sc: 0.42 },
  { pos: [0.0, 0.52, 0.0], rot: 0.15, sc: 0.41 },
  { pos: [-0.18, 0.86, -0.14], rot: 0.35, sc: 0.38 },
  { pos: [0.18, 0.86, -0.14], rot: -0.25, sc: 0.38 },
  { pos: [-0.16, 0.86, 0.18], rot: 0.6, sc: 0.38 },
  { pos: [0.16, 0.86, 0.18], rot: -0.5, sc: 0.38 },
];

const CONE_COLOR_PATROL = new THREE.Color('#fbbf24');
const CONE_COLOR_DISTRACT = new THREE.Color('#38bdf8');
const CONE_COLOR_CHASE = new THREE.Color('#f87171');

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createVisionConeAssets() {
  // UV-mapped 62° sector (half-angle 0.54 rad -> cos(0.54)=0.858, matching exact dot > 0.85 gameplay detection!)
  const segs = 22;
  const halfAng = 0.54;
  const rInner = 0.26;
  const rOuter = 4.95;
  const positions = new Float32Array((segs + 1) * 2 * 3);
  const uvs = new Float32Array((segs + 1) * 2 * 2);
  const indices: number[] = [];

  for (let s = 0; s <= segs; s++) {
    const u = s / segs;
    const ang = -halfAng + u * halfAng * 2;
    const sn = Math.sin(ang);
    const cs = Math.cos(ang);
    const v0 = s * 2;
    const v1 = v0 + 1;
    positions[v0 * 3] = sn * rInner;
    positions[v0 * 3 + 1] = 0;
    positions[v0 * 3 + 2] = cs * rInner;
    uvs[v0 * 2] = u;
    uvs[v0 * 2 + 1] = 0;

    positions[v1 * 3] = sn * rOuter;
    positions[v1 * 3 + 1] = 0;
    positions[v1 * 3 + 2] = cs * rOuter;
    uvs[v1 * 2] = u;
    uvs[v1 * 2 + 1] = 1;

    if (s < segs) {
      const i0 = s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i1, i3, i0, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let py = 0; py < size; py++) {
      const v = py / (size - 1);
      const nearFade = smoothstep01(0, 0.11, v);
      const body = v < 0.93 ? (1 - v * 0.72) * 0.36 : 0;
      const rimDist = Math.abs(v - 0.948) / 0.035;
      const rim = rimDist < 1 ? (1 - rimDist * rimDist) * 0.94 : 0;
      for (let px = 0; px < size; px++) {
        const u = px / (size - 1);
        const centerTick =
          v > 0.2 && v < 0.88
            ? Math.max(0, 1 - Math.abs(u - 0.5) / 0.016) * 0.22 * (1 - v * 0.38)
            : 0;
        const radialAlpha = nearFade * Math.max(body + centerTick, rim);
        const side = smoothstep01(0, 0.11, u) * smoothstep01(1, 0.89, u);
        const idx = (py * size + px) * 4;
        d[idx] = 255;
        d[idx + 1] = 255;
        d[idx + 2] = 255;
        d[idx + 3] = Math.round(255 * Math.min(1, radialAlpha) * side);
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;

  return { geo, tex };
}

function createDashTrackTextures() {
  // 1. Tileable directional chevron + side-rail track (repeats cleanly along Z without polygon overlap or stretching)
  const size = 128;
  const trackCanvas = document.createElement('canvas');
  trackCanvas.width = size;
  trackCanvas.height = size;
  const ctx = trackCanvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    // Soft lane tint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(6, 0, size - 12, size);

    // Crisp side rails (invariant along Y so RepeatWrapping is seamless)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.fillRect(2, 0, 5, size);
    ctx.fillRect(size - 7, 0, 5, size);

    // Centered upward chevron (py=0 maps to +Z dash direction when flipY=false on -90deg X plane)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(28, 86);
    ctx.lineTo(size * 0.5, 38);
    ctx.lineTo(size - 28, 86);
    ctx.stroke();
  }
  const trackTex = new THREE.CanvasTexture(trackCanvas);
  trackTex.flipY = false;
  trackTex.wrapS = THREE.ClampToEdgeWrapping;
  trackTex.wrapT = THREE.RepeatWrapping;
  trackTex.needsUpdate = true;

  // 2. Smooth leading-edge energy fill sweep (brightest at py=0 leading edge, soft fade toward Boss feet)
  const fillCanvas = document.createElement('canvas');
  fillCanvas.width = 64;
  fillCanvas.height = 128;
  const fctx = fillCanvas.getContext('2d');
  if (fctx) {
    const grad = fctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    grad.addColorStop(0.14, 'rgba(255, 255, 255, 0.68)');
    grad.addColorStop(0.85, 'rgba(255, 255, 255, 0.34)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.12)');
    fctx.fillStyle = grad;
    fctx.fillRect(0, 0, 64, 128);
  }
  const fillTex = new THREE.CanvasTexture(fillCanvas);
  fillTex.flipY = false;
  fillTex.wrapS = THREE.ClampToEdgeWrapping;
  fillTex.wrapT = THREE.ClampToEdgeWrapping;
  fillTex.needsUpdate = true;

  return { trackTex, fillTex };
}

function createGuardRig(source: THREE.Object3D, anims: THREE.AnimationClip[]) {
  const model = skeletonClone(source);
  model.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = false;
      o.receiveShadow = false;
      o.frustumCulled = false;
    }
  });
  const mixer = new THREE.AnimationMixer(model);
  const actions: Record<string, THREE.AnimationAction> = {};
  for (const cl of anims) actions[cl.name] = mixer.clipAction(cl);
  return { model, mixer, actions };
}

export function SnowfieldBossGame({ zc }: { zc: ZoneCenterInfo }) {
  const { scene: bossGltf } = useGLTF(MODEL_URLS.npcRogueRedPink);
  const { scene: launcherGltf } = useGLTF(MODEL_URLS.kkSnowballCannon);
  const { scene: robotGltf, animations: robotAnims } = useGLTF(MODEL_URLS.miniRobot);
  const { scene: raiderGltf, animations: raiderAnims } = useGLTF(MODEL_URLS.miniRaider);
  const { scene: alienGltf, animations: alienAnims } = useGLTF(MODEL_URLS.miniAlien);
  const { scene: giftRedGltf } = useGLTF(MODEL_URLS.kkPresentRed);
  const giftBlueGltf = giftRedGltf;
  const { scene: giftYellowGltf } = useGLTF(MODEL_URLS.kkPresentYellow);
  const { scene: giftGreenGltf } = useGLTF(MODEL_URLS.kkPresentGreen);
  const { scene: knightGltf } = useGLTF(MODEL_URLS.npcSoldier);
  const { scene: barbGltf } = useGLTF(MODEL_URLS.npcMaleB);
  const { scene: mageGltf } = useGLTF(MODEL_URLS.npcMage);
  const { scene: rangerGltf } = useGLTF(MODEL_URLS.npcRanger);
  const { scene: trainWagonGltf } = useGLTF(MODEL_URLS.kkTrainEmpty);
  const kayKitClips = useKayKitClips();

  const snowBranch = useGameStore((s) => s.zoneBranches.snowfield);
  const snowDone = useGameStore((s) => s.zonesDone.snowfield);
  const railVersion = useGameStore((s) => s.railVersion);
  const bossHudActive = useGameStore((s) => Boolean(s.bossHud?.active));
  const gameMode = useGameStore((s) => s.gameMode);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const missionGuide = useGameStore((s) => s.missionGuide);
  const markZoneDone = useGameStore((s) => s.markZoneDone);
  const setZoneBranch = useGameStore((s) => s.setZoneBranch);
  const triggerCutscene = useGameStore((s) => s.triggerCutscene);
  const setBossHud = useGameStore((s) => s.setBossHud);
  const showToast = useGameStore((s) => s.showToast);

  // Boss rig: Đạo Chích Bóng Đêm (Rogue_RedPink) carrying the handheld Snowball Launcher in handslot.r!
  const bossRig = useMemo(() => {
    const model = skeletonClone(bossGltf);
    model.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });
    const handSlot = model.getObjectByName('handslot.r');
    if (handSlot) {
      const gun = launcherGltf.clone();
      gun.scale.setScalar(0.92);
      gun.rotation.set(0, 0, -Math.PI / 2);
      handSlot.add(gun);
    }
    const mixer = new THREE.AnimationMixer(model);
    const actions: Record<string, THREE.AnimationAction> = {};
    for (const cl of kayKitClips) actions[cl.name] = mixer.clipAction(cl);
    return { model, mixer, actions };
  }, [bossGltf, launcherGltf, kayKitClips]);

  // 3 Patrolling Toy Guards active at all times from 0 gifts: Robot, Raider, and Alien
  const guardRigs = useMemo(
    () => [
      createGuardRig(robotGltf, robotAnims),
      createGuardRig(raiderGltf, raiderAnims),
      createGuardRig(alienGltf, alienAnims),
    ],
    [robotGltf, robotAnims, raiderGltf, raiderAnims, alienGltf, alienAnims]
  );

  // Soft radial-gradient + front scanner-arc vision sector on snow (matches exact 5.0m / dot > 0.85 detection)
  const visionConeAssets = useMemo(() => createVisionConeAssets(), []);
  const dashTrackAssets = useMemo(() => createDashTrackTextures(), []);

  useEffect(() => {
    return () => {
      visionConeAssets.geo.dispose();
      visionConeAssets.tex.dispose();
      dashTrackAssets.trackTex.dispose();
      dashTrackAssets.fillTex.dispose();
    };
  }, [visionConeAssets, dashTrackAssets]);

  // Massive 22-box Stolen Christmas Present Mountain!
  // Indices 0..4: front 5 glowing Heist Target Crates; 5..15: dense grounded base; 16..21: flush 2nd tier resting ONLY on big solid base crates!
  const stolenGiftPile = useMemo(() => {
    const layout: Array<{ src: THREE.Object3D; pos: [number, number, number]; rot: number; sc: number }> = [
      // 5 front/flank Heist Target Crates (indices 0..4, y = 0)
      { src: giftRedGltf, pos: [-3.1, 0, -4.45], rot: 0.3, sc: 1.12 },
      { src: giftBlueGltf, pos: [3.1, 0, -4.45], rot: -0.4, sc: 1.08 },
      { src: giftYellowGltf, pos: [-1.45, 0, -5.05], rot: 0.65, sc: 1.1 },
      { src: giftGreenGltf, pos: [1.45, 0, -5.05], rot: -0.45, sc: 1.05 },
      { src: giftRedGltf, pos: [0.0, 0, -5.35], rot: 0.15, sc: 1.15 },

      // 11 dense grounded base crates spanning the entire snow rampart (indices 5..15, y = 0)
      { src: giftGreenGltf, pos: [-2.25, 0, -6.25], rot: 0.12, sc: 1.18 }, // anchor 5 (top y ~ 1.08)
      { src: giftGreenGltf, pos: [-0.82, 0, -6.45], rot: -0.08, sc: 1.2 }, // anchor 6 (top y ~ 1.10)
      { src: giftGreenGltf, pos: [0.82, 0, -6.45], rot: 0.1, sc: 1.2 },    // anchor 7 (top y ~ 1.10)
      { src: giftGreenGltf, pos: [2.25, 0, -6.25], rot: -0.15, sc: 1.18 }, // anchor 8 (top y ~ 1.08)
      { src: giftRedGltf, pos: [-3.4, 0, -5.8], rot: 0.4, sc: 1.15 },      // anchor 9 (top y ~ 0.68)
      { src: giftRedGltf, pos: [3.4, 0, -5.8], rot: -0.35, sc: 1.15 },     // anchor 10 (top y ~ 0.68)
      { src: giftBlueGltf, pos: [-4.15, 0, -6.4], rot: 0.25, sc: 1.08 },
      { src: giftBlueGltf, pos: [4.15, 0, -6.4], rot: -0.25, sc: 1.08 },
      { src: giftYellowGltf, pos: [-2.75, 0, -5.25], rot: -0.3, sc: 1.08 },
      { src: giftYellowGltf, pos: [2.75, 0, -5.25], rot: 0.3, sc: 1.08 },
      { src: giftBlueGltf, pos: [0.0, 0, -6.75], rot: 0.05, sc: 1.15 },

      // 6 flush upper-tier crates resting DIRECTLY on top of the big green/red base anchors (zero floating!)
      { src: giftRedGltf, pos: [-2.25, 1.05, -6.25], rot: 0.55, sc: 0.96 },
      { src: giftYellowGltf, pos: [-0.82, 1.08, -6.45], rot: 0.25, sc: 1.0 },
      { src: giftRedGltf, pos: [0.82, 1.08, -6.45], rot: -0.4, sc: 0.98 },
      { src: giftBlueGltf, pos: [2.25, 1.05, -6.25], rot: 0.35, sc: 0.92 },
      { src: giftYellowGltf, pos: [-3.4, 0.66, -5.8], rot: -0.2, sc: 0.88 },
      { src: giftYellowGltf, pos: [3.4, 0.66, -5.8], rot: 0.22, sc: 0.88 },
    ];
    return layout.map((it) => ({ ...it, obj: it.src.clone() }));
  }, [giftRedGltf, giftBlueGltf, giftYellowGltf, giftGreenGltf]);

  // Visual copies stacked inside Knight's Safe Drop-Off Zone as you rescue them (0..4)
  const safeZoneGifts = useMemo(() => {
    const srcs = [giftRedGltf, giftBlueGltf, giftYellowGltf, giftGreenGltf, giftRedGltf];
    return SAFE_STACK_SLOTS.map((pos, i) => ({
      pos,
      rot: i * 0.7,
      obj: srcs[i].clone(),
    }));
  }, [giftRedGltf, giftBlueGltf, giftYellowGltf, giftGreenGltf]);

  // Carried present box displayed right in the player's hands while running back to Safe Zone!
  const carriedGiftObj = useMemo(() => giftRedGltf.clone(), [giftRedGltf]);

  // Post-boss gift-hauling crew (Knight, Barbarian, Mage, Ranger) + railway gift wagon!
  const haulCrewRigs = useMemo(() => {
    const sources = [knightGltf, barbGltf, mageGltf, rangerGltf];
    const carrySrcs = [giftRedGltf, giftGreenGltf, giftBlueGltf, giftYellowGltf];
    return sources.map((src, i) => {
      const model = skeletonClone(src);
      model.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = false;
          o.receiveShadow = false;
          o.frustumCulled = false;
        }
      });
      const mixer = new THREE.AnimationMixer(model);
      const actions: Record<string, THREE.AnimationAction> = {};
      for (const cl of kayKitClips) actions[cl.name] = mixer.clipAction(cl);
      const carryObj = carrySrcs[i].clone();
      return { model, mixer, actions, carryObj };
    });
  }, [knightGltf, barbGltf, mageGltf, rangerGltf, giftRedGltf, giftGreenGltf, giftBlueGltf, giftYellowGltf, kayKitClips]);

  const haulWagonAssets = useMemo(() => {
    const wagon = trainWagonGltf.clone();
    wagon.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    const colorSrcs = [
      giftRedGltf,
      giftBlueGltf,
      giftGreenGltf,
      giftYellowGltf,
      giftRedGltf,
      giftBlueGltf,
      giftGreenGltf,
      giftYellowGltf,
      giftRedGltf,
    ];
    const stackedGifts = WAGON_GIFT_SLOTS.map((slot, i) => ({
      ...slot,
      obj: colorSrcs[i].clone(),
    }));
    return { wagon, stackedGifts };
  }, [trainWagonGltf, giftRedGltf, giftBlueGltf, giftYellowGltf, giftGreenGltf]);

  // Exact railway anchor alongside this Snowfield zone for the post-victory gift wagon
  const haulTrackAnchor = useMemo(() => {
    const isCorner = zc.slot === 'ne_corner';
    const targetWorld: [number, number, number] = isCorner
      ? [19, 0, -27.2]
      : localToWorld(zc, zc.slot === 'north' ? 3.2 : 0, 0, zc.slot === 'north' ? -12.5 : -11.5);
    let bestS = 0;
    let bestD2 = Infinity;
    const steps = 400;
    for (let i = 0; i < steps; i++) {
      const s = (i / steps) * RAIL_TOTAL_LENGTH;
      const pt = sampleRailLoop(s);
      const d2 = (pt.x - targetWorld[0]) ** 2 + (pt.z - targetWorld[2]) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestS = s;
      }
    }
    const startPt = sampleRailLoop(bestS);
    const [dropLx, dropLz] = worldToLocal(zc, startPt.x, startPt.z);
    return {
      isCorner,
      startS: bestS,
      dropLx,
      dropLz: isCorner ? dropLz - 1.55 : dropLz + 1.35,
      corridorZ: isCorner ? 2.6 : -7.4,
    };
  }, [zc, railVersion]);

  const bossGroupRef = useRef<THREE.Group | null>(null);
  const bossBodyRef = useRef<RapierRigidBody | null>(null);
  const bossDashArrowRef = useRef<THREE.Group | null>(null);
  const bossDashBaseRef = useRef<THREE.Mesh | null>(null);
  const bossDashFillRef = useRef<THREE.Mesh | null>(null);
  const bossDashTipRef = useRef<THREE.Mesh | null>(null);
  const bossIdleParkedRef = useRef(false);
  const bossShotMeshRefs = useRef<Array<THREE.Mesh | null>>([]);
  const guardGroupRefs = useRef<Array<THREE.Group | null>>([null, null, null]);
  const visionConeRefs = useRef<Array<THREE.Mesh | null>>([null, null, null]);
  const giftPileRef = useRef<THREE.Group | null>(null);
  const stolenBoxRefs = useRef<Array<THREE.Group | null>>([]);
  const giftBeaconRefs = useRef<Array<THREE.Mesh | null>>([]);
  const safeZoneGroupRef = useRef<THREE.Group | null>(null);
  const safeGiftRefs = useRef<Array<THREE.Group | null>>([]);
  const playerCarryRef = useRef<THREE.Group | null>(null);
  const haulCrewGroupRef = useRef<THREE.Group | null>(null);
  const haulHelperRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const haulCarryRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const haulWagonRef = useRef<THREE.Group | null>(null);
  const wagonGiftRefs = useRef<Array<THREE.Group | null>>([]);

  const makeInitialHaul = () => {
    const dlx = haulTrackAnchor.dropLx;
    const dlz = haulTrackAnchor.dropLz;
    // Start all 4 friends entering naturally from the open front/mid arena (2 calm trips each!)
    const helpers: HaulHelperState[] = [
      {
        lx: -3.6,
        lz: 1.8,
        yaw: Math.PI,
        corridorX: -3.3,
        cheerLx: dlx - 2.3,
        cheerLz: dlz + 0.4,
        queue: [0, 4],
        curBox: -1,
        carrying: false,
        pauseUntil: 0,
        stage: 'to_pile',
        anim: '',
      },
      {
        lx: 3.6,
        lz: 1.4,
        yaw: Math.PI,
        corridorX: 3.3,
        cheerLx: dlx + 2.3,
        cheerLz: dlz + 0.4,
        queue: [2, 6],
        curBox: -1,
        carrying: false,
        pauseUntil: 0,
        stage: 'to_pile',
        anim: '',
      },
      {
        lx: -1.4,
        lz: 3.4,
        yaw: Math.PI,
        corridorX: -2.8,
        cheerLx: dlx - 1.1,
        cheerLz: dlz + 0.65,
        queue: [1, 5],
        curBox: -1,
        carrying: false,
        pauseUntil: 0,
        stage: 'to_pile',
        anim: '',
      },
      {
        lx: 1.6,
        lz: 3.8,
        yaw: Math.PI,
        corridorX: 2.8,
        cheerLx: dlx + 1.1,
        cheerLz: dlz + (haulTrackAnchor.isCorner ? -0.9 : 0.65),
        queue: [3, 7],
        curBox: -1,
        carrying: false,
        pauseUntil: 0,
        stage: 'to_pile',
        anim: '',
      },
    ];
    return {
      running: false,
      boxPicked: Array(stolenGiftPile.length).fill(false) as boolean[],
      boxLoaded: Array(WAGON_GIFT_SLOTS.length).fill(false) as boolean[],
      loadedCount: 0,
      wagonS: haulTrackAnchor.startS,
      wagonSpeed: 0,
      whistleBlown: false,
      helpers,
    };
  };

  const haulRef = useRef(makeInitialHaul());

  const makeInitialGuards = (): GuardState[] => [
    {
      kind: 'robot',
      unlockAtGifts: 0,
      lx: -6.4,
      lz: -1.6,
      kvx: 0,
      kvz: 0,
      wx: 0,
      wz: 0,
      yaw: 0.4,
      waypoints: [
        [-8.6, -2.2],
        [-1.4, -2.4],
        [-2.2, 3.2],
        [-8.5, 2.8],
      ],
      wpIdx: 0,
      pauseUntil: 0,
      stunUntil: 0,
      alertUntil: 0,
      reactUntil: 0,
      distractLx: 0,
      distractLz: 0,
      distractUntil: 0,
      hitFlashUntil: 0,
      anim: '',
    },
    {
      kind: 'raider',
      unlockAtGifts: 0,
      lx: 6.4,
      lz: -1.6,
      kvx: 0,
      kvz: 0,
      wx: 0,
      wz: 0,
      yaw: -0.4,
      waypoints: [
        [8.6, -2.2],
        [1.4, -2.4],
        [2.2, 3.2],
        [8.5, 2.8],
      ],
      wpIdx: 0,
      pauseUntil: 0,
      stunUntil: 0,
      alertUntil: 0,
      reactUntil: 0,
      distractLx: 0,
      distractLz: 0,
      distractUntil: 0,
      hitFlashUntil: 0,
      anim: '',
    },
    {
      kind: 'alien',
      unlockAtGifts: 0,
      lx: 0.0,
      lz: 2.2,
      kvx: 0,
      kvz: 0,
      wx: 0,
      wz: 0,
      yaw: 0.0,
      waypoints: [
        [6.6, 2.5],
        [-6.6, 2.5],
        [-4.2, -1.5],
        [4.2, -1.5],
      ],
      wpIdx: 0,
      pauseUntil: 0,
      stunUntil: 0,
      alertUntil: 0,
      reactUntil: 0,
      distractLx: 0,
      distractLz: 0,
      distractUntil: 0,
      hitFlashUntil: 0,
      anim: '',
    },
  ];

  const stRef = useRef({
    defeated: false,
    giftsRescued: Array(GIFTS_TO_RESCUE).fill(false) as boolean[],
    giftsDelivered: 0,
    carryingGiftIdx: -1,
    playerHp: PLAYER_MAX_HP,
    hitFlashAt: 0,
    bossLx: 0,
    bossLz: -3.05,
    bossKvx: 0,
    bossKvz: 0,
    bossWx: 0,
    bossWz: 0,
    bossYaw: 0,
    bossAnim: '',
    bossStunUntil: 0,
    bossHitUntil: 0,
    bossSmallHits: 0,
    bossLastSmallHitAt: 0,
    bossAlertTriggered: false,
    bossDashPhase: 'idle' as 'idle' | 'telegraph' | 'lunge' | 'recover',
    bossDashStartedAt: 0,
    bossDashDuration: 820,
    bossDashLen: 9.2,
    bossDashUntil: 0,
    bossNextDashAt: 0,
    bossDashDirX: 0,
    bossDashDirZ: 1,
    bossDashTrailAt: 0,
    bossContactRecoverUntil: 0,
    bossVantageIdx: 1,
    bossVantageHoldUntil: 0,
    bossNextShotAt: 0,
    bossThrowUntil: 0,
    bossShots: Array.from({ length: MAX_BOSS_SHOTS }, (): BossShot => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
    })),
    bossShotCursor: 0,
    lastPreQuestToastAt: 0,
    guards: makeInitialGuards(),
    statusText: 'Lẻn vào ôm 5 hộp quà phát sáng hoặc giữ chuột nén Cầu Tuyết Khổng Lồ hất văng lính gác!',
    lastHudSyncAt: 0,
  });

  const switchHaulClip = (idx: number, name: string) => {
    const h = haulRef.current.helpers[idx];
    if (!h || h.anim === name) return;
    const rig = haulCrewRigs[idx];
    const next = rig.actions[name] || rig.actions['Idle_A'] || Object.values(rig.actions)[0];
    if (!next) return;
    const prev = rig.actions[h.anim];
    if (prev && prev !== next) prev.fadeOut(0.12);
    next.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.12).play();
    h.anim = name;
  };

  const switchBossClip = (name: string, once = false, timeScale = 1) => {
    const st = stRef.current;
    const prev = bossRig.actions[st.bossAnim];
    if (st.bossAnim === name && !once && prev?.isRunning()) return;
    const next = bossRig.actions[name] ?? bossRig.actions['Idle_B'] ?? bossRig.actions['Idle_A'];
    if (!next) return;
    if (prev && prev !== next) {
      if (st.bossAnim === 'Death_A') prev.stop();
      else prev.fadeOut(0.14);
    }
    next.reset();
    next.timeScale = timeScale;
    if (once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = name === 'Death_A';
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
    }
    next.fadeIn(0.14).play();
    st.bossAnim = name;
  };

  const switchGuardClip = (idx: number, name: string, once = false) => {
    const g = stRef.current.guards[idx];
    const rig = guardRigs[idx];
    if (!g || !rig) return;
    const prev = rig.actions[g.anim];
    if (g.anim === name && !once && prev?.isRunning()) return;
    const next = rig.actions[name] ?? rig.actions['idle'];
    if (!next) return;
    if (prev && prev !== next) {
      if (g.anim === 'die') prev.stop();
      else prev.fadeOut(0.14);
    }
    if (name !== 'die') {
      // Kenney 'die' rotates root flat onto the floor, and 'walk'/'idle' do NOT keyframe root.rotation!
      rig.actions['die']?.stop();
      const rootBone = rig.model.getObjectByName('root');
      if (rootBone) {
        rootBone.rotation.set(0, 0, 0);
        rootBone.position.set(0, 0, 0);
      }
    }
    next.reset();
    if (once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = name === 'die';
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
    }
    next.fadeIn(0.14).play();
    g.anim = name;
  };

  useEffect(() => {
    stRef.current.bossAnim = '';
    stRef.current.guards.forEach((g) => {
      g.anim = '';
    });
    switchBossClip('Idle_B');
    guardRigs.forEach((_, idx) => switchGuardClip(idx, 'idle'));
    haulCrewRigs.forEach((rig) => {
      const idle = rig.actions['Running_A'] || rig.actions['Idle_A'] || Object.values(rig.actions)[0];
      idle?.reset().setLoop(THREE.LoopRepeat, Infinity).play();
    });
    return () => {
      bossRig.mixer.stopAllAction();
      guardRigs.forEach((r) => r.mixer.stopAllAction());
      haulCrewRigs.forEach((r) => r.mixer.stopAllAction());
      stRef.current.bossAnim = '';
      stRef.current.guards.forEach((g) => {
        g.anim = '';
      });
      snowballChargeRef.carrySpeedMult = 1;
      snowballChargeRef.canChargeGiant = true;
      snowballChargeRef.charging = false;
      snowballChargeRef.power = 0;
      snowballChargeRef.limitedAmmo = false;
      snowballChargeRef.ammo = 7;
      snowballChargeRef.maxAmmo = 7;
      snowfieldGiftHaulRef.active = false;
      setBossHud(null);
    };
  }, [bossRig, guardRigs, haulCrewRigs, setBossHud]);

  const pushBossHudNow = (inArena: boolean) => {
    const st = stRef.current;
    if (!inArena || st.defeated || useGameStore.getState().zonesDone.snowfield) {
      setBossHud(null);
      return;
    }
    setBossHud({
      active: true,
      giftsDelivered: st.giftsDelivered,
      giftsTotal: GIFTS_TO_RESCUE,
      carryingGift: st.carryingGiftIdx >= 0,
      chargePower: 0,
      playerHp: st.playerHp,
      playerMaxHp: PLAYER_MAX_HP,
      snowballAmmo: snowballChargeRef.ammo,
      snowballMaxAmmo: snowballChargeRef.maxAmmo,
      hitFlashAt: st.hitFlashAt,
      statusText: st.statusText,
    });
  };

  const resetHeist = () => {
    const st = stRef.current;
    st.defeated = false;
    st.giftsRescued = Array(GIFTS_TO_RESCUE).fill(false);
    st.giftsDelivered = 0;
    st.carryingGiftIdx = -1;
    st.playerHp = PLAYER_MAX_HP;
    playerStunRef.until = 0;
    playerStunRef.immuneUntil = 0;
    st.bossLx = 0;
    st.bossLz = -3.05;
    st.bossKvx = 0;
    st.bossKvz = 0;
    st.bossStunUntil = 0;
    st.bossSmallHits = 0;
    st.bossLastSmallHitAt = 0;
    st.bossAlertTriggered = false;
    st.bossDashPhase = 'idle';
    st.bossContactRecoverUntil = 0;
    st.bossVantageIdx = 1;
    st.bossVantageHoldUntil = 0;
    st.bossNextShotAt = performance.now() + 1800;
    st.bossShots.forEach((b) => (b.active = false));
    st.guards = makeInitialGuards();
    st.statusText =
      'Lẻn vào ôm 5 hộp quà phát sáng, né đạn súng tuyết và giữ chuột nén Cầu Tuyết Khổng Lồ hất văng lính gác!';
    snowballChargeRef.carrySpeedMult = 1;
    snowballChargeRef.canChargeGiant = true;
    snowballChargeRef.ammo = 7;
    snowballChargeRef.maxAmmo = 7;
    snowballChargeRef.limitedAmmo = false;
    guardRigs.forEach((_, idx) => switchGuardClip(idx, 'idle'));
    switchBossClip('Idle_B');
  };

  const handlePlayerCaught = (stunMs = 540) => {
    const st = stRef.current;
    const now = performance.now();
    if (st.defeated || !applyPlayerStun(stunMs, 1750)) return;
    st.playerHp = Math.max(0, st.playerHp - 1);
    st.hitFlashAt = now;
    playSnowballHitSfx();
    particleBurstQueueRef.current.push({
      x: playerPosRef.x,
      y: playerPosRef.y + 0.9,
      z: playerPosRef.z,
      kind: 'snow',
      count: 26,
    });

    if (st.carryingGiftIdx >= 0) {
      st.carryingGiftIdx = -1;
      snowballChargeRef.carrySpeedMult = 1;
      snowballChargeRef.canChargeGiant = true;
      playToyClackSfx();
      st.statusText = 'Bị tóm rồi! Hộp quà vừa trượt về núi quà, giữ chuột nén cầu tuyết hất văng chúng đi!';
    }

    if (st.playerHp <= 0) {
      resetHeist();
      setZoneBranch('snowfield', null);
      setBossHud(null);
      const [rx, , rz] = localToWorld(zc, SAFE_ZONE_LOCAL[0] + 1.4, 0.4, SAFE_ZONE_LOCAL[1] + 2.4);
      playerTeleportRef.x = rx;
      playerTeleportRef.y = 0.4;
      playerTeleportRef.z = rz;
      playerTeleportRef.yaw = zc.rotY + Math.PI;
      playerTeleportRef.pending = true;
      if (useGameStore.getState().ridingSleigh) {
        useGameStore.getState().setRidingSleigh(false);
      }
      showToast({
        kind: 'story',
        icon: '',
        title: 'Thử lại nhé',
        message:
          'Hiệp Sĩ vừa kéo bạn ra ngoài nghỉ một nhịp. Bạn có thể đi dạo quanh thị trấn hoặc nói chuyện lại với Hiệp Sĩ khi sẵn sàng nhé!',
      });
      return;
    }
    pushBossHudNow(true);
  };

  const applyGuardSnowballHit = (i: number, vx: number, vz: number, power: number) => {
    const st = stRef.current;
    const g = st.guards[i];
    if (!g) return;
    const now = performance.now();
    const isGiant = power >= 0.55;
    const [lDirX, lDirZ] = worldDirToLocal(zc, vx, vz);
    const dLen = Math.hypot(lDirX, lDirZ) || 1;
    const knock = isGiant ? 13.5 : 5.8;
    g.kvx = (lDirX / dLen) * knock;
    g.kvz = (lDirZ / dLen) * knock;
    // Giant snowball ALWAYS stuns much longer than small snowball (4.2s vs 1.6s)!
    g.stunUntil = Math.max(g.stunUntil, now + (isGiant ? 4200 : 1600));
    g.alertUntil = 0;
    g.hitFlashUntil = now + 280;
    // Kenney mini-characters have no stun animation -> use 'die' (dead) animation!
    switchGuardClip(i, 'die', true);
    particleBurstQueueRef.current.push({
      x: g.wx,
      y: 0.72,
      z: g.wz,
      kind: isGiant ? 'sparkle' : 'snow',
      count: isGiant ? 34 : 18,
    });
    if (isGiant) playGiftOpenSfx();
    if (useGameStore.getState().bossHud?.active) pushBossHudNow(true);
  };

  const applyBossSnowballHit = (vx: number, vz: number, power: number) => {
    const st = stRef.current;
    const now = performance.now();
    // Completely unaffected by snowballs while preparing to Dash (telegraph windup)!
    if (st.bossDashPhase === 'telegraph') {
      playToyClackSfx();
      particleBurstQueueRef.current.push({ x: st.bossWx, y: 1.2, z: st.bossWz, kind: 'snow', count: 14 });
      return;
    }
    const isGiant = power >= 0.55;
    const [lDirX, lDirZ] = worldDirToLocal(zc, vx, vz);
    const dLen = Math.hypot(lDirX, lDirZ) || 1;
    st.bossHitUntil = now + 320;

    // 1 Giant snowball OR 3 consecutive small snowballs (within 4.5s window) = Full Knockout (Death_A)!
    const alreadyKnockedFlat = st.bossAnim === 'Death_A' && now < st.bossStunUntil;
    let triggerKnockout = isGiant;
    if (!isGiant && !alreadyKnockedFlat) {
      if (now - st.bossLastSmallHitAt > 4500) st.bossSmallHits = 0;
      st.bossSmallHits += 1;
      st.bossLastSmallHitAt = now;
      if (st.bossSmallHits >= 3) {
        triggerKnockout = true;
      }
    }

    if (triggerKnockout) {
      st.bossSmallHits = 0;
      st.bossKvx = (lDirX / dLen) * 14.0;
      st.bossKvz = (lDirZ / dLen) * 14.0;
      // Giant snowball ALWAYS stuns longer (4.2s) than 3-small-ball combo (2.6s) or 1 small ball (1.15s)!
      st.bossStunUntil = Math.max(st.bossStunUntil, now + (isGiant ? 4200 : 2600));
      st.bossDashPhase = 'idle';
      st.bossNextDashAt = now + (isGiant ? 4800 : 3400);
      switchBossClip('Death_A', true);
      playBellSfx();
      playGiftOpenSfx();
      st.statusText = isGiant
        ? 'Trúng phóc! Đạo Chích văng nằm bẹp rồi, tranh thủ ôm quà chạy ngay!'
        : 'Đủ ba quả tuyết liên tiếp! Đạo Chích ngã vật ra rồi, ôm quà chạy ngay!';
      particleBurstQueueRef.current.push({
        x: st.bossWx,
        y: 1.3,
        z: st.bossWz,
        kind: 'sparkle',
        count: 48,
      });
    } else if (!alreadyKnockedFlat) {
      const committedDash = st.bossDashPhase === 'lunge';
      if (!committedDash) {
        st.bossKvx = (lDirX / dLen) * 4.2;
        st.bossKvz = (lDirZ / dLen) * 4.2;
        st.bossStunUntil = Math.max(st.bossStunUntil, now + 1150);
        switchBossClip('Hit_A', true);
      }
      st.statusText =
        st.bossSmallHits === 2
          ? 'Trúng hai quả liên tiếp rồi, thêm một quả nữa là Đạo Chích ngã gục!'
          : 'Đạo Chích bị choáng nhẹ, ném liên tiếp ba quả nhỏ hoặc nén cầu tuyết to để hạ gục!';
      particleBurstQueueRef.current.push({
        x: st.bossWx,
        y: 1.2,
        z: st.bossWz,
        kind: 'snow',
        count: 20,
      });
    }
    if (useGameStore.getState().bossHud?.active) pushBossHudNow(true);
  };

  // Register exact swept cylinder hitboxes for Boss + all 4 Guards (works BEFORE and DURING quest!)
  useEffect(() => {
    const targets = snowballTargetsRef.current;
    return () => {
      targets.delete('snowfield_boss');
      for (let i = 0; i < 4; i++) targets.delete(`snowfield_guard_${i}`);
    };
  }, []);

  // Giant Bowling Snowball AoE ground blast + Small Snowball stealth ground distraction
  useEffect(() => {
    const listener = (
      bx: number,
      by: number,
      bz: number,
      vx: number,
      vz: number,
      power: number,
      isGroundImpact: boolean
    ): boolean => {
      if (!isGroundImpact) return false;
      const gs = useGameStore.getState();
      if (gs.zonesDone.snowfield) return false;
      const st = stRef.current;
      if (st.defeated) return false;

      const now = performance.now();
      const isGiant = power >= 0.55;
      const [bLx, bLz] = worldToLocal(zc, bx, bz);

      // 1. Giant Bowling Snowball AoE shockwave (3.8m radius: full knockout on Guards + light stagger on Boss!)
      if (isGiant && by < 2.2) {
        let hitAny = false;
        for (let i = 0; i < st.guards.length; i++) {
          const g = st.guards[i];
          if (st.giftsDelivered < g.unlockAtGifts) continue;
          // Skip guard already struck directly on this exact frame
          if (g.hitFlashUntil > now + 240) continue;
          const dist = Math.hypot(bx - g.wx, bz - g.wz);
          if (dist < 3.8) {
            hitAny = true;
            // Push outward radially from splash center (blended with ball velocity)
            const outX = g.wx - bx;
            const outZ = g.wz - bz;
            applyGuardSnowballHit(i, vx * 0.4 + outX * 6, vz * 0.4 + outZ * 6, power);
          }
        }
        // If Boss is caught in the Giant Snowball shockwave (not preparing dash / already directly hit / lying flat) -> light stun!
        const bossAlreadyFlat = st.bossAnim === 'Death_A' && now < st.bossStunUntil;
        if (
          st.bossDashPhase !== 'telegraph' &&
          st.bossHitUntil <= now + 260 &&
          !bossAlreadyFlat &&
          Math.hypot(bx - st.bossWx, bz - st.bossWz) < 3.8
        ) {
          hitAny = true;
          const outX = st.bossWx - bx;
          const outZ = st.bossWz - bz;
          const [lDirX, lDirZ] = worldDirToLocal(zc, vx * 0.35 + outX * 5, vz * 0.35 + outZ * 5);
          const dLen = Math.hypot(lDirX, lDirZ) || 1;
          st.bossKvx = (lDirX / dLen) * 5.2;
          st.bossKvz = (lDirZ / dLen) * 5.2;
          st.bossHitUntil = now + 280;
          st.bossStunUntil = Math.max(st.bossStunUntil, now + 1150);
          switchBossClip('Hit_A', true);
          particleBurstQueueRef.current.push({
            x: st.bossWx,
            y: 1.2,
            z: st.bossWz,
            kind: 'snow',
            count: 22,
          });
        }
        if (hitAny) {
          particleBurstQueueRef.current.push({
            x: bx,
            y: Math.max(0.35, by),
            z: bz,
            kind: 'sparkle',
            count: 30,
          });
          return false;
        }
      }

      // 2. Stealth Distraction! Small snowball landing on snow lures nearby patrolling guards to inspect!
      if (gs.zoneBranches.snowfield === 'boss' && !isGiant && Math.abs(bLx) < 9.5 && bLz > -7.2 && bLz < 4.8) {
        let lured = false;
        const clampedLx = THREE.MathUtils.clamp(bLx, -8.8, 8.8);
        const clampedLz = THREE.MathUtils.clamp(bLz, -3.6, 4.2);
        for (let i = 0; i < st.guards.length; i++) {
          const g = st.guards[i];
          if (st.giftsDelivered < g.unlockAtGifts) continue;
          if (now < g.stunUntil || now < g.alertUntil) continue;
          if (Math.hypot(clampedLx - g.lx, clampedLz - g.lz) < 6.5) {
            g.distractLx = clampedLx;
            g.distractLz = clampedLz;
            g.distractUntil = now + 3400;
            lured = true;
          }
        }
        if (lured) {
          playToyClackSfx();
          st.statusText = 'Lính gác bị đánh lạc hướng rồi! Lẻn vòng sau lưng ôm quà ngay!';
          pushBossHudNow(true);
        }
      }

      return false;
    };

    snowballHitListenersRef.current.add(listener);
    return () => {
      snowballHitListenersRef.current.delete(listener);
    };
  }, [zc]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const now = performance.now();
    const st = stRef.current;

    const gs = useGameStore.getState();
    const haulLive = snowfieldGiftHaulRef.active && haulRef.current.running;

    // Fast-exit when Snowfield is completely inactive (Title screen, or after Boss victory & wagon haul finish!)
    if (gameMode === 'title' || (snowDone && !haulLive)) {
      if (!bossIdleParkedRef.current) {
        bossIdleParkedRef.current = true;
        snowballChargeRef.limitedAmmo = false;
        if (bossGroupRef.current) bossGroupRef.current.visible = false;
        guardGroupRefs.current.forEach((gg) => {
          if (gg) gg.visible = false;
        });
        visionConeRefs.current.forEach((c) => {
          if (c) c.visible = false;
        });
        bossShotMeshRefs.current.forEach((m) => {
          if (m) m.visible = false;
        });
        if (bossDashArrowRef.current) bossDashArrowRef.current.visible = false;
        if (giftPileRef.current) giftPileRef.current.visible = false;
        if (safeZoneGroupRef.current) safeZoneGroupRef.current.visible = false;
        if (playerCarryRef.current) playerCarryRef.current.visible = false;
        if (haulCrewGroupRef.current) haulCrewGroupRef.current.visible = false;
        if (haulWagonRef.current) haulWagonRef.current.visible = false;
        if (bossBodyRef.current) {
          bossBodyRef.current.setNextKinematicTranslation({ x: zc.x, y: -10, z: zc.z });
        }
        snowballTargetsRef.current.delete('snowfield_boss');
        for (let i = 0; i < 4; i++) snowballTargetsRef.current.delete(`snowfield_guard_${i}`);
      }
      return;
    }
    bossIdleParkedRef.current = false;

    const isFrozen =
      gs.freezeActive ||
      gs.sandboxFreezeActive ||
      gs.storyPoseMode === 'freeze_ok' ||
      gs.storyPoseMode === 'freeze_dead';

    if (!isFrozen) {
      if (!snowDone) {
        bossRig.mixer.update(dt);
        guardRigs.forEach((r) => r.mixer.update(dt));
      }
      if (haulLive) {
        haulCrewRigs.forEach((r) => r.mixer.update(dt));
      }
    }

    // World coords of boss & guards
    const bWorld = localToWorld(zc, st.bossLx, 0, st.bossLz);
    st.bossWx = bWorld[0];
    st.bossWz = bWorld[2];
    st.guards.forEach((g) => {
      const gw = localToWorld(zc, g.lx, 0, g.lz);
      g.wx = gw[0];
      g.wz = gw[2];
    });

    const heistLive =
      gameMode === 'play' &&
      !snowDone &&
      snowBranch === 'boss' &&
      !activeCutscene &&
      missionGuide === null &&
      !isFrozen &&
      !st.defeated;

    const [pLocalX, pLocalZ] = worldToLocal(zc, playerPosRef.x, playerPosRef.z);
    const distToArena = Math.hypot(pLocalX, pLocalZ);
    const inArena =
      heistLive && Math.abs(pLocalX) <= 10.6 && pLocalZ >= -9.0 && pLocalZ <= 12.6;
    snowballChargeRef.limitedAmmo = inArena;

    // --- STOLEN PILE VISIBILITY (shrinks as you rescue 0..4, OR during post-boss 4-hero haul!) ---
    if (giftPileRef.current) {
      giftPileRef.current.visible = (!snowDone && gameMode === 'play') || haulLive;
    }
    for (let i = 0; i < stolenGiftPile.length; i++) {
      const boxGrp = stolenBoxRefs.current[i];
      if (!boxGrp) continue;
      if (haulLive) {
        boxGrp.visible = !haulRef.current.boxPicked[i];
      } else if (i < GIFTS_TO_RESCUE) {
        boxGrp.visible = !st.giftsRescued[i] && st.carryingGiftIdx !== i;
      } else {
        boxGrp.visible = true;
      }
    }
    for (let i = 0; i < GIFTS_TO_RESCUE; i++) {
      const beacon = giftBeaconRefs.current[i];
      if (!beacon) continue;
      const showBeacon =
        heistLive && !st.giftsRescued[i] && st.carryingGiftIdx !== i && st.carryingGiftIdx < 0;
      beacon.visible = showBeacon;
      if (showBeacon) {
        const pulse = 0.92 + Math.sin(t * 5 + i) * 0.14;
        beacon.scale.set(pulse, pulse, 1);
      }
    }

    // Safe Drop-Off Zone & Rescued Stack beside Knight
    if (safeZoneGroupRef.current) {
      safeZoneGroupRef.current.visible = heistLive;
    }
    for (let i = 0; i < GIFTS_TO_RESCUE; i++) {
      const sg = safeGiftRefs.current[i];
      if (sg) sg.visible = heistLive && i < st.giftsDelivered;
    }

    // Carried gift box right in front of player's chest/hands! If player leaves arena, drop it cleanly back to the pile.
    if (!inArena && st.carryingGiftIdx >= 0) {
      st.carryingGiftIdx = -1;
    }
    if (playerCarryRef.current) {
      const carrying = inArena && st.carryingGiftIdx >= 0;
      playerCarryRef.current.visible = carrying;
      snowballChargeRef.carrySpeedMult = carrying ? 0.85 : 1;
      snowballChargeRef.canChargeGiant = !carrying;
      if (carrying) {
        const pyaw = playerPosRef.yaw;
        playerCarryRef.current.position.set(
          playerPosRef.x + Math.sin(pyaw) * 0.40,
          playerPosRef.y + 0.52 + Math.sin(t * 10) * 0.025,
          playerPosRef.z + Math.cos(pyaw) * 0.40
        );
        playerCarryRef.current.rotation.set(0, pyaw, 0);
      }
    }

    // --- POST-BOSS GIFT HAUL: 4 characters gather every box onto the railway wagon behind Snowfield! ---
    if (haulCrewGroupRef.current && haulWagonRef.current) {
      if (haulLive) {
        const haul = haulRef.current;
        haulCrewGroupRef.current.visible = true;
        haulWagonRef.current.visible = true;

        if (haul.loadedCount >= 8) {
          if (!haul.whistleBlown) {
            haul.whistleBlown = true;
            // Top off the final center gift on the wagon & clear remaining mountain boxes cleanly!
            haul.boxLoaded[8] = true;
            for (let b = 0; b < haul.boxPicked.length; b++) haul.boxPicked[b] = true;
            playTrainWhistleSfx();
            playBellSfx();
            const wPt = sampleRailLoop(haul.wagonS);
            particleBurstQueueRef.current.push({ x: wPt.x, y: 1.4, z: wPt.z, kind: 'sparkle', count: 44 });
          }
          haul.wagonSpeed = THREE.MathUtils.lerp(haul.wagonSpeed, 5.2, 1 - Math.exp(-2.0 * dt));
          haul.wagonS += haul.wagonSpeed * dt;
        }
        const wSample = sampleRailLoop(haul.wagonS);
        haulWagonRef.current.position.set(wSample.x, 0.09, wSample.z);
        haulWagonRef.current.rotation.set(0, wSample.rotY, 0);

        for (let i = 0; i < WAGON_GIFT_SLOTS.length; i++) {
          const wg = wagonGiftRefs.current[i];
          if (wg) wg.visible = haul.boxLoaded[i];
        }

        const [wLx, wLz] = worldToLocal(zc, wSample.x, wSample.z);
        for (let i = 0; i < haul.helpers.length; i++) {
          const h = haul.helpers[i];
          const grp = haulHelperRefs.current[i];
          const carry = haulCarryRefs.current[i];

          if (h.stage === 'to_pile' && h.curBox < 0) {
            if (h.queue.length > 0) h.curBox = h.queue.shift()!;
            else h.stage = 'cheer';
          }

          if (h.stage === 'pick_pause') {
            switchHaulClip(i, 'Interact');
            if (now >= h.pauseUntil) {
              haul.boxPicked[h.curBox] = true;
              const upperIdx = h.curBox + 8;
              if (upperIdx < haul.boxPicked.length) haul.boxPicked[upperIdx] = true;
              const upperIdx2 = h.curBox + 14;
              if (upperIdx2 < haul.boxPicked.length) haul.boxPicked[upperIdx2] = true;
              h.carrying = true;
              h.stage = haulTrackAnchor.isCorner ? 'to_wagon' : 'to_corridor_out';
              playToyClackSfx();
              const pw = localToWorld(zc, h.lx, 0.9, h.lz);
              particleBurstQueueRef.current.push({ x: pw[0], y: 0.85, z: pw[2], kind: 'sparkle', count: 10 });
            }
          } else if (h.stage === 'drop_pause') {
            h.yaw = angleLerp(h.yaw, Math.atan2(wLx - h.lx, wLz - h.lz), 1 - Math.exp(-8 * dt));
            switchHaulClip(i, 'Interact');
            if (now >= h.pauseUntil) {
              if (h.curBox >= 0 && !haul.boxLoaded[h.curBox]) {
                haul.boxLoaded[h.curBox] = true;
                haul.loadedCount += 1;
                playGiftOpenSfx();
                particleBurstQueueRef.current.push({
                  x: wSample.x,
                  y: 1.15,
                  z: wSample.z,
                  kind: 'sparkle',
                  count: 18,
                });
              }
              h.carrying = false;
              h.curBox = -1;
              h.stage = h.queue.length > 0 ? (haulTrackAnchor.isCorner ? 'to_pile' : 'to_corridor_back') : 'cheer';
            }
          } else {
            let tx = h.cheerLx;
            let tz = h.cheerLz;
            if (h.stage === 'to_pile' && h.curBox >= 0) {
              const bp = stolenGiftPile[h.curBox].pos;
              tx = bp[0];
              tz = bp[2] + 0.65;
            } else if (h.stage === 'to_corridor_out' || h.stage === 'to_corridor_back') {
              tx = h.corridorX;
              tz = haulTrackAnchor.corridorZ;
            } else if (h.stage === 'to_wagon') {
              tx = haulTrackAnchor.dropLx + (i - 1.5) * 0.65;
              tz = haulTrackAnchor.dropLz;
            }

            const dx = tx - h.lx;
            const dz = tz - h.lz;
            const dist = Math.hypot(dx, dz);

            if (dist > 0.28) {
              // Natural realistic pace: brisk walk while carrying a heavy gift (3.9 m/s), smooth jog when empty (5.6 m/s)
              const moveSpd = h.carrying ? 3.9 : 5.6;
              const step = Math.min(dist, moveSpd * dt);
              h.lx += (dx / dist) * step;
              h.lz += (dz / dist) * step;
              h.yaw = angleLerp(h.yaw, Math.atan2(dx, dz), 1 - Math.exp(-8.5 * dt));
              switchHaulClip(i, h.carrying ? 'Walking_A' : 'Running_A');
            } else if (h.stage === 'to_pile' && h.curBox >= 0) {
              h.stage = 'pick_pause';
              h.pauseUntil = now + 440;
              switchHaulClip(i, 'Interact');
            } else if (h.stage === 'to_corridor_out') {
              h.stage = 'to_wagon';
            } else if (h.stage === 'to_wagon') {
              h.stage = 'drop_pause';
              h.pauseUntil = now + 440;
              switchHaulClip(i, 'Interact');
            } else if (h.stage === 'to_corridor_back') {
              h.stage = 'to_pile';
            } else if (h.stage === 'cheer') {
              h.yaw = angleLerp(h.yaw, Math.atan2(wLx - h.lx, wLz - h.lz), 1 - Math.exp(-6 * dt));
              switchHaulClip(i, 'Cheering');
            }
          }

          if (grp) {
            grp.position.set(h.lx, 0, h.lz);
            grp.rotation.y = h.yaw;
          }
          if (carry) carry.visible = h.carrying;
        }
      } else {
        haulCrewGroupRef.current.visible = false;
        haulWagonRef.current.visible = false;
        if (haulRef.current.running) haulRef.current.running = false;
      }
    }

    if (now - st.lastHudSyncAt > 85) {
      st.lastHudSyncAt = now;
      pushBossHudNow(inArena);
    }

    const playerSafe =
      Math.hypot(pLocalX - SAFE_ZONE_LOCAL[0], pLocalZ - SAFE_ZONE_LOCAL[1]) < SAFE_ZONE_RADIUS;
    const playerRecovering = now < playerStunRef.immuneUntil;
    // Exact interior of the Villain Snow-Fort Lair (aligned with ±10.2 fences & front lanterns at z=6.2; clear of Safe Zone z>=6.85!)
    const playerInsideLair =
      Math.abs(pLocalX) < 9.8 && pLocalZ > -8.2 && pLocalZ < 6.1;

    if (inArena) {
      // 0. Knight packs fresh snowballs at the green Safe Zone: stepping inside refills ammo to 7/7!
      if (playerSafe && snowballChargeRef.ammo < snowballChargeRef.maxAmmo) {
        snowballChargeRef.ammo = snowballChargeRef.maxAmmo;
        playToyClackSfx();
        const sw = localToWorld(zc, SAFE_ZONE_LOCAL[0] - 0.9, 0.55, SAFE_ZONE_LOCAL[1] + 0.7);
        particleBurstQueueRef.current.push({ x: sw[0], y: 0.65, z: sw[2], kind: 'snow', count: 16 });
        if (st.carryingGiftIdx < 0) {
          st.statusText = 'Hiệp Sĩ vừa tiếp đầy 7 quả cầu tuyết cho bạn rồi!';
        }
        pushBossHudNow(true);
      } else if (
        !playerSafe &&
        snowballChargeRef.ammo === 0 &&
        st.carryingGiftIdx < 0 &&
        !st.statusText.includes('Hết cầu tuyết')
      ) {
        st.statusText = 'Hết cầu tuyết rồi! Chạy về vòng xanh chỗ Hiệp Sĩ để lấy thêm.';
        pushBossHudNow(true);
      }

      // 1. Auto-pickup glowing Heist Gift when running close to it!
      if (st.carryingGiftIdx < 0) {
        for (let i = 0; i < GIFTS_TO_RESCUE; i++) {
          if (st.giftsRescued[i]) continue;
          const gp = stolenGiftPile[i].pos;
          if (Math.hypot(pLocalX - gp[0], pLocalZ - gp[2]) < 1.68) {
            st.carryingGiftIdx = i;
            playGiftOpenSfx();
            const gw = localToWorld(zc, gp[0], 0.8, gp[2]);
            particleBurstQueueRef.current.push({ x: gw[0], y: 0.9, z: gw[2], kind: 'sparkle', count: 22 });
            st.statusText = 'Đang ôm quà! Chạy về Vòng An Toàn xanh phía Hiệp Sĩ ngay!';
            pushBossHudNow(true);
            break;
          }
        }
      } else if (playerSafe) {
        // 2. Deliver carried gift into Knight's Safe Drop-Off Zone!
        st.giftsRescued[st.carryingGiftIdx] = true;
        st.carryingGiftIdx = -1;
        st.giftsDelivered += 1;
        snowballChargeRef.carrySpeedMult = 1;
        playBellSfx();
        playGiftOpenSfx();
        const sw = localToWorld(zc, SAFE_ZONE_LOCAL[0], 1.1, SAFE_ZONE_LOCAL[1]);
        particleBurstQueueRef.current.push({ x: sw[0], y: 1.2, z: sw[2], kind: 'sparkle', count: 38 });

        if (st.giftsDelivered >= GIFTS_TO_RESCUE) {
          // VICTORY! Trigger dramatic knockout & launch 4-hero railway wagon haul!
          st.defeated = true;
          st.bossDashPhase = 'idle';
          st.bossStunUntil = now + 25_000;
          st.bossShots.forEach((b) => (b.active = false));
          snowballChargeRef.canChargeGiant = true;
          switchBossClip('Death_A', true);
          st.guards.forEach((g, idx) => {
            g.stunUntil = now + 25_000;
            switchGuardClip(idx, 'die', true);
          });
          playClimaxFanfareSfx();
          particleBurstQueueRef.current.push({
            x: st.bossWx,
            y: 1.4,
            z: st.bossWz,
            kind: 'sparkle',
            count: 68,
          });
          setBossHud(null);
          if (!useGameStore.getState().zonesDone.snowfield) {
            haulRef.current = makeInitialHaul();
            haulRef.current.running = true;
            snowfieldGiftHaulRef.active = true;
            snowfieldGiftHaulRef.startedAt = performance.now();
            markZoneDone('snowfield');
            window.setTimeout(() => triggerCutscene('done_snowfield', true), 650);
          }
          return;
        } else if (st.giftsDelivered === 1) {
          st.bossNextDashAt = now + 1400;
          playMagicCastSfx();
          st.statusText = 'Đã cứu 1/5 hộp quà! Đạo Chích đã bắt đầu tung cú Húc Lao đỏ, nhớ né sang bên!';
        } else if (st.giftsDelivered === 2 && !st.bossAlertTriggered) {
          st.bossAlertTriggered = true;
          st.bossNextDashAt = now + 1800;
          playMagicCastSfx();
          playBellSfx();
          st.bossThrowUntil = now + 900;
          switchBossClip('Ranged_Magic_Raise', true);
          st.statusText = 'Đạo Chích nổi điên đích thân rượt đuổi và tung cú Húc Lao đỏ, cẩn thận né ngang!';
        } else {
          st.statusText = `Đã cứu ${st.giftsDelivered}/${GIFTS_TO_RESCUE} hộp quà! Né đạn và cú húc lao mang nốt quà về nào!`;
        }
        pushBossHudNow(true);
      }

      // 3. Step Guards (Bowling Knockback -> Stun -> Vision Cone Detection -> Chase / Distract / Patrol)
      for (let i = 0; i < st.guards.length; i++) {
        const g = st.guards[i];
        const unlocked = st.giftsDelivered >= g.unlockAtGifts;
        const cone = visionConeRefs.current[i];
        if (!unlocked) {
          if (cone) cone.visible = false;
          continue;
        }

        // Apply snow sliding knockback physics (clamped cleanly in front of the 22-box gift mountain!)
        if (Math.hypot(g.kvx, g.kvz) > 0.12) {
          g.lx = THREE.MathUtils.clamp(g.lx + g.kvx * dt, -9.2, 9.2);
          g.lz = THREE.MathUtils.clamp(g.lz + g.kvz * dt, -3.7, 5.0);
          const drag = Math.exp(-4.6 * dt);
          g.kvx *= drag;
          g.kvz *= drag;
        } else {
          g.kvx = 0;
          g.kvz = 0;
        }

        if (now < g.stunUntil) {
          if (cone) cone.visible = false;
          switchGuardClip(i, 'die', true);
          continue;
        }

        const toPx = pLocalX - g.lx;
        const toPz = pLocalZ - g.lz;
        const distP = Math.hypot(toPx, toPz) || 1;
        const fwdX = Math.sin(g.yaw);
        const fwdZ = Math.cos(g.yaw);
        const dot = (toPx / distP) * fwdX + (toPz / distP) * fwdZ;

        // Spot player in 55° vision cone ONLY while player is inside lair & NOT stunned/recovering (prevents stunlock!)
        if (playerRecovering) {
          g.alertUntil = 0;
        }
        const spotted =
          playerInsideLair && !playerSafe && !playerRecovering && ((distP < 5.0 && dot > 0.85) || distP < 1.65);
        if (spotted) {
          const wasCalm = now >= g.alertUntil;
          g.alertUntil = now + 3100;
          g.distractUntil = 0;
          if (wasCalm) {
            g.reactUntil = now + 420;
            playToyClackSfx();
            particleBurstQueueRef.current.push({ x: g.wx, y: 0.95, z: g.wz, kind: 'sparkle', count: 10 });
            for (const ally of st.guards) {
              if (
                ally !== g &&
                st.giftsDelivered >= ally.unlockAtGifts &&
                now >= ally.stunUntil &&
                Math.hypot(ally.lx - g.lx, ally.lz - g.lz) < 4.4
              ) {
                const allyWasCalm = now >= ally.alertUntil;
                ally.alertUntil = Math.max(ally.alertUntil, now + 2400);
                if (allyWasCalm) ally.reactUntil = now + 420;
                ally.distractUntil = 0;
              }
            }
          }
        }

        const chasing = playerInsideLair && !playerSafe && !playerRecovering && now < g.alertUntil;
        if (cone) {
          cone.visible = true;
          const mat = cone.material as THREE.MeshBasicMaterial;
          const targetCol = chasing
            ? CONE_COLOR_CHASE
            : now < g.distractUntil
              ? CONE_COLOR_DISTRACT
              : CONE_COLOR_PATROL;
          mat.color.lerp(targetCol, 1 - Math.exp(-10 * dt));
          const targetOp = chasing
            ? now < g.reactUntil
              ? 0.56
              : 0.44
            : now < g.distractUntil
              ? 0.32
              : 0.21 + Math.sin(t * 1.8 + i * 1.5) * 0.025;
          mat.opacity = THREE.MathUtils.lerp(mat.opacity, targetOp, 1 - Math.exp(-9 * dt));
        }

        if (chasing) {
          if (now < g.reactUntil) {
            // Brief 0.42s startled pause & lock-on so the player has time to react and dodge before the guard rushes in!
            g.yaw = angleLerp(g.yaw, Math.atan2(toPx, toPz), 1 - Math.exp(-16 * dt));
            if (g.anim !== 'jump') switchGuardClip(i, 'jump', true);
          } else {
            const spd = g.kind === 'alien' ? 7.05 : g.kind === 'raider' ? 6.9 : 6.75;
            const step = Math.min(distP, spd * dt);
            g.lx = THREE.MathUtils.clamp(g.lx + (toPx / distP) * step, -9.2, 9.2);
            g.lz = THREE.MathUtils.clamp(g.lz + (toPz / distP) * step, -3.7, 5.5);
            g.yaw = angleLerp(g.yaw, Math.atan2(toPx, toPz), 1 - Math.exp(-12 * dt));
            switchGuardClip(i, 'sprint');

            if (distP < 0.96) {
              handlePlayerCaught();
              g.lx = THREE.MathUtils.clamp(g.lx - (toPx / distP) * 0.65, -9.2, 9.2);
              g.lz = THREE.MathUtils.clamp(g.lz - (toPz / distP) * 0.65, -3.7, 5.5);
              g.kvx = -(toPx / distP) * 5.5;
              g.kvz = -(toPz / distP) * 5.5;
            }
          }
        } else if (now < g.distractUntil) {
          const ddx = g.distractLx - g.lx;
          const ddz = g.distractLz - g.lz;
          const dd = Math.hypot(ddx, ddz);
          if (dd > 0.55) {
            const step = Math.min(dd, 2.5 * dt);
            g.lx += (ddx / dd) * step;
            g.lz += (ddz / dd) * step;
            g.yaw = angleLerp(g.yaw, Math.atan2(ddx, ddz), 1 - Math.exp(-8 * dt));
            switchGuardClip(i, 'walk');
          } else {
            switchGuardClip(i, 'idle');
          }
        } else {
          const [wx, wz] = g.waypoints[g.wpIdx];
          const pdx = wx - g.lx;
          const pdz = wz - g.lz;
          const pd = Math.hypot(pdx, pdz);
          if (now < g.pauseUntil) {
            // Calm 0.52s corner scan beat: guard pauses & smoothly pans radar cone toward next lane
            g.yaw = angleLerp(g.yaw, Math.atan2(pdx, pdz), 1 - Math.exp(-3.4 * dt));
            switchGuardClip(i, 'idle');
          } else if (pd < 0.35) {
            g.wpIdx = (g.wpIdx + 1) % g.waypoints.length;
            g.pauseUntil = now + 520;
            switchGuardClip(i, 'idle');
          } else {
            const spd = g.kind === 'alien' ? 3.1 : 2.35;
            const step = Math.min(pd, spd * dt);
            g.lx += (pdx / pd) * step;
            g.lz += (pdz / pd) * step;
            g.yaw = angleLerp(g.yaw, Math.atan2(pdx, pdz), 1 - Math.exp(-5.4 * dt));
            switchGuardClip(i, 'walk');
          }
        }
      }

      // 4. Step Đạo Chích Bóng Đêm (Knockback -> Stun -> Guard Pile or Final Chase + Red Dash Charge!)
      if (Math.hypot(st.bossKvx, st.bossKvz) > 0.12) {
        st.bossLx = THREE.MathUtils.clamp(st.bossLx + st.bossKvx * dt, -8.8, 8.8);
        st.bossLz = THREE.MathUtils.clamp(st.bossLz + st.bossKvz * dt, -3.55, 4.4);
        const drag = Math.exp(-4.4 * dt);
        st.bossKvx *= drag;
        st.bossKvz *= drag;
      } else {
        st.bossKvx = 0;
        st.bossKvz = 0;
      }

      const clampBossDashLength = (dirX: number, dirZ: number) => {
        let maxLen = 9.6;
        if (dirX > 0.01) maxLen = Math.min(maxLen, (9.0 - st.bossLx) / dirX);
        else if (dirX < -0.01) maxLen = Math.min(maxLen, (-9.0 - st.bossLx) / dirX);
        if (dirZ > 0.01) maxLen = Math.min(maxLen, (5.5 - st.bossLz) / dirZ);
        else if (dirZ < -0.01) maxLen = Math.min(maxLen, (-3.55 - st.bossLz) / dirZ);
        return THREE.MathUtils.clamp(maxLen, 2.6, 9.6);
      };

      const startBossDashTelegraph = (dirX: number, dirZ: number) => {
        st.bossDashLen = clampBossDashLength(dirX, dirZ);
        st.bossDashPhase = 'telegraph';
        st.bossDashStartedAt = now;
        st.bossDashDuration = 900;
        st.bossDashUntil = now + 900;
        st.bossDashDirX = dirX;
        st.bossDashDirZ = dirZ;
        st.bossDashTrailAt = 0;
        // Choreographed spacing: never fire a launcher shot immediately alongside a dash telegraph
        st.bossNextShotAt = Math.max(st.bossNextShotAt, now + 1400);
        playToyClackSfx();
        playBellSfx();
      };

      const showDashArrow =
        (st.bossDashPhase === 'telegraph' || st.bossDashPhase === 'lunge') &&
        now >= st.bossStunUntil &&
        !st.defeated;
      if (bossDashArrowRef.current) {
        bossDashArrowRef.current.visible = showDashArrow;
        if (showDashArrow) {
          const isTele = st.bossDashPhase === 'telegraph';
          if (isTele) {
            bossDashArrowRef.current.position.set(st.bossLx, 0.058, st.bossLz);
            bossDashArrowRef.current.rotation.y = Math.atan2(st.bossDashDirX, st.bossDashDirZ);
          }
          const len = st.bossDashLen;
          const progress = isTele
            ? THREE.MathUtils.clamp((now - st.bossDashStartedAt) / st.bossDashDuration, 0, 1)
            : 1;
          const lungeAlpha = isTele
            ? 1
            : THREE.MathUtils.clamp((st.bossDashUntil - now) / 620, 0, 1);
          const nearLock = isTele && progress > 0.82;

          bossDashArrowRef.current.scale.set(1, 1, len);
          dashTrackAssets.trackTex.repeat.set(1, Math.max(1.5, len / 1.55));
          dashTrackAssets.trackTex.offset.y = (t * 1.45) % 1;

          if (bossDashBaseRef.current) {
            const m = bossDashBaseRef.current.material as THREE.MeshBasicMaterial;
            m.color.set(nearLock ? '#fecdd3' : '#fb7185');
            m.opacity = (nearLock ? 0.86 : 0.68) * lungeAlpha;
          }
          if (bossDashFillRef.current) {
            const fillP = Math.max(0.03, progress);
            bossDashFillRef.current.position.z = fillP * 0.5;
            bossDashFillRef.current.scale.y = fillP;
            const m = bossDashFillRef.current.material as THREE.MeshBasicMaterial;
            m.color.set(nearLock ? '#ffe4e6' : '#f43f5e');
            m.opacity = (nearLock ? 0.58 : 0.42) * lungeAlpha;
          }
          if (bossDashTipRef.current) {
            bossDashTipRef.current.scale.set(1, 1 / Math.max(1, len), 1);
            const m = bossDashTipRef.current.material as THREE.MeshBasicMaterial;
            m.color.set(nearLock ? '#ffffff' : '#fda4af');
            m.opacity = (0.55 + progress * 0.38) * lungeAlpha;
          }
        }
      }

      if (now < st.bossStunUntil) {
        // Knocked flat or stumbling!
      } else {
        const toPx = pLocalX - st.bossLx;
        const toPz = pLocalZ - st.bossLz;
        const distP = Math.hypot(toPx, toPz) || 1;
        const aimToPlayerYaw = Math.atan2(toPx, toPz);

        // Helper: fire 1 ballistically-solved snowball guaranteed to reach the player anywhere in the widened lair!
        const fireBossLauncher = () => {
          const dxW = playerPosRef.x - st.bossWx;
          const dzW = playerPosRef.z - st.bossWz;
          const distW = Math.hypot(dxW, dzW) || 1;
          const aimWorldYaw = Math.atan2(dxW, dzW);
          const baseSpd = st.giftsDelivered >= 2 ? 15.2 : 13.8;
          const spd = Math.max(baseSpd, Math.min(19.5, distW * 1.45));
          const tFlight = Math.max(0.18, (distW - 0.7) / spd);
          const vy = (playerPosRef.y + 0.95 - 1.15 + 0.5 * 9.5 * tFlight * tFlight) / tFlight;
          const slot = st.bossShots[st.bossShotCursor];
          st.bossShotCursor = (st.bossShotCursor + 1) % MAX_BOSS_SHOTS;
          slot.active = true;
          slot.x = st.bossWx + Math.sin(aimWorldYaw) * 0.7;
          slot.y = 1.15;
          slot.z = st.bossWz + Math.cos(aimWorldYaw) * 0.7;
          slot.vx = Math.sin(aimWorldYaw) * spd;
          slot.vy = vy;
          slot.vz = Math.cos(aimWorldYaw) * spd;
          slot.age = 0;
          st.bossThrowUntil = now + 780;
          // Space out Boss Launcher volleys and Dash Telegraphs so attacks stay rhythmic, never chaotic
          st.bossNextDashAt = Math.max(st.bossNextDashAt, now + 1050);
          switchBossClip('Throw', true, 1.55);
          playSnowballHitSfx();
          particleBurstQueueRef.current.push({
            x: st.bossWx + Math.sin(aimWorldYaw) * 0.85,
            y: 1.15,
            z: st.bossWz + Math.cos(aimWorldYaw) * 0.85,
            kind: 'snow',
            count: 14,
          });
        };

        // Committed Boss Dash Charge: soft aim settle for first 180ms, then 720ms locked dodge window -> lunge -> recover!
        if (st.bossDashPhase !== 'idle') {
          if (st.bossDashPhase === 'telegraph') {
            if (now - st.bossDashStartedAt < 180 && distP > 1.2) {
              const curYaw = Math.atan2(st.bossDashDirX, st.bossDashDirZ);
              const nextYaw = angleLerp(curYaw, aimToPlayerYaw, 1 - Math.exp(-4.5 * dt));
              st.bossDashDirX = Math.sin(nextYaw);
              st.bossDashDirZ = Math.cos(nextYaw);
              st.bossDashLen = clampBossDashLength(st.bossDashDirX, st.bossDashDirZ);
            }
            st.bossYaw = angleLerp(st.bossYaw, Math.atan2(st.bossDashDirX, st.bossDashDirZ), 1 - Math.exp(-14 * dt));
            switchBossClip('Ranged_Magic_Raise');
            if (now - st.bossDashTrailAt > 160) {
              st.bossDashTrailAt = now;
              particleBurstQueueRef.current.push({ x: st.bossWx, y: 0.35, z: st.bossWz, kind: 'snow', count: 6 });
            }
            if (now >= st.bossDashUntil) {
              st.bossDashPhase = 'lunge';
              st.bossDashUntil = now + 620;
              st.bossDashTrailAt = 0;
              playMagicCastSfx();
              switchBossClip('Running_B', false, 1.45);
              particleBurstQueueRef.current.push({ x: st.bossWx, y: 0.65, z: st.bossWz, kind: 'sparkle', count: 22 });
            }
          } else if (st.bossDashPhase === 'lunge') {
            st.bossLx = THREE.MathUtils.clamp(st.bossLx + st.bossDashDirX * 15.5 * dt, -9.0, 9.0);
            st.bossLz = THREE.MathUtils.clamp(st.bossLz + st.bossDashDirZ * 15.5 * dt, -3.55, 5.5);
            st.bossYaw = Math.atan2(st.bossDashDirX, st.bossDashDirZ);
            if (now - st.bossDashTrailAt > 65) {
              st.bossDashTrailAt = now;
              const [twx, , twz] = localToWorld(zc, st.bossLx, 0.4, st.bossLz);
              particleBurstQueueRef.current.push({ x: twx, y: 0.45, z: twz, kind: 'snow', count: 12 });
            }
            if (
              !playerRecovering &&
              Math.hypot(pLocalX - st.bossLx, pLocalZ - st.bossLz) < 1.28 &&
              playerPosRef.y < 1.45
            ) {
              // Dramatic Dash Slam knockback!
              const cR = Math.cos(zc.rotY);
              const sR = Math.sin(zc.rotY);
              const wDirX = st.bossDashDirX * cR + st.bossDashDirZ * sR;
              const wDirZ = -st.bossDashDirX * sR + st.bossDashDirZ * cR;
              playerKnockbackRef.vx = wDirX * 13.5;
              playerKnockbackRef.vy = 4.2;
              playerKnockbackRef.vz = wDirZ * 13.5;
              playerKnockbackRef.pending = true;
              st.statusText = 'Bị Đạo Chích húc văng rồi! Hãy né ngang khi thấy vệt đỏ báo trước!';
              handlePlayerCaught(950);
              particleBurstQueueRef.current.push({
                x: playerPosRef.x,
                y: playerPosRef.y + 0.9,
                z: playerPosRef.z,
                kind: 'sparkle',
                count: 40,
              });
              st.bossDashPhase = 'recover';
              st.bossDashUntil = now + 1150;
              st.bossContactRecoverUntil = now + 1500;
              st.bossNextDashAt = now + (st.giftsDelivered >= 2 ? 3200 : 4200);
              st.bossNextShotAt = Math.max(st.bossNextShotAt, now + 1250);
              switchBossClip('Idle_B');
            } else if (now >= st.bossDashUntil) {
              const [twx, , twz] = localToWorld(zc, st.bossLx, 0.35, st.bossLz);
              particleBurstQueueRef.current.push({ x: twx, y: 0.35, z: twz, kind: 'snow', count: 22 });
              st.bossDashPhase = 'recover';
              st.bossDashUntil = now + 850;
              st.bossNextDashAt = now + (st.giftsDelivered >= 2 ? 3000 : 4000);
              st.bossNextShotAt = Math.max(st.bossNextShotAt, now + 1100);
              switchBossClip('Idle_B');
            }
          } else if (st.bossDashPhase === 'recover') {
            st.bossYaw = angleLerp(st.bossYaw, aimToPlayerYaw, 1 - Math.exp(-7 * dt));
            if (now >= st.bossDashUntil) st.bossDashPhase = 'idle';
          }
        } else if (now < st.bossContactRecoverUntil) {
          // ~1.15s recovery cooldown on the Boss itself after direct body collision so the player can escape!
          st.bossYaw = angleLerp(st.bossYaw, aimToPlayerYaw, 1 - Math.exp(-6 * dt));
          if (now >= st.bossThrowUntil) switchBossClip('Idle_B');
        } else if (st.giftsDelivered >= 2 && playerInsideLair && !playerSafe) {
          // FINAL CHASE (from 2/5 gifts, strictly while player is inside lair!): always slightly faster than player!
          const bossChaseSpeed = PLAYER_SPRINT_SPEED * snowballChargeRef.carrySpeedMult + 0.45;
          const step = Math.min(distP, bossChaseSpeed * dt);
          st.bossLx = THREE.MathUtils.clamp(st.bossLx + (toPx / distP) * step, -8.8, 8.8);
          st.bossLz = THREE.MathUtils.clamp(st.bossLz + (toPz / distP) * step, -3.55, 4.4);
          st.bossYaw = angleLerp(st.bossYaw, aimToPlayerYaw, 1 - Math.exp(-9 * dt));
          if (now >= st.bossThrowUntil) switchBossClip('Running_A', false, 1.35);

          if (now >= st.bossNextShotAt && distP > 3.6) {
            st.bossNextShotAt = now + 2400;
            fireBossLauncher();
          }

          if (!playerRecovering && distP < 1.02) {
            handlePlayerCaught();
            st.bossContactRecoverUntil = now + 1150;
            st.bossLx = THREE.MathUtils.clamp(st.bossLx - (toPx / distP) * 0.75, -8.8, 8.8);
            st.bossLz = THREE.MathUtils.clamp(st.bossLz - (toPz / distP) * 0.75, -3.55, 4.4);
            st.bossKvx = -(toPx / distP) * 6.0;
            st.bossKvz = -(toPz / distP) * 6.0;
            switchBossClip('Idle_B');
          } else if (now >= st.bossNextDashAt && distP > 2.4 && distP < 13.5) {
            startBossDashTelegraph(toPx / distP, toPz / distP);
          }
        } else {
          // Calm/Suppressive phase (0..1 gifts OR while player retreats outside lair / Safe Zone):
          st.bossDashPhase = 'idle';
          const [vx, vz] = BOSS_VANTAGE_POINTS[st.bossVantageIdx];
          const hdx = vx - st.bossLx;
          const hdz = vz - st.bossLz;
          const hd = Math.hypot(hdx, hdz);
          if (hd > 0.25 && now >= st.bossVantageHoldUntil) {
            const step = Math.min(hd, 2.8 * dt);
            st.bossLx += (hdx / hd) * step;
            st.bossLz += (hdz / hd) * step;
            st.bossYaw = angleLerp(st.bossYaw, Math.atan2(hdx, hdz), 1 - Math.exp(-7 * dt));
            if (now >= st.bossThrowUntil) switchBossClip('Walking_A');
          } else {
            if (now >= st.bossVantageHoldUntil) {
              st.bossVantageHoldUntil = now + 2400;
              st.bossVantageIdx = (st.bossVantageIdx + 1) % BOSS_VANTAGE_POINTS.length;
            }
            st.bossYaw = angleLerp(st.bossYaw, aimToPlayerYaw, 1 - Math.exp(-7 * dt));
            if (now >= st.bossThrowUntil) switchBossClip('Idle_B');
            if (st.giftsDelivered >= 1 && playerInsideLair && !playerSafe && now >= st.bossNextDashAt && distP > 2.4 && distP < 13.5) {
              startBossDashTelegraph(toPx / distP, toPz / distP);
            } else if (playerInsideLair && !playerSafe && now >= st.bossNextShotAt && distP < 16.5) {
              st.bossNextShotAt = now + 2750;
              fireBossLauncher();
            }
          }
        }
      }

      // 5. Step Boss Launcher Snowballs
      for (let i = 0; i < MAX_BOSS_SHOTS; i++) {
        const b = st.bossShots[i];
        const mesh = bossShotMeshRefs.current[i];
        if (!mesh) continue;
        if (!b.active) {
          mesh.visible = false;
          continue;
        }
        const prevBx = b.x;
        const prevBy = b.y;
        const prevBz = b.z;
        b.age += dt;
        b.vy -= 9.5 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;

        if (b.y <= 0.16 || b.age > 2.8) {
          b.active = false;
          mesh.visible = false;
          particleBurstQueueRef.current.push({ x: b.x, y: 0.25, z: b.z, kind: 'snow', count: 8 });
          continue;
        }

        const pHit = hitTestSegmentCylinder(
          prevBx,
          prevBy,
          prevBz,
          b.x,
          b.y,
          b.z,
          0.24,
          playerPosRef.x,
          playerPosRef.y,
          playerPosRef.z,
          0.42,
          1.56
        );
        if (pHit.hit) {
          b.active = false;
          mesh.visible = false;
          handlePlayerCaught();
          continue;
        }

        mesh.visible = true;
        mesh.position.set(b.x, b.y, b.z);
      }
    } else if (snowDone) {
      if (bossDashArrowRef.current) bossDashArrowRef.current.visible = false;
      bossShotMeshRefs.current.forEach((m) => {
        if (m) m.visible = false;
      });
      visionConeRefs.current.forEach((c) => {
        if (c) c.visible = false;
      });
      // During the immediate victory haul cutscene, defeated villains stay collapsed & passed out on the snow!
      if (st.bossAnim !== 'Death_A') switchBossClip('Death_A', true);
      st.guards.forEach((g, i) => {
        if (g.anim !== 'die') switchGuardClip(i, 'die', true);
      });
    } else if (!st.defeated) {
      if (bossDashArrowRef.current) bossDashArrowRef.current.visible = false;

      // If player already accepted the quest and walked far outside the arena, clear lingering heist shots
      if (snowBranch === 'boss') {
        st.bossShots.forEach((b) => (b.active = false));
        bossShotMeshRefs.current.forEach((m) => {
          if (m) m.visible = false;
        });
      }

      const preQuestHostile =
        gameMode === 'play' &&
        snowBranch !== 'boss' &&
        !snowDone &&
        !activeCutscene &&
        missionGuide === null &&
        !isFrozen &&
        distToArena < 16.5;

      // Even BEFORE accepting the quest, stepping INSIDE the lair in sight of Boss or guards triggers stun snowballs!
      let trespassSpotted = false;
      const inLairFront = preQuestHostile && playerInsideLair;

      st.guards.forEach((g, i) => {
        const cone = visionConeRefs.current[i];
        if (g.unlockAtGifts > 0) {
          if (cone) cone.visible = false;
          return;
        }
        // Honor snowball knockback & stun even before accepting the quest!
        if (Math.hypot(g.kvx, g.kvz) > 0.12) {
          g.lx = THREE.MathUtils.clamp(g.lx + g.kvx * dt, -9.2, 9.2);
          g.lz = THREE.MathUtils.clamp(g.lz + g.kvz * dt, -3.7, 5.0);
          const drag = Math.exp(-4.6 * dt);
          g.kvx *= drag;
          g.kvz *= drag;
        } else {
          g.kvx = 0;
          g.kvz = 0;
        }
        if (now < g.stunUntil) {
          if (cone) cone.visible = false;
          switchGuardClip(i, 'die', true);
          return;
        }

        const toPx = pLocalX - g.lx;
        const toPz = pLocalZ - g.lz;
        const distP = Math.hypot(toPx, toPz) || 1;
        const fwdX = Math.sin(g.yaw);
        const fwdZ = Math.cos(g.yaw);
        const dot = (toPx / distP) * fwdX + (toPz / distP) * fwdZ;
        if (playerRecovering) {
          g.alertUntil = 0;
        }
        const seesPlayer = inLairFront && !playerRecovering && ((distP < 6.0 && dot > 0.78) || distP < 2.4);
        if (seesPlayer) {
          trespassSpotted = true;
          const wasCalm = now >= g.alertUntil;
          g.alertUntil = now + 2600;
          if (wasCalm) {
            g.reactUntil = now + 420;
            playToyClackSfx();
            particleBurstQueueRef.current.push({ x: g.wx, y: 0.95, z: g.wz, kind: 'sparkle', count: 10 });
          }
        }

        const preChasing = inLairFront && !playerRecovering && now < g.alertUntil;
        if (cone) {
          cone.visible = preQuestHostile;
          if (preQuestHostile) {
            const mat = cone.material as THREE.MeshBasicMaterial;
            mat.color.lerp(preChasing ? CONE_COLOR_CHASE : CONE_COLOR_PATROL, 1 - Math.exp(-12 * dt));
            const targetOp = preChasing ? (now < g.reactUntil ? 0.6 : 0.46) : 0.26;
            mat.opacity = THREE.MathUtils.lerp(mat.opacity, targetOp, 1 - Math.exp(-10 * dt));
          }
        }

        if (preChasing) {
          if (now < g.reactUntil) {
            // Brief 0.42s startled hesitation before rushing the trespasser!
            g.yaw = angleLerp(g.yaw, Math.atan2(toPx, toPz), 1 - Math.exp(-16 * dt));
            if (g.anim !== 'jump') switchGuardClip(i, 'jump', true);
          } else {
            const spd = g.kind === 'alien' ? 6.95 : g.kind === 'raider' ? 6.8 : 6.65;
            const step = Math.min(distP, spd * dt);
            g.lx = THREE.MathUtils.clamp(g.lx + (toPx / distP) * step, -9.2, 9.2);
            g.lz = THREE.MathUtils.clamp(g.lz + (toPz / distP) * step, -3.7, 5.5);
            g.yaw = angleLerp(g.yaw, Math.atan2(toPx, toPz), 1 - Math.exp(-12 * dt));
            switchGuardClip(i, 'sprint');

            if (distP < 0.96) {
              g.alertUntil = 0;
              g.lx = THREE.MathUtils.clamp(g.lx - (toPx / distP) * 0.65, -9.2, 9.2);
              g.lz = THREE.MathUtils.clamp(g.lz - (toPz / distP) * 0.65, -3.7, 5.5);
              g.kvx = -(toPx / distP) * 5.2;
              g.kvz = -(toPz / distP) * 5.2;
              if (applyPlayerStun(650, 1950)) {
                playSnowballHitSfx();
                particleBurstQueueRef.current.push({
                  x: playerPosRef.x,
                  y: playerPosRef.y + 0.9,
                  z: playerPosRef.z,
                  kind: 'snow',
                  count: 26,
                });
                if (now - st.lastPreQuestToastAt > 5500) {
                  st.lastPreQuestToastAt = now;
                  const discovered = useGameStore.getState().giftsMissingDiscovered;
                  showToast({
                    kind: 'story',
                    icon: '',
                    title: 'Bị lính gác tóm!',
                    message: discovered
                      ? 'Nhóm Đạo Chích canh rất gắt. Hãy vòng ra sau tảng đá gặp Hiệp Sĩ trước nhé!'
                      : 'Khu này đang bị đám đồ chơi lạ chiếm đóng. Cứ lo xong chuyện trong thị trấn trước rồi tính sau!',
                  });
                }
              }
            }
          }
        } else {
          // Actively patrol around the lair courtyard even before quest acceptance!
          const [wx, wz] = g.waypoints[g.wpIdx];
          const pdx = wx - g.lx;
          const pdz = wz - g.lz;
          const pd = Math.hypot(pdx, pdz);
          if (pd < 0.35) {
            g.wpIdx = (g.wpIdx + 1) % g.waypoints.length;
          } else {
            const step = Math.min(pd, 2.2 * dt);
            g.lx += (pdx / pd) * step;
            g.lz += (pdz / pd) * step;
            g.yaw = angleLerp(g.yaw, Math.atan2(pdx, pdz), 1 - Math.exp(-7 * dt));
            switchGuardClip(i, 'walk');
          }
        }
      });

      if (Math.hypot(st.bossKvx, st.bossKvz) > 0.12) {
        st.bossLx = THREE.MathUtils.clamp(st.bossLx + st.bossKvx * dt, -8.8, 8.8);
        st.bossLz = THREE.MathUtils.clamp(st.bossLz + st.bossKvz * dt, -3.55, 4.4);
        const drag = Math.exp(-4.4 * dt);
        st.bossKvx *= drag;
        st.bossKvz *= drag;
      } else {
        st.bossKvx = 0;
        st.bossKvz = 0;
      }

      const bToPx = pLocalX - st.bossLx;
      const bToPz = pLocalZ - st.bossLz;
      const bossDistP = Math.hypot(bToPx, bToPz) || 1;
      const bossSeesTrespasser =
        now >= st.bossStunUntil && inLairFront && !playerRecovering && bossDistP < 11.8 && bToPz > -1.2;
      if (bossSeesTrespasser) trespassSpotted = true;

      if (now < st.bossStunUntil) {
        // Boss stunned before quest!
      } else if (trespassSpotted || now < st.bossThrowUntil) {
        st.bossYaw = angleLerp(st.bossYaw, Math.atan2(bToPx, bToPz), 1 - Math.exp(-8 * dt));
        if (now >= st.bossThrowUntil) switchBossClip('Idle_B');
      } else {
        // Boss paces smoothly across the stolen gift fortress inspecting the lair!
        const [vx, vz] = BOSS_VANTAGE_POINTS[st.bossVantageIdx];
        const hdx = vx - st.bossLx;
        const hdz = vz - st.bossLz;
        const hd = Math.hypot(hdx, hdz);
        if (hd > 0.25 && now >= st.bossVantageHoldUntil) {
          const step = Math.min(hd, 2.25 * dt);
          st.bossLx += (hdx / hd) * step;
          st.bossLz += (hdz / hd) * step;
          st.bossYaw = angleLerp(st.bossYaw, Math.atan2(hdx, hdz), 1 - Math.exp(-6 * dt));
          switchBossClip('Walking_A');
        } else {
          if (now >= st.bossVantageHoldUntil) {
            st.bossVantageHoldUntil = now + 1800;
            st.bossVantageIdx = (st.bossVantageIdx + 1) % BOSS_VANTAGE_POINTS.length;
          }
          st.bossYaw = angleLerp(st.bossYaw, Math.sin(t * 0.6) * 0.45, 1 - Math.exp(-4 * dt));
          switchBossClip('Idle_B');
        }
      }

      // Fire ballistically-solved stun snowball whenever trespasser enters lair sightlines (reaches every corner!)
      if (now >= st.bossStunUntil && trespassSpotted && now >= st.bossNextShotAt) {
        st.bossNextShotAt = now + 2100;
        st.bossThrowUntil = now + 820;
        switchBossClip('Throw', true, 1.5);
        const dxW = playerPosRef.x - st.bossWx;
        const dzW = playerPosRef.z - st.bossWz;
        const distW = Math.hypot(dxW, dzW) || 1;
        const aimWorldYaw = Math.atan2(dxW, dzW);
        const spd = Math.max(14.0, Math.min(19.5, distW * 1.45));
        const tFlight = Math.max(0.18, (distW - 0.7) / spd);
        const vy = (playerPosRef.y + 0.95 - 1.18 + 0.5 * 9.5 * tFlight * tFlight) / tFlight;
        const slot = st.bossShots[st.bossShotCursor];
        st.bossShotCursor = (st.bossShotCursor + 1) % MAX_BOSS_SHOTS;
        slot.active = true;
        slot.x = st.bossWx + Math.sin(aimWorldYaw) * 0.7;
        slot.y = 1.18;
        slot.z = st.bossWz + Math.cos(aimWorldYaw) * 0.7;
        slot.vx = Math.sin(aimWorldYaw) * spd;
        slot.vy = vy;
        slot.vz = Math.cos(aimWorldYaw) * spd;
        slot.age = 0;
        playSnowballHitSfx();
        particleBurstQueueRef.current.push({
          x: slot.x,
          y: 1.18,
          z: slot.z,
          kind: 'snow',
          count: 14,
        });
      }

      // Step hostile stun snowballs even BEFORE quest acceptance!
      for (let i = 0; i < MAX_BOSS_SHOTS; i++) {
        const b = st.bossShots[i];
        const mesh = bossShotMeshRefs.current[i];
        if (!mesh) continue;
        if (!b.active) {
          mesh.visible = false;
          continue;
        }
        const prevBx = b.x;
        const prevBy = b.y;
        const prevBz = b.z;
        b.age += dt;
        b.vy -= 9.5 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;

        if (b.y <= 0.16 || b.age > 2.8) {
          b.active = false;
          mesh.visible = false;
          particleBurstQueueRef.current.push({ x: b.x, y: 0.25, z: b.z, kind: 'snow', count: 8 });
          continue;
        }

        const pHit = hitTestSegmentCylinder(
          prevBx,
          prevBy,
          prevBz,
          b.x,
          b.y,
          b.z,
          0.24,
          playerPosRef.x,
          playerPosRef.y,
          playerPosRef.z,
          0.42,
          1.56
        );
        if (gameMode === 'play' && pHit.hit) {
          b.active = false;
          mesh.visible = false;
          particleBurstQueueRef.current.push({
            x: pHit.hx,
            y: pHit.hy,
            z: pHit.hz,
            kind: 'snow',
            count: 28,
          });
          if (applyPlayerStun(650, 1950)) {
            playSnowballHitSfx();
            if (now - st.lastPreQuestToastAt > 5500) {
              st.lastPreQuestToastAt = now;
              const discovered = useGameStore.getState().giftsMissingDiscovered;
              showToast({
                kind: 'story',
                icon: '',
                title: 'Bị ném cầu tuyết choáng!',
                message: discovered
                  ? 'Nhóm Đạo Chích canh rất gắt. Hãy vòng ra sau tảng đá gặp Hiệp Sĩ trước nhé!'
                  : 'Khu này đang bị đám đồ chơi lạ chiếm đóng. Cứ lo xong chuyện trong thị trấn trước rồi tính sau!',
              });
            }
          }
          continue;
        }

        mesh.visible = true;
        mesh.position.set(b.x, b.y, b.z);
      }
    }

    // Villains vanish cleanly once defeated & post-boss gift haul finishes (never cheering in conquered lair!)
    const villainsPresent = !snowDone || haulLive;

    // Apply transforms to Boss & Guard groups (and sync exact swept hitboxes + Boss solid kinematic collider!)
    if (bossGroupRef.current) {
      bossGroupRef.current.visible = villainsPresent;
      bossGroupRef.current.position.set(st.bossLx, 0, st.bossLz);
      bossGroupRef.current.rotation.y = st.bossYaw;
      // Forward charge lean during Dash Telegraph & Lunge for unmistakable ramming silhouette!
      const targetLeanX =
        st.bossDashPhase === 'lunge' ? 0.34 : st.bossDashPhase === 'telegraph' ? 0.18 : 0;
      bossGroupRef.current.rotation.x = THREE.MathUtils.lerp(
        bossGroupRef.current.rotation.x,
        targetLeanX,
        1 - Math.exp(-14 * dt)
      );
      bossGroupRef.current.rotation.z =
        now < st.bossStunUntil && st.bossAnim !== 'Death_A' ? Math.sin(t * 26) * 0.14 : 0;
      const flash = now < st.bossHitUntil ? 1.15 : 1.0;
      bossGroupRef.current.scale.setScalar(flash);
    }
    if (bossBodyRef.current) {
      const knockedDown = !villainsPresent || snowDone || st.defeated || now < st.bossStunUntil;
      bossBodyRef.current.setNextKinematicTranslation({
        x: st.bossWx,
        y: knockedDown ? -10 : 0,
        z: st.bossWz,
      });
    }

    // Keep exact swept snowball hitbox targets synced for Boss & every visible Guard (removed once defeated!)
    const [bWxNow, , bWzNow] = localToWorld(zc, st.bossLx, 0, st.bossLz);
    st.bossWx = bWxNow;
    st.bossWz = bWzNow;
    if (!snowDone && !st.defeated) {
      snowballTargetsRef.current.set('snowfield_boss', {
        id: 'snowfield_boss',
        x: bWxNow,
        y: 0,
        z: bWzNow,
        radius: 0.50,
        height: 1.84,
        onHit: (vx, vz, power) => applyBossSnowballHit(vx, vz, power),
      });
    } else {
      snowballTargetsRef.current.delete('snowfield_boss');
    }

    st.guards.forEach((g, i) => {
      const gg = guardGroupRefs.current[i];
      if (!gg) return;
      const isVis = villainsPresent && (haulLive ? true : st.giftsDelivered >= g.unlockAtGifts);
      gg.visible = isVis;
      gg.position.set(g.lx, 0, g.lz);
      gg.rotation.y = g.yaw;
      const flash = now < g.hitFlashUntil ? 1.16 : 1.0;
      gg.scale.setScalar(flash);

      const [gWxNow, , gWzNow] = localToWorld(zc, g.lx, 0, g.lz);
      g.wx = gWxNow;
      g.wz = gWzNow;
      const tid = `snowfield_guard_${i}`;
      if (isVis && !snowDone && !st.defeated) {
        snowballTargetsRef.current.set(tid, {
          id: tid,
          x: gWxNow,
          y: 0,
          z: gWzNow,
          radius: 0.44,
          height: 1.05,
          onHit: (vx, vz, power) => applyGuardSnowballHit(i, vx, vz, power),
        });
      } else {
        snowballTargetsRef.current.delete(tid);
      }
    });
  });

  return (
    <group name="snowfield-boss-game">
      {/* Arena-local group for Boss, 4 Patrolling Guards, Villain Lair Banner, Stolen Gift Mountain, Safe Zone & Haul Crew */}
      <group position={[zc.x, 0, zc.z]} rotation={[0, zc.rotY, 0]}>
        {/* Villain Lair Outpost Banner & Crimson-Violet Beacon perched behind the central snow rampart */}
        <group position={[0, 0, -8.55]}>
          <mesh position={[0, 2.5, 0]}>
            <cylinderGeometry args={[0.09, 0.13, 5.0, 8]} />
            <meshStandardMaterial color="#3b2416" roughness={0.85} />
          </mesh>
          {/* Crossbar */}
          <mesh position={[0, 4.55, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.055, 0.055, 2.1, 8]} />
            <meshStandardMaterial color="#4a2e1d" roughness={0.85} />
          </mesh>
          {/* Dark crimson bandit banner */}
          <mesh position={[0, 3.65, 0.06]}>
            <planeGeometry args={[1.7, 1.75]} />
            <meshStandardMaterial
              color="#7f1d1d"
              emissive="#991b1b"
              emissiveIntensity={0.35}
              side={THREE.DoubleSide}
              roughness={0.75}
            />
          </mesh>
          {/* Golden bandit diamond emblem on the banner */}
          <mesh position={[0, 3.7, 0.1]} rotation={[0, 0, Math.PI / 4]}>
            <planeGeometry args={[0.62, 0.62]} />
            <meshStandardMaterial
              color="#fbbf24"
              emissive="#f59e0b"
              emissiveIntensity={0.8}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Glowing crimson lantern finial on top of the mast */}
          <mesh position={[0, 5.15, 0]}>
            <octahedronGeometry args={[0.3, 0]} />
            <meshStandardMaterial
              color="#fda4af"
              emissive="#ef4444"
              emissiveIntensity={2.0}
              toneMapped={false}
            />
          </mesh>
          <pointLight
            position={[0, 4.4, 0.8]}
            color={snowDone ? '#fde047' : '#f43f5e'}
            intensity={snowDone ? 2.2 : 3.4}
            distance={14}
          />
        </group>

        {/* Stolen Christmas Present Mountain behind the snow bunker */}
        <group ref={giftPileRef} visible={!snowDone && gameMode === 'play'}>
          {stolenGiftPile.map((g, idx) => (
            <group
              key={`stolen_gift_${idx}`}
              ref={(el) => {
                stolenBoxRefs.current[idx] = el;
              }}
              position={g.pos}
              rotation={[0, g.rot, 0]}
              scale={g.sc}
            >
              <primitive object={g.obj} />
              {idx < GIFTS_TO_RESCUE && (
                <mesh
                  ref={(el) => {
                    giftBeaconRefs.current[idx] = el;
                  }}
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, 0.05, 0]}
                  visible={false}
                >
                  <ringGeometry args={[0.72, 1.02, 24]} />
                  <meshBasicMaterial color="#fde047" transparent opacity={0.85} depthWrite={false} />
                </mesh>
              )}
            </group>
          ))}
          <pointLight position={[0, 1.8, -5.6]} color="#fde047" intensity={2.2} distance={7} />
        </group>

        {/* Knight's Safe Drop-Off Zone (run carried gifts here to rescue 0/5 -> 5/5!) */}
        <group ref={safeZoneGroupRef} visible={false}>
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[SAFE_ZONE_LOCAL[0], 0.055, SAFE_ZONE_LOCAL[1]]}
          >
            <ringGeometry args={[SAFE_ZONE_RADIUS - 0.3, SAFE_ZONE_RADIUS, 36]} />
            <meshBasicMaterial color="#4ade80" transparent opacity={0.85} depthWrite={false} />
          </mesh>
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[SAFE_ZONE_LOCAL[0], 0.045, SAFE_ZONE_LOCAL[1]]}
          >
            <circleGeometry args={[SAFE_ZONE_RADIUS - 0.3, 32]} />
            <meshBasicMaterial color="#22c55e" transparent opacity={0.14} depthWrite={false} />
          </mesh>
          {/* Knight's freshly packed snowball supply stack inside the green Safe Zone */}
          <group position={[SAFE_ZONE_LOCAL[0] - 1.15, 0, SAFE_ZONE_LOCAL[1] + 0.85]}>
            {[
              [-0.22, 0.16, 0.12],
              [0.22, 0.16, 0.12],
              [0, 0.16, -0.22],
              [-0.11, 0.40, 0.02],
              [0.13, 0.40, -0.02],
              [0, 0.62, 0],
            ].map(([bx, by, bz], idx) => (
              <mesh key={`knight_sb_${idx}`} position={[bx, by, bz]}>
                <sphereGeometry args={[0.17, 10, 8]} />
                <meshStandardMaterial
                  color="#f0f9ff"
                  emissive="#7dd3fc"
                  emissiveIntensity={0.35}
                  roughness={0.5}
                />
              </mesh>
            ))}
          </group>
          {/* Rescued gifts neatly piling up inside Knight's Safe Zone */}
          {safeZoneGifts.map((sg, i) => (
            <group
              key={`safe_gift_${i}`}
              ref={(el) => {
                safeGiftRefs.current[i] = el;
              }}
              position={[sg.pos[0], sg.pos[1], sg.pos[2]]}
              rotation={[0, sg.rot, 0]}
              scale={0.95}
              visible={false}
            >
              <primitive object={sg.obj} />
            </group>
          ))}
        </group>

        {/* BOSS: Đạo Chích Bóng Đêm (Rogue_RedPink) */}
        <group ref={bossGroupRef} position={[0, 0, -3.05]}>
          <primitive object={bossRig.model} scale={0.9} />
          <StunHalo getUntil={() => stRef.current.bossStunUntil} y={2.15} scale={1.15} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
            <ringGeometry args={[0.78, 1.0, 24]} />
            <meshBasicMaterial color="#ef4444" transparent opacity={0.55} depthWrite={false} />
          </mesh>
        </group>

        {/* Seamless Procedural Chevron Dash Telegraph Lane (zero overlapping polygons, exact 2.2m width & clamped dash length) */}
        <group ref={bossDashArrowRef} visible={false}>
          <mesh ref={bossDashBaseRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0.5]}>
            <planeGeometry args={[2.16, 1.0]} />
            <meshBasicMaterial
              map={dashTrackAssets.trackTex}
              color="#fb7185"
              transparent
              opacity={0.68}
              depthWrite={false}
            />
          </mesh>
          <mesh ref={bossDashFillRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0.5]}>
            <planeGeometry args={[1.94, 1.0]} />
            <meshBasicMaterial
              map={dashTrackAssets.fillTex}
              color="#f43f5e"
              transparent
              opacity={0.42}
              depthWrite={false}
            />
          </mesh>
          <mesh ref={bossDashTipRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.006, 1.0]}>
            <planeGeometry args={[2.16, 0.11]} />
            <meshBasicMaterial color="#fda4af" transparent opacity={0.75} depthWrite={false} />
          </mesh>
        </group>

        {/* 3 Patrolling Toy Guards + Soft Feathered Radar-Sweep Vision Cones on snow */}
        {guardRigs.map((rig, i) => (
          <group
            key={`guard_${i}`}
            ref={(el) => {
              guardGroupRefs.current[i] = el;
            }}
          >
            <primitive object={rig.model} scale={[1.24, 1.45, 1.49][i] ?? 1.45} />
            <StunHalo getUntil={() => stRef.current.guards[i]?.stunUntil ?? 0} y={1.34} scale={0.9} />
            <mesh
              ref={(el) => {
                visionConeRefs.current[i] = el;
              }}
              geometry={visionConeAssets.geo}
              position={[0, 0.044 + i * 0.004, 0]}
              visible={false}
            >
              <meshBasicMaterial
                map={visionConeAssets.tex}
                color="#fbbf24"
                transparent
                opacity={0.21}
                depthWrite={false}
              />
            </mesh>
          </group>
        ))}

        {/* Post-Boss Gift-Hauling Crew (Knight, Barbarian, Mage, Ranger carrying gifts onto the wagon!) */}
        <group ref={haulCrewGroupRef} visible={false}>
          {haulCrewRigs.map((rig, i) => (
            <group
              key={`haul_crew_${i}`}
              ref={(el) => {
                haulHelperRefs.current[i] = el;
              }}
            >
              <primitive object={rig.model} scale={0.86} />
              <group
                ref={(el) => {
                  haulCarryRefs.current[i] = el;
                }}
                position={[0, 0.64, 0.44]}
                scale={0.54}
                visible={false}
              >
                <primitive object={rig.carryObj} />
              </group>
            </group>
          ))}
        </group>
      </group>

      {/* Active Boss Combat Perimeter (encloses lair + Safe Zone + Knight hideout during fight, vanishes on victory!) */}
      {gameMode === 'play' && !snowDone && snowBranch === 'boss' && bossHudActive && (
        <group position={[zc.x, 0, zc.z]} rotation={[0, zc.rotY, 0]}>
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider args={[10.4, 1.5, 0.25]} position={[0, 1.5, 11.8]} restitution={0} />
            <CuboidCollider args={[0.25, 1.5, 3.7]} position={[-10.2, 1.5, 8.3]} restitution={0} />
            <CuboidCollider args={[0.25, 1.5, 3.7]} position={[10.2, 1.5, 8.3]} restitution={0} />
          </RigidBody>
          {/* Subtle glowing frost border on snow so player sees the combat boundary clearly */}
          <mesh position={[0, 0.045, 11.6]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[20.4, 0.14]} />
            <meshBasicMaterial color="#7dd3fc" transparent opacity={0.55} depthWrite={false} />
          </mesh>
          <mesh position={[-10.05, 0.045, 8.2]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.14, 7.0]} />
            <meshBasicMaterial color="#7dd3fc" transparent opacity={0.55} depthWrite={false} />
          </mesh>
          <mesh position={[10.05, 0.045, 8.2]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.14, 7.0]} />
            <meshBasicMaterial color="#7dd3fc" transparent opacity={0.55} depthWrite={false} />
          </mesh>
        </group>
      )}

      {/* Solid kinematic collider tracking Đạo Chích Bóng Đêm so the player never clips through him */}
      <RigidBody
        ref={bossBodyRef}
        type="kinematicPosition"
        colliders={false}
        position={[zc.x, 0, zc.z]}
      >
        <CylinderCollider args={[0.8, 0.56]} position={[0, 0.8, 0]} restitution={0} />
      </RigidBody>

      {/* Solid colliders for the stolen gift mountain (automatically removed once hauled away!) */}
      {!snowDone && gameMode === 'play' && (
        <RigidBody type="fixed" colliders={false}>
          {stolenGiftPile.map((g, idx) => {
            // Only ground-level boxes need colliders (upper tier sits atop them!); front 0..4 auto-pickup during active heist
            if (g.pos[1] > 0.1) return null;
            if (snowBranch === 'boss' && idx < GIFTS_TO_RESCUE) return null;
            const [wx, , wz] = localToWorld(zc, g.pos[0], 0, g.pos[2]);
            const half = 0.54 * g.sc;
            return (
              <CuboidCollider
                key={`stolen_col_${idx}`}
                args={[half, half * 1.4, half]}
                position={[wx, half * 1.4, wz]}
                restitution={0}
              />
            );
          })}
        </RigidBody>
      )}

      {/* World-space Boss Launcher Snowballs (crimson-frost glow for clear dodging) */}
      {Array.from({ length: MAX_BOSS_SHOTS }, (_, i) => (
        <mesh
          key={`boss_shot_${i}`}
          ref={(el) => {
            bossShotMeshRefs.current[i] = el;
          }}
          visible={false}
        >
          <sphereGeometry args={[0.25, 10, 8]} />
          <meshStandardMaterial
            color="#ffe4e6"
            emissive="#fb7185"
            emissiveIntensity={1.9}
            roughness={0.28}
          />
        </mesh>
      ))}

      {/* World-space Gift Box carried snugly at chest/hands height while sprinting back to Safe Zone */}
      <group ref={playerCarryRef} visible={false} scale={0.56}>
        <primitive object={carriedGiftObj} />
        <pointLight position={[0, 0.7, 0]} color="#fde047" intensity={1.8} distance={4.5} />
      </group>

      {/* World-space Post-Boss Gift Wagon parked on the railway behind Snowfield */}
      <group ref={haulWagonRef} visible={false}>
        <primitive object={haulWagonAssets.wagon} scale={1.85} />
        {haulWagonAssets.stackedGifts.map((g, idx) => (
          <group
            key={`wagon_gift_${idx}`}
            ref={(el) => {
              wagonGiftRefs.current[idx] = el;
            }}
            position={g.pos}
            rotation={[0, g.rot, 0]}
            scale={g.sc}
            visible={false}
          >
            <primitive object={g.obj} />
          </group>
        ))}
        <pointLight position={[0, 1.7, 0]} color="#fde047" intensity={2.4} distance={6.5} />
      </group>
    </group>
  );
}

useGLTF.preload(MODEL_URLS.npcRogueRedPink);
useGLTF.preload(MODEL_URLS.miniRobot);
useGLTF.preload(MODEL_URLS.miniRaider);
useGLTF.preload(MODEL_URLS.miniAlien);
useGLTF.preload(MODEL_URLS.miniZombie);
