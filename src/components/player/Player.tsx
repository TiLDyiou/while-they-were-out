import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { CapsuleCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_URLS, PLAYER_SPAWN, PLAYER_SPRINT_SPEED } from '../../config/world';
import {
  actionTriggerRef,
  activeCabinAABBsRef,
  activePropAABBsRef,
  cameraOverrideRef,
  inputRef,
  playerKnockbackRef,
  playerPosRef,
  playerStunRef,
  playerTeleportRef,
  sleighRideAnchorRef,
  snowballChargeRef,
  snowballSpawnQueueRef,
  storySpeakerRef,
  trainRideAnchorRef,
  useGameStore,
  type WorldAABB,
} from '../../stores/useGameStore';
import { createRadialGlowTexture } from '../../utils/geometryUtils';
import {
  createHandheldLantern,
  getHandSlot,
  updateGravityLantern,
  type HandheldLanternRig,
} from '../../utils/handheldLantern';
import { useKayKitClips } from '../../utils/kayKitAnimations';
import { playSnowballThrowSfx, playToyClackSfx } from '../../utils/soundEffects';
import { solveSnowballThrow } from '../world/PhysicalMiniGames';
import { StunHalo } from '../world/StunHalo';
import { usePlayerControls } from './usePlayerControls';

const WALK_SPEED = 5.2;
const SPRINT_SPEED = PLAYER_SPRINT_SPEED;
const JUMP_SPEED = 6.8;
const THROW_COOLDOWN = 0.95;

const dronePosTmp = new THREE.Vector3();
const droneLookTmp = new THREE.Vector3();

// Smooth closed cinematic aerial drone spline touring the entire glowing winter village
const TITLE_DRONE_POS_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(-21, 16.5, 28),
    new THREE.Vector3(22, 13.5, 26),
    new THREE.Vector3(33, 17.5, -2),
    new THREE.Vector3(22, 15.5, -31),
    new THREE.Vector3(-22, 14.5, -29),
    new THREE.Vector3(-32, 17.0, 2),
  ],
  true,
  'centripetal'
);

const TITLE_DRONE_LOOK_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0, 2.2, 3),
    new THREE.Vector3(6, 2.0, 1),
    new THREE.Vector3(4, 1.8, -6),
    new THREE.Vector3(0, 2.2, -10),
    new THREE.Vector3(-6, 2.0, -5),
    new THREE.Vector3(-3, 2.2, 4),
  ],
  true,
  'centripetal'
);
const TITLE_DRONE_LOOP_SEC = 42;

const LOWER_TRACK_RE = /^(root|hips|upperleg|lowerleg|foot|toes)/i;
const LOWER_LOCOMOTION_CLIPS = new Set(['Idle_A', 'Walking_A', 'Running_A', 'Jump_Idle']);

const PLAYER_CLIP_MAP = {
  idle: 'Idle_A',
  walk: 'Walking_A',
  sprint: 'Running_A',
  jump: 'Jump_Idle',
  'interact-right': 'Interact',
  throw: 'Throw',
  'emote-yes': 'Cheering',
} as const;

type LogicalPlayerAnim = keyof typeof PLAYER_CLIP_MAP;

function angleLerp(current: number, target: number, t: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * t;
}

function rayAABBHitT(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  b: WorldAABB,
  pad: number,
  padTop = pad
): number {
  let tmin = 0;
  let tmax = 1;

  const checkAxis = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-6) return o >= lo && o <= hi;
    let t1 = (lo - o) / d;
    let t2 = (hi - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    return tmin <= tmax;
  };

  if (!checkAxis(ox, dx, b.minX - pad, b.maxX + pad)) return 1;
  if (!checkAxis(oy, dy, b.minY - pad, b.maxY + padTop)) return 1;
  if (!checkAxis(oz, dz, b.minZ - pad, b.maxZ + pad)) return 1;

  // If ray starts inside the padding margin while shooting AWAY from the box into open space, ignore it
  if (tmin === 0) {
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const dotOut = (ox - cx) * dx + (oz - cz) * dz;
    if (dotOut > 0) return 1;
  }
  return tmin;
}

export function Player() {
  usePlayerControls();

  const quality = useGameStore((s) => s.quality);
  const gameMode = useGameStore((s) => s.gameMode);
  const ridingTrain = useGameStore((s) => s.ridingTrain);
  const ridingSleigh = useGameStore((s) => s.ridingSleigh);
  const sittingSeat = useGameStore((s) => s.sittingSeat);
  const setRidingTrain = useGameStore((s) => s.setRidingTrain);
  const setSittingSeat = useGameStore((s) => s.setSittingSeat);
  const hasEntered = useGameStore((s) => s.hasEntered);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const freezeActive = useGameStore((s) => s.freezeActive);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);
  const magicTilesOpen = useGameStore((s) => s.magicTilesOpen);
  const railBuilderOpen = useGameStore((s) => s.railBuilderOpen);
  const cardOpen = useGameStore((s) => s.cardOpen);
  const storyPoseMode = useGameStore((s) => s.storyPoseMode);
  const { camera } = useThree();

  const bodyRef = useRef<RapierRigidBody | null>(null);
  const cardDroneOriginRef = useRef<number | null>(null);
  const visualRef = useRef<THREE.Group | null>(null);
  const blobShadowRef = useRef<THREE.Mesh | null>(null);
  const chargeBallRef = useRef<THREE.Mesh | null>(null);
  const pendingThrowPowerRef = useRef(0);
  const pendingThrowStartedAtRef = useRef(0);
  const pendingThrowDurationRef = useRef(0.15);
  const anchoredPhysicsRef = useRef(false);

  const camState = useRef({
    yaw: 0,
    pitch: 0.27,
    distance: 10.0,
    effectiveDist: 10.0,
    smoothX: PLAYER_SPAWN[0],
    smoothY: PLAYER_SPAWN[1] + 1.45,
    smoothZ: PLAYER_SPAWN[2],
    wasOverridden: false,
    exitBlend: 0,
    fromPosX: 0,
    fromPosY: 0,
    fromPosZ: 0,
    fromLookX: 0,
    fromLookY: 0,
    fromLookZ: 0,
  });
  const velState = useRef({ vx: 0, vz: 0 });
  const activeAnimRef = useRef<string>('Idle_A');
  const emoteUntilRef = useRef(0);
  const throwUpperUntilRef = useRef(0);
  const throwUpperModeRef = useRef<'off' | 'windup' | 'release'>('off');
  const lastThrowCountRef = useRef(actionTriggerRef.throwSnowballCount);
  const nextThrowAtRef = useRef(0);
  const pendingThrowReleaseAtRef = useRef<number | null>(null);
  const handSlotRRef = useRef<THREE.Object3D | null>(null);
  const handLocalVec = useMemo(() => new THREE.Vector3(), []);
  const lookTargetVec = useMemo(() => new THREE.Vector3(), []);

  const { scene } = useGLTF(MODEL_URLS.player);
  const clonedScene = useMemo(() => skeletonClone(scene), [scene]);

  const lanternRigRef = useRef<HandheldLanternRig | null>(null);
  const lanternSlotRef = useRef<THREE.Object3D | null>(null);
  const lanternScratch = useMemo(
    () => ({
      tmpQuat: new THREE.Quaternion(),
      tmpSway: new THREE.Quaternion(),
      tmpEuler: new THREE.Euler(),
    }),
    []
  );

  // Rogue carries a warm handheld lantern in left hand & tracks right hand slot for snowball throws
  useEffect(() => {
    handSlotRRef.current = getHandSlot(clonedScene, 'r') ?? null;
    const slotL = getHandSlot(clonedScene, 'l');
    if (slotL) while (slotL.children.length > 0) slotL.remove(slotL.children[0]);
    if (!slotL) return;
    const rig = createHandheldLantern();
    slotL.add(rig.group);
    lanternRigRef.current = rig;
    lanternSlotRef.current = slotL;
    return () => {
      slotL.remove(rig.group);
      rig.dispose();
      lanternRigRef.current = null;
      lanternSlotRef.current = null;
      handSlotRRef.current = null;
    };
  }, [clonedScene]);

  const kayKitClips = useKayKitClips();
  const { mixer, actions } = useMemo(() => {
    const m = new THREE.AnimationMixer(clonedScene);
    const map: Record<string, THREE.AnimationAction> = {};
    for (const clip of kayKitClips) {
      map[clip.name] = m.clipAction(clip);
      if (clip.name === 'Throw') {
        const upperTracks = clip.tracks.filter((t) => !LOWER_TRACK_RE.test(t.name));
        const upperClip = new THREE.AnimationClip('Throw_Upper', clip.duration, upperTracks);
        map['Throw_Upper'] = m.clipAction(upperClip);
      } else if (LOWER_LOCOMOTION_CLIPS.has(clip.name)) {
        const lowerTracks = clip.tracks.filter((t) => LOWER_TRACK_RE.test(t.name));
        const lowerClip = new THREE.AnimationClip(`${clip.name}_Lower`, clip.duration, lowerTracks);
        map[`${clip.name}_Lower`] = m.clipAction(lowerClip);
      }
    }
    return { mixer: m, actions: map };
  }, [clonedScene, kayKitClips]);

  const blobTex = useMemo(
    () =>
      quality === 'low'
        ? createRadialGlowTexture('rgba(10, 18, 35, 0.5)', 'rgba(10, 18, 35, 0.16)')
        : null,
    [quality]
  );
  useEffect(() => () => blobTex?.dispose(), [blobTex]);

  useEffect(() => {
    if (!ridingSleigh) return;
    // Align chase camera behind the sleigh's tail on boarding so pointerLock never whips the sleigh backward
    camState.current.yaw = sleighRideAnchorRef.yaw + Math.PI;
    playerPosRef.aimYaw = sleighRideAnchorRef.yaw;
  }, [ridingSleigh]);

  useEffect(() => {
    clonedScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = quality === 'high';
        obj.receiveShadow = false;
        obj.frustumCulled = false;
      }
    });
  }, [clonedScene, quality]);

  useEffect(() => {
    activeAnimRef.current = '';
    throwUpperModeRef.current = 'off';
    const idle = actions[PLAYER_CLIP_MAP.idle];
    if (idle) {
      idle.reset().fadeIn(0.2).play();
      activeAnimRef.current = PLAYER_CLIP_MAP.idle;
    }
    return () => {
      mixer.stopAllAction();
    };
  }, [mixer, actions]);

  const playBaseAction = (
    clipKey: string,
    fade = 0.16,
    once = false,
    timeScale = 1,
    forceRestart = false
  ) => {
    const next = actions[clipKey] ?? actions[PLAYER_CLIP_MAP.idle];
    if (!next) return;
    if (!forceRestart && activeAnimRef.current === clipKey) {
      next.timeScale = timeScale;
      return;
    }
    const prevKey = activeAnimRef.current;
    const prev = prevKey && prevKey !== clipKey ? actions[prevKey] : undefined;
    // Keep stride phase aligned when switching seamlessly between full-body and _Lower locomotion!
    const sameCycle =
      prev && prevKey.replace(/_Lower$/, '') === clipKey.replace(/_Lower$/, '');
    const carryTime = sameCycle ? prev.time : 0;
    prev?.fadeOut(fade);
    next.reset();
    next.time = carryTime;
    next.timeScale = timeScale;
    if (once) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = clipKey === 'Death_A_Pose';
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
    }
    next.fadeIn(fade).play();
    activeAnimRef.current = clipKey;
  };

  const setAnim = (name: LogicalPlayerAnim, fade = 0.18, forceRestart = false, timeScale = 1) => {
    const once = name === 'interact-right' || name === 'emote-yes' || name === 'throw';
    playBaseAction(PLAYER_CLIP_MAP[name], fade, once, timeScale, forceRestart);
  };

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const isFrozen = storyPoseMode === 'freeze_ok' || sandboxFreezeActive;
    if (!isFrozen) {
      mixer.update(dt);
    }
    const now = state.clock.elapsedTime;
    const body = bodyRef.current;
    if (!body) return;

    if (playerTeleportRef.pending) {
      playerTeleportRef.pending = false;
      body.setTranslation(
        { x: playerTeleportRef.x, y: playerTeleportRef.y, z: playerTeleportRef.z },
        true
      );
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      velState.current.vx = 0;
      velState.current.vz = 0;
      playerPosRef.x = playerTeleportRef.x;
      playerPosRef.y = playerTeleportRef.y;
      playerPosRef.z = playerTeleportRef.z;
      playerPosRef.yaw = playerTeleportRef.yaw;
      playerPosRef.aimYaw = playerTeleportRef.yaw;
      camState.current.yaw = playerTeleportRef.yaw - Math.PI;
      pendingThrowReleaseAtRef.current = null;
      throwUpperUntilRef.current = 0;
      camState.current.smoothX = playerTeleportRef.x;
      camState.current.smoothY = playerTeleportRef.y + 1.45;
      camState.current.smoothZ = playerTeleportRef.z;
    }

    const isStunned = performance.now() < playerStunRef.until;
    const canControl =
      hasEntered &&
      gameMode !== 'title' &&
      activeCutscene === null &&
      !cardOpen &&
      !freezeActive &&
      !sandboxFreezeActive &&
      !magicTilesOpen &&
      !isStunned;

    const cam = camState.current;
    if (cameraOverrideRef.active || !canControl) {
      inputRef.camDeltaX = 0;
      inputRef.camDeltaY = 0;
      inputRef.zoomDelta = 0;
    } else {
      cam.yaw -= inputRef.camDeltaX;
      const maxPitch = ridingSleigh ? 1.16 : 0.85;
      const minPitch = ridingSleigh ? 0.22 : 0.16;
      cam.pitch = THREE.MathUtils.clamp(cam.pitch + inputRef.camDeltaY, minPitch, maxPitch);
      cam.distance = THREE.MathUtils.clamp(cam.distance + inputRef.zoomDelta, 5.5, 16.5);
      inputRef.camDeltaX = 0;
      inputRef.camDeltaY = 0;
      inputRef.zoomDelta = 0;
    }

    const camForwardYaw = cam.yaw + Math.PI;
    playerPosRef.aimYaw = camForwardYaw;
    playerPosRef.aimPitch = cam.pitch;

    if (now < nextThrowAtRef.current - THROW_COOLDOWN - 1) {
      nextThrowAtRef.current = 0;
      throwUpperUntilRef.current = 0;
    }

    const hasSnowballAmmo = !snowballChargeRef.limitedAmmo || snowballChargeRef.ammo > 0;
    const nowPerf = performance.now();
    const effectiveChargeStart = Math.max(
      snowballChargeRef.startedAt,
      playerPosRef.throwCooldownUntil
    );
    const activeCharging =
      canControl &&
      snowballChargeRef.charging &&
      snowballChargeRef.canChargeGiant &&
      hasSnowballAmmo &&
      pendingThrowReleaseAtRef.current === null &&
      nowPerf >= effectiveChargeStart;

    if (canControl && snowballChargeRef.charging && hasSnowballAmmo) {
      snowballChargeRef.power = activeCharging
        ? Math.min(1, (nowPerf - effectiveChargeStart) / 920)
        : 0;
    } else if (!canControl || !hasSnowballAmmo) {
      snowballChargeRef.charging = false;
      snowballChargeRef.power = 0;
    }

    const aimingThrowYaw =
      canControl &&
      snowballChargeRef.canChargeGiant &&
      (activeCharging ||
        pendingThrowReleaseAtRef.current !== null ||
        now < throwUpperUntilRef.current);

    const mx = canControl ? inputRef.moveX : 0;
    const mz = canControl ? inputRef.moveZ : 0;
    const len = Math.hypot(mx, mz);
    const mag = Math.min(len, 1);
    const vel = body.linvel();
    const pos = body.translation();

    let targetVx = 0;
    let targetVz = 0;
    let nextVy = vel.y;

    const isMoving = canControl && mag > 0.08;
    const sprinting = isMoving && (inputRef.sprint || mag > 0.96);

    if (isMoving) {
      const nx = mx / len;
      const nz = mz / len;
      const sinY = Math.sin(cam.yaw);
      const cosY = Math.cos(cam.yaw);
      const wx = -sinY * nz + cosY * nx;
      const wz = -cosY * nz - sinY * nx;
      const speed = (sprinting ? SPRINT_SPEED : WALK_SPEED) * mag * snowballChargeRef.carrySpeedMult;
      targetVx = wx * speed;
      targetVz = wz * speed;

      const targetYaw = aimingThrowYaw ? camForwardYaw : Math.atan2(wx, wz);
      const turnRate = aimingThrowYaw ? 18 : 11;
      playerPosRef.yaw = angleLerp(playerPosRef.yaw, targetYaw, 1 - Math.exp(-turnRate * dt));
    } else if (aimingThrowYaw) {
      playerPosRef.yaw = angleLerp(playerPosRef.yaw, camForwardYaw, 1 - Math.exp(-18 * dt));
    }

    const inertiaLerp = 1 - Math.exp(-(isMoving ? 12 : 10) * dt);
    velState.current.vx = THREE.MathUtils.lerp(velState.current.vx, targetVx, inertiaLerp);
    velState.current.vz = THREE.MathUtils.lerp(velState.current.vz, targetVz, inertiaLerp);
    const horizSpeed = Math.hypot(velState.current.vx, velState.current.vz);

    const grounded = Math.abs(vel.y) < 0.25 && pos.y < 0.25;
    if (canControl && inputRef.jump && grounded) {
      nextVy = JUMP_SPEED;
    }

    const isAnchored = Boolean(sittingSeat || ridingTrain || ridingSleigh);
    if (isAnchored !== anchoredPhysicsRef.current) {
      anchoredPhysicsRef.current = isAnchored;
      body.setGravityScale(isAnchored ? 0 : 1, true);
      if (body.numColliders() > 0) {
        body.collider(0).setSensor(isAnchored);
      }
    }

    if (ridingSleigh && sleighRideAnchorRef.active) {
      body.setTranslation(
        { x: sleighRideAnchorRef.x, y: sleighRideAnchorRef.y, z: sleighRideAnchorRef.z },
        true
      );
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      playerPosRef.x = sleighRideAnchorRef.x;
      playerPosRef.y = sleighRideAnchorRef.y;
      playerPosRef.z = sleighRideAnchorRef.z;
      playerPosRef.yaw = sleighRideAnchorRef.yaw;
    } else if (sittingSeat || ridingTrain) {
      const wantsExit =
        canControl && (Math.hypot(inputRef.moveX, inputRef.moveZ) > 0.2 || inputRef.jump);
      if (wantsExit) {
        if (sittingSeat) {
          // Step cleanly onto the open rug ring in front of the armchair (never inside the center table!)
          const ex = sittingSeat.x + Math.sin(sittingSeat.rotY) * 0.78;
          const ez = sittingSeat.z + Math.cos(sittingSeat.rotY) * 0.78;
          body.setTranslation({ x: ex, y: 0.55, z: ez }, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          body.setGravityScale(1, true);
          if (body.numColliders() > 0) body.collider(0).setSensor(false);
          anchoredPhysicsRef.current = false;
          setSittingSeat(null);
        }
        if (ridingTrain) {
          body.setTranslation({ x: pos.x + 1.8, y: 0.7, z: pos.z + 1.8 }, true);
          body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          body.setGravityScale(1, true);
          if (body.numColliders() > 0) body.collider(0).setSensor(false);
          anchoredPhysicsRef.current = false;
          setRidingTrain(false);
        }
      } else if (sittingSeat) {
        body.setTranslation({ x: sittingSeat.x, y: sittingSeat.y, z: sittingSeat.z }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        playerPosRef.x = sittingSeat.x;
        playerPosRef.y = sittingSeat.y;
        playerPosRef.z = sittingSeat.z;
        playerPosRef.yaw = sittingSeat.rotY;
      } else if (ridingTrain && trainRideAnchorRef.active) {
        body.setTranslation(
          { x: trainRideAnchorRef.x, y: trainRideAnchorRef.y, z: trainRideAnchorRef.z },
          true
        );
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        playerPosRef.x = trainRideAnchorRef.x;
        playerPosRef.y = trainRideAnchorRef.y;
        playerPosRef.z = trainRideAnchorRef.z;
        playerPosRef.yaw = trainRideAnchorRef.rotY;
      }
    } else {
      if (playerKnockbackRef.pending) {
        playerKnockbackRef.pending = false;
        velState.current.vx = playerKnockbackRef.vx;
        velState.current.vz = playerKnockbackRef.vz;
        nextVy = playerKnockbackRef.vy;
      }
      body.setLinvel({ x: velState.current.vx, y: nextVy, z: velState.current.vz }, true);
    }

    playerPosRef.x = pos.x;
    playerPosRef.y = pos.y;
    playerPosRef.z = pos.z;

    if (actionTriggerRef.throwSnowballCount !== lastThrowCountRef.current) {
      lastThrowCountRef.current = actionTriggerRef.throwSnowballCount;
      const inBossFight = Boolean(useGameStore.getState().bossHud?.active);
      // Snowball throwing is only available during the Snowfield heist (and disabled while carrying a gift or out of ammo)
      const canThrowNow = inBossFight && canControl && snowballChargeRef.canChargeGiant && hasSnowballAmmo;
      if (canThrowNow && now >= nextThrowAtRef.current && pendingThrowReleaseAtRef.current === null) {
        const pwr = snowballChargeRef.releasePower;
        snowballChargeRef.releasePower = 0;
        const isGiant = pwr >= 0.55;
        // KayKit 'Throw' (1.367s): wind-up coils to 0.52s, arm snaps forward at 0.68s, follow-through ends at 1.22s
        const startClipT = isGiant ? Math.min(0.52, 0.24 + pwr * 0.28) : 0.34 + pwr * 0.18;
        const releaseClipT = 0.68;
        const endClipT = isGiant ? 1.24 : 1.20;
        const tScale = isGiant ? 1.38 : 1.68;
        const rel = (releaseClipT - startClipT) / tScale;
        const animDur = (endClipT - startClipT) / tScale;
        const cd = isGiant ? animDur + 0.12 : animDur;

        pendingThrowPowerRef.current = pwr;
        pendingThrowStartedAtRef.current = now;
        pendingThrowDurationRef.current = Math.max(0.06, rel);
        nextThrowAtRef.current = now + cd;
        throwUpperUntilRef.current = now + animDur;
        playerPosRef.throwCooldownUntil = nowPerf + cd * 1000;
        pendingThrowReleaseAtRef.current = now + rel;

        const throwUpper = actions['Throw_Upper'];
        if (throwUpper) {
          const wasActive = throwUpper.isRunning() && throwUpper.getEffectiveWeight() > 0.05;
          if (!wasActive) throwUpper.reset().fadeIn(0.08);
          throwUpper.enabled = true;
          throwUpper.paused = false;
          throwUpper.setLoop(THREE.LoopOnce, 1);
          throwUpper.clampWhenFinished = true;
          throwUpper.time = startClipT;
          throwUpper.timeScale = tScale;
          throwUpper.play();
          throwUpperModeRef.current = 'release';
        } else {
          setAnim('throw', 0.08, true, tScale);
          emoteUntilRef.current = now + animDur;
        }
      } else {
        if (inBossFight && canControl && snowballChargeRef.canChargeGiant && !hasSnowballAmmo) {
          playToyClackSfx();
        }
        snowballChargeRef.releasePower = 0;
      }
    }

    if (!canControl || !snowballChargeRef.canChargeGiant || !hasSnowballAmmo) {
      pendingThrowReleaseAtRef.current = null;
      throwUpperUntilRef.current = 0;
    } else if (pendingThrowReleaseAtRef.current !== null && now >= pendingThrowReleaseAtRef.current) {
      pendingThrowReleaseAtRef.current = null;
      const pwr = pendingThrowPowerRef.current;
      pendingThrowPowerRef.current = 0;
      const aimYaw = playerPosRef.aimYaw;
      const y0 = pos.y + 1.06;
      const { speed, vy0 } = solveSnowballThrow(playerPosRef.aimPitch, pwr, y0);
      const fx = Math.sin(aimYaw);
      const fz = Math.cos(aimYaw);
      const rx = Math.cos(aimYaw);
      const rz = -Math.sin(aimYaw);
      if (snowballChargeRef.limitedAmmo && snowballChargeRef.ammo > 0) {
        snowballChargeRef.ammo -= 1;
      }
      snowballSpawnQueueRef.current.push({
        x: pos.x + fx * 0.68 + rx * 0.2,
        y: y0,
        z: pos.z + fz * 0.68 + rz * 0.2,
        vx: fx * speed,
        vy: vy0,
        vz: fz * speed,
        power: pwr,
      });
      playSnowballThrowSfx();
    }

    if (chargeBallRef.current) {
      const inReleaseWhip = pendingThrowReleaseAtRef.current !== null;
      const showBall = activeCharging || inReleaseWhip;
      chargeBallRef.current.visible = showBall;
      if (showBall) {
        const p = inReleaseWhip ? pendingThrowPowerRef.current : snowballChargeRef.power;
        const sc = 0.22 + p * 0.52;
        chargeBallRef.current.scale.setScalar(sc);
        let hx = 0.28;
        let hy = 1.04;
        let hz = 0.16 - p * 0.16;
        if (handSlotRRef.current && visualRef.current) {
          visualRef.current.updateWorldMatrix(true, false);
          handSlotRRef.current.getWorldPosition(handLocalVec);
          visualRef.current.worldToLocal(handLocalVec);
          hx = handLocalVec.x;
          hy = handLocalVec.y + 0.06 + p * 0.08;
          hz = handLocalVec.z;
        }
        if (inReleaseWhip) {
          const u = THREE.MathUtils.clamp(
            (now - pendingThrowStartedAtRef.current) / pendingThrowDurationRef.current,
            0,
            1
          );
          // Blend seamlessly from animated right palm to exact ballistic spawn point (0.2, 1.06, 0.68)
          chargeBallRef.current.position.set(
            THREE.MathUtils.lerp(hx, 0.2, u),
            THREE.MathUtils.lerp(hy, 1.06, u),
            THREE.MathUtils.lerp(hz, 0.68, u)
          );
        } else {
          chargeBallRef.current.position.set(hx, hy, hz);
        }
        const mat = chargeBallRef.current.material as THREE.MeshStandardMaterial;
        mat.emissive.set(p >= 0.55 ? '#38bdf8' : '#e0f2fe');
        mat.emissiveIntensity = p >= 0.55 ? 1.45 + Math.sin(now * 14) * 0.3 : 0.35 + p * 0.45;
      }
    }

    if (actionTriggerRef.playerEmote) {
      setAnim(actionTriggerRef.playerEmote, 0.12);
      emoteUntilRef.current = now + 0.65;
      actionTriggerRef.playerEmote = '';
    }

    if (activeCutscene !== null && storySpeakerRef.focusPos && !isAnchored) {
      const [fx, fz] = storySpeakerRef.focusPos;
      const dx = pos.x - fx;
      const dz = pos.z - fz;
      const dist = Math.hypot(dx, dz);
      const minTalkDist = 2.05;
      if (dist < minTalkDist) {
        const nx = dist > 0.01 ? dx / dist : Math.sin(playerPosRef.yaw + Math.PI);
        const nz = dist > 0.01 ? dz / dist : Math.cos(playerPosRef.yaw + Math.PI);
        const targetX = fx + nx * minTalkDist;
        const targetZ = fz + nz * minTalkDist;
        const k = 1 - Math.exp(-8 * dt);
        const nextX = THREE.MathUtils.lerp(pos.x, targetX, k);
        const nextZ = THREE.MathUtils.lerp(pos.z, targetZ, k);
        body.setTranslation({ x: nextX, y: pos.y, z: nextZ }, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        playerPosRef.x = nextX;
        playerPosRef.z = nextZ;
      }
      const toNpcYaw = Math.atan2(fx - playerPosRef.x, fz - playerPosRef.z);
      playerPosRef.yaw = angleLerp(playerPosRef.yaw, toNpcYaw, 1 - Math.exp(-10 * dt));
    }

    if (visualRef.current) {
      if (ridingSleigh && sleighRideAnchorRef.active) {
        visualRef.current.rotation.set(
          sleighRideAnchorRef.pitch,
          sleighRideAnchorRef.yaw,
          sleighRideAnchorRef.roll,
          'YXZ'
        );
        visualRef.current.position.y = 0;
      } else {
        visualRef.current.rotation.order = 'XYZ';
        visualRef.current.rotation.y = playerPosRef.yaw;
        visualRef.current.position.y = 0;
        const targetLean = isFrozen ? 0 : Math.min(horizSpeed / SPRINT_SPEED, 1) * 0.05;
        visualRef.current.rotation.x = THREE.MathUtils.lerp(
          visualRef.current.rotation.x,
          targetLean,
          1 - Math.exp(-10 * dt)
        );
        visualRef.current.rotation.z = isStunned ? Math.sin(now * 28) * 0.16 : 0;
      }
    }

    const playRawClip = (clipName: string, fade = 0.16) => {
      playBaseAction(clipName, fade, clipName === 'Death_A_Pose', 1, false);
    };

    const upperThrowActive =
      Boolean(actions['Throw_Upper']) &&
      canControl &&
      !isAnchored &&
      !isStunned &&
      activeCutscene === null &&
      storyPoseMode !== 'freeze_dead' &&
      storyPoseMode !== 'celebrate' &&
      now >= emoteUntilRef.current &&
      snowballChargeRef.canChargeGiant &&
      (activeCharging ||
        pendingThrowReleaseAtRef.current !== null ||
        now < throwUpperUntilRef.current);

    if (upperThrowActive) {
      if (
        activeCharging &&
        pendingThrowReleaseAtRef.current === null &&
        actions['Throw_Upper']
      ) {
        const throwUpper = actions['Throw_Upper'];
        if (throwUpperModeRef.current !== 'windup') {
          const wasActive = throwUpper.isRunning() && throwUpper.getEffectiveWeight() > 0.05;
          if (!wasActive) throwUpper.reset().fadeIn(0.12);
          throwUpper.enabled = true;
          throwUpper.paused = false;
          throwUpper.setLoop(THREE.LoopOnce, 1);
          throwUpper.clampWhenFinished = true;
          throwUpper.time = 0.16;
          throwUpper.timeScale = 0;
          throwUpper.play();
          throwUpperModeRef.current = 'windup';
        }
        const targetClipT = 0.16 + snowballChargeRef.power * 0.36;
        throwUpper.time = THREE.MathUtils.lerp(
          throwUpper.time,
          targetClipT,
          1 - Math.exp(-16 * dt)
        );
      }

      // Lower-body mask keeps legs running/walking/jumping naturally with zero ice-skating!
      if (!grounded && vel.y > 0.6) {
        playBaseAction('Jump_Idle_Lower', 0.12);
      } else if (horizSpeed > 0.45) {
        const useSprint = sprinting && horizSpeed > WALK_SPEED * 0.9;
        const refSpeed = useSprint ? SPRINT_SPEED : WALK_SPEED;
        const strideScale = THREE.MathUtils.clamp(horizSpeed / refSpeed, 0.55, 1.3);
        playBaseAction(useSprint ? 'Running_A_Lower' : 'Walking_A_Lower', 0.14, false, strideScale);
      } else {
        playBaseAction('Idle_A_Lower', 0.16);
      }
    } else {
      if (throwUpperModeRef.current !== 'off') {
        actions['Throw_Upper']?.fadeOut(0.15);
        throwUpperModeRef.current = 'off';
      }

      if (storyPoseMode === 'freeze_dead') {
        playRawClip('Death_A_Pose', 0.14);
      } else if (isStunned) {
        playRawClip('Hit_A', 0.1);
      } else if (storyPoseMode === 'celebrate') {
        setAnim('emote-yes', 0.16);
      } else if (activeCutscene && storySpeakerRef.clips.player) {
        playRawClip(storySpeakerRef.clips.player, 0.16);
      } else if (activeCutscene && storySpeakerRef.speaker === 'player') {
        playRawClip('Waving', 0.16);
      } else if (sittingSeat || ridingSleigh) {
        playRawClip('Sit_Chair_Idle', 0.16);
      } else if (now >= emoteUntilRef.current) {
        if (!grounded && vel.y > 0.6) {
          setAnim('jump', 0.14);
        } else if (horizSpeed > 0.45) {
          const useSprint = sprinting && horizSpeed > WALK_SPEED * 0.9;
          const refSpeed = useSprint ? SPRINT_SPEED : WALK_SPEED;
          const strideScale = THREE.MathUtils.clamp(horizSpeed / refSpeed, 0.55, 1.3);
          playBaseAction(
            useSprint ? PLAYER_CLIP_MAP.sprint : PLAYER_CLIP_MAP.walk,
            0.16,
            false,
            strideScale
          );
        } else if (!snowballChargeRef.canChargeGiant) {
          playRawClip('Holding_B', 0.16);
        } else {
          setAnim('idle', 0.18);
        }
      }
    }

    if (blobShadowRef.current) {
      blobShadowRef.current.position.set(0, 0.025 - pos.y, 0);
      const s = THREE.MathUtils.clamp(1.15 - pos.y * 0.2, 0.65, 1.15);
      blobShadowRef.current.scale.set(s, s, s);
    }

    if (lanternRigRef.current && lanternSlotRef.current) {
      clonedScene.updateMatrixWorld(true);
      updateGravityLantern(
        lanternRigRef.current,
        lanternSlotRef.current,
        now,
        horizSpeed > 0.4 ? 0.17 : 0.05,
        lanternScratch.tmpQuat,
        lanternScratch.tmpSway,
        lanternScratch.tmpEuler
      );
    }

    // Cinematic aerial drone tour flying smoothly over the entire village during Title screen & Finale Card!
    if (gameMode === 'title' || cardOpen) {
      if (cardOpen && cardDroneOriginRef.current === null) {
        cardDroneOriginRef.current = now;
      } else if (!cardOpen) {
        cardDroneOriginRef.current = null;
      }
      const elapsed = cardOpen && cardDroneOriginRef.current !== null ? now - cardDroneOriginRef.current : now;
      const u = ((elapsed / TITLE_DRONE_LOOP_SEC) % 1 + 1) % 1;
      TITLE_DRONE_POS_CURVE.getPointAt(u, dronePosTmp);
      TITLE_DRONE_LOOK_CURVE.getPointAt(u, droneLookTmp);
      if (cardOpen) {
        // Keep the Grand Christmas Tree & gathered townsfolk gently framed across all 360° of the Intro drone loop
        droneLookTmp.x *= 0.42;
        droneLookTmp.y = THREE.MathUtils.lerp(droneLookTmp.y, 2.25, 0.58);
        droneLookTmp.z *= 0.42;
      }
      const camLerp = 1 - Math.exp(-2.8 * dt);
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, dronePosTmp.x, camLerp);
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, dronePosTmp.y, camLerp);
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, dronePosTmp.z, camLerp);
      cam.smoothX = THREE.MathUtils.lerp(cam.smoothX, droneLookTmp.x, camLerp);
      cam.smoothY = THREE.MathUtils.lerp(cam.smoothY, droneLookTmp.y, camLerp);
      cam.smoothZ = THREE.MathUtils.lerp(cam.smoothZ, droneLookTmp.z, camLerp);
      lookTargetVec.set(cam.smoothX, cam.smoothY, cam.smoothZ);
      camera.lookAt(lookTargetVec);
      return;
    }
    cardDroneOriginRef.current = null;

    if (cameraOverrideRef.active) {
      cam.wasOverridden = true;
      cam.exitBlend = 0;
      if (visualRef.current) visualRef.current.visible = true;
      if (camera instanceof THREE.PerspectiveCamera && Math.abs(camera.fov - 50) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, 50, 1 - Math.exp(-6 * dt));
        camera.updateProjectionMatrix();
      }
      let goalPos = cameraOverrideRef.pos;
      let goalTarget = cameraOverrideRef.target;
      if (cameraOverrideRef.driftPos && cameraOverrideRef.driftTarget) {
        cameraOverrideRef.driftT = Math.min(
          1,
          cameraOverrideRef.driftT + dt / Math.max(1, cameraOverrideRef.driftDuration)
        );
        const u = cameraOverrideRef.driftT;
        // Soft ease that maintains 35% glide across linked shots (no stop-and-go stall, 13% lower peak speed)
        const ease = 0.35 * u + 0.65 * (0.5 - 0.5 * Math.cos(u * Math.PI));
        goalPos = [
          THREE.MathUtils.lerp(cameraOverrideRef.pos[0], cameraOverrideRef.driftPos[0], ease),
          THREE.MathUtils.lerp(cameraOverrideRef.pos[1], cameraOverrideRef.driftPos[1], ease),
          THREE.MathUtils.lerp(cameraOverrideRef.pos[2], cameraOverrideRef.driftPos[2], ease),
        ];
        goalTarget = [
          THREE.MathUtils.lerp(cameraOverrideRef.target[0], cameraOverrideRef.driftTarget[0], ease),
          THREE.MathUtils.lerp(cameraOverrideRef.target[1], cameraOverrideRef.driftTarget[1], ease),
          THREE.MathUtils.lerp(cameraOverrideRef.target[2], cameraOverrideRef.driftTarget[2], ease),
        ];
      }
      const jumpDist = Math.hypot(
        camera.position.x - goalPos[0],
        camera.position.y - goalPos[1],
        camera.position.z - goalPos[2]
      );
      if (cameraOverrideRef.snapNext || jumpDist > 9.5) {
        cameraOverrideRef.snapNext = false;
        camera.position.set(goalPos[0], goalPos[1], goalPos[2]);
        cam.smoothX = goalTarget[0];
        cam.smoothY = goalTarget[1];
        cam.smoothZ = goalTarget[2];
        lookTargetVec.set(goalTarget[0], goalTarget[1], goalTarget[2]);
        camera.lookAt(lookTargetVec);
        return;
      }
      const camLerp = 1 - Math.exp(-(cameraOverrideRef.lerpSpeed || 2.0) * dt);
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, goalPos[0], camLerp);
      camera.position.y = THREE.MathUtils.lerp(camera.position.y, goalPos[1], camLerp);
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, goalPos[2], camLerp);
      lookTargetVec.set(
        THREE.MathUtils.lerp(cam.smoothX, goalTarget[0], camLerp),
        THREE.MathUtils.lerp(cam.smoothY, goalTarget[1], camLerp),
        THREE.MathUtils.lerp(cam.smoothZ, goalTarget[2], camLerp)
      );
      cam.smoothX = lookTargetVec.x;
      cam.smoothY = lookTargetVec.y;
      cam.smoothZ = lookTargetVec.z;
      camera.lookAt(lookTargetVec);
      return;
    }

    const camAnchorX = ridingSleigh && sleighRideAnchorRef.active
      ? sleighRideAnchorRef.x
      : sittingSeat
        ? sittingSeat.x
        : ridingTrain && trainRideAnchorRef.active
          ? trainRideAnchorRef.x
          : pos.x;
    const camAnchorY = ridingSleigh && sleighRideAnchorRef.active
      ? sleighRideAnchorRef.y - 0.8
      : sittingSeat
        ? sittingSeat.y
        : ridingTrain && trainRideAnchorRef.active
          ? trainRideAnchorRef.y
          : pos.y;
    const camAnchorZ = ridingSleigh && sleighRideAnchorRef.active
      ? sleighRideAnchorRef.z
      : sittingSeat
        ? sittingSeat.z
        : ridingTrain && trainRideAnchorRef.active
          ? trainRideAnchorRef.z
          : pos.z;

    let justExitedCutscene = false;
    if (cam.wasOverridden) {
      cam.wasOverridden = false;
      justExitedCutscene = true;
      cam.fromPosX = camera.position.x;
      cam.fromPosY = camera.position.y;
      cam.fromPosZ = camera.position.z;
      cam.fromLookX = cam.smoothX;
      cam.fromLookY = cam.smoothY;
      cam.fromLookZ = cam.smoothZ;
      cam.yaw =
        ridingSleigh && sleighRideAnchorRef.active
          ? sleighRideAnchorRef.yaw + Math.PI
          : playerPosRef.yaw - Math.PI;
      cam.pitch = ridingSleigh ? (railBuilderOpen ? 0.62 : 0.48) : 0.27;
      cam.smoothX = camAnchorX;
      cam.smoothY = camAnchorY + 1.45;
      cam.smoothZ = camAnchorZ;
      cam.exitBlend = 1.0;
    }

    if (ridingSleigh && sleighRideAnchorRef.active) {
      const locked = useGameStore.getState().pointerLocked;
      if (!locked) {
        // When pointer isn't locked, chase cleanly behind the helicopter sleigh's tail
        cam.yaw = angleLerp(cam.yaw, sleighRideAnchorRef.yaw + Math.PI, 1 - Math.exp(-4.2 * dt));
        cam.pitch = THREE.MathUtils.lerp(cam.pitch, railBuilderOpen ? 0.62 : 0.48, 1 - Math.exp(-3.2 * dt));
      }
    }

    const smoothXZ = 1 - Math.exp(-(ridingSleigh ? 8.5 : 11) * dt);
    const smoothY = 1 - Math.exp(-6 * dt);
    // Subtle forward look-ahead while flying helicopter sleigh so you see upcoming roofs & checkpoints!
    const leadX = ridingSleigh && sleighRideAnchorRef.active ? sleighRideAnchorRef.vx * 0.14 : 0;
    const leadZ = ridingSleigh && sleighRideAnchorRef.active ? sleighRideAnchorRef.vz * 0.14 : 0;
    cam.smoothX = THREE.MathUtils.lerp(cam.smoothX, camAnchorX + leadX, smoothXZ);
    cam.smoothY = THREE.MathUtils.lerp(cam.smoothY, camAnchorY + 1.45, smoothY);
    cam.smoothZ = THREE.MathUtils.lerp(cam.smoothZ, camAnchorZ + leadZ, smoothXZ);

    const cosP = Math.cos(cam.pitch);
    const dirX = Math.sin(cam.yaw) * cosP;
    const dirY = Math.sin(cam.pitch);
    const dirZ = Math.cos(cam.yaw) * cosP;

    const speedPullback = ridingSleigh ? Math.min(2.6, sleighRideAnchorRef.speed * 0.14) : 0;
    const desiredDist = ridingSleigh
      ? Math.max(cam.distance, (railBuilderOpen ? 12.6 : 11.4) + speedPullback)
      : cam.distance;

    // Subtle speed-reactive FOV boost during helicopter sleigh flight
    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov = ridingSleigh ? 50 + Math.min(6.5, sleighRideAnchorRef.speed * 0.34) : 50;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-5 * dt));
        camera.updateProjectionMatrix();
      }
    }
    const dx = dirX * desiredDist;
    const dy = dirY * desiredDist;
    const dz = dirZ * desiredDist;

    let minT = 1;
    if (!ridingSleigh) {
      const cabins = activeCabinAABBsRef.current;
      for (let i = 0; i < cabins.length; i++) {
        // Include roof eaves & gable overhangs so the camera never clips into cabin walls or eaves
        const t = rayAABBHitT(cam.smoothX, cam.smoothY, cam.smoothZ, dx, dy, dz, cabins[i], 0.72, 1.25);
        if (t < minT) minT = t;
      }
      const props = activePropAABBsRef.current;
      for (let i = 0; i < props.length; i++) {
        const b = props[i];
        if (b.maxY - b.minY < 1.2 || b.maxX - b.minX < 1.1 || b.maxZ - b.minZ < 1.1) continue;
        const t = rayAABBHitT(cam.smoothX, cam.smoothY, cam.smoothZ, dx, dy, dz, b, 0.45, 0.45);
        if (t < minT) minT = t;
      }
    }
    const targetDist = Math.max(0.28, desiredDist * minT);
    if (justExitedCutscene) {
      cam.effectiveDist = targetDist;
    } else if (targetDist < cam.effectiveDist) {
      // Snap in rapidly when hitting a wall/eave so the camera never pokes inside geometry
      cam.effectiveDist = THREE.MathUtils.lerp(cam.effectiveDist, targetDist, 1 - Math.exp(-38 * dt));
    } else {
      cam.effectiveDist = THREE.MathUtils.lerp(cam.effectiveDist, targetDist, 1 - Math.exp(-7 * dt));
    }

    if (visualRef.current) {
      visualRef.current.visible = cam.effectiveDist >= 0.72;
    }

    const goalCamX = cam.smoothX + dirX * cam.effectiveDist;
    const goalCamY = cam.smoothY + dirY * cam.effectiveDist;
    const goalCamZ = cam.smoothZ + dirZ * cam.effectiveDist;

    if (justExitedCutscene) {
      const exitDist = Math.hypot(
        goalCamX - cam.fromPosX,
        goalCamY - cam.fromPosY,
        goalCamZ - cam.fromPosZ
      );
      // Clean editorial cut when returning from a remote scene (>12.5m) so camera never whips across town
      if (exitDist > 12.5) cam.exitBlend = 0;
    }

    if (cam.exitBlend > 0) {
      cam.exitBlend = Math.max(0, cam.exitBlend - dt / 0.85);
      const t = 1 - cam.exitBlend;
      const easeOut = 1 - (1 - t) * (1 - t) * (1 - t);
      camera.position.set(
        THREE.MathUtils.lerp(cam.fromPosX, goalCamX, easeOut),
        THREE.MathUtils.lerp(cam.fromPosY, goalCamY, easeOut),
        THREE.MathUtils.lerp(cam.fromPosZ, goalCamZ, easeOut)
      );
      lookTargetVec.set(
        THREE.MathUtils.lerp(cam.fromLookX, cam.smoothX, easeOut),
        THREE.MathUtils.lerp(cam.fromLookY, cam.smoothY, easeOut),
        THREE.MathUtils.lerp(cam.fromLookZ, cam.smoothZ, easeOut)
      );
      camera.lookAt(lookTargetVec);
    } else {
      camera.position.set(goalCamX, goalCamY, goalCamZ);
      lookTargetVec.set(cam.smoothX, cam.smoothY, cam.smoothZ);
      camera.lookAt(lookTargetVec);
    }
  });

  return (
    <RigidBody
      ref={bodyRef}
      type="dynamic"
      colliders={false}
      enabledRotations={[false, false, false]}
      position={PLAYER_SPAWN}
      linearDamping={0.4}
    >
      <CapsuleCollider args={[0.36, 0.32]} position={[0, 0.68, 0]} restitution={0} friction={0} />
      <group ref={visualRef} visible={gameMode !== 'title'}>
        <primitive object={clonedScene} scale={0.72} />
        {/* Growing glowing Giant Bowling Snowball while charging during Snowfield Heist */}
        <mesh ref={chargeBallRef} position={[0, 1.18, 0.72]} visible={false}>
          <sphereGeometry args={[0.68, 14, 12]} />
          <meshStandardMaterial
            color="#f0f9ff"
            emissive="#38bdf8"
            emissiveIntensity={1.2}
            roughness={0.35}
          />
        </mesh>
        {/* Dizzy orbiting stars icon above head while stunned by hostile snowballs */}
        <StunHalo getUntil={() => (gameMode === 'title' ? 0 : playerStunRef.until)} y={1.96} />
      </group>
      {quality === 'low' && blobTex && (
        <mesh ref={blobShadowRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
          <planeGeometry args={[1.35, 1.35]} />
          <meshBasicMaterial map={blobTex} transparent depthWrite={false} />
        </mesh>
      )}
    </RigidBody>
  );
}

useGLTF.preload(MODEL_URLS.player);
