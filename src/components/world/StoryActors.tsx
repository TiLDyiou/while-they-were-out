import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { CylinderCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_URLS } from '../../config/world';
import {
  activePropAABBsRef,
  climaxAnimRef,
  FINALE_SKIRMISH_PAIRS,
  finaleSkirmishRef,
  playerPosRef,
  storyActorsRef,
  storySpeakerRef,
  useGameStore,
  type StoryActorKey,
  type ZoneCenterInfo,
  type ZoneId,
} from '../../stores/useGameStore';
import { useKayKitClips } from '../../utils/kayKitAnimations';
import { findGridPath, isSegmentBlocked, resolveActorObstacles } from './PhysicalMiniGames';

function angleLerp(current: number, target: number, t: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * t;
}

/** String-pulls a jagged grid path into minimal straight obstacle-free segments so NPCs glide smoothly! */
function smoothGridPath(
  sx: number,
  sz: number,
  raw: Array<[number, number]>,
  boxes: ReadonlyArray<{ minX: number; maxX: number; minZ: number; maxZ: number }>
): Array<[number, number]> {
  if (raw.length <= 1) return raw;
  const pts: Array<[number, number]> = [[sx, sz], ...raw];
  const out: Array<[number, number]> = [];
  let i = 0;
  while (i < pts.length - 1) {
    let best = i + 1;
    for (let j = pts.length - 1; j > i + 1; j--) {
      // Match findGridPath's exact 0.55m / 0.85m clearance so string-pulling never cuts across cabin corners!
      if (!isSegmentBlocked(pts[i][0], pts[i][1], pts[j][0], pts[j][1], boxes, 0.55, 0.85)) {
        best = j;
        break;
      }
    }
    out.push(pts[best]);
    i = best;
  }
  return out;
}

function StoryNpc({
  actorKey,
  url,
  position,
  rotY,
  clipName,
  holdStaff = false,
  freeze = false,
  visible = true,
  walkWhenTargetChanges = false,
  livelyInPlaza = false,
  plazaBuddyPos,
}: {
  actorKey: StoryActorKey;
  url: string;
  position: [number, number, number];
  rotY: number;
  clipName: string;
  holdStaff?: boolean;
  freeze?: boolean;
  visible?: boolean;
  walkWhenTargetChanges?: boolean;
  livelyInPlaza?: boolean;
  plazaBuddyPos?: readonly [number, number];
}) {
  const { scene } = useGLTF(url);
  const { scene: staffScene } = useGLTF(MODEL_URLS.propStaff);
  const clips = useKayKitClips();

  const cloned = useMemo(() => {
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

  const clonedStaff = useMemo(() => staffScene.clone(), [staffScene]);

  const { mixer, actions } = useMemo(() => {
    const m = new THREE.AnimationMixer(cloned);
    const map: Record<string, THREE.AnimationAction> = {};
    for (const clip of clips) map[clip.name] = m.clipAction(clip);
    return { mixer: m, actions: map };
  }, [cloned, clips]);

  const activeRef = useRef('');
  const outerGroupRef = useRef<THREE.Group | null>(null);
  const bodyRef = useRef<RapierRigidBody | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const curRotYRef = useRef(rotY);
  const plazaLifeRef = useRef({
    nextMoodAt: 0,
    poseIdx: 0,
    waveUntil: 0,
    waveCooldownUntil: 0,
    lookMode: 0,
  });
  const walkRef = useRef({
    x: position[0],
    y: position[1],
    z: position[2],
    goalX: position[0],
    goalY: position[1],
    goalZ: position[2],
    path: [] as Array<[number, number]>,
    walking: false,
  });

  useEffect(() => {
    const w = walkRef.current;
    const prevY = w.y;
    const dist = Math.hypot(position[0] - w.x, position[2] - w.z);
    const gs = useGameStore.getState();
    const forceSnapCutscene =
      gs.cardOpen ||
      gs.activeCutscene === 'tree_missing_gifts' ||
      gs.activeCutscene === 'finale_sleigh_ambush' ||
      gs.activeCutscene === 'finale_gift_cutscene';

    w.goalX = position[0];
    w.goalY = position[1];
    w.goalZ = position[2];

    if (
      walkWhenTargetChanges &&
      gs.gameMode === 'play' &&
      !forceSnapCutscene &&
      prevY < 0.1 &&
      position[1] < 0.1 &&
      dist > 1.2
    ) {
      const boxes = activePropAABBsRef.current;
      const raw = findGridPath(w.x, w.z, position[0], position[2], boxes);
      w.path = smoothGridPath(w.x, w.z, raw, boxes);
      w.walking = true;
    } else {
      w.x = position[0];
      w.y = position[1];
      w.z = position[2];
      w.path = [];
      w.walking = false;
      if (outerGroupRef.current) outerGroupRef.current.position.set(w.x, w.y, w.z);
      if (walkWhenTargetChanges && bodyRef.current) {
        try {
          bodyRef.current.setNextKinematicTranslation({ x: w.x, y: w.y, z: w.z });
        } catch {
          // ignore if Rapier body was just disposed
        }
      }
    }
  }, [position[0], position[1], position[2], walkWhenTargetChanges]);

  const switchClip = (targetName: string) => {
    if (activeRef.current === targetName) return;
    const target = actions[targetName] ?? actions['Idle_A'];
    if (!target) return;
    if (activeRef.current) actions[activeRef.current]?.fadeOut(0.18);
    target.reset().fadeIn(0.18).play();
    activeRef.current = targetName;
  };

  useEffect(() => {
    switchClip(clipName);
    return () => {
      mixer.stopAllAction();
      activeRef.current = '';
    };
  }, [mixer, actions, clipName]);

  useFrame((_, delta) => {
    if (!visible) return;
    const dt = Math.min(delta, 0.05);
    const activeCutscene = useGameStore.getState().activeCutscene;
    const w = walkRef.current;

    // Live ground skirmish vs awakened villains during Finale Sleigh 10-Gift Delivery!
    if (
      finaleSkirmishRef.active &&
      (actorKey === 'knight' || actorKey === 'barb' || actorKey === 'mage' || actorKey === 'ranger')
    ) {
      w.walking = false;
      w.path = [];
      const [skX, skZ] = finaleSkirmishRef.heroPos[actorKey];
      w.x = skX;
      w.y = 0;
      w.z = skZ;
      if (outerGroupRef.current) outerGroupRef.current.position.set(skX, 0, skZ);
      if (walkWhenTargetChanges && bodyRef.current) {
        try {
          bodyRef.current.setNextKinematicTranslation({ x: skX, y: 0, z: skZ });
        } catch {
          // ignore
        }
      }
      curRotYRef.current = angleLerp(
        curRotYRef.current,
        finaleSkirmishRef.heroYaw[actorKey],
        1 - Math.exp(-14 * dt)
      );
      if (groupRef.current) groupRef.current.rotation.y = curRotYRef.current;
      switchClip(finaleSkirmishRef.heroClips[actorKey] || 'Idle_B');
      if (!freeze) mixer.update(dt);
      return;
    }

    // If a plaza finale cutscene or Finale Card starts mid-walk, snap cleanly into formation
    if (
      w.walking &&
      (useGameStore.getState().cardOpen ||
        activeCutscene === 'tree_missing_gifts' ||
        activeCutscene === 'finale_sleigh_ambush' ||
        activeCutscene === 'finale_gift_cutscene')
    ) {
      w.x = w.goalX;
      w.y = w.goalY;
      w.z = w.goalZ;
      w.path = [];
      w.walking = false;
    }

    let walkFacing: number | null = null;
    if (w.walking && !freeze) {
      // Consume reached waypoints immediately so there is ZERO 1-frame stall between segments
      while (w.path.length > 0 && Math.hypot(w.path[0][0] - w.x, w.path[0][1] - w.z) <= 0.35) {
        w.path.shift();
      }
      const wp = w.path[0] ?? [w.goalX, w.goalZ];
      const dx = wp[0] - w.x;
      const dz = wp[1] - w.z;
      const dist = Math.hypot(dx, dz);
      const speed = 2.45;
      if (w.path.length === 0 && dist <= 0.12) {
        w.x = w.goalX;
        w.z = w.goalZ;
        w.walking = false;
      } else if (dist > 0.001) {
        const step = Math.min(dist, speed * dt);
        const [nx, nz] = resolveActorObstacles(
          w.x + (dx / dist) * step,
          w.z + (dz / dist) * step,
          0.45,
          activePropAABBsRef.current
        );
        if (Math.hypot(nx - w.x, nz - w.z) > 0.001) {
          walkFacing = Math.atan2(nx - w.x, nz - w.z);
        }
        w.x = nx;
        w.z = nz;
      }
      // Keep mage_lights interactable synced to Mage's live walking position
      if (actorKey === 'mage') {
        const entry = storyActorsRef.current.find((a) => a.id === 'mage_lights');
        if (entry) {
          entry.x = w.x;
          entry.z = w.z;
        }
      }
    }

    if (outerGroupRef.current) {
      outerGroupRef.current.position.set(w.x, w.y, w.z);
    }
    if (walkWhenTargetChanges && bodyRef.current) {
      try {
        bodyRef.current.setNextKinematicTranslation({ x: w.x, y: w.y, z: w.z });
      } catch {
        // ignore if Rapier body is transitioning
      }
    }

    const isActiveSpeaker = activeCutscene !== null && storySpeakerRef.speaker === actorKey;
    const isQuestDialogueTarget =
      (activeCutscene === 'zone_snowfield' && actorKey === 'knight') ||
      ((activeCutscene === 'zone_mageCorner' || activeCutscene === 'done_mageCorner') &&
        actorKey === 'mage') ||
      (activeCutscene === 'zone_railPond' && actorKey === 'ranger');
    const isGroupSceneListener =
      (activeCutscene === 'tree_missing_gifts' ||
        activeCutscene === 'done_snowfield' ||
        activeCutscene === 'finale_gift_cutscene') &&
      Math.hypot(playerPosRef.x - w.x, playerPosRef.z - w.z) < 18;

    const nowMs = performance.now();
    const pl = plazaLifeRef.current;
    let livelyClip: string | null = null;
    let livelyRotY: number | null = null;
    if (livelyInPlaza && !activeCutscene && !freeze && !w.walking) {
      const distPlayer = Math.hypot(playerPosRef.x - w.x, playerPosRef.z - w.z);
      if (distPlayer < 5.0 && nowMs > pl.waveCooldownUntil) {
        pl.waveUntil = nowMs + 2200;
        pl.waveCooldownUntil = nowMs + 8500;
      }
      if (nowMs >= pl.nextMoodAt) {
        const seedOffset = actorKey === 'mage' ? 1 : actorKey === 'ranger' ? 2 : actorKey === 'knight' ? 3 : 4;
        pl.poseIdx = (pl.poseIdx + 1) % 4;
        pl.lookMode = (pl.lookMode + 1 + (pl.poseIdx % 2)) % 3;
        pl.nextMoodAt = nowMs + 3800 + ((pl.poseIdx * 1300 + seedOffset * 700) % 3200);
      }

      if (nowMs < pl.waveUntil || distPlayer < 4.2) {
        livelyRotY = Math.atan2(playerPosRef.x - w.x, playerPosRef.z - w.z);
        livelyClip = nowMs < pl.waveUntil ? 'Waving' : 'Idle_B';
      } else {
        if (pl.lookMode === 0 && plazaBuddyPos) {
          livelyRotY = Math.atan2(plazaBuddyPos[0] - w.x, plazaBuddyPos[1] - w.z);
        } else if (pl.lookMode === 1) {
          // Admire the lit Grand Christmas Tree at (0, 0)
          livelyRotY = Math.atan2(-w.x, -w.z);
        } else {
          livelyRotY = rotY + Math.sin(nowMs * 0.00055 + (actorKey === 'mage' ? 0 : 1.7)) * 0.35;
        }
        const cycle =
          actorKey === 'mage'
            ? ['Idle_B', 'Interact', 'Idle_A', 'Ranged_Magic_Raise']
            : actorKey === 'ranger'
              ? ['Interact', 'Idle_B', 'Waving', 'Idle_A']
              : ['Idle_B', 'Interact', 'Cheering', 'Idle_A'];
        livelyClip = cycle[pl.poseIdx % cycle.length];
      }
    } else if (
      actorKey === 'ranger' &&
      !activeCutscene &&
      !freeze &&
      !w.walking &&
      useGameStore.getState().gameMode === 'play'
    ) {
      // Natural Conductor idle on the avenue before rail quest starts (no crouching air-lockpick!)
      const gsNow = useGameStore.getState();
      const distPlayer = Math.hypot(playerPosRef.x - w.x, playerPosRef.z - w.z);
      if (gsNow.zonesDone.mageCorner && distPlayer < 5.5 && nowMs > pl.waveCooldownUntil) {
        pl.waveUntil = nowMs + 2200;
        pl.waveCooldownUntil = nowMs + 8000;
      }
      if (nowMs < pl.waveUntil) {
        livelyRotY = Math.atan2(playerPosRef.x - w.x, playerPosRef.z - w.z);
        livelyClip = 'Waving';
      } else if (distPlayer < 3.8) {
        livelyRotY = Math.atan2(playerPosRef.x - w.x, playerPosRef.z - w.z);
        livelyClip = 'Idle_B';
      } else {
        livelyRotY = rotY + Math.sin(nowMs * 0.0007) * 0.22;
        livelyClip = 'Idle_B';
      }
    }

    let targetRotY = walkFacing ?? livelyRotY ?? rotY;
    if (isActiveSpeaker || isQuestDialogueTarget || isGroupSceneListener) {
      targetRotY = Math.atan2(playerPosRef.x - w.x, playerPosRef.z - w.z);
    }
    if (isActiveSpeaker || isQuestDialogueTarget) {
      storySpeakerRef.focusPos = [w.x, w.z];
    } else if (
      !activeCutscene &&
      storySpeakerRef.focusPos &&
      storySpeakerRef.focusPos[0] === w.x &&
      storySpeakerRef.focusPos[1] === w.z
    ) {
      storySpeakerRef.focusPos = null;
    }

    const turnRate = w.walking ? 6.5 : livelyInPlaza && !activeCutscene ? 4.5 : 10;
    curRotYRef.current = angleLerp(curRotYRef.current, targetRotY, 1 - Math.exp(-turnRate * dt));
    if (groupRef.current) {
      groupRef.current.rotation.y = curRotYRef.current;
    }

    let dynamicClip = w.walking ? 'Walking_A' : livelyClip ?? clipName;
    const directedClip = storySpeakerRef.clips[actorKey];
    if (climaxAnimRef.active && !climaxAnimRef.litTriggered) {
      if (actorKey === 'mage' && climaxAnimRef.method === 'mage') {
        dynamicClip = 'Ranged_Magic_Spellcasting';
      } else if (actorKey === 'barb' && climaxAnimRef.method === 'barbarian') {
        dynamicClip = 'Throw';
      }
    } else if (!freeze && directedClip) {
      dynamicClip = directedClip;
    } else if (!freeze && storySpeakerRef.speaker === actorKey) {
      if (actorKey === 'mage') dynamicClip = 'Ranged_Magic_Raise';
      else if (actorKey === 'barb') dynamicClip = 'Interact';
      else dynamicClip = 'Waving';
    }
    switchClip(dynamicClip);
    if (!freeze) {
      mixer.update(dt);
    }
  });

  if (!visible) return null;

  return (
    <group>
      {walkWhenTargetChanges ? (
        <RigidBody
          ref={bodyRef}
          type="kinematicPosition"
          colliders={false}
          position={[walkRef.current.x, walkRef.current.y, walkRef.current.z]}
        >
          <CylinderCollider args={[0.8, 0.58]} position={[0, 0.8, 0]} restitution={0} />
        </RigidBody>
      ) : (
        <RigidBody type="fixed" colliders={false} position={position}>
          <CylinderCollider args={[0.8, 0.58]} position={[0, 0.8, 0]} restitution={0} />
        </RigidBody>
      )}
      <group ref={outerGroupRef}>
        <group ref={groupRef} rotation={[0, rotY, 0]}>
          <primitive object={cloned} scale={0.72} />
          {holdStaff && (
            <primitive
              object={clonedStaff}
              position={[0.42, 0.72, 0.2]}
              rotation={[0.15, 0, -0.18]}
              scale={0.72}
            />
          )}
        </group>
      </group>
    </group>
  );
}

export function StoryActors({
  zoneCenters,
}: {
  zoneCenters: Record<ZoneId, ZoneCenterInfo>;
}) {
  const gameMode = useGameStore((s) => s.gameMode);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const zonesDone = useGameStore((s) => s.zonesDone);
  const zoneBranches = useGameStore((s) => s.zoneBranches);
  const giftsMissingDiscovered = useGameStore((s) => s.giftsMissingDiscovered);
  const finaleDeliveryActive = useGameStore((s) => s.finaleDeliveryActive);
  const finaleAmbushSeen = useGameStore((s) => s.finaleAmbushSeen);
  const railBuilderOpen = useGameStore((s) => s.railBuilderOpen);
  const cardOpen = useGameStore((s) => s.cardOpen);
  const storyPoseMode = useGameStore((s) => s.storyPoseMode);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);

  const inFinaleSkirmish =
    gameMode === 'play' &&
    !railBuilderOpen &&
    (activeCutscene === 'finale_sleigh_ambush' || (finaleDeliveryActive && finaleAmbushSeen));

  const placements = useMemo(() => {
    const place = (zc: ZoneCenterInfo, dx: number, dz: number, y = 0): [number, number, number] => {
      const fx = Math.sin(zc.rotY);
      const fz = Math.cos(zc.rotY);
      const rx = Math.cos(zc.rotY);
      const rz = -Math.sin(zc.rotY);
      return [zc.x + dx * rx + dz * fx, y, zc.z + dx * rz + dz * fz];
    };

    if (cardOpen) {
      return {
        knightPos: [-3.3, 0, 3.1] as [number, number, number],
        barbPos: [-4.3, 0, -1.0] as [number, number, number],
        magePos: [3.3, 0, 3.1] as [number, number, number],
        rangerPos: [4.3, 0, -1.0] as [number, number, number],
      };
    }

    if (inFinaleSkirmish) {
      return {
        knightPos: [FINALE_SKIRMISH_PAIRS[0].hero[0], 0, FINALE_SKIRMISH_PAIRS[0].hero[1]] as [number, number, number],
        barbPos: [FINALE_SKIRMISH_PAIRS[1].hero[0], 0, FINALE_SKIRMISH_PAIRS[1].hero[1]] as [number, number, number],
        magePos: [FINALE_SKIRMISH_PAIRS[2].hero[0], 0, FINALE_SKIRMISH_PAIRS[2].hero[1]] as [number, number, number],
        rangerPos: [FINALE_SKIRMISH_PAIRS[3].hero[0], 0, FINALE_SKIRMISH_PAIRS[3].hero[1]] as [number, number, number],
      };
    }

    // Keep push-up Barbarian in a clear side snow nook (never blocking the snowfield path!)
    const barbPos: [number, number, number] = zonesDone.snowfield
      ? [-2.8, 0, 5.4]
      : [-9.8, 0, -5.6];
    // Knight crouches behind the forward snowy rock & pine tree spying directly on the villain lair!
    const knightPos: [number, number, number] = zonesDone.snowfield
      ? [-4.2, 0, 4.6]
      : place(zoneCenters.snowfield, 7.4, 9.6);
    // Keep Mage right in front of the player during done_mageCorner spellcast before walking slowly to Central Plaza!
    const magePos: [number, number, number] =
      gameMode === 'title'
        ? place(zoneCenters.mageCorner, 0, -1.8, 0.34)
        : zonesDone.mageCorner && activeCutscene !== 'done_mageCorner'
          ? [3.6, 0, 5.2]
          : place(zoneCenters.mageCorner, -1.6, 2.4);
    const rangerPos: [number, number, number] = zonesDone.railPond
      ? [4.6, 0, 3.6]
      : place(zoneCenters.railPond, -2.0, 0.6);

    return { barbPos, knightPos, magePos, rangerPos };
  }, [
    zoneCenters,
    gameMode,
    activeCutscene,
    cardOpen,
    inFinaleSkirmish,
    zonesDone.snowfield,
    zonesDone.mageCorner,
    zonesDone.railPond,
  ]);

  useEffect(() => {
    const targets = [];
    if (!zonesDone.snowfield) {
      if (!zoneBranches.snowfield) {
        targets.push({
          id: giftsMissingDiscovered ? 'story_snowfield' : 'early_knight',
          zoneId: 'snowfield' as ZoneId,
          label: giftsMissingDiscovered ? 'Gặp Hiệp Sĩ bàn cách lấy lại quà' : 'Hỏi thăm Hiệp Sĩ',
          x: placements.knightPos[0],
          z: placements.knightPos[2],
        });
      }
      targets.push({
        id: 'barb_pushups',
        zoneId: 'snowfield' as ZoneId,
        label: 'Hỏi thăm Chiến Binh',
        x: placements.barbPos[0],
        z: placements.barbPos[2],
      });
    }
    if (!zonesDone.mageCorner) {
      if (!zoneBranches.mageCorner) {
        targets.push({
          id: 'story_mage',
          zoneId: 'mageCorner' as ZoneId,
          label: 'Hỏi Phù Thủy xem chuyện gì đã xảy ra',
          x: placements.magePos[0],
          z: placements.magePos[2],
          facingX: Math.sin(zoneCenters.mageCorner.rotY),
          facingZ: Math.cos(zoneCenters.mageCorner.rotY),
        });
      }
    } else {
      targets.push({
        id: 'mage_lights',
        zoneId: 'mageCorner' as ZoneId,
        label: 'Nhờ Phù Thủy đổi màu đèn đường',
        x: placements.magePos[0],
        z: placements.magePos[2],
      });
    }
    if (!zonesDone.railPond && !zoneBranches.railPond) {
      targets.push({
        id: zonesDone.mageCorner ? 'story_rail' : 'early_ranger',
        zoneId: 'railPond' as ZoneId,
        label: zonesDone.mageCorner ? 'Hỏi Trưởng Toa về tuyến đường ray' : 'Hỏi thăm Trưởng Toa',
        x: placements.rangerPos[0],
        z: placements.rangerPos[2],
        facingX: Math.sin(zoneCenters.railPond.rotY),
        facingZ: Math.cos(zoneCenters.railPond.rotY),
      });
    }
    storyActorsRef.current = targets;
    return () => {
      storyActorsRef.current = [];
    };
  }, [
    placements,
    zonesDone,
    zoneBranches.snowfield,
    zoneBranches.mageCorner,
    zoneBranches.railPond,
    giftsMissingDiscovered,
    zoneCenters,
  ]);

  const poseFor = (who: 'barb' | 'knight' | 'mage' | 'ranger', fallback: string) => {
    if (storyPoseMode === 'freeze_dead' && (who === 'barb' || who === 'knight')) {
      return 'Death_A_Pose';
    }
    if (storyPoseMode === 'freeze_ok' && who === 'knight') {
      return 'T-Pose';
    }
    if (cardOpen) {
      return who === 'mage' || who === 'ranger' ? 'Waving' : 'Cheering';
    }
    if (storyPoseMode === 'celebrate') return 'Cheering';
    if (storyPoseMode === 'cozy') return who === 'mage' ? 'Idle_A' : 'Sit_Floor_Idle';
    return fallback;
  };

  const frozen = storyPoseMode === 'freeze_ok' || sandboxFreezeActive;
  const hideStaticRanger = zoneBranches.railPond !== null && !zonesDone.railPond;
  const hideStaticBarb = railBuilderOpen;

  return (
    <group name="story-actors">
      <StoryNpc
        actorKey="barb"
        url={MODEL_URLS.npcMaleB}
        position={placements.barbPos}
        rotY={
          cardOpen
            ? Math.atan2(-placements.barbPos[0], -placements.barbPos[2])
            : zonesDone.snowfield
              ? 0.5
              : 0.65
        }
        clipName={poseFor('barb', zonesDone.snowfield ? 'Idle_A' : 'Push_Ups')}
        freeze={frozen}
        visible={!hideStaticBarb}
        livelyInPlaza={!cardOpen && zonesDone.snowfield && storyPoseMode === 'normal'}
        plazaBuddyPos={[placements.knightPos[0], placements.knightPos[2]]}
      />
      <StoryNpc
        actorKey="knight"
        url={MODEL_URLS.npcSoldier}
        position={placements.knightPos}
        rotY={
          cardOpen
            ? Math.atan2(-placements.knightPos[0], -placements.knightPos[2])
            : zonesDone.snowfield
              ? 0.7
              : zoneCenters.snowfield.rotY + Math.PI - 0.32
        }
        clipName={poseFor(
          'knight',
          zonesDone.snowfield
            ? 'Idle_A'
            : zoneBranches.snowfield === 'boss'
              ? 'Interact'
              : 'Sit_Floor_Idle'
        )}
        freeze={frozen}
        livelyInPlaza={!cardOpen && zonesDone.snowfield && storyPoseMode === 'normal'}
        plazaBuddyPos={[placements.barbPos[0], placements.barbPos[2]]}
      />
      <StoryNpc
        actorKey="mage"
        url={MODEL_URLS.npcMage}
        position={placements.magePos}
        rotY={
          cardOpen
            ? Math.atan2(-placements.magePos[0], -placements.magePos[2])
            : gameMode === 'title'
              ? zoneCenters.mageCorner.rotY
              : zonesDone.mageCorner
                ? -0.6
                : zoneCenters.mageCorner.rotY
        }
        clipName={gameMode === 'title' ? 'Sit_Chair_Idle' : poseFor('mage', 'Idle_A')}
        holdStaff={gameMode !== 'title'}
        freeze={frozen}
        walkWhenTargetChanges
        livelyInPlaza={gameMode === 'play' && !cardOpen && zonesDone.mageCorner && storyPoseMode === 'normal'}
        plazaBuddyPos={zonesDone.railPond ? [placements.rangerPos[0], placements.rangerPos[2]] : [0, 0]}
      />
      <StoryNpc
        actorKey="ranger"
        url={MODEL_URLS.npcRanger}
        position={placements.rangerPos}
        rotY={
          cardOpen
            ? Math.atan2(-placements.rangerPos[0], -placements.rangerPos[2])
            : zonesDone.railPond
              ? -0.8
              : zoneCenters.railPond.rotY
        }
        clipName={poseFor('ranger', zonesDone.railPond ? 'Idle_A' : 'Idle_B')}
        freeze={frozen}
        visible={!hideStaticRanger}
        livelyInPlaza={gameMode === 'play' && !cardOpen && zonesDone.railPond && storyPoseMode === 'normal'}
        plazaBuddyPos={zonesDone.mageCorner ? [placements.magePos[0], placements.magePos[2]] : [0, 0]}
      />
    </group>
  );
}

useGLTF.preload(MODEL_URLS.npcSoldier);
useGLTF.preload(MODEL_URLS.npcMaleB);
useGLTF.preload(MODEL_URLS.npcMage);
useGLTF.preload(MODEL_URLS.npcRanger);
useGLTF.preload(MODEL_URLS.propStaff);
