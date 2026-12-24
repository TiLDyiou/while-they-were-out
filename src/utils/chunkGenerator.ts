import type { NpcVariant, PetSpecies } from '../config/world';

export interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

export interface BoxColliderDef {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

export type InteractableKind = 'gift' | 'tree' | 'bell' | 'cannon';

export interface InteractableDef {
  id: string;
  kind: InteractableKind;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
}

export interface BeingSpawnDef {
  id: string;
  kind: 'pet' | 'npc';
  species?: PetSpecies;
  npcVariant?: NpcVariant;
  x: number;
  z: number;
  patrolRadius: number;
  rotY: number;
}

export interface ChunkData {
  key: string;
  cx: number;
  cz: number;
  // Cabins
  cottage_2x2: InstanceTransform[];
  cabin_3x2: InstanceTransform[];
  lodge_3x2: InstanceTransform[];
  chalet_2x3: InstanceTransform[];
  // Kenney Trees & Props
  treeSnowA: InstanceTransform[];
  treeSnowB: InstanceTransform[];
  treeSnowC: InstanceTransform[];
  warmGlow: InstanceTransform[];
  fence: InstanceTransform[];
  snowman: InstanceTransform[];
  snowmanHat: InstanceTransform[];
  presentCube: InstanceTransform[];
  bench: InstanceTransform[];
  reindeer: InstanceTransform[];
  rocksMedium: InstanceTransform[];
  rocksLarge: InstanceTransform[];
  snowPile: InstanceTransform[];
  snowBunker: InstanceTransform[];
  lightsColored: InstanceTransform[];
  nutcracker: InstanceTransform[];
  // KayKit Props
  kkTreeBase: InstanceTransform[];
  kkLanternDecorated: InstanceTransform[];
  kkLanternMini: InstanceTransform[];
  kkGingerbreadHouse: InstanceTransform[];
  kkGingerbreadMan: InstanceTransform[];
  kkCarpetLarge: InstanceTransform[];
  kkChairRed: InstanceTransform[];
  kkChairGreen: InstanceTransform[];
  kkChairBlue: InstanceTransform[];
  kkFootstoolRed: InstanceTransform[];
  kkFootstoolGreen: InstanceTransform[];
  kkStool: InstanceTransform[];
  kkHotChocolate: InstanceTransform[];
  kkCookie: InstanceTransform[];
  kkMilk: InstanceTransform[];
  kkPlateDecorated: InstanceTransform[];
  kkPresentRed: InstanceTransform[];
  kkPresentYellow: InstanceTransform[];
  kkPresentGreen: InstanceTransform[];
  kkTracksCurve: InstanceTransform[];
  kkTracksStraight: InstanceTransform[];
  kkTracksStation: InstanceTransform[];
  // Gameplay & living entities
  interactables: InteractableDef[];
  beings: BeingSpawnDef[];
  // Simple Rapier colliders (never Trimesh)
  colliders: BoxColliderDef[];
}
