import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODEL_URLS, PET_INFO } from '../../config/world';
import {
  activePropAABBsRef,
  conductorPosRef,
  particleBurstQueueRef,
  railBuilderActionsRef,
  sleighRideAnchorRef,
  storySpeakerRef,
  useGameStore,
} from '../../stores/useGameStore';
import { findGridPath, isSegmentBlocked, resolveActorObstacles } from './PhysicalMiniGames';
import {
  buildSegmentsFromGridLoop,
  checkRailPathFeasible,
  findShortGridBridge,
  getActiveRailCheckpoints,
  getCustomRailGridCells,
  getGuaranteedRailSolution,
  getRailBudget,
  getServedCabinsForPath,
  isRailCellBlocked,
  isRailEdgeBlocked,
  isRailOnRoadOrPlaza,
  RAIL_END_CELL,
  RAIL_GRID_CELL,
  RAIL_START_CELL,
  RAIL_STATION_CELL,
  sampleSegments,
  setCustomRailGridPath,
  wouldFormRailCluster,
} from '../../utils/railNetwork';
import { extractSplitKayKitGeometry, sanitizeRootBounce } from '../../utils/geometryUtils';
import { useKayKitClips } from '../../utils/kayKitAnimations';
import {
  playBellSfx,
  playClimaxFanfareSfx,
  playGiftOpenSfx,
  playPetHappySfx,
  playSwitchSfx,
  playToyClackSfx,
  playTrainWhistleSfx,
} from '../../utils/soundEffects';

interface PlacedTile {
  gx: number;
  gz: number;
  built: boolean;
}

interface CrewWorkerState {
  kind: 'barb' | 'ranger' | 'pet';
  x: number;
  z: number;
  yaw: number;
  targetIdx: number;
  hammerUntil: number;
  anim: string;
  path: Array<[number, number]>;
  lastGoalKey: string;
  lastPathAt: number;
}

const RAIL_GAUGE_HALF = 0.34;
const PREVIEW_MAX_STEPS = 4;
const MAX_HINTS = 2;
const HINT_DURATION_MS = 2000;

/**
 * Renders one 4m x 4m railway grid tile (either straight or smooth 90° R=2.0m curved turn),
 * transitioning cleanly from ghost preview -> glowing cyan blueprint -> solid wood-and-steel railway once built!
 */
function RailCellPiece({
  gx,
  gz,
  prev,
  next,
  built,
  ghost,
}: {
  gx: number;
  gz: number;
  prev: readonly [number, number];
  next: readonly [number, number] | null;
  built: boolean;
  ghost?: 'valid' | 'overbudget';
}) {
  const cx = gx * RAIL_GRID_CELL;
  const cz = gz * RAIL_GRID_CELL;
  const inDx = gx - prev[0];
  const inDz = gz - prev[1];
  const outDx = next ? next[0] - gx : inDx;
  const outDz = next ? next[1] - gz : inDz;
  const isStraight = inDx === outDx && inDz === outDz;

  const curveData = useMemo(() => {
    if (isStraight) return null;
    const half = RAIL_GRID_CELL * 0.5;
    const arcLocalX = (outDx - inDx) * half;
    const arcLocalZ = (outDz - inDz) * half;
    const enterX = -inDx * half;
    const enterZ = -inDz * half;
    const exitX = outDx * half;
    const exitZ = outDz * half;
    const a0 = Math.atan2(enterZ - arcLocalZ, enterX - arcLocalX);
    let a1 = Math.atan2(exitZ - arcLocalZ, exitX - arcLocalX);
    let diff = a1 - a0;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    a1 = a0 + diff;

    const sleepers: Array<{ x: number; z: number; rotY: number }> = [];
    for (let i = 0; i < 5; i++) {
      const u = (i + 0.5) / 5;
      const phi = a0 + diff * u;
      sleepers.push({
        x: arcLocalX + Math.cos(phi) * half,
        z: arcLocalZ + Math.sin(phi) * half,
        rotY: -phi,
      });
    }
    const railSegs: Array<{ x: number; z: number; rotY: number; len: number }> = [];
    const steps = 6;
    for (const rOff of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
      const r = half + rOff;
      for (let i = 0; i < steps; i++) {
        const p0 = a0 + (diff * i) / steps;
        const p1 = a0 + (diff * (i + 1)) / steps;
        const x0 = arcLocalX + Math.cos(p0) * r;
        const z0 = arcLocalZ + Math.sin(p0) * r;
        const x1 = arcLocalX + Math.cos(p1) * r;
        const z1 = arcLocalZ + Math.sin(p1) * r;
        railSegs.push({
          x: (x0 + x1) * 0.5,
          z: (z0 + z1) * 0.5,
          rotY: Math.atan2(x1 - x0, z1 - z0),
          len: Math.hypot(x1 - x0, z1 - z0) + 0.04,
        });
      }
    }
    return { sleepers, railSegs };
  }, [isStraight, inDx, inDz, outDx, outDz]);

  const isGhost = ghost !== undefined;
  const woodColor =
    ghost === 'overbudget'
      ? '#fca5a5'
      : ghost === 'valid'
        ? '#a7f3d0'
        : built
          ? '#6e472b'
          : '#38bdf8';
  const railColor =
    ghost === 'overbudget'
      ? '#fecaca'
      : ghost === 'valid'
        ? '#e0f2fe'
        : built
          ? '#94a3b8'
          : '#7dd3fc';
  const emissive =
    ghost === 'overbudget'
      ? '#ef4444'
      : ghost === 'valid'
        ? '#10b981'
        : built
          ? '#000000'
          : '#0284c7';
  const emissiveInt = ghost === 'overbudget' ? 0.65 : ghost === 'valid' ? 0.55 : built ? 0 : 0.85;
  const opacity = isGhost ? 0.34 : built ? 1 : 0.54;
  const transparent = isGhost || !built;

  if (isStraight) {
    const horiz = Math.abs(inDx) > 0;
    const rotY = horiz ? Math.PI / 2 : 0;
    return (
      <group position={[cx, 0.05, cz]} rotation={[0, rotY, 0]}>
        {[-1.6, -0.8, 0, 0.8, 1.6].map((tz, idx) => (
          <mesh key={idx} position={[0, 0.03, tz]} receiveShadow>
            <boxGeometry args={[1.04, 0.06, 0.24]} />
            <meshStandardMaterial
              color={woodColor}
              emissive={emissive}
              emissiveIntensity={emissiveInt}
              transparent={transparent}
              opacity={opacity}
              roughness={0.85}
            />
          </mesh>
        ))}
        {[-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF].map((rx, idx) => (
          <mesh key={idx} position={[rx, 0.085, 0]}>
            <boxGeometry args={[0.09, 0.06, 4.02]} />
            <meshStandardMaterial
              color={railColor}
              emissive={emissive}
              emissiveIntensity={emissiveInt}
              transparent={transparent}
              opacity={opacity}
              metalness={built ? 0.55 : 0.1}
              roughness={0.35}
            />
          </mesh>
        ))}
      </group>
    );
  }

  return (
    <group position={[cx, 0.05, cz]}>
      {curveData?.sleepers.map((sl, idx) => (
        <mesh key={`sl_${idx}`} position={[sl.x, 0.03, sl.z]} rotation={[0, sl.rotY, 0]} receiveShadow>
          <boxGeometry args={[1.04, 0.06, 0.24]} />
          <meshStandardMaterial
            color={woodColor}
            emissive={emissive}
            emissiveIntensity={emissiveInt}
            transparent={transparent}
            opacity={opacity}
            roughness={0.85}
          />
        </mesh>
      ))}
      {curveData?.railSegs.map((rs, idx) => (
        <mesh key={`rs_${idx}`} position={[rs.x, 0.085, rs.z]} rotation={[0, rs.rotY, 0]}>
          <boxGeometry args={[0.09, 0.06, rs.len]} />
          <meshStandardMaterial
            color={railColor}
            emissive={emissive}
            emissiveIntensity={emissiveInt}
            transparent={transparent}
            opacity={opacity}
            metalness={built ? 0.55 : 0.1}
            roughness={0.35}
          />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Real 3D Flying-Sleigh Rail Architect + Permanent Custom Railway Renderer!
 * - Player genuinely pilots the helicopter-physics Reindeer Sleigh across the 3D snowy town.
 * - Holding Left-Click or F fires a glowing cyan Rail-Painter beam straight down onto the snow,
 *   snapping tracks tile-by-tile through all 10 mandatory Front-Door Checkpoints while Chiến Binh,
 *   Trưởng Toa & 3 helper pets sprint down below hammering every blueprint into real wooden rails!
 * - Pressing Enter / T or clicking "Chạy thử tàu" runs the live 3D test locomotive beneath your sleigh!
 */
export function RailBuilderGame() {
  const gameMode = useGameStore((s) => s.gameMode);
  const railBuilderOpen = useGameStore((s) => s.railBuilderOpen);
  const railTracksBuilt = useGameStore((s) => s.railTracksBuilt);
  const railVersion = useGameStore((s) => s.railVersion);
  const setRailBuilderOpen = useGameStore((s) => s.setRailBuilderOpen);
  const setRailBuilderHud = useGameStore((s) => s.setRailBuilderHud);
  const markRailTracksBuilt = useGameStore((s) => s.markRailTracksBuilt);
  const markZoneDone = useGameStore((s) => s.markZoneDone);
  const triggerCutscene = useGameStore((s) => s.triggerCutscene);
  const bumpRailVersion = useGameStore((s) => s.bumpRailVersion);

  const barbGltf = useGLTF(MODEL_URLS.npcMaleB);
  const rangerGltf = useGLTF(MODEL_URLS.npcRanger);
  const foxGltf = useGLTF(PET_INFO.fox.url);
  const dogGltf = useGLTF(PET_INFO.dog.url);
  const penguinGltf = useGLTF(PET_INFO.penguin.url);
  const locoGltf = useGLTF(MODEL_URLS.kkTrainLoco);
  const kayKitClips = useKayKitClips();

  const [tiles, setTiles] = useState<PlacedTile[]>(() => {
    const saved = getCustomRailGridCells();
    if (saved && saved.length >= 4) {
      return saved.map(([gx, gz]) => ({ gx, gz, built: true }));
    }
    return [{ gx: RAIL_START_CELL[0], gz: RAIL_START_CELL[1], built: true }];
  });
  const [closedLoop, setClosedLoop] = useState(() => {
    const saved = getCustomRailGridCells();
    return Boolean(saved && saved.length >= 4);
  });
  const [highlightMissing, setHighlightMissing] = useState(false);
  const [previewCells, setPreviewCells] = useState<Array<[number, number]>>([]);
  const [rangerArrived, setRangerArrived] = useState(false);
  const [hintActive, setHintActive] = useState(false);
  const [finishingBuild, setFinishingBuild] = useState(false);

  const tilesRef = useRef<PlacedTile[]>(tiles);
  tilesRef.current = tiles;
  const closedRef = useRef(closedLoop);
  closedRef.current = closedLoop;
  const rangerArrivedRef = useRef(rangerArrived);
  rangerArrivedRef.current = rangerArrived;
  const hintActiveRef = useRef(hintActive);
  hintActiveRef.current = hintActive;
  const hintsLeftRef = useRef(MAX_HINTS);
  const hintExpiresAtRef = useRef(0);
  const lastHudSyncAtRef = useRef(0);
  const lastPaintedCellRef = useRef<string>('');
  const lastPreviewKeyRef = useRef<string>('');
  const hoveredExistingIdxRef = useRef(-1);
  const statusMsgRef = useRef(
    'Giữ Space cất cánh bay theo Trưởng Toa ra phía Đông Ga Nam rồi giữ chuột trái hoặc F vẽ ray qua các điểm nhà!'
  );

  // Crew wrap-up phase after loop closes: wait for ground crew to finish hammering remaining tiles, then breathe before cutscene
  const finishingBuildRef = useRef<{ active: boolean; doneAt: number }>({
    active: false,
    doneAt: 0,
  });

  // Test run locomotive state
  const testRunRef = useRef<{
    active: boolean;
    s: number;
    totalLen: number;
    segments: ReturnType<typeof buildSegmentsFromGridLoop>['segments'];
    passedCheckpoints: boolean[];
  }>({
    active: false,
    s: 0,
    totalLen: 1,
    segments: [],
    passedCheckpoints: Array(10).fill(false),
  });

  const testLocoRef = useRef<THREE.Group | null>(null);
  const headBeaconRef = useRef<THREE.Group | null>(null);
  const endBeaconRef = useRef<THREE.Group | null>(null);
  const cursorGroupRef = useRef<THREE.Group | null>(null);
  const cursorPadRef = useRef<THREE.Mesh | null>(null);
  const cursorDiamondRef = useRef<THREE.Mesh | null>(null);
  const crewGroupRefs = useRef<Array<THREE.Group | null>>([]);
  const rangerGuideArrowRef = useRef<THREE.Mesh | null>(null);
  const cpPadRefs = useRef<Array<THREE.Mesh | null>>([]);
  const cpArrowRefs = useRef<Array<THREE.Mesh | null>>([]);

  // Reset puzzle when starting a fresh Story play session, or restore committed custom rails after any remount
  useEffect(() => {
    const saved = getCustomRailGridCells();
    if (gameMode === 'play' && !railTracksBuilt && !saved) {
      finishingBuildRef.current = { active: false, doneAt: 0 };
      setFinishingBuild(false);
      const init: PlacedTile[] = [{ gx: RAIL_START_CELL[0], gz: RAIL_START_CELL[1], built: true }];
      setTiles(init);
      tilesRef.current = init;
      setClosedLoop(false);
      closedRef.current = false;
      setHighlightMissing(false);
      testRunRef.current.active = false;
      hintsLeftRef.current = MAX_HINTS;
      hintExpiresAtRef.current = 0;
      hintActiveRef.current = false;
      setHintActive(false);
    } else if (saved && saved.length >= 4 && tilesRef.current.length <= 1) {
      const restored = saved.map(([gx, gz]) => ({ gx, gz, built: true }));
      setTiles(restored);
      tilesRef.current = restored;
      setClosedLoop(true);
      closedRef.current = true;
    }
  }, [gameMode, railTracksBuilt, railVersion]);

  // Prepare animated rigs for Chiến Binh, Trưởng Toa & 3 helper pets
  const crewRigs = useMemo(() => {
    const makeHuman = (scene: THREE.Group) => {
      const model = skeletonClone(scene);
      model.traverse((o) => {
        if (o instanceof THREE.Mesh) o.frustumCulled = false;
      });
      const mixer = new THREE.AnimationMixer(model);
      const actions: Record<string, THREE.AnimationAction> = {};
      for (const cl of kayKitClips) actions[cl.name] = mixer.clipAction(cl);
      return { model, mixer, actions };
    };
    const makePet = (gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => {
      const model = skeletonClone(gltf.scene);
      model.traverse((o) => {
        if (o instanceof THREE.Mesh) o.frustumCulled = false;
      });
      const clips = sanitizeRootBounce(gltf.animations, { walk: 0.35, run: 0.25 });
      const mixer = new THREE.AnimationMixer(model);
      const actions: Record<string, THREE.AnimationAction> = {};
      for (const cl of clips) actions[cl.name] = mixer.clipAction(cl);
      return { model, mixer, actions };
    };
    return [
      { kind: 'barb' as const, scale: 0.85, ...makeHuman(barbGltf.scene) },
      { kind: 'ranger' as const, scale: 0.85, ...makeHuman(rangerGltf.scene) },
      { kind: 'pet' as const, scale: PET_INFO.fox.scale * 1.15, ...makePet(foxGltf) },
      { kind: 'pet' as const, scale: PET_INFO.dog.scale * 1.15, ...makePet(dogGltf) },
      { kind: 'pet' as const, scale: PET_INFO.penguin.scale * 1.15, ...makePet(penguinGltf) },
    ];
  }, [barbGltf.scene, rangerGltf.scene, foxGltf, dogGltf, penguinGltf, kayKitClips]);

  const locoAssets = useMemo(() => extractSplitKayKitGeometry(locoGltf.scene), [locoGltf.scene]);

  useEffect(() => {
    return () => {
      locoAssets.body.dispose();
      locoAssets.glow?.dispose();
      locoAssets.bodyMat.dispose();
      locoAssets.glowMat?.dispose();
      crewRigs.forEach((r) => r.mixer.stopAllAction());
    };
  }, [locoAssets, crewRigs]);

  const crewStatesRef = useRef<CrewWorkerState[]>([
    { kind: 'barb', x: -9.8, z: -5.6, yaw: 0.65, targetIdx: -1, hammerUntil: 0, anim: '', path: [], lastGoalKey: '', lastPathAt: 0 },
    { kind: 'ranger', x: 6.6, z: 17.6, yaw: -0.7, targetIdx: -1, hammerUntil: 0, anim: '', path: [], lastGoalKey: '', lastPathAt: 0 },
    { kind: 'pet', x: 4.0, z: 16.4, yaw: 0, targetIdx: -1, hammerUntil: 0, anim: '', path: [], lastGoalKey: '', lastPathAt: 0 },
    { kind: 'pet', x: 1.2, z: 22.2, yaw: 2.3, targetIdx: -1, hammerUntil: 0, anim: '', path: [], lastGoalKey: '', lastPathAt: 0 },
    { kind: 'pet', x: 6.8, z: 22.2, yaw: -2.3, targetIdx: -1, hammerUntil: 0, anim: '', path: [], lastGoalKey: '', lastPathAt: 0 },
  ]);

  const switchCrewClip = (idx: number, clipName: string) => {
    const st = crewStatesRef.current[idx];
    const rig = crewRigs[idx];
    if (!st || !rig || st.anim === clipName) return;
    const prev = rig.actions[st.anim];
    const next =
      rig.actions[clipName] ??
      rig.actions['Idle_A'] ??
      rig.actions['idle'] ??
      Object.values(rig.actions)[0];
    if (!next) return;
    if (prev && prev !== next) prev.fadeOut(0.12);
    next.reset().setLoop(THREE.LoopRepeat, Infinity).fadeIn(0.12).play();
    st.anim = clipName;
  };

  const syncHud = useCallback(
    (nextTiles: PlacedTile[], nextClosed: boolean, msg?: string) => {
      if (msg !== undefined) statusMsgRef.current = msg;
      const coords = nextTiles.map((t) => [t.gx, t.gz] as const);
      const servedFlags = getServedCabinsForPath(coords);
      const served = servedFlags.filter(Boolean).length;
      const trimIdx = hoveredExistingIdxRef.current;
      const hoverTrimCount =
        trimIdx >= 0 && trimIdx < nextTiles.length - 1 ? nextTiles.length - 1 - trimIdx : 0;
      const deadEnd = nextTiles.length > 1 && !checkRailPathFeasible(coords, nextClosed);
      setRailBuilderHud({
        count: nextTiles.length,
        budget: getRailBudget(),
        served,
        totalCabins: getActiveRailCheckpoints().length,
        closed: nextClosed,
        testing: testRunRef.current.active,
        altitude: Math.max(0, Math.round(sleighRideAnchorRef.y - 0.55)),
        painting: sleighRideAnchorRef.beamActive,
        landed: sleighRideAnchorRef.landed,
        hoverTrimCount,
        deadEnd,
        hintActive: hintActiveRef.current,
        hintsLeft: hintsLeftRef.current,
        message: statusMsgRef.current,
      });
    },
    [setRailBuilderHud]
  );

  // Sync initial HUD & seamless non-teleporting crew starting positions when boarding the sleigh!
  useEffect(() => {
    if (!railBuilderOpen) {
      sleighRideAnchorRef.beamActive = false;
      return;
    }
    const gs = useGameStore.getState();
    // Chiến Binh runs directly from his real push-up spot (zero teleport!)
    const barbCw = crewStatesRef.current[0];
    if (barbCw) {
      barbCw.x = gs.zonesDone.snowfield ? -2.8 : -9.8;
      barbCw.z = gs.zonesDone.snowfield ? 5.4 : -5.6;
      barbCw.path = [];
      barbCw.lastGoalKey = '';
    }
    // Trưởng Toa runs directly from his exact live position next to the Sleigh Park so he physically guides the player to the start!
    const rangerCw = crewStatesRef.current[1];
    if (rangerCw && conductorPosRef.initialized) {
      rangerCw.x = conductorPosRef.x;
      rangerCw.z = conductorPosRef.z;
      rangerCw.yaw = conductorPosRef.yaw;
      rangerCw.path = [];
      rangerCw.lastGoalKey = '';
    }
    const startX = RAIL_START_CELL[0] * RAIL_GRID_CELL;
    const startZ = RAIL_START_CELL[1] * RAIL_GRID_CELL;
    const alreadyAtStart =
      tilesRef.current.length > 1 ||
      (rangerCw ? Math.hypot(rangerCw.x - startX, rangerCw.z - startZ) < 5.0 : true);
    setRangerArrived(alreadyAtStart);
    rangerArrivedRef.current = alreadyAtStart;
    lastPaintedCellRef.current = '';
    lastPreviewKeyRef.current = '';
    setPreviewCells([]);
    syncHud(
      tilesRef.current,
      closedRef.current,
      alreadyAtStart
        ? 'Giữ chuột trái hoặc F ngay tại mũi tên xanh để bắt đầu vẽ ray qua đủ các điểm nhà'
        : 'Giữ Space bay lên, dùng WASD bay theo mũi tên xanh trên đầu Trưởng Toa tới ga tàu'
    );
  }, [railBuilderOpen, syncHud]);

  // Paint or backtrack rail cells directly underneath the real flying reindeer sleigh!
  const tryPaintCellFromSleigh = useCallback(
    (gx: number, gz: number) => {
      if (testRunRef.current.active || !rangerArrivedRef.current) return;
      const cur = tilesRef.current;
      const head = cur[cur.length - 1];
      if (!head) return;

      // Hovering over South Station (0,5) while head is at West entrance (-1,5) closes the loop
      if (gx === RAIL_STATION_CELL[0] && gz === RAIL_STATION_CELL[1]) {
        if (!closedRef.current && head.gx === RAIL_END_CELL[0] && head.gz === RAIL_END_CELL[1] && cur.length >= 6) {
          setClosedLoop(true);
          closedRef.current = true;
          playBellSfx();
          syncHud(
            cur,
            true,
            'Đã khép vòng về Ga Nam! Nhấn Enter hoặc bấm Chạy thử tàu để nghiệm thu tuyến ray nhé.'
          );
        }
        return;
      }

      if (gx === head.gx && gz === head.gz) return;

      // Flying back onto the immediately previous tile while beam is ON trims 1 tile cleanly!
      if (cur.length >= 2) {
        const prevTile = cur[cur.length - 2];
        if (prevTile.gx === gx && prevTile.gz === gz) {
          const trimmed = cur.slice(0, -1);
          setTiles(trimmed);
          tilesRef.current = trimmed;
          setClosedLoop(false);
          closedRef.current = false;
          setHighlightMissing(false);
          playSwitchSfx();
          syncHud(trimmed, false);
          return;
        }
      }

      if (closedRef.current) return;
      if (isRailOnRoadOrPlaza(gx, gz)) {
        playToyClackSfx();
        syncHud(
          cur,
          false,
          'Không được lát đường ray ra đường phố hay Quảng Trường, hãy vòng theo lối tuyết quanh xóm nhà!'
        );
        return;
      }
      if (isRailCellBlocked(gx, gz)) {
        playToyClackSfx();
        syncHud(cur, false, 'Ô này quá sát nhà hoặc vướng công trình, hãy đi theo hành lang tuyết thoáng bên cạnh!');
        return;
      }

      const occupied = new Set(cur.map((t) => `${t.gx},${t.gz}`));
      if (wouldFormRailCluster(gx, gz, occupied)) {
        playToyClackSfx();
        syncHud(cur, false, 'Đoạn ray bị gấp khúc sát nhau, hãy mở vòng cua thoáng ra cho đẹp nhé!');
        return;
      }
      const bridge = findShortGridBridge([head.gx, head.gz], [gx, gz], occupied, PREVIEW_MAX_STEPS);
      if (!bridge || bridge.length === 0) return;

      const budget = getRailBudget();
      if (cur.length + bridge.length > budget) {
        playToyClackSfx();
        syncHud(
          cur,
          false,
          `Sắp vượt quá ${budget} mảnh ray! Bấm U hoặc chuột phải để hoàn tác tìm lối gọn hơn.`
        );
        return;
      }

      const prevServed = getServedCabinsForPath(cur.map((t) => [t.gx, t.gz] as const));
      const added: PlacedTile[] = bridge.map(([bx, bz]) => ({ gx: bx, gz: bz, built: false }));
      const nextTiles = [...cur, ...added];
      const lastNew = nextTiles[nextTiles.length - 1];
      const autoClose =
        lastNew.gx === RAIL_END_CELL[0] && lastNew.gz === RAIL_END_CELL[1] && nextTiles.length >= 6;

      setTiles(nextTiles);
      tilesRef.current = nextTiles;
      setClosedLoop(autoClose);
      closedRef.current = autoClose;
      setHighlightMissing(false);
      playSwitchSfx();

      // Celebrate any newly crossed randomized near-house checkpoint immediately!
      const activeCps = getActiveRailCheckpoints();
      const nextServed = getServedCabinsForPath(nextTiles.map((t) => [t.gx, t.gz] as const));
      let newlyHitCp = false;
      for (let i = 0; i < activeCps.length; i++) {
        if (!prevServed[i] && nextServed[i]) {
          newlyHitCp = true;
          const cp = activeCps[i];
          particleBurstQueueRef.current.push({ x: cp.x, y: 1.5, z: cp.z, kind: 'sparkle', count: 28 });
        }
      }
      if (newlyHitCp) playGiftOpenSfx();

      if (autoClose) {
        playBellSfx();
        const doneCount = nextServed.filter(Boolean).length;
        if (doneCount >= activeCps.length) {
          sleighRideAnchorRef.beamActive = false;
          finishingBuildRef.current = { active: true, doneAt: 0 };
          setFinishingBuild(true);
          const unbuilt = nextTiles.filter((tl) => !tl.built).length;
          syncHud(
            nextTiles,
            true,
            unbuilt > 0
              ? `Đã nối đủ tuyến ray! Chờ đội thi công đóng nốt ${unbuilt} đoạn cuối...`
              : 'Đội thi công đã lắp xong toàn bộ đường ray!'
          );
        } else {
          setHighlightMissing(true);
          syncHud(
            nextTiles,
            true,
            `Đã khép vòng nhưng còn thiếu ${activeCps.length - doneCount} điểm! Bấm U hoàn tác để nối đủ.`
          );
        }
      } else if (newlyHitCp) {
        const doneCount = nextServed.filter(Boolean).length;
        syncHud(
          nextTiles,
          false,
          doneCount >= activeCps.length
            ? `Đã nối qua đủ ${activeCps.length} điểm! Giờ bay về nối kín vào mũi tên vàng phía Tây Ga Nam nhé!`
            : `Đã nối qua ${doneCount} trên ${activeCps.length} điểm.`
        );
      } else {
        syncHud(nextTiles, false);
      }
    },
    [
      syncHud,
      bumpRailVersion,
      markRailTracksBuilt,
      setRailBuilderOpen,
      markZoneDone,
      triggerCutscene,
    ]
  );

  // Wire HUD & keyboard actions (Smart Undo at hovered tile or latest tile, Clear, Test Run, Exit)
  useEffect(() => {
    railBuilderActionsRef.undo = () => {
      if (testRunRef.current.active || finishingBuildRef.current.active) return;
      const cur = tilesRef.current;
      if (cur.length <= 1) return;
      const markIdx = hoveredExistingIdxRef.current;
      let next: PlacedTile[];
      let feedback: string | undefined;
      if (markIdx >= 0 && markIdx < cur.length - 1) {
        const removed = cur.length - 1 - markIdx;
        next = cur.slice(0, markIdx + 1);
        hoveredExistingIdxRef.current = -1;
        feedback = `Đã cắt hoàn tác ${removed} đoạn ray về đúng ô bạn vừa đánh dấu!`;
      } else {
        next = cur.slice(0, -1);
      }
      setTiles(next);
      tilesRef.current = next;
      setClosedLoop(false);
      closedRef.current = false;
      setHighlightMissing(false);
      lastPaintedCellRef.current = '';
      playSwitchSfx();
      syncHud(next, false, feedback);
    };

    railBuilderActionsRef.clear = () => {
      if (testRunRef.current.active || finishingBuildRef.current.active) return;
      const init: PlacedTile[] = [{ gx: RAIL_START_CELL[0], gz: RAIL_START_CELL[1], built: true }];
      setTiles(init);
      tilesRef.current = init;
      setClosedLoop(false);
      closedRef.current = false;
      setHighlightMissing(false);
      lastPaintedCellRef.current = '';
      playToyClackSfx();
      syncHud(
        init,
        false,
        'Đã xóa tuyến cũ. Bay về cột xanh phía Đông Ga Nam, giữ chuột trái hoặc F để vẽ lại!'
      );
    };

    railBuilderActionsRef.testRun = () => {
      if (testRunRef.current.active || finishingBuildRef.current.active) return;
      const cur = tilesRef.current;
      if (!closedRef.current) {
        playToyClackSfx();
        syncHud(cur, false, 'Tuyến ray chưa khép vòng về cột vàng phía Tây Ga Nam!');
        return;
      }
      const servedFlags = getServedCabinsForPath(cur.map((t) => [t.gx, t.gz] as const));
      const missingCount = servedFlags.filter((ok) => !ok).length;
      if (missingCount > 0) {
        setHighlightMissing(true);
        playToyClackSfx();
        syncHud(
          cur,
          true,
          `Còn thiếu ${missingCount} điểm trước cửa nhà đang nhấp nháy đỏ chưa được vẽ ngang qua!`
        );
        return;
      }

      const allBuilt = cur.map((t) => ({ ...t, built: true }));
      setTiles(allBuilt);
      tilesRef.current = allBuilt;

      const builtLoop = buildSegmentsFromGridLoop(allBuilt.map((t) => [t.gx, t.gz] as const));
      testRunRef.current = {
        active: true,
        s: 0,
        totalLen: builtLoop.totalLength,
        segments: builtLoop.segments,
        passedCheckpoints: Array(getActiveRailCheckpoints().length).fill(false),
      };
      sleighRideAnchorRef.beamActive = false;
      playTrainWhistleSfx();
      playBellSfx();
      syncHud(allBuilt, true, 'Đầu máy đang chạy thử bên dưới trên chính tuyến ray bạn vừa bay vẽ!');
    };

    railBuilderActionsRef.toggleHint = () => {
      if (testRunRef.current.active || finishingBuildRef.current.active || !rangerArrivedRef.current) return;
      if (hintActiveRef.current || hintsLeftRef.current <= 0) {
        playToyClackSfx();
        return;
      }
      hintsLeftRef.current -= 1;
      hintExpiresAtRef.current = performance.now() + HINT_DURATION_MS;
      hintActiveRef.current = true;
      setHintActive(true);
      playBellSfx();
      syncHud(tilesRef.current, closedRef.current);
    };

    railBuilderActionsRef.exit = () => {
      if (testRunRef.current.active || finishingBuildRef.current.active) return;
      if (!sleighRideAnchorRef.landed) return;
      sleighRideAnchorRef.beamActive = false;
      setRailBuilderOpen(false);
    };
  }, [setRailBuilderOpen, syncHud]);

  // Step Sleigh Sky-Painter + 10 Checkpoints + Ground Construction Crew + Test Locomotive
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const now = performance.now();

    if (!railBuilderOpen && !finishingBuildRef.current.active) {
      if (testLocoRef.current) testLocoRef.current.visible = false;
      return;
    }

    // Auto-hide 2-second flash hint as soon as its timer expires
    if (hintActiveRef.current && now >= hintExpiresAtRef.current) {
      hintActiveRef.current = false;
      setHintActive(false);
      syncHud(tilesRef.current, closedRef.current);
    }

    const curTiles = tilesRef.current;
    const head = curTiles[curTiles.length - 1];
    const sx = sleighRideAnchorRef.x;
    const sz = sleighRideAnchorRef.z;

    const gx = Math.round(sx / RAIL_GRID_CELL);
    const gz = Math.round(sz / RAIL_GRID_CELL);
    const cellX = gx * RAIL_GRID_CELL;
    const cellZ = gz * RAIL_GRID_CELL;
    const existingIdx = curTiles.findIndex((tl) => tl.gx === gx && tl.gz === gz);
    const isTrimMark = existingIdx >= 0 && existingIdx < curTiles.length - 1;
    hoveredExistingIdxRef.current = isTrimMark ? existingIdx : -1;

    const occupiedSet = new Set(curTiles.map((tl) => `${tl.gx},${tl.gz}`));
    const clusterBlocked =
      existingIdx < 0 &&
      !(gx === RAIL_STATION_CELL[0] && gz === RAIL_STATION_CELL[1]) &&
      wouldFormRailCluster(gx, gz, occupiedSet);
    const cellBlocked =
      isRailCellBlocked(gx, gz) ||
      clusterBlocked ||
      Boolean(
        head &&
          Math.abs(gx - head.gx) + Math.abs(gz - head.gz) === 1 &&
          isRailEdgeBlocked(head.gx, head.gz, gx, gz)
      );
    const isEndGate = gx === RAIL_END_CELL[0] && gz === RAIL_END_CELL[1];
    const isStationClose = gx === RAIL_STATION_CELL[0] && gz === RAIL_STATION_CELL[1];
    const finishing = finishingBuildRef.current.active;
    const painting =
      railBuilderOpen && sleighRideAnchorRef.beamActive && !testRunRef.current.active && !finishing;

    // 1. Live sky-painting while holding Left-Click or F!
    if (painting) {
      const cellKey = `${gx},${gz}`;
      if (cellKey !== lastPaintedCellRef.current) {
        lastPaintedCellRef.current = cellKey;
        tryPaintCellFromSleigh(gx, gz);
      }
    } else {
      lastPaintedCellRef.current = '';
    }

    // 2b. Live Ghost Preview of the planned railway path when hovering ahead of the track head!
    const previewKey = `${gx},${gz},${curTiles.length},${closedRef.current ? 1 : 0},${testRunRef.current.active ? 1 : 0},${rangerArrivedRef.current ? 1 : 0}`;
    if (previewKey !== lastPreviewKeyRef.current) {
      lastPreviewKeyRef.current = previewKey;
      if (
        rangerArrivedRef.current &&
        !closedRef.current &&
        !testRunRef.current.active &&
        head &&
        !cellBlocked &&
        existingIdx < 0 &&
        !(gx === head.gx && gz === head.gz)
      ) {
        const bridge = findShortGridBridge([head.gx, head.gz], [gx, gz], occupiedSet, PREVIEW_MAX_STEPS);
        setPreviewCells(bridge ?? []);
      } else {
        setPreviewCells([]);
      }
    }

    // Update decorative ground 4m cell imprint directly under the flying sleigh (shown once Trưởng Toa arrives!)
    const cursorColor =
      isEndGate || isStationClose
        ? '#fde047'
        : isTrimMark
          ? '#fb923c'
          : cellBlocked
            ? '#ef4444'
            : painting
              ? '#38bdf8'
              : '#bae6fd';

    if (cursorGroupRef.current && cursorPadRef.current) {
      cursorGroupRef.current.visible = rangerArrivedRef.current && !testRunRef.current.active && !finishing;
      cursorGroupRef.current.position.set(cellX, 0.09, cellZ);
      const padMat = cursorPadRef.current.material as THREE.MeshBasicMaterial;
      padMat.color.set(cursorColor);
      padMat.opacity = isTrimMark ? 0.44 + Math.sin(t * 8) * 0.1 : painting ? 0.44 + Math.sin(t * 14) * 0.1 : 0.22;
      if (cursorDiamondRef.current) {
        cursorDiamondRef.current.rotation.z = t * (painting ? 2.8 : isTrimMark ? 1.8 : 0.9);
        (cursorDiamondRef.current.material as THREE.MeshBasicMaterial).color.set(cursorColor);
      }
    }

    // 3. Update active path head inverted-triangle arrow (green) & West Station closing arrow (gold)
    if (headBeaconRef.current && head) {
      headBeaconRef.current.visible = rangerArrivedRef.current && !closedRef.current && !testRunRef.current.active;
      headBeaconRef.current.position.set(
        head.gx * RAIL_GRID_CELL,
        3.65 + Math.sin(t * 4.0) * 0.28,
        head.gz * RAIL_GRID_CELL
      );
      headBeaconRef.current.rotation.y = t * 2.0;
    }
    if (endBeaconRef.current) {
      endBeaconRef.current.visible = rangerArrivedRef.current && !closedRef.current && !testRunRef.current.active;
      endBeaconRef.current.position.set(
        RAIL_END_CELL[0] * RAIL_GRID_CELL,
        3.85 + Math.sin(t * 4.0 + 1.2) * 0.28,
        RAIL_END_CELL[1] * RAIL_GRID_CELL
      );
      endBeaconRef.current.rotation.y = -t * 2.0;
    }

    // 4. Update all 10 Randomized Near-House Checkpoints (front, side, OR back — zero house clipping!)
    const activeCps = getActiveRailCheckpoints();
    const servedFlags = getServedCabinsForPath(curTiles.map((tl) => [tl.gx, tl.gz] as const));
    for (let i = 0; i < activeCps.length; i++) {
      const ok = servedFlags[i];
      const pad = cpPadRefs.current[i];
      const arrow = cpArrowRefs.current[i];
      const col = ok ? '#4ade80' : highlightMissing ? '#ef4444' : '#fbbf24';
      if (pad) {
        const m = pad.material as THREE.MeshBasicMaterial;
        m.color.set(col);
        m.opacity = ok ? 0.78 : highlightMissing ? 0.55 + Math.sin(t * 12) * 0.35 : 0.68 + Math.sin(t * 4 + i) * 0.16;
      }
      if (arrow) {
        arrow.visible = !ok;
        if (!ok) {
          arrow.position.y = 3.65 + Math.sin(t * 3.8 + i) * 0.28;
          arrow.rotation.y = t * 1.9 + i;
          const m = arrow.material as THREE.MeshStandardMaterial;
          m.color.set(col);
          m.emissive.set(col);
          m.emissiveIntensity = highlightMissing ? 2.9 : 2.5;
        }
      }
    }

    // 5. Step Ground Construction Crew (Chiến Binh + Trưởng Toa + 3 Helper Pets hammering below!)
    let anyBuiltThisFrame = false;
    const claimedTargets = new Set<number>();
    for (const cs of crewStatesRef.current) {
      if (cs.targetIdx >= 0 && curTiles[cs.targetIdx] && !curTiles[cs.targetIdx].built) {
        claimedTargets.add(cs.targetIdx);
      }
    }

    crewStatesRef.current.forEach((cw, idx) => {
      crewRigs[idx].mixer.update(dt);
      const grp = crewGroupRefs.current[idx];
      if (!grp) return;

      // Keep Trưởng Toa standing right beside the sleigh during the flight-controls briefing
      // so he stays clearly in the two-shot and only jogs to South Station once the cutscene ends!
      if (cw.kind === 'ranger' && useGameStore.getState().activeCutscene === 'rail_takeoff_intro') {
        const fx = Math.sin(sleighRideAnchorRef.yaw);
        const fz = Math.cos(sleighRideAnchorRef.yaw);
        cw.x = sx + fx * 1.4 - fz * 2.3;
        cw.z = sz + fz * 1.4 + fx * 2.3;
        cw.yaw = Math.atan2(sx - cw.x, sz - cw.z);
        cw.path = [];
        cw.lastGoalKey = '';
        switchCrewClip(idx, storySpeakerRef.clips.ranger ?? 'Waving');
        return;
      }

      if (cw.targetIdx < 0 || !curTiles[cw.targetIdx] || curTiles[cw.targetIdx].built) {
        cw.targetIdx = -1;
        cw.hammerUntil = 0;
        let bestIdx = -1;
        let bestD = Infinity;
        // Prefer unclaimed tiles first so all 5 crew members spread out along the railway
        for (const allowShared of [false, true]) {
          for (let ti = 0; ti < curTiles.length; ti++) {
            if (curTiles[ti].built) continue;
            if (!allowShared && claimedTargets.has(ti)) continue;
            const tx = curTiles[ti].gx * RAIL_GRID_CELL;
            const tz = curTiles[ti].gz * RAIL_GRID_CELL;
            const d = Math.hypot(tx - cw.x, tz - cw.z);
            if (d < bestD) {
              bestD = d;
              bestIdx = ti;
            }
          }
          if (bestIdx >= 0) break;
        }
        if (bestIdx >= 0) {
          cw.targetIdx = bestIdx;
          claimedTargets.add(bestIdx);
        }
      }

      const slotAngle = (idx / crewStatesRef.current.length) * Math.PI * 2 + 0.35;

      // Helper: steer around buildings & props with obstacle-free Grid BFS & solid AABB push-out
      const moveTowards = (rawGx: number, rawGz: number, speed: number, arriveDist: number): boolean => {
        const [goalX, goalZ] = resolveActorObstacles(rawGx, rawGz, 0.45, activePropAABBsRef.current);
        const directDist = Math.hypot(goalX - cw.x, goalZ - cw.z);
        if (directDist <= arriveDist) {
          cw.path = [];
          return true;
        }
        let steerX = goalX;
        let steerZ = goalZ;
        if (
          directDist > 4.2 ||
          isSegmentBlocked(cw.x, cw.z, goalX, goalZ, activePropAABBsRef.current, 0.42, 0.6)
        ) {
          const gKey = `${Math.round(goalX)}_${Math.round(goalZ)}`;
          if (cw.lastGoalKey !== gKey || cw.path.length === 0 || now - cw.lastPathAt > 1100) {
            cw.lastGoalKey = gKey;
            cw.lastPathAt = now;
            cw.path = findGridPath(cw.x, cw.z, goalX, goalZ, activePropAABBsRef.current);
          }
          while (cw.path.length > 1 && Math.hypot(cw.path[0][0] - cw.x, cw.path[0][1] - cw.z) < 0.85) {
            cw.path.shift();
          }
          if (cw.path.length > 0) {
            [steerX, steerZ] = cw.path[0];
          }
        } else {
          cw.path = [];
        }
        const sdx = steerX - cw.x;
        const sdz = steerZ - cw.z;
        const sDist = Math.hypot(sdx, sdz) || 1;
        const step = Math.min(sDist, speed * dt);
        const [nx, nz] = resolveActorObstacles(
          cw.x + (sdx / sDist) * step,
          cw.z + (sdz / sDist) * step,
          cw.kind === 'pet' ? 0.36 : 0.45,
          activePropAABBsRef.current
        );
        if (Math.hypot(nx - cw.x, nz - cw.z) > 0.001) {
          cw.yaw = Math.atan2(nx - cw.x, nz - cw.z);
        }
        cw.x = nx;
        cw.z = nz;
        return false;
      };

      if (testRunRef.current.active || finishingBuildRef.current.doneAt > 0) {
        switchCrewClip(idx, cw.kind === 'pet' ? 'dance' : 'Cheering');
      } else if (cw.targetIdx >= 0 && curTiles[cw.targetIdx]) {
        const tile = curTiles[cw.targetIdx];
        const tileCx = tile.gx * RAIL_GRID_CELL;
        const tileCz = tile.gz * RAIL_GRID_CELL;
        const tx = tileCx + Math.cos(slotAngle) * 1.55;
        const tz = tileCz + Math.sin(slotAngle) * 1.55;
        const baseSpd = cw.kind === 'pet' ? 7.2 : 6.2;
        const spd = finishing ? baseSpd * 1.95 : baseSpd;

        if (!moveTowards(tx, tz, spd, 0.48)) {
          switchCrewClip(idx, cw.kind === 'pet' ? 'run' : 'Running_A');
        } else {
          cw.yaw = Math.atan2(tileCx - cw.x, tileCz - cw.z);
          if (cw.hammerUntil === 0) {
            const hammerMs = finishing
              ? cw.kind === 'barb'
                ? 300
                : 390
              : cw.kind === 'barb'
                ? 1250
                : 1650;
            cw.hammerUntil = now + hammerMs;
          }
          switchCrewClip(idx, cw.kind === 'pet' ? 'dance' : 'Hammering');
          if (now >= cw.hammerUntil && !tile.built) {
            tile.built = true;
            anyBuiltThisFrame = true;
            cw.hammerUntil = 0;
            cw.targetIdx = -1;
            playToyClackSfx();
            if (cw.kind === 'pet') playPetHappySfx();
            particleBurstQueueRef.current.push({
              x: tileCx,
              y: 0.45,
              z: tileCz,
              kind: 'sparkle',
              count: 16,
            });
          }
        }
      } else if (head) {
        const headX = head.gx * RAIL_GRID_CELL;
        const headZ = head.gz * RAIL_GRID_CELL;
        const tx = headX + Math.cos(slotAngle) * 3.1;
        const tz = headZ + Math.sin(slotAngle) * 3.1;
        const jogSpd = cw.kind === 'ranger' ? 7.6 : cw.kind === 'barb' ? 6.6 : 6.0;
        if (!moveTowards(tx, tz, jogSpd, 0.6)) {
          switchCrewClip(idx, cw.kind === 'pet' ? 'run' : 'Running_A');
        } else {
          // Once arrived at the start before drawing begins, Trưởng Toa waves up at your sleigh & reveals all 10 checkpoints!
          if (cw.kind === 'ranger' && curTiles.length <= 1) {
            if (!rangerArrivedRef.current) {
              rangerArrivedRef.current = true;
              setRangerArrived(true);
              playBellSfx();
              particleBurstQueueRef.current.push({ x: headX, y: 1.0, z: headZ, kind: 'sparkle', count: 28 });
              syncHud(
                curTiles,
                closedRef.current,
                'Trưởng Toa đã tới điểm xuất phát! Bay lại gần mũi tên xanh chỗ anh ấy để bắt đầu vẽ ray'
              );
            }
            cw.yaw = Math.atan2(sx - cw.x, sz - cw.z);
            switchCrewClip(idx, 'Waving');
          } else {
            cw.yaw = Math.atan2(headX - cw.x, headZ - cw.z);
            switchCrewClip(idx, cw.kind === 'pet' ? 'idle' : 'Idle_A');
          }
        }
      }
    });

    // Once Trưởng Toa has reached the start AND the player's sleigh arrives nearby, trigger the guided briefing!
    if (
      rangerArrivedRef.current &&
      curTiles.length <= 1 &&
      !testRunRef.current.active
    ) {
      const gsBrief = useGameStore.getState();
      if (
        !gsBrief.seenCutscenes['rail_start_brief'] &&
        gsBrief.activeCutscene === null &&
        gsBrief.missionGuide === null
      ) {
        const startWorldX = RAIL_START_CELL[0] * RAIL_GRID_CELL;
        const startWorldZ = RAIL_START_CELL[1] * RAIL_GRID_CELL;
        if (Math.hypot(sx - startWorldX, sz - startWorldZ) < 11.5) {
          syncHud(
            curTiles,
            closedRef.current,
            'Giữ chuột trái hoặc F từ mũi tên xanh, bay nối qua đủ các vòng vàng rồi về mũi tên vàng bên kia ga'
          );
          triggerCutscene('rail_start_brief', true);
        }
      }
    }

    // Keep conductorPosRef continuously synced so Trưởng Toa never teleports if player lands early!
    const rangerNow = crewStatesRef.current[1];
    if (rangerNow) {
      conductorPosRef.x = rangerNow.x;
      conductorPosRef.z = rangerNow.z;
      conductorPosRef.yaw = rangerNow.yaw;
      conductorPosRef.initialized = true;
    }
    if (rangerGuideArrowRef.current) {
      rangerGuideArrowRef.current.visible =
        !testRunRef.current.active &&
        curTiles.length <= 1 &&
        useGameStore.getState().activeCutscene === null;
      rangerGuideArrowRef.current.position.y = 3.45 + Math.sin(t * 4.5) * 0.2;
      rangerGuideArrowRef.current.rotation.y = t * 2.4;
    }

    // Keep personal space between all 5 crew members so everyone stays clearly visible
    const crewArr = crewStatesRef.current;
    const minSep = 1.65;
    for (let i = 0; i < crewArr.length; i++) {
      for (let j = i + 1; j < crewArr.length; j++) {
        const dx = crewArr[j].x - crewArr[i].x;
        const dz = crewArr[j].z - crewArr[i].z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < minSep) {
          const push = (minSep - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          crewArr[i].x -= nx * push;
          crewArr[i].z -= nz * push;
          crewArr[j].x += nx * push;
          crewArr[j].z += nz * push;
        }
      }
    }
    for (let i = 0; i < crewArr.length; i++) {
      const grp = crewGroupRefs.current[i];
      if (grp) {
        grp.position.set(crewArr[i].x, 0, crewArr[i].z);
        grp.rotation.y = crewArr[i].yaw;
      }
    }

    if (anyBuiltThisFrame) {
      setTiles([...curTiles]);
    }

    // Wait for ground crew to finish hammering every remaining tile, pause calmly 1.25s, then glide into done_railPond
    if (finishingBuildRef.current.active) {
      const unbuilt = curTiles.filter((tl) => !tl.built).length;
      if (unbuilt > 0) {
        if (anyBuiltThisFrame) {
          syncHud(
            curTiles,
            true,
            `Đã nối đủ tuyến ray! Đội thi công đang đóng nốt ${unbuilt} đoạn cuối...`
          );
        }
      } else if (finishingBuildRef.current.doneAt === 0) {
        finishingBuildRef.current.doneAt = now + 1250;
        const committedCells = curTiles.map((tl): [number, number] => [tl.gx, tl.gz]);
        setCustomRailGridPath(committedCells);
        bumpRailVersion();
        markRailTracksBuilt();
        playClimaxFanfareSfx();
        playTrainWhistleSfx();
        syncHud(curTiles, true, 'Đội thi công đã lắp xong toàn bộ đường ray!');
      } else if (now >= finishingBuildRef.current.doneAt) {
        finishingBuildRef.current = { active: false, doneAt: 0 };
        setFinishingBuild(false);
        setRailBuilderOpen(false);
        if (!useGameStore.getState().zonesDone.railPond) {
          markZoneDone('railPond');
          triggerCutscene('done_railPond', true);
        }
        return;
      }
    }

    // 6. Step Live 3D Test Run Locomotive beneath your hovering sleigh!
    if (testRunRef.current.active && testLocoRef.current) {
      const tr = testRunRef.current;
      tr.s += 28.0 * dt;
      const sample = sampleSegments(tr.segments, tr.totalLen, Math.min(tr.s, tr.totalLen));
      testLocoRef.current.visible = true;
      testLocoRef.current.position.set(sample.x, 0.1, sample.z);
      testLocoRef.current.rotation.set(0, sample.rotY, 0);

      const testCps = getActiveRailCheckpoints();
      for (let i = 0; i < testCps.length; i++) {
        if (tr.passedCheckpoints[i]) continue;
        const cp = testCps[i];
        if (Math.hypot(sample.x - cp.x, sample.z - cp.z) < 2.8) {
          tr.passedCheckpoints[i] = true;
          playGiftOpenSfx();
          particleBurstQueueRef.current.push({ x: cp.x, y: 1.8, z: cp.z, kind: 'sparkle', count: 26 });
        }
      }

      if (tr.s >= tr.totalLen) {
        tr.active = false;
        testLocoRef.current.visible = false;
        const committedCells = curTiles.map((tl): [number, number] => [tl.gx, tl.gz]);
        setCustomRailGridPath(committedCells);
        bumpRailVersion();
        markRailTracksBuilt();
        playClimaxFanfareSfx();
        playTrainWhistleSfx();
        setRailBuilderOpen(false);
        if (!useGameStore.getState().zonesDone.railPond) {
          markZoneDone('railPond');
          triggerCutscene('done_railPond', true);
        }
      }
    } else if (testLocoRef.current) {
      testLocoRef.current.visible = false;
    }

    // Periodic altitude & paint beam sync to slim HUD
    if (now - lastHudSyncAtRef.current > 140) {
      lastHudSyncAtRef.current = now;
      syncHud(curTiles, closedRef.current);
    }
  });

  const showCustomTracks = gameMode === 'play' && (railBuilderOpen || railTracksBuilt || tiles.length > 1);

  return (
    <group name="rail-builder-game">
      {/* Player's Custom 3D Railway (stays permanently on the snow once built!) */}
      {showCustomTracks &&
        tiles.map((tile, idx) => {
          const prev: readonly [number, number] =
            idx === 0 ? RAIL_STATION_CELL : [tiles[idx - 1].gx, tiles[idx - 1].gz];
          const next: readonly [number, number] | null =
            idx < tiles.length - 1
              ? [tiles[idx + 1].gx, tiles[idx + 1].gz]
              : closedLoop
                ? RAIL_STATION_CELL
                : null;
          return (
            <RailCellPiece
              key={`${tile.gx}_${tile.gz}`}
              gx={tile.gx}
              gz={tile.gz}
              prev={prev}
              next={next}
              built={tile.built || railTracksBuilt}
            />
          );
        })}

      {/* 3D Sky-Painting World Overlay + 10 Mandatory Front-Door Checkpoints + Ground Crew */}
      {railBuilderOpen && (
        <group name="rail-builder-3d-sky-mode">
          {/* Translucent Ghost Preview of the planned railway from track head to sleigh cursor */}
          {!closedLoop &&
            previewCells.length > 0 &&
            tiles.length > 0 &&
            previewCells.map(([px, pz], idx) => {
              const headTile = tiles[tiles.length - 1];
              const prev: readonly [number, number] =
                idx === 0 ? [headTile.gx, headTile.gz] : previewCells[idx - 1];
              const next: readonly [number, number] | null =
                idx < previewCells.length - 1
                  ? previewCells[idx + 1]
                  : px === RAIL_END_CELL[0] && pz === RAIL_END_CELL[1]
                    ? RAIL_STATION_CELL
                    : null;
              const ghostKind =
                tiles.length + previewCells.length > getRailBudget() ? 'overbudget' : 'valid';
              return (
                <RailCellPiece
                  key={`ghost_${px}_${pz}_${idx}`}
                  gx={px}
                  gz={pz}
                  prev={prev}
                  next={next}
                  built={false}
                  ghost={ghostKind}
                />
              );
            })}

          {/* Decorative 4m x 4m Ground Cell Imprint directly beneath the flying sleigh (no vertical beam) */}
          <group ref={cursorGroupRef}>
            <mesh ref={cursorPadRef} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[RAIL_GRID_CELL - 0.24, RAIL_GRID_CELL - 0.24]} />
              <meshBasicMaterial color="#38bdf8" transparent opacity={0.28} depthWrite={false} />
            </mesh>
            {/* 4 crisp glowing corner brackets */}
            {[
              [-1.55, -1.8, 0.72, 0.12],
              [-1.8, -1.55, 0.12, 0.72],
              [1.55, -1.8, 0.72, 0.12],
              [1.8, -1.55, 0.12, 0.72],
              [-1.55, 1.8, 0.72, 0.12],
              [-1.8, 1.55, 0.12, 0.72],
              [1.55, 1.8, 0.72, 0.12],
              [1.8, 1.55, 0.12, 0.72],
            ].map(([bx, bz, bw, bh], idx) => (
              <mesh key={idx} rotation={[-Math.PI / 2, 0, 0]} position={[bx, 0.02, bz]}>
                <planeGeometry args={[bw, bh]} />
                <meshBasicMaterial color="#ffffff" transparent opacity={0.9} depthWrite={false} />
              </mesh>
            ))}
            <mesh ref={cursorDiamondRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
              <ringGeometry args={[0.72, 0.96, 4]} />
              <meshBasicMaterial color="#38bdf8" transparent opacity={0.85} depthWrite={false} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
              <circleGeometry args={[0.2, 16]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.92} depthWrite={false} />
            </mesh>
          </group>

          {/* Active Rail Head Inverted Triangle Arrow (Green) & West Station Return Arrow (Gold) */}
          <group ref={headBeaconRef}>
            <mesh rotation={[Math.PI, 0, 0]}>
              <coneGeometry args={[0.76, 1.5, 3]} />
              <meshStandardMaterial color="#86efac" emissive="#22c55e" emissiveIntensity={2.6} />
            </mesh>
          </group>

          <group ref={endBeaconRef}>
            <mesh rotation={[Math.PI, 0, 0]}>
              <coneGeometry args={[0.8, 1.6, 3]} />
              <meshStandardMaterial color="#fef08a" emissive="#f59e0b" emissiveIntensity={2.6} />
            </mesh>
          </group>

          {/* Optional Verified Solution Guide Dots (toggled with H or Lightbulb icon) */}
          {rangerArrived &&
            hintActive &&
            !closedLoop &&
            getGuaranteedRailSolution().map(([hx, hz], idx) => (
              <mesh
                key={`hint_${hx}_${hz}_${idx}`}
                rotation={[-Math.PI / 2, 0, 0]}
                position={[hx * RAIL_GRID_CELL, 0.08, hz * RAIL_GRID_CELL]}
              >
                <circleGeometry args={[0.48, 16]} />
                <meshBasicMaterial color="#fde047" transparent opacity={0.52} depthWrite={false} />
              </mesh>
            ))}

          {/* 10 Randomized Near-House Checkpoints (fresh random front/side/back spot per house each playthrough!) */}
          {rangerArrived &&
            getActiveRailCheckpoints().map((cp, i) => (
              <group key={`cp_${cp.cabinIdx}_${cp.gx}_${cp.gz}`} position={[cp.x, 0, cp.z]}>
                <mesh
                  ref={(el) => {
                    cpPadRefs.current[i] = el;
                  }}
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, 0.11, 0]}
                >
                  <ringGeometry args={[1.15, 1.62, 32]} />
                  <meshBasicMaterial color="#fbbf24" transparent opacity={0.75} depthWrite={false} />
                </mesh>
                <mesh
                  ref={(el) => {
                    cpArrowRefs.current[i] = el;
                  }}
                  position={[0, 3.65, 0]}
                  rotation={[Math.PI, 0, 0]}
                >
                  <coneGeometry args={[0.72, 1.45, 3]} />
                  <meshStandardMaterial color="#fbbf24" emissive="#fbbf24" emissiveIntensity={2.5} />
                </mesh>
              </group>
            ))}

          {/* Live 3D Test Run Locomotive */}
          <group ref={testLocoRef} scale={2.18} visible={false}>
            <mesh geometry={locoAssets.body} material={locoAssets.bodyMat} />
            {locoAssets.glow && locoAssets.glowMat && (
              <mesh geometry={locoAssets.glow} material={locoAssets.glowMat} />
            )}
          </group>
        </group>
      )}

      {/* Live Construction Crew down on the snow (stays visible finishing final tiles even if player dismounts!) */}
      {(railBuilderOpen || finishingBuild) &&
        crewRigs.map((rig, idx) => (
          <group
            key={`crew_${idx}`}
            ref={(el) => {
              crewGroupRefs.current[idx] = el;
            }}
            position={[crewStatesRef.current[idx].x, 0, crewStatesRef.current[idx].z]}
          >
            <primitive object={rig.model} scale={rig.scale} />
            {/* Floating green guide arrow above Trưởng Toa while running from Sleigh Park to South Station */}
            {idx === 1 && railBuilderOpen && (
              <mesh ref={rangerGuideArrowRef} position={[0, 3.45, 0]} rotation={[Math.PI, 0, 0]}>
                <coneGeometry args={[0.54, 1.1, 3]} />
                <meshStandardMaterial
                  color="#86efac"
                  emissive="#22c55e"
                  emissiveIntensity={2.5}
                  roughness={0.25}
                />
              </mesh>
            )}
          </group>
        ))}
    </group>
  );
}
