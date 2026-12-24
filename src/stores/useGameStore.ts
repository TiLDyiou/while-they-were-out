import { randomizeRailPuzzle, setCustomRailGridPath } from '../utils/railNetwork';
import { create } from 'zustand';
import {
  detectIsMobile,
  getRealtimeLightingMode,
  LIGHTING_ORDER,
  type LightingMode,
  type QualityMode,
} from '../config/graphics';
import {
  parseShareParams,
  type FinaleMethod,
  type MageBranch,
  type RailBranch,
  type SnowfieldBranch,
} from '../config/storyNight24';
import { PLAYER_SPAWN, type NpcVariant, type PetSpecies } from '../config/world';

export interface PerfStats {
  fps: number;
}

export type GameMode = 'title' | 'play';
export type TreeStage = 'bare' | 'decorated' | 'lit';
export type ZoneId = 'snowfield' | 'mageCorner' | 'railPond';
export type CutsceneId =
  | 'intro'
  | 'zone_snowfield'
  | 'done_snowfield'
  | 'zone_mageCorner'
  | 'done_mageCorner'
  | 'zone_railPond'
  | 'rail_takeoff_intro'
  | 'rail_start_brief'
  | 'done_railPond'
  | 'tree_missing_gifts'
  | 'finale_sleigh_ambush'
  | 'finale_sleigh_fail_land'
  | 'finale_gift_cutscene';

export type MissionGuideId = 'rail' | 'boss' | 'sleigh';

export type FairyLightTheme =
  | 'warm'
  | 'aurora'
  | 'violet'
  | 'rose'
  | 'festive'
  | 'multicolor';

export const FAIRY_LIGHT_THEME_ORDER: readonly FairyLightTheme[] = [
  'warm',
  'aurora',
  'violet',
  'rose',
  'festive',
  'multicolor',
];

export const FAIRY_LIGHT_THEME_LABELS: Record<FairyLightTheme, string> = {
  warm: 'Vàng ấm cổ điển',
  aurora: 'Xanh băng cực quang',
  violet: 'Tím phép thuật',
  rose: 'Hồng đào ấm áp',
  festive: 'Đỏ xanh Giáng Sinh',
  multicolor: 'Đa sắc cầu vồng',
};

export interface StoryStats {
  snowmenKnocked: number;
  crabsCaught: number;
  freezeCloseCalls: number;
  playfulChoiceCount: number;
  cozyChoiceCount: number;
  finaleMethod: FinaleMethod;
}

export interface ZoneBranches {
  snowfield: SnowfieldBranch;
  mageCorner: MageBranch;
  railPond: RailBranch;
}

export type StoryPoseMode = 'normal' | 'freeze_ok' | 'freeze_dead' | 'celebrate' | 'cozy';

export interface SeatTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface ZoneBannerState {
  zone: ZoneId;
  text: string;
  hint?: string;
}

export interface RailBuilderHudState {
  count: number;
  budget: number;
  served: number;
  totalCabins: number;
  closed: boolean;
  testing: boolean;
  altitude: number;
  painting: boolean;
  landed: boolean;
  hoverTrimCount: number;
  deadEnd: boolean;
  hintActive: boolean;
  hintsLeft: number;
  message: string;
}

export const railBuilderActionsRef = {
  undo: () => {},
  clear: () => {},
  testRun: () => {},
  toggleHint: () => {},
  exit: () => {},
};

export interface BossHudState {
  active: boolean;
  giftsDelivered: number;
  giftsTotal: number;
  carryingGift: boolean;
  chargePower: number;
  playerHp: number;
  playerMaxHp: number;
  snowballAmmo: number;
  snowballMaxAmmo: number;
  hitFlashAt: number;
  statusText: string;
}

export interface SleighHudState {
  active: boolean;
  canDropGifts: boolean;
  delivered: number;
  total: number;
  altitude: number;
  overTarget: boolean;
  landed: boolean;
  canLandHere: boolean;
  timeLeftSec: number | null;
  hp: number | null;
  maxHp: number;
  stunned: boolean;
}

export type PromptKind =
  | 'gift'
  | 'tree'
  | 'bell'
  | 'cannon'
  | 'pet'
  | 'companion'
  | 'npc'
  | 'author'
  | 'storyNpc'
  | 'seat'
  | 'trainRide'
  | 'railSwitch'
  | 'physical';

export interface NearbyPrompt {
  id: string;
  kind: PromptKind;
  label: string;
  secondaryLabel?: string;
  x: number;
  y: number;
  z: number;
  petSpecies?: PetSpecies;
  zoneId?: ZoneId;
}

export type ToastKind =
  | 'gift'
  | 'tree'
  | 'npc'
  | 'pet'
  | 'snowball'
  | 'train'
  | 'challenge'
  | 'milestone'
  | 'story';

export interface ToastMessage {
  id: number;
  kind: ToastKind;
  icon: string;
  title: string;
  message: string;
  actionLabel?: string;
}

export interface CollectedWish {
  id: string;
  kind: 'gift' | 'tree';
  icon: string;
  title: string;
  message: string;
}

export interface ChallengeState {
  active: boolean;
  endsAt: number;
  score: number;
  bestScore: number;
}

const initialShared =
  typeof window !== 'undefined' ? parseShareParams(window.location.search) : null;

function getInitialSeed(): number {
  if (initialShared) return initialShared.seed;
  if (typeof window !== 'undefined') {
    const raw = new URLSearchParams(window.location.search).get('seed');
    if (raw) {
      const parsed = parseInt(raw, 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed % 999999;
    }
  }
  return Math.floor(1000 + Math.random() * 8999);
}

const initialIsMobile = detectIsMobile();
const initialLighting: LightingMode = 'evening';
let nextToastId = 1;

interface GameState {
  seed: number;
  gameMode: GameMode;
  treeStage: TreeStage;
  townPowerOn: boolean;
  zonesDone: Record<ZoneId, boolean>;
  zoneBranches: ZoneBranches;
  railTracksBuilt: boolean;
  railBuilderOpen: boolean;
  railBuilderHud: RailBuilderHudState | null;
  railVersion: number;
  seenCutscenes: Record<string, true>;
  activeCutscene: CutsceneId | null;
  giftsMissingDiscovered: boolean;
  finaleDeliveryActive: boolean;
  finaleAmbushSeen: boolean;
  missionGuide: MissionGuideId | null;
  freezeActive: boolean;
  sandboxFreezeActive: boolean;
  cardOpen: boolean;
  cardSnapshotDataUrl: string | null;
  recipientName: string;
  senderPs: string;
  isSharedView: boolean;
  storyStats: StoryStats;
  zoneBanner: ZoneBannerState | null;
  bossHud: BossHudState | null;
  sleighHud: SleighHudState | null;

  storyPoseMode: StoryPoseMode;
  fairyLightTheme: FairyLightTheme;
  magicTilesOpen: boolean;
  ridingTrain: boolean;
  ridingSleigh: boolean;
  sittingSeat: SeatTransform | null;
  trainOuterLoop: boolean;
  petDancePartyUntil: number;

  hasEntered: boolean;
  mainCardOpen: boolean;
  authorChatOpen: boolean;
  finaleUnlocked: boolean;
  isMobile: boolean;
  quality: QualityMode;
  lighting: LightingMode;
  lightingAuto: boolean;
  showStats: boolean;
  sfxEnabled: boolean;
  pointerLocked: boolean;
  companionSpecies: PetSpecies;
  recruitedPetIds: string[];

  openedGifts: Record<string, true>;
  giftsCount: number;
  litTrees: Record<string, true>;
  litTreesCount: number;
  snowballHits: number;
  trainHits: number;
  activeToast: ToastMessage | null;
  collectedWishes: CollectedWish[];
  trainBoostUntil: number;
  nearbyPrompt: NearbyPrompt | null;
  stats: PerfStats;

  startGame: () => void;
  openSharedScene: () => void;
  enterSandboxMode: () => void;
  returnToTitle: () => void;
  setTreeStage: (stage: TreeStage) => void;
  setTownPowerOn: (on: boolean) => void;
  markZoneDone: (zone: ZoneId) => void;
  setZoneBranch: <K extends keyof ZoneBranches>(zone: K, branch: ZoneBranches[K]) => void;
  markRailTracksBuilt: () => void;
  setRailBuilderOpen: (open: boolean) => void;
  setRailBuilderHud: (hud: RailBuilderHudState | null) => void;
  bumpRailVersion: () => void;
  triggerCutscene: (id: CutsceneId, once?: boolean) => void;
  clearCutscene: () => void;
  setGiftsMissingDiscovered: (discovered: boolean) => void;
  setFinaleDeliveryActive: (active: boolean) => void;
  setFinaleAmbushSeen: (seen: boolean) => void;
  setMissionGuide: (guide: MissionGuideId | null) => void;
  setFreezeActive: (v: boolean) => void;
  setSandboxFreezeActive: (v: boolean) => void;
  setCardOpen: (v: boolean) => void;
  setCardSnapshotDataUrl: (url: string | null) => void;
  setRecipientName: (name: string) => void;
  setSenderPs: (ps: string) => void;
  updateStoryStats: (patch: Partial<StoryStats>) => void;
  setZoneBanner: (banner: ZoneBannerState | null) => void;
  setBossHud: (hud: BossHudState | null) => void;
  setSleighHud: (hud: SleighHudState | null) => void;

  setStoryPoseMode: (mode: StoryPoseMode) => void;
  cycleFairyLightTheme: () => void;
  setMagicTilesOpen: (v: boolean) => void;
  setRidingTrain: (v: boolean) => void;
  setRidingSleigh: (v: boolean) => void;
  setSittingSeat: (seat: SeatTransform | null) => void;
  toggleTrainOuterLoop: () => void;
  triggerPetDanceParty: () => void;

  setMainCardOpen: (open: boolean) => void;
  setAuthorChatOpen: (open: boolean) => void;
  unlockFinale: () => void;
  toggleQuality: () => void;
  toggleLighting: () => void;
  syncRealtimeLighting: () => void;
  toggleStats: () => void;
  toggleSfx: () => void;
  setPointerLocked: (locked: boolean) => void;
  setCompanionSpecies: (species: PetSpecies) => void;
  toggleRecruitPet: (beingId: string) => boolean;
  markGiftOpened: (id: string) => void;
  markTreeLit: (id: string) => void;
  recordSnowballHit: (isTrain?: boolean) => void;
  showToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id?: number) => void;
  addCollectedWish: (wish: CollectedWish) => void;
  boostTrain: (untilMs: number) => void;
  setNearbyPrompt: (prompt: NearbyPrompt | null) => void;
  setPerfStats: (fps: number) => void;
}

export const useGameStore = create<GameState>((set, get) => ({
  seed: getInitialSeed(),
  gameMode: 'title',
  treeStage: 'lit',
  townPowerOn: Boolean(initialShared) || true,
  zonesDone: initialShared
    ? { snowfield: true, mageCorner: true, railPond: true }
    : { snowfield: false, mageCorner: false, railPond: false },
  zoneBranches: initialShared
    ? { snowfield: initialShared.snowfield, mageCorner: initialShared.mageCorner, railPond: 'tracks' }
    : { snowfield: null, mageCorner: null, railPond: null },
  railTracksBuilt: Boolean(initialShared),
  railBuilderOpen: false,
  railBuilderHud: null,
  railVersion: 0,
  seenCutscenes: {},
  activeCutscene: null,
  giftsMissingDiscovered: Boolean(initialShared),
  finaleDeliveryActive: false,
  finaleAmbushSeen: Boolean(initialShared),
  missionGuide: null,
  freezeActive: false,
  sandboxFreezeActive: false,
  cardOpen: false,
  cardSnapshotDataUrl: null,
  recipientName: initialShared?.recipientName ?? '',
  senderPs: initialShared?.senderPs ?? '',
  isSharedView: Boolean(initialShared),
  storyStats: {
    snowmenKnocked: 0,
    crabsCaught: 0,
    freezeCloseCalls: 0,
    playfulChoiceCount: 0,
    cozyChoiceCount: 0,
    finaleMethod: initialShared?.finale ?? null,
  },
  zoneBanner: null,
  bossHud: null,
  sleighHud: null,

  storyPoseMode: 'normal',
  fairyLightTheme: 'warm',
  magicTilesOpen: false,
  ridingTrain: false,
  ridingSleigh: false,
  sittingSeat: null,
  trainOuterLoop: false,
  petDancePartyUntil: 0,

  hasEntered: false,
  mainCardOpen: false,
  authorChatOpen: false,
  finaleUnlocked: Boolean(initialShared),
  isMobile: initialIsMobile,
  quality: initialIsMobile ? 'low' : 'high',
  lighting: initialLighting,
  lightingAuto: false,
  showStats: false,
  sfxEnabled: true,
  pointerLocked: false,
  companionSpecies: initialShared?.pet ?? 'fox',
  recruitedPetIds: [],
  openedGifts: {},
  giftsCount: 0,
  litTrees: {},
  litTreesCount: 0,
  snowballHits: 0,
  trainHits: 0,
  activeToast: null,
  collectedWishes: [],
  trainBoostUntil: 0,
  nearbyPrompt: null,
  stats: {
    fps: 60,
  },

  startGame: () => {
    playerTeleportRef.pending = true;
    playerTeleportRef.x = PLAYER_SPAWN[0];
    playerTeleportRef.y = PLAYER_SPAWN[1];
    playerTeleportRef.z = PLAYER_SPAWN[2];
    playerTeleportRef.yaw = Math.PI;
    climaxAnimRef.active = false;
    climaxAnimRef.method = null;
    climaxAnimRef.t = 0;
    climaxAnimRef.litTriggered = false;
    freezeStateRef.active = false;
    storySpeakerRef.speaker = '';
    storySpeakerRef.clips = {};
    actorMoodsRef.current = {};
    conductorPosRef.initialized = false;
    setCustomRailGridPath(null);
    randomizeRailPuzzle();
    set({
      gameMode: 'play',
      hasEntered: true,
      treeStage: 'bare',
      townPowerOn: false,
      zonesDone: { snowfield: false, mageCorner: false, railPond: false },
      zoneBranches: { snowfield: null, mageCorner: null, railPond: null },
      railTracksBuilt: false,
      railBuilderOpen: false,
      railBuilderHud: null,
      seenCutscenes: { intro: true },
      activeCutscene: 'intro',
      giftsMissingDiscovered: false,
      finaleDeliveryActive: false,
      finaleAmbushSeen: false,
      missionGuide: null,
      freezeActive: false,
      sandboxFreezeActive: false,
      cardOpen: false,
      cardSnapshotDataUrl: null,
      isSharedView: false,
      finaleUnlocked: false,
      storyStats: {
        snowmenKnocked: 0,
        crabsCaught: 0,
        freezeCloseCalls: 0,
        playfulChoiceCount: 0,
        cozyChoiceCount: 0,
        finaleMethod: null,
      },
      zoneBanner: null,
      bossHud: null,
      lighting: 'lateNight',
      lightingAuto: false,
      storyPoseMode: 'normal',
      mainCardOpen: false,
      authorChatOpen: false,
      magicTilesOpen: false,
      ridingTrain: false,
      sittingSeat: null,
      trainOuterLoop: false,
      petDancePartyUntil: 0,
      litTrees: {},
      litTreesCount: 0,
      recruitedPetIds: [],
      openedGifts: {},
      giftsCount: 0,
      snowballHits: 0,
      trainHits: 0,
    });
  },

  openSharedScene: () => {
    playerTeleportRef.pending = true;
    playerTeleportRef.x = -2.2;
    playerTeleportRef.y = 0.9;
    playerTeleportRef.z = 7.8;
    playerTeleportRef.yaw = Math.PI;
    climaxAnimRef.litTriggered = true;
    set({
      gameMode: 'play',
      hasEntered: true,
      treeStage: 'lit',
      townPowerOn: true,
      zonesDone: { snowfield: true, mageCorner: true, railPond: true },
      giftsMissingDiscovered: true,
      activeCutscene: 'finale_gift_cutscene',
      finaleDeliveryActive: false,
      finaleAmbushSeen: true,
      missionGuide: null,
      storyPoseMode: 'celebrate',
      cardOpen: false,
      cardSnapshotDataUrl: null,
      finaleUnlocked: true,
    });
  },

  enterSandboxMode: () => {
    cameraOverrideRef.active = false;
    cameraOverrideRef.driftPos = null;
    cameraOverrideRef.driftTarget = null;
    storySpeakerRef.speaker = '';
    storySpeakerRef.clips = {};
    actorMoodsRef.current = {};
    set({
      activeCutscene: null,
      finaleDeliveryActive: false,
      missionGuide: null,
      cardOpen: false,
      magicTilesOpen: false,
      freezeActive: false,
      sandboxFreezeActive: false,
      storyPoseMode: 'normal',
      finaleUnlocked: true,
    });
  },

  returnToTitle: () => {
    cameraOverrideRef.active = false;
    cameraOverrideRef.driftPos = null;
    cameraOverrideRef.driftTarget = null;
    climaxAnimRef.active = false;
    climaxAnimRef.method = null;
    climaxAnimRef.litTriggered = false;
    freezeStateRef.active = false;
    storySpeakerRef.speaker = '';
    storySpeakerRef.clips = {};
    actorMoodsRef.current = {};
    conductorPosRef.initialized = false;
    setCustomRailGridPath(null);
    randomizeRailPuzzle();
    set({
      gameMode: 'title',
      hasEntered: false,
      activeCutscene: null,
      giftsMissingDiscovered: false,
      finaleDeliveryActive: false,
      finaleAmbushSeen: false,
      missionGuide: null,
      freezeActive: false,
      sandboxFreezeActive: false,
      cardOpen: false,
      zoneBanner: null,
      bossHud: null,
      sleighHud: null,
      storyPoseMode: 'normal',
      mainCardOpen: false,
      authorChatOpen: false,
      magicTilesOpen: false,
      ridingTrain: false,
      ridingSleigh: false,
      sittingSeat: null,
      treeStage: 'lit',
      townPowerOn: true,
      lighting: 'evening',
      lightingAuto: false,
      recruitedPetIds: [],
    });
  },

  setTreeStage: (treeStage) =>
    set((s) => ({
      treeStage,
      litTrees: treeStage === 'lit' ? { ...s.litTrees, tree_0_0_grand: true } : s.litTrees,
      litTreesCount: treeStage === 'lit' ? Math.max(1, s.litTreesCount) : s.litTreesCount,
    })),
  setTownPowerOn: (townPowerOn) =>
    set((s) => ({
      townPowerOn,
      lighting: townPowerOn && s.lighting === 'lateNight' ? 'evening' : s.lighting,
    })),
  markZoneDone: (zone) =>
    set((s) => ({
      zonesDone: { ...s.zonesDone, [zone]: true },
    })),
  setZoneBranch: (zone, branch) =>
    set((s) => ({
      zoneBranches: { ...s.zoneBranches, [zone]: branch },
    })),
  markRailTracksBuilt: () => set({ railTracksBuilt: true }),
  setRailBuilderOpen: (railBuilderOpen) =>
    set((s) => ({
      railBuilderOpen,
      railBuilderHud: railBuilderOpen ? s.railBuilderHud : null,
      sleighHud: railBuilderOpen ? null : s.sleighHud,
    })),
  setRailBuilderHud: (railBuilderHud) => set({ railBuilderHud }),
  bumpRailVersion: () => set((s) => ({ railVersion: s.railVersion + 1 })),

  triggerCutscene: (id, once = false) => {
    const s = get();
    if (s.activeCutscene) return;
    if (once && s.seenCutscenes[id]) return;
    const keepSleigh =
      id === 'finale_sleigh_ambush' ||
      id === 'finale_sleigh_fail_land' ||
      id === 'rail_takeoff_intro' ||
      id === 'rail_start_brief';
    set({
      activeCutscene: id,
      seenCutscenes: { ...s.seenCutscenes, [id]: true },
      missionGuide: null,
      ridingTrain: false,
      ridingSleigh: keepSleigh ? s.ridingSleigh : false,
      sleighHud: keepSleigh ? s.sleighHud : null,
      sittingSeat: null,
    });
  },
  clearCutscene: () => {
    const dismountAfterLanding = get().activeCutscene === 'finale_sleigh_fail_land';
    cameraOverrideRef.active = false;
    cameraOverrideRef.driftPos = null;
    cameraOverrideRef.driftTarget = null;
    storySpeakerRef.speaker = '';
    storySpeakerRef.clips = {};
    actorMoodsRef.current = {};
    set({
      activeCutscene: null,
      ...(dismountAfterLanding ? { ridingSleigh: false, sleighHud: null } : {}),
    });
  },
  setGiftsMissingDiscovered: (giftsMissingDiscovered) => set({ giftsMissingDiscovered }),
  setFinaleDeliveryActive: (finaleDeliveryActive) => set({ finaleDeliveryActive }),
  setFinaleAmbushSeen: (finaleAmbushSeen) => set({ finaleAmbushSeen }),
  setMissionGuide: (missionGuide) => set({ missionGuide }),
  setFreezeActive: (freezeActive) => set({ freezeActive }),
  setSandboxFreezeActive: (sandboxFreezeActive) =>
    set({
      sandboxFreezeActive,
      storyPoseMode: sandboxFreezeActive ? 'freeze_ok' : 'normal',
    }),
  setCardOpen: (cardOpen) => {
    if (cardOpen) {
      playerTeleportRef.x = 0;
      playerTeleportRef.y = 0.45;
      playerTeleportRef.z = 4.6;
      playerTeleportRef.yaw = Math.PI;
      playerTeleportRef.pending = true;
      set({
        cardOpen: true,
        ridingSleigh: false,
        ridingTrain: false,
        sittingSeat: null,
        sleighHud: null,
        storyPoseMode: 'celebrate',
      });
    } else {
      set({ cardOpen: false, storyPoseMode: 'normal' });
    }
  },
  setCardSnapshotDataUrl: (cardSnapshotDataUrl) => set({ cardSnapshotDataUrl }),
  setRecipientName: (recipientName) => set({ recipientName }),
  setSenderPs: (senderPs) => set({ senderPs }),
  updateStoryStats: (patch) =>
    set((s) => ({ storyStats: { ...s.storyStats, ...patch } })),
  setZoneBanner: (zoneBanner) =>
    set((s) => {
      const cur = s.zoneBanner;
      if (cur === null && zoneBanner === null) return s;
      if (
        cur &&
        zoneBanner &&
        cur.zone === zoneBanner.zone &&
        cur.text === zoneBanner.text &&
        cur.hint === zoneBanner.hint
      ) {
        return s;
      }
      return { zoneBanner };
    }),
  setBossHud: (bossHud) =>
    set((s) => {
      const cur = s.bossHud;
      if (cur === null && bossHud === null) return s;
      if (
        cur &&
        bossHud &&
        cur.active === bossHud.active &&
        cur.giftsDelivered === bossHud.giftsDelivered &&
        cur.giftsTotal === bossHud.giftsTotal &&
        cur.carryingGift === bossHud.carryingGift &&
        cur.playerHp === bossHud.playerHp &&
        cur.playerMaxHp === bossHud.playerMaxHp &&
        cur.snowballAmmo === bossHud.snowballAmmo &&
        cur.snowballMaxAmmo === bossHud.snowballMaxAmmo &&
        cur.hitFlashAt === bossHud.hitFlashAt &&
        cur.statusText === bossHud.statusText
      ) {
        return s;
      }
      return { bossHud };
    }),
  setSleighHud: (sleighHud) => set({ sleighHud }),

  setStoryPoseMode: (storyPoseMode) => set({ storyPoseMode }),
  cycleFairyLightTheme: () =>
    set((s) => {
      const idx = FAIRY_LIGHT_THEME_ORDER.indexOf(s.fairyLightTheme);
      return {
        fairyLightTheme:
          FAIRY_LIGHT_THEME_ORDER[(idx + 1) % FAIRY_LIGHT_THEME_ORDER.length],
      };
    }),
  setMagicTilesOpen: (magicTilesOpen) => set({ magicTilesOpen }),
  setRidingTrain: (ridingTrain) =>
    set((s) => ({
      ridingTrain,
      ridingSleigh: ridingTrain ? false : s.ridingSleigh,
      sleighHud: ridingTrain ? null : s.sleighHud,
      sittingSeat: ridingTrain ? null : s.sittingSeat,
    })),
  setRidingSleigh: (ridingSleigh) =>
    set((s) => ({
      ridingSleigh,
      railBuilderOpen: ridingSleigh ? s.railBuilderOpen : false,
      railBuilderHud: ridingSleigh ? s.railBuilderHud : null,
      ridingTrain: ridingSleigh ? false : s.ridingTrain,
      sittingSeat: ridingSleigh ? null : s.sittingSeat,
      sleighHud: ridingSleigh ? s.sleighHud : null,
    })),
  setSittingSeat: (sittingSeat) =>
    set((s) => ({
      sittingSeat,
      ridingTrain: sittingSeat ? false : s.ridingTrain,
      ridingSleigh: sittingSeat ? false : s.ridingSleigh,
    })),
  toggleTrainOuterLoop: () => set((s) => ({ trainOuterLoop: !s.trainOuterLoop })),
  triggerPetDanceParty: () => set({ petDancePartyUntil: performance.now() + 10_000 }),

  setMainCardOpen: (mainCardOpen) =>
    set((s) => ({ mainCardOpen, authorChatOpen: mainCardOpen ? false : s.authorChatOpen })),
  setAuthorChatOpen: (authorChatOpen) =>
    set((s) => ({ authorChatOpen, mainCardOpen: authorChatOpen ? false : s.mainCardOpen })),
  unlockFinale: () => set((s) => (s.finaleUnlocked ? s : { finaleUnlocked: true })),
  toggleQuality: () => set((s) => ({ quality: s.quality === 'high' ? 'low' : 'high' })),
  toggleLighting: () =>
    set((s) => {
      if (s.lightingAuto) {
        return {
          lightingAuto: false,
          lighting: LIGHTING_ORDER[0],
        };
      }
      const idx = LIGHTING_ORDER.indexOf(s.lighting);
      if (idx === LIGHTING_ORDER.length - 1) {
        const rt = getRealtimeLightingMode();
        return {
          lightingAuto: true,
          lighting: rt,
        };
      }
      const next = LIGHTING_ORDER[idx + 1];
      return {
        lightingAuto: false,
        lighting: next,
      };
    }),
  syncRealtimeLighting: () =>
    set((s) => {
      if (!s.lightingAuto) return s;
      const next = getRealtimeLightingMode();
      if (s.lighting === next) return s;
      return { lighting: next };
    }),
  toggleStats: () => set((s) => ({ showStats: !s.showStats })),
  toggleSfx: () => set((s) => ({ sfxEnabled: !s.sfxEnabled })),
  setPointerLocked: (pointerLocked) => set({ pointerLocked }),
  setCompanionSpecies: (companionSpecies) => set({ companionSpecies }),
  toggleRecruitPet: (beingId) => {
    const cur = get().recruitedPetIds;
    if (cur.includes(beingId)) {
      set({ recruitedPetIds: cur.filter((id) => id !== beingId) });
      return false;
    }
    set({ recruitedPetIds: [...cur, beingId] });
    return true;
  },
  markGiftOpened: (id) =>
    set((s) =>
      s.openedGifts[id]
        ? s
        : {
            openedGifts: { ...s.openedGifts, [id]: true },
            giftsCount: s.giftsCount + 1,
          }
    ),
  markTreeLit: (id) =>
    set((s) =>
      s.litTrees[id]
        ? s
        : {
            litTrees: { ...s.litTrees, [id]: true },
            litTreesCount: s.litTreesCount + 1,
            treeStage: id === 'tree_0_0_grand' ? 'lit' : s.treeStage,
          }
    ),
  recordSnowballHit: (isTrain = false) =>
    set((s) => ({
      snowballHits: s.snowballHits + 1,
      trainHits: isTrain ? s.trainHits + 1 : s.trainHits,
    })),
  showToast: (toast) => set({ activeToast: { ...toast, id: nextToastId++ } }),
  dismissToast: (id) =>
    set((s) => {
      if (id !== undefined && s.activeToast?.id !== id) return s;
      return { activeToast: null };
    }),
  addCollectedWish: (wish) =>
    set((s) =>
      s.collectedWishes.some((w) => w.id === wish.id)
        ? s
        : { collectedWishes: [wish, ...s.collectedWishes] }
    ),
  boostTrain: (trainBoostUntil) => set({ trainBoostUntil }),
  setNearbyPrompt: (nearbyPrompt) =>
    set((s) => {
      const cur = s.nearbyPrompt;
      if (cur === null && nearbyPrompt === null) return s;
      if (
        cur &&
        nearbyPrompt &&
        cur.id === nearbyPrompt.id &&
        cur.label === nearbyPrompt.label &&
        cur.secondaryLabel === nearbyPrompt.secondaryLabel
      ) {
        return s;
      }
      return { nearbyPrompt };
    }),
  setPerfStats: (fps) => set((s) => (s.stats.fps === fps ? s : { stats: { fps } })),
}));

// Non-reactive per-frame refs
export interface WorldAABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface ActiveBeingEntry {
  id: string;
  kind: 'pet' | 'npc';
  species?: PetSpecies;
  npcVariant?: NpcVariant;
  isMoving?: boolean;
  label: string;
  x: number;
  z: number;
  onInteract: () => void;
}

export interface StoryActorTarget {
  id: string;
  zoneId: ZoneId;
  label: string;
  x: number;
  z: number;
  /** Optional unit forward vector: when set, quest detection only triggers in the front semicircle */
  facingX?: number;
  facingZ?: number;
}

export interface PhysicalInteractable {
  id: string;
  label: string;
  secondaryLabel?: string;
  x: number;
  z: number;
  radius: number;
  onInteract: () => void;
  onSecondary?: () => void;
}

export interface SnowballSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  power?: number;
}

export interface ParticleBurst {
  x: number;
  y: number;
  z: number;
  kind: 'sparkle' | 'snow' | 'heart';
  count?: number;
}

export const activeCabinAABBsRef: { current: WorldAABB[] } = { current: [] };
/** All solid prop + cabin colliders in the diorama (excluding outer rim walls) for NPC pathfinding */
export const activePropAABBsRef: { current: WorldAABB[] } = { current: [] };
export const activeBeingsRegistryRef: { current: ActiveBeingEntry[] } = { current: [] };
export const storyActorsRef: { current: StoryActorTarget[] } = { current: [] };
export const physicalInteractablesRef: { current: Map<string, PhysicalInteractable> } = {
  current: new Map(),
};
export interface SnowballTarget {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  onHit: (vx: number, vz: number, power: number, hx: number, hy: number, hz: number) => void;
}

export const snowballTargetsRef: { current: Map<string, SnowballTarget> } = {
  current: new Map(),
};

export const snowballHitListenersRef: {
  current: Set<
    (
      x: number,
      y: number,
      z: number,
      vx: number,
      vz: number,
      power: number,
      isGroundImpact: boolean
    ) => boolean
  >;
} = { current: new Set() };

/** Live charged Giant Snowball & gift-carry movement modifier during Snowfield Heist */
export const snowballChargeRef = {
  charging: false,
  startedAt: 0,
  power: 0,
  releasePower: 0,
  carrySpeedMult: 1,
  canChargeGiant: true,
  ammo: 7,
  maxAmmo: 7,
  limitedAmmo: false,
};

/** Temporary icy stun timestamp + post-stun grace immunity window to prevent any stunlock */
export const playerStunRef = {
  until: 0,
  immuneUntil: 0,
};

/**
 * Triggers a crisp, short freeze-stun (capped at 560ms on the sleigh so it feels punchy) followed
 * by a generous post-stun grace immunity window (~2.0s on sleigh) so the player can always escape cleanly.
 */
export function applyPlayerStun(onFootMs = 620, graceAfterStunMs = 1750): boolean {
  const now = performance.now();
  if (now < playerStunRef.immuneUntil) return false;
  const riding = useGameStore.getState().ridingSleigh;
  const dur = riding ? Math.min(onFootMs, 560) : onFootMs;
  playerStunRef.until = now + dur;
  playerStunRef.immuneUntil =
    now + dur + (riding ? Math.max(graceAfterStunMs, 2000) : graceAfterStunMs);
  return true;
}

/** One-shot knockback impulse applied when Boss rams the player with a Dash Charge */
export const playerKnockbackRef = {
  pending: false,
  vx: 0,
  vy: 0,
  vz: 0,
};

export interface SnowmanTarget {
  x: number;
  z: number;
  scale: number;
}

export interface TrainCarTarget {
  x: number;
  y: number;
  z: number;
  active: boolean;
}

export const activeSnowmenRef: { current: SnowmanTarget[] } = { current: [] };
export const activeTrainCarsRef: { current: TrainCarTarget[] } = { current: [] };
export const celebrationTriggerRef = { count: 0 };
export const cookieDropsRef: { current: Array<{ x: number; z: number; expiresAt: number }> } = {
  current: [],
};
export const trainRideAnchorRef = { x: 0, y: 0.65, z: 0, rotY: 0, active: false };
export const sleighRideAnchorRef = {
  x: 11.4,
  y: 0.55,
  z: -10.2,
  parkX: 11.4,
  parkZ: -10.2,
  yaw: -2.35,
  pitch: 0,
  roll: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  speed: 0,
  active: false,
  landed: true,
  canLandHere: true,
  dropCount: 0,
  beamActive: false,
};
/** Maps cabin index (0..9) -> performance.now() timestamp of latest train gift landing */
export const cabinGiftArrivalRef: { current: Record<number, number> } = { current: {} };
export interface LoungeSeat {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  cushionY: number;
  claimedBy: string | null;
}
export const loungeSeatsRef: { current: LoungeSeat[] } = { current: [] };
export const bellRingHistoryRef: { current: number[] } = { current: [] };

export const cameraOverrideRef = {
  active: false,
  pos: [0, 3.2, 23.0] as [number, number, number],
  target: [0, 1.1, 16.5] as [number, number, number],
  driftPos: null as [number, number, number] | null,
  driftTarget: null as [number, number, number] | null,
  driftT: 0,
  driftDuration: 4.0,
  lerpSpeed: 2.0,
  snapNext: false,
};

export type StoryActorKey = '' | 'player' | 'barb' | 'knight' | 'mage' | 'ranger' | 'group';
export type MoodIconKind = 'excl' | 'red' | 'star' | null;

export const storySpeakerRef = {
  speaker: '' as StoryActorKey,
  clips: {} as Partial<Record<StoryActorKey, string>>,
  /** World [x, z] of the active quest-giver NPC so the player turns to face them during dialogue */
  focusPos: null as [number, number] | null,
};

export const actorMoodsRef: { current: Partial<Record<StoryActorKey, MoodIconKind>> } = {
  current: {},
};

export const climaxAnimRef = {
  active: false,
  method: null as FinaleMethod,
  t: 0,
  litTriggered: false,
};

export const captureSnapshotRequestRef = {
  pending: false,
};

export const freezeStateRef = {
  active: false,
  beat: 1 as 1 | 2 | 'done',
  pullProgress: 0,
  sweepProgress: 0,
};

export const playerTeleportRef = {
  pending: false,
  x: PLAYER_SPAWN[0],
  y: PLAYER_SPAWN[1],
  z: PLAYER_SPAWN[2],
  yaw: Math.PI,
};

export interface ZoneCenterInfo {
  slot: 'north' | 'west' | 'east' | 'ne_corner';
  x: number;
  z: number;
  rotY: number;
}

export const dioramaZonesRef: { current: Record<ZoneId, ZoneCenterInfo> | null } = {
  current: null,
};

/** Live post-boss Snowfield gift-loading sequence: characters haul stolen gifts onto a railway wagon. */
export const snowfieldGiftHaulRef = {
  active: false,
  startedAt: 0,
};

/** 5 ground skirmish pairs during the Finale Sleigh 10-Gift Delivery (4 Heroes + Companion Pet vs 5 Villains). */
export const FINALE_SKIRMISH_PAIRS: ReadonlyArray<{
  villain: readonly [number, number];
  hero: readonly [number, number];
  actor: 'knight' | 'barb' | 'mage' | 'ranger' | 'pet';
}> = [
  { villain: [2.8, 9.2], hero: [-0.8, 7.4], actor: 'knight' },
  { villain: [-14.6, -3.4], hero: [-11.0, -2.6], actor: 'barb' },
  { villain: [14.6, -2.2], hero: [11.0, -1.8], actor: 'mage' },
  { villain: [-14.6, 3.4], hero: [-11.0, 2.6], actor: 'ranger' },
  { villain: [14.6, 3.4], hero: [11.0, 2.6], actor: 'pet' },
];

export const finaleSkirmishRef = {
  active: false,
  heroClips: {
    knight: 'Idle_B',
    barb: 'Idle_B',
    mage: 'Idle_A',
    ranger: 'Idle_B',
    pet: 'idle',
  } as Record<'knight' | 'barb' | 'mage' | 'ranger' | 'pet', string>,
  heroPos: {
    knight: [-0.8, 7.4] as [number, number],
    barb: [-11.0, -2.6] as [number, number],
    mage: [11.0, -1.8] as [number, number],
    ranger: [-11.0, 2.6] as [number, number],
    pet: [11.0, 2.6] as [number, number],
  },
  heroYaw: {
    knight: 0,
    barb: 0,
    mage: 0,
    ranger: 0,
    pet: 0,
  },
};

export const finaleFailReasonRef = {
  reason: 'hits' as 'hits' | 'timeout',
  remainingGifts: 10,
  nextSeconds: 90,
};

export const snowballSpawnQueueRef: { current: SnowballSpawn[] } = { current: [] };
export const particleBurstQueueRef: { current: ParticleBurst[] } = { current: [] };

export const playerPosRef = {
  x: PLAYER_SPAWN[0],
  y: PLAYER_SPAWN[1],
  z: PLAYER_SPAWN[2],
  yaw: Math.PI,
  aimYaw: Math.PI,
  aimPitch: 0.27,
  throwCooldownUntil: 0,
};

export const companionPosRef = {
  x: 1.8,
  z: 7.4,
};

export const conductorPosRef = {
  x: 0,
  z: 18,
  yaw: 0,
  initialized: false,
};

export const inputRef = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  jump: false,
  interactHeld: false,
  camDeltaX: 0,
  camDeltaY: 0,
  zoomDelta: 0,
};

export const actionTriggerRef = {
  interactCount: 0,
  recruitCount: 0,
  throwSnowballCount: 0,
  playerEmote: '' as '' | 'interact-right' | 'emote-yes' | 'throw',
  bellRingUntil: 0,
  companionReactUntil: 0,
};
