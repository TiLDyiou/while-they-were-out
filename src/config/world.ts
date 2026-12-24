export const CHUNK_SIZE = 34;
export const ROAD_WIDTH = 5.6;
export const PLAZA_RADIUS = 8.6;
export const CABIN_SCALE = 2.6;

export const PLAYER_SPAWN: [number, number, number] = [0, 0.9, 10.2];
export const PLAYER_SPRINT_SPEED = 8.4;
export const STATION_POS: [number, number, number] = [0, 0, 17];

export type CabinArchetypeId = 'cottage_2x2' | 'cabin_3x2' | 'lodge_3x2' | 'chalet_2x3';

export interface CabinArchetypeDef {
  id: CabinArchetypeId;
  tilesW: number;
  tilesD: number;
  floors: number;
  halfExtents: [number, number, number];
  frontOffsetZ: number;
  doorZ: number;
}

export const CABIN_ARCHETYPES: Record<CabinArchetypeId, CabinArchetypeDef> = {
  cottage_2x2: {
    id: 'cottage_2x2',
    tilesW: 2,
    tilesD: 2,
    floors: 1,
    halfExtents: [3.5, 2.8, 3.5],
    frontOffsetZ: 0,
    doorZ: 3.15,
  },
  cabin_3x2: {
    id: 'cabin_3x2',
    tilesW: 3,
    tilesD: 2,
    floors: 1,
    halfExtents: [4.8, 2.8, 3.77],
    frontOffsetZ: 0.26,
    doorZ: 3.35,
  },
  lodge_3x2: {
    id: 'lodge_3x2',
    tilesW: 3,
    tilesD: 2,
    floors: 2,
    halfExtents: [4.8, 4.1, 3.77],
    frontOffsetZ: 0.26,
    doorZ: 3.35,
  },
  chalet_2x3: {
    id: 'chalet_2x3',
    tilesW: 2,
    tilesD: 3,
    floors: 1,
    halfExtents: [3.5, 2.8, 4.82],
    frontOffsetZ: 0.02,
    doorZ: 4.35,
  },
};

export type PetSpecies =
  | 'fox'
  | 'penguin'
  | 'dog'
  | 'cat'
  | 'bunny'
  | 'deer'
  | 'polar';

export const PET_SPECIES_LIST: readonly PetSpecies[] = [
  'fox',
  'penguin',
  'dog',
  'cat',
  'bunny',
  'deer',
  'polar',
];

export const PET_INFO: Record<PetSpecies, { label: string; emoji: string; scale: number; url: string }> = {
  fox: { label: 'Cáo tuyết', emoji: '', scale: 0.46, url: '/models/pets/animal-fox.glb' },
  penguin: { label: 'Chim cánh cụt', emoji: '', scale: 0.46, url: '/models/pets/animal-penguin.glb' },
  dog: { label: 'Cún con', emoji: '', scale: 0.46, url: '/models/pets/animal-dog.glb' },
  cat: { label: 'Mèo nhỏ', emoji: '', scale: 0.45, url: '/models/pets/animal-cat.glb' },
  bunny: { label: 'Thỏ bông', emoji: '', scale: 0.42, url: '/models/pets/animal-bunny.glb' },
  deer: { label: 'Tuần lộc nhỏ', emoji: '', scale: 0.44, url: '/models/pets/animal-deer.glb' },
  polar: { label: 'Gấu bắc cực', emoji: '', scale: 0.47, url: '/models/pets/animal-polar.glb' },
};

export type NpcVariant = 'soldier' | 'maleB' | 'mage' | 'rogue';

export const NPC_INFO: Record<NpcVariant, { label: string; url: string }> = {
  soldier: { label: 'Lính Gác Phố', url: '/models/kaykit-chars/Knight.glb' },
  maleB: { label: 'Thợ Mộc Làng', url: '/models/kaykit-chars/Barbarian.glb' },
  mage: { label: 'Người Thắp Đèn', url: '/models/kaykit-chars/Mage.glb' },
  rogue: { label: 'Người Gác Rừng', url: '/models/kaykit-chars/Ranger.glb' },
};

export const MODEL_URLS = {
  player: '/models/kaykit-chars/Rogue.glb',
  npcSoldier: '/models/kaykit-chars/Knight.glb',
  npcMaleB: '/models/kaykit-chars/Barbarian.glb',
  npcMage: '/models/kaykit-chars/Mage.glb',
  npcRanger: '/models/kaykit-chars/Ranger.glb',
  npcRogueRedPink: '/models/kaykit-chars/Rogue_RedPink.glb',
  authorNpc: '/models/kaykit-chars/Rogue_Hooded.glb',
  miniRobot: '/models/player/character-robot.glb',
  miniRaider: '/models/player/character-raider.glb',
  miniAlien: '/models/player/character-alien.glb',
  miniZombie: '/models/player/character-zombie.glb',
  // Handheld adventurer props
  propStaff: '/models/kaykit-props/staff.gltf',
  propSpellbook: '/models/kaykit-props/spellbook_open.gltf',
  propSpellbookClosed: '/models/kaykit-props/spellbook_closed.gltf',
  // Kenney modular cabin pieces
  cabinWall: '/models/cabin-wall.glb',
  cabinWallWreath: '/models/cabin-wall-wreath.glb',
  cabinWallRoof: '/models/cabin-wall-roof.glb',
  cabinDoor: '/models/cabin-door-rotate.glb',
  cabinOverhangDoor: '/models/cabin-overhang-door-rotate.glb',
  cabinWindowA: '/models/cabin-window-a.glb',
  cabinWindowB: '/models/cabin-window-b.glb',
  cabinWindowC: '/models/cabin-window-c.glb',
  cabinWindowLarge: '/models/cabin-window-large.glb',
  cabinCornerLogs: '/models/cabin-corner-logs.glb',
  cabinRoofSnow: '/models/cabin-roof-snow.glb',
  cabinRoofSnowChimney: '/models/cabin-roof-snow-chimney.glb',
  cabinRoofSnowDormer: '/models/cabin-roof-snow-dormer.glb',
  // Kenney world props
  treeSnowA: '/models/tree-snow-a.glb',
  treeSnowB: '/models/tree-snow-b.glb',
  treeSnowC: '/models/tree-snow-c.glb',
  cabinFence: '/models/cabin-fence.glb',
  snowman: '/models/snowman.glb',
  snowmanHat: '/models/snowman-hat.glb',
  presentCube: '/models/present-a-cube.glb',
  bench: '/models/bench.glb',
  reindeer: '/models/reindeer.glb',
  sled: '/models/sled.glb',
  rocksMedium: '/models/rocks-medium.glb',
  rocksLarge: '/models/rocks-large.glb',
  snowPile: '/models/snow-pile.glb',
  snowBunker: '/models/snow-bunker.glb',
  nutcracker: '/models/nutcracker.glb',
  // KayKit Holiday Bits
  kkTreeBare: '/models/kaykit/christmas_tree.gltf',
  kkTreeDecorated: '/models/kaykit/christmas_tree_decorated.gltf',
  kkTreeUnlit: '/models/kaykit/christmas_tree_withoutLights.gltf',
  kkTreeBase: '/models/kaykit/christmas_tree_base.gltf',
  kkLanternDecorated: '/models/kaykit/lantern_decorated.gltf',
  kkLanternMini: '/models/kaykit/lantern_mini.gltf',
  kkBellDecorated: '/models/kaykit/bell_decorated.gltf',
  kkGingerbreadHouse: '/models/kaykit/gingerbread_house_decorated.gltf',
  kkGingerbreadMan: '/models/kaykit/gingerbread_man.gltf',
  kkCarpetLarge: '/models/kaykit/carpet_round_large.gltf',
  kkChairRed: '/models/kaykit/chair_large_red.gltf',
  kkChairGreen: '/models/kaykit/chair_large_green.gltf',
  kkChairBlue: '/models/kaykit/chair_large_blue.gltf',
  kkFootstoolRed: '/models/kaykit/footstool_red.gltf',
  kkFootstoolGreen: '/models/kaykit/footstool_green.gltf',
  kkStool: '/models/kaykit/stool.gltf',
  kkHotChocolate: '/models/kaykit/hot_chocolate_decorated.gltf',
  kkCookie: '/models/kaykit/cookie.gltf',
  kkMilk: '/models/kaykit/milk.gltf',
  kkPlateDecorated: '/models/kaykit/plate_decorated_A.gltf',
  kkPresentRed: '/models/kaykit/present_A_red.gltf',
  kkPresentYellow: '/models/kaykit/present_C_yellow.gltf',
  kkPresentGreen: '/models/kaykit/present_D_green.gltf',
  kkTracksCurve: '/models/kaykit/tracks_curve.gltf',
  kkTracksStraight: '/models/kaykit/tracks_straight.gltf',
  kkTracksStation: '/models/kaykit/tracks_straight_station.gltf',
  kkTrainLoco: '/models/kaykit/train_locomotive.gltf',
  kkTrainCoal: '/models/kaykit/train_tender_coal.gltf',
  kkTrainEmpty: '/models/kaykit/train_tender_empty.gltf',
  kkTrainPresents: '/models/kaykit/train_tender_presents_A.gltf',
  kkSnowballCannon: '/models/kaykit/snowball_cannon.gltf',
} as const;
