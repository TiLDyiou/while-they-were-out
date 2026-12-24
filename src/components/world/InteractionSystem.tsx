import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  AUTHOR_CONFIG,
  GIFT_WISHES,
  TREE_WISHES,
  pickContextualNpcLine,
  pickGreetingForId,
  pickStoryNpcBanter,
  type StoryNpcPhase,
} from '../../config/greetings';
import { CHUNK_SIZE, type NpcVariant, type PetSpecies } from '../../config/world';
import {
  actionTriggerRef,
  activeBeingsRegistryRef,
  activeCabinAABBsRef,
  activeSnowmenRef,
  activeTrainCarsRef,
  bellRingHistoryRef,
  celebrationTriggerRef,
  companionPosRef,
  FAIRY_LIGHT_THEME_LABELS,
  loungeSeatsRef,
  particleBurstQueueRef,
  physicalInteractablesRef,
  playerPosRef,
  snowballHitListenersRef,
  snowballSpawnQueueRef,
  snowballTargetsRef,
  storyActorsRef,
  storySpeakerRef,
  trainRideAnchorRef,
  useGameStore,
  type LoungeSeat,
  type NearbyPrompt,
  type PhysicalInteractable,
} from '../../stores/useGameStore';
import type { ChunkData, InteractableDef } from '../../utils/chunkGenerator';
import { hitTestSegmentCylinder } from './StunHalo';
import {
  playBellSfx,
  playGiftOpenSfx,
  playPetHappySfx,
  playSnowballHitSfx,
  playSwitchSfx,
  playToyClackSfx,
  playTrainWhistleSfx,
  playTreeLightSfx,
} from '../../utils/soundEffects';

interface InteractionSystemProps {
  chunks: ChunkData[];
}

interface ResolvedInteractable extends InteractableDef {
  wx: number;
  wz: number;
}

const MAX_SNOWBALLS = 16;
const MAX_PARTICLES = 240;
const DUMMY = new THREE.Object3D();

export function InteractionSystem({ chunks }: InteractionSystemProps) {
  const { gl } = useThree();
  const openedGifts = useGameStore((s) => s.openedGifts);
  const recruitedPetIds = useGameStore((s) => s.recruitedPetIds);
  const townPowerOn = useGameStore((s) => s.townPowerOn);
  const markGiftOpened = useGameStore((s) => s.markGiftOpened);
  const markTreeLit = useGameStore((s) => s.markTreeLit);
  const recordSnowballHit = useGameStore((s) => s.recordSnowballHit);
  const showToast = useGameStore((s) => s.showToast);
  const addCollectedWish = useGameStore((s) => s.addCollectedWish);
  const setAuthorChatOpen = useGameStore((s) => s.setAuthorChatOpen);
  const triggerCutscene = useGameStore((s) => s.triggerCutscene);
  const setRidingTrain = useGameStore((s) => s.setRidingTrain);
  const sittingSeat = useGameStore((s) => s.sittingSeat);
  const setSittingSeat = useGameStore((s) => s.setSittingSeat);
  const toggleTrainOuterLoop = useGameStore((s) => s.toggleTrainOuterLoop);
  const cycleFairyLightTheme = useGameStore((s) => s.cycleFairyLightTheme);
  const triggerPetDanceParty = useGameStore((s) => s.triggerPetDanceParty);
  const gameMode = useGameStore((s) => s.gameMode);
  const boostTrain = useGameStore((s) => s.boostTrain);
  const toggleRecruitPet = useGameStore((s) => s.toggleRecruitPet);
  const setNearbyPrompt = useGameStore((s) => s.setNearbyPrompt);

  const ringRef = useRef<THREE.Mesh | null>(null);
  const snowballInstRef = useRef<THREE.InstancedMesh | null>(null);
  const lastInteractRef = useRef(actionTriggerRef.interactCount);
  const lastRecruitRef = useRef(actionTriggerRef.recruitCount);
  const lastCelebrationRef = useRef(celebrationTriggerRef.count);
  const lastNpcToastRef = useRef(0);
  const pendingBurstsRef = useRef<
    Array<{ at: number; x: number; y: number; z: number; count: number }>
  >([]);
  const nearestTargetRef = useRef<{
    prompt: NearbyPrompt;
    interactable?: ResolvedInteractable;
    beingOnInteract?: () => void;
    beingVariant?: NpcVariant;
    beingMoving?: boolean;
    physical?: PhysicalInteractable;
    petSpecies?: PetSpecies;
    seat?: LoungeSeat;
  } | null>(null);

  const worldInteractables = useMemo<ResolvedInteractable[]>(() => {
    const out: ResolvedInteractable[] = [];
    for (const c of chunks) {
      const ox = c.cx * CHUNK_SIZE;
      const oz = c.cz * CHUNK_SIZE;
      for (const it of c.interactables) {
        out.push({ ...it, wx: ox + it.x, wz: oz + it.z });
      }
    }
    return out;
  }, [chunks]);

  // Populate sit-able cocoa lounge armchairs so both the player & companion pets can sit!
  useEffect(() => {
    const seats: LoungeSeat[] = [];
    for (const c of chunks) {
      const ox = c.cx * CHUNK_SIZE;
      const oz = c.cz * CHUNK_SIZE;
      const pushChairs = (
        arr: typeof c.kkChairRed,
        prefix: string,
        label: string
      ) => {
        arr.forEach((ch, idx) => {
          const fx = Math.sin(ch.rotY);
          const fz = Math.cos(ch.rotY);
          seats.push({
            id: `${prefix}_${idx}`,
            label,
            x: ox + ch.x + fx * 0.16,
            y: 0.24,
            z: oz + ch.z + fz * 0.16,
            rotY: ch.rotY,
            cushionY: 0.44,
            claimedBy: null,
          });
        });
      };
      pushChairs(c.kkChairRed, 'chair_red', 'Ngồi ghế đỏ');
      pushChairs(c.kkChairGreen, 'chair_green', 'Ngồi ghế xanh lá');
      pushChairs(c.kkChairBlue, 'chair_blue', 'Ngồi ghế xanh dương');
    }
    loungeSeatsRef.current = seats;
    return () => {
      loungeSeatsRef.current = [];
    };
  }, [chunks]);

  useEffect(() => {
    if (!sittingSeat) {
      for (const s of loungeSeatsRef.current) s.claimedBy = null;
    }
  }, [sittingSeat]);

  const snowballs = useRef(
    Array.from({ length: MAX_SNOWBALLS }, () => ({
      active: false,
      x: 0,
      y: -20,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      power: 0,
    }))
  );
  const snowballCursorRef = useRef(0);

  const particles = useRef(
    Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: -30,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      gravity: 6,
    }))
  );
  const particleCursorRef = useRef(0);

  const { sbGeo, sbMat, ptGeo, ptMat, ringGeo, ringMat } = useMemo(() => {
    const sbGeo = new THREE.SphereGeometry(0.18, 8, 6);
    const sbMat = new THREE.MeshStandardMaterial({ color: '#f5f9ff', roughness: 0.72 });

    const pos = new Float32Array(MAX_PARTICLES * 3);
    const col = new Float32Array(MAX_PARTICLES * 3);
    const life = new Float32Array(MAX_PARTICLES);
    const size = new Float32Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) pos[i * 3 + 1] = -30;
    const ptGeo = new THREE.BufferGeometry();
    ptGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    ptGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    ptGeo.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    ptGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const ptMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uScale: { value: 400 },
      },
      vertexShader: `
        attribute vec3 color;
        attribute float aLife;
        attribute float aSize;
        uniform float uScale;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vColor = color;
          float grow = smoothstep(0.0, 0.16, 1.0 - aLife);
          float fade = smoothstep(0.0, 0.45, aLife);
          vAlpha = aLife > 0.001 ? fade : 0.0;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPos;
          float dist = max(1.0, -mvPos.z);
          float sz = aSize * (0.45 + 0.55 * grow) * (0.35 + 0.65 * fade);
          gl_PointSize = aLife > 0.001 ? clamp(sz * uScale / dist, 1.5, 42.0) : 0.0;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          if (vAlpha <= 0.01) discard;
          vec2 d = gl_PointCoord - 0.5;
          float r2 = dot(d, d);
          if (r2 > 0.25) discard;
          float core = exp(-r2 * 18.0);
          float soft = smoothstep(0.25, 0.02, r2);
          vec3 col = vColor * (0.82 + core * 0.75);
          gl_FragColor = vec4(col, soft * vAlpha);
        }
      `,
    });

    const ringGeo = new THREE.RingGeometry(0.75, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffd666',
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });

    return { sbGeo, sbMat, ptGeo, ptMat, ringGeo, ringMat };
  }, []);

  useEffect(() => {
    return () => {
      sbGeo.dispose();
      sbMat.dispose();
      ptGeo.dispose();
      ptMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    };
  }, [sbGeo, sbMat, ptGeo, ptMat, ringGeo, ringMat]);

  const spawnBurst = (
    x: number,
    y: number,
    z: number,
    kind: 'sparkle' | 'snow' | 'heart',
    count = 24
  ) => {
    const colAttr = ptGeo.getAttribute('color') as THREE.BufferAttribute;
    const colArr = colAttr.array as Float32Array;
    const sizeAttr = ptGeo.getAttribute('aSize') as THREE.BufferAttribute;
    const sizeArr = sizeAttr.array as Float32Array;
    const lifeAttr = ptGeo.getAttribute('aLife') as THREE.BufferAttribute;
    const lifeArr = lifeAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const idx = particleCursorRef.current;
      particleCursorRef.current = (idx + 1) % MAX_PARTICLES;
      const p = particles.current[idx];
      const angle = Math.random() * Math.PI * 2;
      const speed = kind === 'heart' ? 0.6 + Math.random() * 1.4 : 1.8 + Math.random() * 3.8;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.4;
      p.y = y + Math.random() * 0.35;
      p.z = z + (Math.random() - 0.5) * 0.4;
      p.vx = Math.cos(angle) * speed;
      p.vz = Math.sin(angle) * speed;
      p.vy =
        kind === 'heart'
          ? 2.4 + Math.random() * 1.8
          : kind === 'sparkle'
            ? 3.2 + Math.random() * 3.2
            : 1.6 + Math.random() * 2.8;
      p.age = 0;
      p.life = kind === 'sparkle' ? 1.05 : kind === 'heart' ? 1.15 : 0.68;
      p.gravity = kind === 'heart' ? 0.6 : kind === 'sparkle' ? 4.8 : 9.5;
      lifeArr[idx] = 1;
      sizeArr[idx] =
        kind === 'sparkle'
          ? 0.28 + Math.random() * 0.18
          : kind === 'heart'
            ? 0.34 + Math.random() * 0.14
            : 0.22 + Math.random() * 0.14;

      const c3 = idx * 3;
      if (kind === 'snow') {
        colArr[c3] = 0.94;
        colArr[c3 + 1] = 0.97;
        colArr[c3 + 2] = 1.0;
      } else if (kind === 'heart') {
        colArr[c3] = 1.25;
        colArr[c3 + 1] = 0.46 + Math.random() * 0.25;
        colArr[c3 + 2] = 0.7 + Math.random() * 0.2;
      } else if (i % 3 === 0) {
        colArr[c3] = 0.45;
        colArr[c3 + 1] = 1.2;
        colArr[c3 + 2] = 0.72;
      } else {
        colArr[c3] = 1.3;
        colArr[c3 + 1] = 1.05;
        colArr[c3 + 2] = 0.36;
      }
    }
    colAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    lifeAttr.needsUpdate = true;
  };

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const px = playerPosRef.x;
    const pz = playerPosRef.z;

    while (snowballSpawnQueueRef.current.length > 0) {
      const sp = snowballSpawnQueueRef.current.shift()!;
      const idx = snowballCursorRef.current;
      snowballCursorRef.current = (idx + 1) % MAX_SNOWBALLS;
      const b = snowballs.current[idx];
      b.active = true;
      b.x = sp.x;
      b.y = sp.y;
      b.z = sp.z;
      b.vx = sp.vx;
      b.vy = sp.vy;
      b.vz = sp.vz;
      b.age = 0;
      b.power = sp.power ?? 0;
    }

    while (particleBurstQueueRef.current.length > 0) {
      const pb = particleBurstQueueRef.current.shift()!;
      spawnBurst(pb.x, pb.y, pb.z, pb.kind, pb.count ?? 22);
    }

    const nowMs = performance.now();
    if (celebrationTriggerRef.count !== lastCelebrationRef.current) {
      lastCelebrationRef.current = celebrationTriggerRef.count;
      const offsets: Array<[number, number, number, number]> = [
        [0, 0, 5.2, 0],
        [320, -3.5, 6.2, -2.2],
        [640, 3.8, 5.8, -1.8],
        [980, 0, 6.6, -4.5],
      ];
      for (const [delay, ox, oy, oz] of offsets) {
        pendingBurstsRef.current.push({ at: nowMs + delay, x: px + ox, y: oy, z: pz + oz, count: 42 });
      }
    }
    if (pendingBurstsRef.current.length > 0) {
      const remaining: typeof pendingBurstsRef.current = [];
      for (const pb of pendingBurstsRef.current) {
        if (nowMs >= pb.at) spawnBurst(pb.x, pb.y, pb.z, 'sparkle', pb.count);
        else remaining.push(pb);
      }
      pendingBurstsRef.current = remaining;
    }

    let bestDistSq = Infinity;
    let bestTarget: typeof nearestTargetRef.current = null;
    const gsInteract = useGameStore.getState();
    const canInteractGround =
      !gsInteract.ridingSleigh &&
      !gsInteract.ridingTrain &&
      !gsInteract.sittingSeat &&
      !gsInteract.railBuilderOpen &&
      playerPosRef.y < 1.8;

    if (canInteractGround) {
    if (gameMode === 'play') {
      // tildy on the plaza bench — ALWAYS available in BOTH Story & Sandbox!
      const [ax, , az] = AUTHOR_CONFIG.position;
      const ad2 = (ax - px) ** 2 + (az - pz) ** 2;
      if (ad2 <= 3.6 * 3.6 && ad2 < bestDistSq) {
        bestDistSq = ad2;
        bestTarget = {
          prompt: {
            id: 'author_bench',
            kind: 'author',
            label: `Nói chuyện với ${AUTHOR_CONFIG.name}`,
            x: ax,
            y: 0.05,
            z: az,
          },
        };
      }

      if (trainRideAnchorRef.active) {
        const dTrain = (trainRideAnchorRef.x - px) ** 2 + (trainRideAnchorRef.z - pz) ** 2;
        if (dTrain <= 3.2 * 3.2 && dTrain < bestDistSq) {
          bestDistSq = dTrain;
          bestTarget = {
            prompt: {
              id: 'train_ride',
              kind: 'trainRide',
              label: 'Nhảy lên toa tàu đi dạo',
              x: trainRideAnchorRef.x,
              y: 0.05,
              z: trainRideAnchorRef.z,
            },
          };
        }
      }

      // Cozy Cocoa Lounge armchairs (sit down & let following pets randomly hop onto free chairs!)
      if (!sittingSeat) {
        for (const seat of loungeSeatsRef.current) {
          const dSeat = (seat.x - px) ** 2 + (seat.z - pz) ** 2;
          if (dSeat <= 2.35 * 2.35 && dSeat < bestDistSq) {
            bestDistSq = dSeat;
            bestTarget = {
              prompt: {
                id: seat.id,
                kind: 'seat',
                label: seat.label,
                x: seat.x,
                y: 0.05,
                z: seat.z,
              },
              seat,
            };
          }
        }
      }
    }

    for (const ph of physicalInteractablesRef.current.values()) {
      const d2 = (ph.x - px) ** 2 + (ph.z - pz) ** 2;
      if (d2 <= ph.radius * ph.radius && d2 < bestDistSq) {
        bestDistSq = d2;
        bestTarget = {
          prompt: {
            id: ph.id,
            kind: 'physical',
            label: ph.label,
            secondaryLabel: ph.secondaryLabel,
            x: ph.x,
            y: 0.05,
            z: ph.z,
          },
          physical: ph,
        };
      }
    }

    for (const sa of storyActorsRef.current) {
      const dx = px - sa.x;
      const dz = pz - sa.z;
      const d2 = dx * dx + dz * dz;
      const maxR = sa.facingX !== undefined ? 3.2 : 3.6;
      if (d2 <= maxR * maxR && d2 < bestDistSq) {
        // Quest givers only detect the player in their front semicircle (never from behind!)
        if (sa.facingX !== undefined && sa.facingZ !== undefined) {
          const dot = dx * sa.facingX + dz * sa.facingZ;
          if (dot < -0.1) continue;
        }
        bestDistSq = d2;
        bestTarget = {
          prompt: {
            id: sa.id,
            kind: 'storyNpc',
            label: sa.label,
            x: sa.x,
            y: 0.05,
            z: sa.z,
            zoneId: sa.zoneId,
          },
        };
      }
    }

    for (const it of worldInteractables) {
      if (it.kind === 'cannon' || it.kind === 'tree') continue;
      if (it.kind === 'gift' && (openedGifts[it.id] || !gsInteract.finaleUnlocked)) {
        continue;
      }
      const d2 = (it.wx - px) ** 2 + (it.wz - pz) ** 2;
      const maxR = 3.3;
      if (d2 <= maxR * maxR && d2 < bestDistSq) {
        bestDistSq = d2;
        const label =
          it.kind === 'gift'
            ? 'Mở hộp quà bí ẩn'
            : useGameStore.getState().zonesDone.railPond
              ? 'Rung chuông và tăng tốc tàu'
              : 'Rung chuông quảng trường';
        bestTarget = {
          prompt: { id: it.id, kind: it.kind, label, x: it.wx, y: 0.05, z: it.wz },
          interactable: it,
        };
      }
    }

    for (const b of activeBeingsRegistryRef.current) {
      const d2 = (b.x - px) ** 2 + (b.z - pz) ** 2;
      if (d2 <= 3.1 * 3.1 && d2 < bestDistSq) {
        bestDistSq = d2;
        if (b.kind === 'pet' && b.species) {
          const alreadyFollowing = recruitedPetIds.includes(b.id);
          bestTarget = {
            prompt: {
              id: b.id,
              kind: 'pet',
              label: `Vuốt ve ${b.label}`,
              secondaryLabel: alreadyFollowing ? 'Cho nghỉ tại chỗ' : 'Rủ đi cùng',
              x: b.x,
              y: 0.05,
              z: b.z,
              petSpecies: b.species,
            },
            beingOnInteract: b.onInteract,
            petSpecies: b.species,
          };
        } else {
          bestTarget = {
            prompt: {
              id: b.id,
              kind: 'npc',
              label: `Trò chuyện với ${b.label}`,
              x: b.x,
              y: 0.05,
              z: b.z,
            },
            beingOnInteract: b.onInteract,
            beingVariant: b.npcVariant,
            beingMoving: b.isMoving,
          };
        }
      }
    }
    }

    nearestTargetRef.current = bestTarget;
    setNearbyPrompt(bestTarget ? bestTarget.prompt : null);

    if (ringRef.current) {
      if (bestTarget) {
        ringRef.current.visible = true;
        ringRef.current.position.set(bestTarget.prompt.x, 0.055, bestTarget.prompt.z);
        const pulse = 1 + Math.sin(t * 4.5) * 0.1;
        ringRef.current.scale.set(pulse, pulse, pulse);
      } else {
        ringRef.current.visible = false;
      }
    }

    if (actionTriggerRef.interactCount !== lastInteractRef.current) {
      lastInteractRef.current = actionTriggerRef.interactCount;
      if (bestTarget) {
        const pr = bestTarget.prompt;
        if (pr.kind === 'author') {
          playerPosRef.yaw = Math.atan2(pr.x - px, pr.z - pz);
          setAuthorChatOpen(true);
        } else if (pr.kind === 'railSwitch') {
          playSwitchSfx();
          toggleTrainOuterLoop();
          showToast({
            kind: 'story',
            icon: '',
            title: 'Đã gạt ray!',
            message: 'Đoàn tàu đang chuyển giữa vòng trong và vòng ngoài.',
          });
        } else if (pr.kind === 'seat' && bestTarget.seat) {
          const st = bestTarget.seat;
          for (const s of loungeSeatsRef.current) s.claimedBy = null;
          st.claimedBy = 'player';
          playToyClackSfx();
          setSittingSeat({ x: st.x, y: st.y, z: st.z, rotY: st.rotY });
        } else if (pr.kind === 'trainRide') {
          playTrainWhistleSfx();
          setRidingTrain(true);
          showToast({
            kind: 'train',
            icon: '',
            title: 'Đang đi tàu!',
            message: 'Bấm WASD hoặc Space bất cứ lúc nào để nhảy xuống.',
          });
        } else if (pr.kind === 'physical' && bestTarget.physical) {
          actionTriggerRef.playerEmote = 'interact-right';
          bestTarget.physical.onInteract();
        } else if (pr.kind === 'storyNpc' && pr.zoneId) {
          playerPosRef.yaw = Math.atan2(pr.x - px, pr.z - pz);
          const stNow = useGameStore.getState();
          const storyPhase: StoryNpcPhase = stNow.finaleUnlocked
            ? 'done'
            : stNow.finaleDeliveryActive
              ? 'delivery'
              : stNow.giftsMissingDiscovered
                ? 'gifts_missing'
                : stNow.zonesDone.railPond
                  ? 'train_running'
                  : stNow.townPowerOn
                    ? 'lights_on'
                    : 'dark';

          if (pr.id === 'barb_pushups') {
            actionTriggerRef.playerEmote = 'emote-yes';
            storySpeakerRef.clips = { ...storySpeakerRef.clips, barb: 'Waving' };
            window.setTimeout(() => {
              if (storySpeakerRef.clips.barb === 'Waving') {
                delete storySpeakerRef.clips.barb;
              }
            }, 2200);
            spawnBurst(pr.x, 1.5, pr.z, 'sparkle', 18);
            playPetHappySfx();
            showToast({
              kind: 'npc',
              icon: '',
              title: 'Chiến Binh',
              message: pickStoryNpcBanter('barb', storyPhase),
            });
          } else if (pr.id === 'early_ranger') {
            actionTriggerRef.playerEmote = 'emote-yes';
            playPetHappySfx();
            showToast({
              kind: 'npc',
              icon: '',
              title: 'Trưởng Toa',
              message: pickStoryNpcBanter('ranger', storyPhase),
            });
          } else if (pr.id === 'early_knight') {
            actionTriggerRef.playerEmote = 'emote-yes';
            playPetHappySfx();
            showToast({
              kind: 'npc',
              icon: '',
              title: 'Hiệp Sĩ',
              message: pickStoryNpcBanter('knight', storyPhase),
            });
          } else if (pr.id === 'mage_lights') {
            cycleFairyLightTheme();
            const nextTheme = useGameStore.getState().fairyLightTheme;
            playGiftOpenSfx();
            spawnBurst(pr.x, 2.0, pr.z, 'sparkle', 28);
            showToast({
              kind: 'story',
              icon: '',
              title: `Đèn đường: ${FAIRY_LIGHT_THEME_LABELS[nextTheme]}`,
              message: 'Phù Thủy vừa gõ gậy đổi màu đèn đường khắp thị trấn. Chắc chắn không phải điều khiển LED đâu.',
            });
          } else {
            triggerCutscene(`zone_${pr.zoneId}`);
          }
        } else if (pr.kind === 'gift' && bestTarget.interactable) {
          markGiftOpened(pr.id);
          const wish = pickGreetingForId(GIFT_WISHES, pr.id);
          addCollectedWish({ id: pr.id, kind: 'gift', icon: wish.icon, title: '', message: wish.message });
          showToast({ kind: 'gift', icon: wish.icon, title: '', message: wish.message });
          actionTriggerRef.playerEmote = 'emote-yes';
          spawnBurst(pr.x, 0.55, pr.z, 'sparkle', 44);
          spawnBurst(pr.x, 1.0, pr.z, 'heart', 18);
          playGiftOpenSfx();
          window.setTimeout(() => playTreeLightSfx(), 160);
        } else if (pr.kind === 'tree' && bestTarget.interactable) {
          markTreeLit(pr.id);
          const wish = pickGreetingForId(TREE_WISHES, pr.id);
          addCollectedWish({ id: pr.id, kind: 'tree', icon: wish.icon, title: wish.title, message: wish.message });
          showToast({ kind: 'tree', icon: wish.icon, title: wish.title, message: wish.message });
          actionTriggerRef.playerEmote = 'emote-yes';
          spawnBurst(pr.x, 2.2, pr.z, 'sparkle', 48);
          playTreeLightSfx();
        } else if (pr.kind === 'bell' && bestTarget.interactable) {
          boostTrain(performance.now() + 7000);
          actionTriggerRef.bellRingUntil = performance.now() + 1800;
          actionTriggerRef.playerEmote = 'interact-right';
          spawnBurst(pr.x, 1.9, pr.z, 'sparkle', 26);
          spawnBurst(pr.x, 5.2, pr.z - 2.0, 'sparkle', 36);
          playBellSfx();
          window.setTimeout(() => playTrainWhistleSfx(), 320);

          const hits = bellRingHistoryRef.current.filter((ts) => nowMs - ts < 4500);
          hits.push(nowMs);
          bellRingHistoryRef.current = hits;
          if (hits.length >= 3) {
            bellRingHistoryRef.current = [];
            triggerPetDanceParty();
            showToast({
              kind: 'milestone',
              icon: '',
              title: 'Rung chuông 3 lần!',
              message: 'Toàn bộ thú cưng quanh thị trấn đang chạy về quảng trường nhảy múa!',
            });
          }
        } else if (pr.kind === 'pet' || pr.kind === 'npc') {
          playerPosRef.yaw = Math.atan2(pr.x - px, pr.z - pz);
          bestTarget.beingOnInteract?.();
          actionTriggerRef.playerEmote = 'emote-yes';
          spawnBurst(pr.x, 0.9, pr.z, pr.kind === 'pet' ? 'heart' : 'sparkle', 20);
          playPetHappySfx();
          if (pr.kind === 'npc' && nowMs - lastNpcToastRef.current > 1200) {
            lastNpcToastRef.current = nowMs;
            const stNow = useGameStore.getState();
            const storyPhase: StoryNpcPhase = stNow.finaleUnlocked
              ? 'done'
              : stNow.finaleDeliveryActive
                ? 'delivery'
                : stNow.giftsMissingDiscovered
                  ? 'gifts_missing'
                  : stNow.zonesDone.railPond
                    ? 'train_running'
                    : townPowerOn
                      ? 'lights_on'
                      : 'dark';
            const variant: NpcVariant =
              bestTarget.beingVariant ??
              (pr.label.includes('Lính Gác')
                ? 'soldier'
                : pr.label.includes('Thắp Đèn')
                  ? 'mage'
                  : pr.label.includes('Gác Rừng')
                    ? 'rogue'
                    : 'maleB');
            const nearPlaza = Math.hypot(pr.x, pr.z) < 12.5;
            const chosen = pickContextualNpcLine({
              npcId: pr.id,
              variant,
              isMoving: Boolean(bestTarget.beingMoving),
              nearPlaza,
              phase: storyPhase,
            });
            showToast({
              kind: 'npc',
              icon: '',
              title: pr.label.replace(/^Trò chuyện với\s*/i, ''),
              message: chosen,
            });
          }
        }
      } else if (canInteractGround) {
        const cdx = companionPosRef.x - px;
        const cdz = companionPosRef.z - pz;
        if (cdx * cdx + cdz * cdz <= 3.0 * 3.0) {
          actionTriggerRef.companionReactUntil = performance.now() + 2400;
          actionTriggerRef.playerEmote = 'emote-yes';
          spawnBurst(companionPosRef.x, 0.85, companionPosRef.z, 'heart', 20);
          playPetHappySfx();
        }
      }
    }

    if (actionTriggerRef.recruitCount !== lastRecruitRef.current) {
      lastRecruitRef.current = actionTriggerRef.recruitCount;
      if (bestTarget && bestTarget.prompt.kind === 'physical' && bestTarget.physical?.onSecondary) {
        bestTarget.physical.onSecondary();
      } else if (bestTarget && bestTarget.prompt.kind === 'pet' && bestTarget.petSpecies) {
        const joined = toggleRecruitPet(bestTarget.prompt.id);
        bestTarget.beingOnInteract?.();
        actionTriggerRef.playerEmote = 'emote-yes';
        spawnBurst(bestTarget.prompt.x, 0.95, bestTarget.prompt.z, 'heart', joined ? 30 : 12);
        playPetHappySfx();
      }
    }

    // Step ballistic snowballs
    const sbMesh = snowballInstRef.current;
    if (sbMesh) {
      const boxes = activeCabinAABBsRef.current;
      let activeCount = 0;
      for (let i = 0; i < MAX_SNOWBALLS; i++) {
        const b = snowballs.current[i];
        if (!b.active) continue;
        const prevX = b.x;
        const prevY = b.y;
        const prevZ = b.z;
        b.age += dt;
        const grav = 17.0 - THREE.MathUtils.clamp(b.power, 0, 1) * 4.5;
        b.vy -= grav * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;

        const sbScale = 1 + b.power * 2.4;
        const ballR = 0.18 * sbScale;

        let hitKind: 'none' | 'normal' | 'snowman' | 'train' = 'none';
        let hitX = b.x;
        let hitY = b.y;
        let hitZ = b.z;

        // 1. Exact swept segment-vs-cylinder hit test against EVERY character / NPC / pet / boss / guard
        for (const target of snowballTargetsRef.current.values()) {
          const res = hitTestSegmentCylinder(
            prevX,
            prevY,
            prevZ,
            b.x,
            b.y,
            b.z,
            ballR,
            target.x,
            target.y,
            target.z,
            target.radius,
            target.height
          );
          if (res.hit) {
            hitKind = 'normal';
            hitX = res.hx;
            hitY = res.hy;
            hitZ = res.hz;
            target.onHit(b.vx, b.vz, b.power, res.hx, res.hy, res.hz);
            if (b.power >= 0.55) {
              for (const listener of snowballHitListenersRef.current) {
                listener(res.hx, res.hy, res.hz, b.vx, b.vz, b.power, true);
              }
            }
            break;
          }
        }

        // 2. Ground impact (also triggers Giant Snowball AoE / small snowball stealth distraction)
        const hitGround = hitKind === 'none' && (b.y <= 0.14 || b.age > 3.2);
        if (hitGround) {
          hitKind = 'normal';
          hitY = Math.max(0.15, b.y);
          for (const listener of snowballHitListenersRef.current) {
            listener(b.x, hitY, b.z, b.vx, b.vz, b.power, true);
          }
        }
        // 3. Cabin AABB collision
        if (hitKind === 'none') {
          for (let j = 0; j < boxes.length; j++) {
            const box = boxes[j];
            if (
              b.x >= box.minX - ballR &&
              b.x <= box.maxX + ballR &&
              b.y >= box.minY - ballR &&
              b.y <= box.maxY + ballR &&
              b.z >= box.minZ - ballR &&
              b.z <= box.maxZ + ballR
            ) {
              hitKind = 'normal';
              for (const listener of snowballHitListenersRef.current) {
                listener(b.x, b.y, b.z, b.vx, b.vz, b.power, true);
              }
              break;
            }
          }
        }
        // 4. Remaining custom snowball listeners (e.g., Giant AoE air-burst)
        if (hitKind === 'none') {
          for (const listener of snowballHitListenersRef.current) {
            if (listener(b.x, b.y, b.z, b.vx, b.vz, b.power, false)) {
              hitKind = 'normal';
              break;
            }
          }
        }
        // 5. Exact swept hit test against Snowmen & Train Cars
        if (hitKind === 'none') {
          for (const sm of activeSnowmenRef.current) {
            const res = hitTestSegmentCylinder(
              prevX,
              prevY,
              prevZ,
              b.x,
              b.y,
              b.z,
              ballR,
              sm.x,
              0,
              sm.z,
              0.48 * sm.scale,
              1.65 * sm.scale
            );
            if (res.hit) {
              hitKind = 'snowman';
              hitX = res.hx;
              hitY = res.hy;
              hitZ = res.hz;
              break;
            }
          }
        }
        if (hitKind === 'none') {
          for (const car of activeTrainCarsRef.current) {
            if (!car.active) continue;
            const res = hitTestSegmentCylinder(
              prevX,
              prevY,
              prevZ,
              b.x,
              b.y,
              b.z,
              ballR,
              car.x,
              0.09,
              car.z,
              0.68,
              1.32
            );
            if (res.hit) {
              hitKind = 'train';
              hitX = res.hx;
              hitY = res.hy;
              hitZ = res.hz;
              break;
            }
          }
        }

        if (hitKind !== 'none') {
          b.active = false;
          const burstCount = b.power >= 0.55 ? 36 : hitKind === 'normal' ? 14 : 24;
          spawnBurst(
            hitX,
            Math.max(0.22, hitY),
            hitZ,
            b.power >= 0.55 || hitKind !== 'normal' ? 'sparkle' : 'snow',
            burstCount
          );
          playSnowballHitSfx();
          if (hitKind === 'snowman' || hitKind === 'train') {
            recordSnowballHit(hitKind === 'train');
          }
          continue;
        }

        DUMMY.position.set(b.x, b.y, b.z);
        DUMMY.rotation.set(0, 0, 0);
        DUMMY.scale.setScalar(sbScale);
        DUMMY.updateMatrix();
        sbMesh.setMatrixAt(activeCount++, DUMMY.matrix);
      }
      sbMesh.count = activeCount;
      sbMesh.instanceMatrix.needsUpdate = true;
    }

    // Step pooled particles (smooth shader scale & fade-out)
    const posAttr = ptGeo.getAttribute('position') as THREE.BufferAttribute;
    const posArr = posAttr.array as Float32Array;
    const lifeAttr = ptGeo.getAttribute('aLife') as THREE.BufferAttribute;
    const lifeArr = lifeAttr.array as Float32Array;
    let anyActive = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles.current[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        posArr[i * 3 + 1] = -30;
        lifeArr[i] = 0;
        anyActive = true;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      posArr[i * 3] = p.x;
      posArr[i * 3 + 1] = p.y;
      posArr[i * 3 + 2] = p.z;
      lifeArr[i] = Math.max(0, 1 - p.age / p.life);
      anyActive = true;
    }
    if (anyActive) {
      ptMat.uniforms.uScale.value = gl.domElement.height * 0.5;
      posAttr.needsUpdate = true;
      lifeAttr.needsUpdate = true;
    }
  });

  return (
    <group name="interaction-system">
      <mesh ref={ringRef} geometry={ringGeo} material={ringMat} visible={false} />
      <instancedMesh ref={snowballInstRef} args={[sbGeo, sbMat, MAX_SNOWBALLS]} frustumCulled={false} />
      <points geometry={ptGeo} material={ptMat} frustumCulled={false} />
    </group>
  );
}
