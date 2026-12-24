import {
  CABIN_ARCHETYPES,
  CABIN_SCALE,
  PET_SPECIES_LIST,
  STATION_POS,
  type CabinArchetypeId,
  type NpcVariant,
  type PetSpecies,
} from '../config/world';
import type { ZoneCenterInfo, ZoneId } from '../stores/useGameStore';
import type { ChunkData, InstanceTransform } from './chunkGenerator';
import { createRng, pick, range } from './hash';
import { buildMapWideRailwayInstances } from './railNetwork';

export interface CabinDoorPlacement {
  id: string;
  cabinIdx: number;
  x: number;
  z: number;
  rotY: number;
  archetype: CabinArchetypeId;
  greeterVariant: NpcVariant;
  greeterPaletteSlot: number;
}

export interface DioramaWorldData {
  seed: number;
  companionSpecies: PetSpecies;
  zoneCenters: Record<ZoneId, ZoneCenterInfo>;
  sleighHome: { x: number; y: number; z: number; yaw: number };
  stationPos: [number, number, number];
  cabinDoors: CabinDoorPlacement[];
  chunk: ChunkData;
}

const CABIN_DOOR_LOCAL: Record<CabinArchetypeId, [number, number]> = {
  cottage_2x2: [-0.5, 0.5],
  cabin_3x2: [0, 0.5],
  lodge_3x2: [0, 0.5],
  chalet_2x3: [-0.5, 1.0],
};

const CABIN_TYPES: readonly CabinArchetypeId[] = [
  'cottage_2x2',
  'cabin_3x2',
  'lodge_3x2',
  'chalet_2x3',
];

const ALL_NPCS: readonly NpcVariant[] = ['soldier', 'maleB', 'mage', 'rogue'];

function createBaseChunk(): ChunkData {
  return {
    key: 'diorama_0_0',
    cx: 0,
    cz: 0,
    cottage_2x2: [],
    cabin_3x2: [],
    lodge_3x2: [],
    chalet_2x3: [],
    treeSnowA: [],
    treeSnowB: [],
    treeSnowC: [],
    warmGlow: [],
    fence: [],
    snowman: [],
    snowmanHat: [],
    presentCube: [],
    bench: [],
    reindeer: [],
    rocksMedium: [],
    rocksLarge: [],
    snowPile: [],
    snowBunker: [],
    lightsColored: [],
    nutcracker: [],
    kkTreeBase: [],
    kkLanternDecorated: [],
    kkLanternMini: [],
    kkGingerbreadHouse: [],
    kkGingerbreadMan: [],
    kkCarpetLarge: [],
    kkChairRed: [],
    kkChairGreen: [],
    kkChairBlue: [],
    kkFootstoolRed: [],
    kkFootstoolGreen: [],
    kkStool: [],
    kkHotChocolate: [],
    kkCookie: [],
    kkMilk: [],
    kkPlateDecorated: [],
    kkPresentRed: [],
    kkPresentYellow: [],
    kkPresentGreen: [],
    kkTracksCurve: [],
    kkTracksStraight: [],
    kkTracksStation: [],
    interactables: [],
    beings: [],
    colliders: [],
  };
}

function addBoxRotated(
  chunk: ChunkData,
  x: number,
  z: number,
  baseHx: number,
  hy: number,
  baseHz: number,
  rotY: number,
  scale = 1
) {
  const c = Math.abs(Math.cos(rotY));
  const s = Math.abs(Math.sin(rotY));
  const hx = (baseHx * c + baseHz * s) * scale;
  const hz = (baseHx * s + baseHz * c) * scale;
  chunk.colliders.push({ x, y: hy * scale, z, hx, hy: hy * scale, hz });
}

function addPresent(
  chunk: ChunkData,
  rng: () => number,
  x: number,
  z: number,
  scaleBase = 1.4
) {
  const tr: InstanceTransform = {
    x,
    y: 0,
    z,
    rotY: range(rng, 0, Math.PI * 2),
    scale: range(rng, scaleBase * 0.88, scaleBase * 1.12),
  };
  const r = rng();
  if (r < 0.22) chunk.kkPresentRed.push({ ...tr, scale: tr.scale * 0.72 });
  else if (r < 0.44) chunk.kkPresentRed.push({ ...tr, scale: tr.scale * 0.65 });
  else if (r < 0.66) chunk.kkPresentYellow.push({ ...tr, scale: tr.scale * 0.78 });
  else if (r < 0.88) chunk.kkPresentGreen.push({ ...tr, scale: tr.scale * 0.68 });
  else chunk.presentCube.push(tr);
}

function addPine(chunk: ChunkData, rng: () => number, x: number, z: number, scale: number) {
  const tr: InstanceTransform = { x, y: 0, z, rotY: range(rng, 0, Math.PI * 2), scale };
  const r = rng();
  if (r < 0.34) chunk.treeSnowA.push(tr);
  else if (r < 0.67) chunk.treeSnowB.push(tr);
  else chunk.treeSnowC.push(tr);
}

function addLantern(chunk: ChunkData, x: number, z: number, scale = 1.65) {
  chunk.kkLanternDecorated.push({ x, y: 0, z, rotY: 0, scale: scale * 0.65 });
  chunk.warmGlow.push({ x, y: 0.035, z, rotY: 0, scale: 6.4 });
}

function addCocoaLounge(chunk: ChunkData, x: number, z: number, rotY: number) {
  const sinR = Math.sin(rotY);
  const cosR = Math.cos(rotY);
  const lx = (dx: number, dz: number) => x + dx * cosR + dz * sinR;
  const lz = (dx: number, dz: number) => z - dx * sinR + dz * cosR;

  chunk.kkCarpetLarge.push({ x, y: 0.03, z, rotY, scale: 1.55 });
  chunk.kkStool.push({ x, y: 0, z, rotY, scale: 1.05 });
  chunk.kkHotChocolate.push({ x: lx(-0.2, 0.08), y: 0.73, z: lz(-0.2, 0.08), rotY: rotY + 0.5, scale: 0.75 });
  chunk.kkPlateDecorated.push({ x: lx(0.2, -0.08), y: 0.73, z: lz(0.2, -0.08), rotY: rotY - 0.3, scale: 0.65 });
  chunk.kkCookie.push({ x: lx(0.22, -0.06), y: 0.77, z: lz(0.22, -0.06), rotY: rotY + 0.4, scale: 0.72 });
  chunk.kkMilk.push({ x: lx(-0.08, -0.22), y: 0.73, z: lz(-0.08, -0.22), rotY: rotY - 0.2, scale: 0.65 });
  chunk.kkLanternMini.push({ x: lx(0.08, 0.22), y: 0.73, z: lz(0.08, 0.22), rotY, scale: 0.72 });
  chunk.warmGlow.push({ x, y: 0.04, z, rotY: 0, scale: 6.4 });
  chunk.kkChairRed.push({ x: lx(-1.75, 0), y: 0, z: lz(-1.75, 0), rotY: rotY + Math.PI / 2, scale: 0.78 });
  chunk.kkChairGreen.push({ x: lx(1.75, 0), y: 0, z: lz(1.75, 0), rotY: rotY - Math.PI / 2, scale: 0.78 });
  chunk.kkChairBlue.push({ x: lx(0, -1.8), y: 0, z: lz(0, -1.8), rotY, scale: 0.78 });
  chunk.kkFootstoolRed.push({ x: lx(-1.08, 0.05), y: 0, z: lz(-1.08, 0.05), rotY: rotY + Math.PI / 2, scale: 0.75 });
  chunk.kkFootstoolGreen.push({ x: lx(1.08, -0.05), y: 0, z: lz(1.08, -0.05), rotY: rotY - Math.PI / 2, scale: 0.75 });
}

function placeCabin(
  chunk: ChunkData,
  rng: () => number,
  archetype: CabinArchetypeId,
  x: number,
  z: number,
  rotY: number
) {
  const def = CABIN_ARCHETYPES[archetype];
  const rotated90 = Math.abs(Math.sin(rotY)) > 0.5;
  const hx = rotated90 ? def.halfExtents[2] : def.halfExtents[0];
  const hy = def.halfExtents[1];
  const hz = rotated90 ? def.halfExtents[0] : def.halfExtents[2];

  const fx = Math.sin(rotY);
  const fz = Math.cos(rotY);
  const rx = Math.cos(rotY);
  const rz = -Math.sin(rotY);

  chunk[archetype].push({ x, y: 0, z, rotY, scale: 1 });
  chunk.colliders.push({
    x: x + fx * def.frontOffsetZ,
    y: hy,
    z: z + fz * def.frontOffsetZ,
    hx,
    hy,
    hz,
  });
  // Extra collider for chalet_2x3's protruding front-right bay window (reaches +5.33m along forward axis)
  if (archetype === 'chalet_2x3') {
    chunk.colliders.push({
      x: x + rx * 1.3 + fx * 4.88,
      y: 1.4,
      z: z + rz * 1.3 + fz * 4.88,
      hx: rotated90 ? 0.45 : 1.3,
      hy: 1.4,
      hz: rotated90 ? 1.3 : 0.45,
    });
  }
  const frontDist = def.doorZ + 1.15;

  chunk.warmGlow.push({
    x: x + fx * frontDist,
    y: 0.035,
    z: z + fz * frontDist,
    rotY: 0,
    scale: 6.8,
  });

  chunk.lightsColored.push({
    x: x + fx * (def.doorZ + 0.45),
    y: 2.45,
    z: z + fz * (def.doorZ + 0.45),
    rotY,
    scale: (rotated90 ? hz : hx) * 1.55,
  });

  addPresent(chunk, rng, x + fx * (def.doorZ + 0.9) + rx * 1.5, z + fz * (def.doorZ + 0.9) + rz * 1.5, 1.45);
}

function appendPropColliders(chunk: ChunkData) {
  for (const t of chunk.treeSnowA) addBoxRotated(chunk, t.x, t.z, 0.34, 1.8, 0.34, t.rotY, t.scale);
  for (const t of chunk.treeSnowB) addBoxRotated(chunk, t.x, t.z, 0.34, 1.8, 0.34, t.rotY, t.scale);
  for (const t of chunk.treeSnowC) addBoxRotated(chunk, t.x, t.z, 0.34, 1.8, 0.34, t.rotY, t.scale);

  for (const b of chunk.bench) addBoxRotated(chunk, b.x, b.z, 0.6, 0.42, 0.36, b.rotY, b.scale);
  for (const s of chunk.snowman) addBoxRotated(chunk, s.x, s.z, 0.42, 0.9, 0.42, s.rotY, s.scale);
  for (const s of chunk.snowmanHat) addBoxRotated(chunk, s.x, s.z, 0.42, 1.0, 0.42, s.rotY, s.scale);

  for (const l of chunk.kkLanternDecorated) addBoxRotated(chunk, l.x, l.z, 0.25, 1.5, 0.25, l.rotY, l.scale);
  for (const g of chunk.kkGingerbreadHouse) addBoxRotated(chunk, g.x, g.z, 0.95, 1.0, 0.9, g.rotY, g.scale);
  for (const ch of chunk.kkChairRed) addBoxRotated(chunk, ch.x, ch.z, 0.72, 0.8, 0.72, ch.rotY, ch.scale);
  for (const ch of chunk.kkChairGreen) addBoxRotated(chunk, ch.x, ch.z, 0.72, 0.8, 0.72, ch.rotY, ch.scale);
  for (const ch of chunk.kkChairBlue) addBoxRotated(chunk, ch.x, ch.z, 0.72, 0.8, 0.72, ch.rotY, ch.scale);
  for (const st of chunk.kkStool) addBoxRotated(chunk, st.x, st.z, 0.42, 0.4, 0.42, st.rotY, st.scale);

  for (const r of chunk.reindeer) addBoxRotated(chunk, r.x, r.z, 0.35, 0.75, 0.65, r.rotY, r.scale);
  for (const n of chunk.nutcracker) addBoxRotated(chunk, n.x, n.z, 0.28, 0.9, 0.28, n.rotY, n.scale);
  for (const sb of chunk.snowBunker) addBoxRotated(chunk, sb.x, sb.z, 1.25, 0.55, 0.5, sb.rotY, sb.scale);
  for (const sp of chunk.snowPile) addBoxRotated(chunk, sp.x, sp.z, 0.72, 0.45, 0.72, sp.rotY, sp.scale);
  for (const rk of chunk.rocksMedium) addBoxRotated(chunk, rk.x, rk.z, 0.52, 0.5, 0.52, rk.rotY, rk.scale);
  for (const rk of chunk.rocksLarge) addBoxRotated(chunk, rk.x, rk.z, 0.9, 0.7, 0.9, rk.rotY, rk.scale);
  for (const fn of chunk.fence) addBoxRotated(chunk, fn.x, fn.z, 0.8, 0.5, 0.16, fn.rotY, fn.scale);

  for (const it of chunk.interactables) {
    if (it.kind === 'bell') addBoxRotated(chunk, it.x, it.z, 0.38, 1.1, 0.38, it.rotY, 1);
    else if (it.kind === 'cannon') addBoxRotated(chunk, it.x, it.z, 0.65, 0.6, 0.72, it.rotY, it.scale);
  }

  const rim = 44;
  chunk.colliders.push(
    { x: 0, y: 2.5, z: -rim, hx: rim + 1, hy: 2.5, hz: 0.6 },
    { x: 0, y: 2.5, z: rim, hx: rim + 1, hy: 2.5, hz: 0.6 },
    { x: -rim, y: 2.5, z: 0, hx: 0.6, hy: 2.5, hz: rim + 1 },
    { x: rim, y: 2.5, z: 0, hx: 0.6, hy: 2.5, hz: rim + 1 }
  );
}

export function generateDioramaTown(seed: number): DioramaWorldData {
  const rng = createRng(seed, 202612, 7);
  const chunk = createBaseChunk();

  const companionSpecies = pick(rng, PET_SPECIES_LIST);

  const avenueSlots: Array<{ slot: 'north' | 'west' | 'east'; x: number; z: number; rotY: number }> = [
    { slot: 'north', x: 0, z: -21.5, rotY: 0 },
    { slot: 'west', x: -21.5, z: 0, rotY: Math.PI / 2 },
    { slot: 'east', x: 21.5, z: 0, rotY: -Math.PI / 2 },
  ];
  // Shuffle the 3 avenue slots: 2 host Mage & Conductor, 1 becomes a festive Christmas Sleigh & Snowman Park!
  for (let i = avenueSlots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [avenueSlots[i], avenueSlots[j]] = [avenueSlots[j], avenueSlots[i]];
  }
  const decorSlot = avenueSlots[2];
  // Place the Final Boss Heist Arena out in the huge wide-open Northeast tabletop snow plateau (keeping x=20m snow rail alley completely clear!)
  const zoneCenters: Record<ZoneId, ZoneCenterInfo> = {
    snowfield: { slot: 'ne_corner', x: 33.0, z: -30.5, rotY: -Math.PI / 2 },
    mageCorner: avenueSlots[0],
    railPond: avenueSlots[1],
  };

  // 1. CORE ZONE (0, 0): Central Plaza & Grand Christmas Tree
  // (The 10 grand presents around the tree base are rendered dynamically in SandboxProps once recovered from Snowfield Boss!)
  chunk.kkTreeBase.push({ x: 0, y: 0, z: 0, rotY: 0.3, scale: 1.68 });
  chunk.colliders.push({ x: 0, y: 2.8, z: 0, hx: 1.1, hy: 2.8, hz: 1.1 });
  chunk.interactables.push({
    id: 'tree_0_0_grand',
    kind: 'tree',
    x: 0,
    y: 0,
    z: 0,
    rotY: 0.3,
    scale: 1.68,
  });

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addLantern(chunk, sx * 6.2, sz * 6.2, 1.65);
    }
  }
  chunk.lightsColored.push({ x: -6.2, y: 2.85, z: 0, rotY: Math.PI / 2, scale: 12.2 });
  chunk.lightsColored.push({ x: 6.2, y: 2.85, z: 0, rotY: Math.PI / 2, scale: 12.2 });
  chunk.nutcracker.push({ x: -3.5, y: 0, z: 7.5, rotY: 0, scale: 1.75 });
  chunk.nutcracker.push({ x: 3.5, y: 0, z: 7.5, rotY: 0, scale: 1.75 });

  chunk.interactables.push({
    id: 'bell_0_0',
    kind: 'bell',
    x: -5.4,
    y: 0,
    z: 5.8,
    rotY: 0.5,
    scale: 1.25,
  });
  // Author bench (tildy sits here in BOTH Story & Sandbox)
  chunk.bench.push({ x: 10.2, y: 0, z: -5.8, rotY: -1.1, scale: 1.6 });

  // 8 scattered Sandbox / Free-Play Easter-egg gift boxes tucked into off-road snowy nooks (y = 0, flush on ground!)
  const sandboxEasterEggSpots: ReadonlyArray<readonly [number, number, number]> = [
    [11.6, -6.8, 0.35],
    [-3.8, 18.4, 0.9],
    [-9.2, 10.4, 1.8],
    [-33.5, -6.5, 0.5],
    [33.5, 6.5, 2.4],
    [-21.5, 22.8, 1.2],
    [21.5, 22.8, -0.8],
    [-23.0, -27.5, 2.1],
  ];
  sandboxEasterEggSpots.forEach(([gx, gz, gRot], idx) => {
    chunk.interactables.push({
      id: `gift_sandbox_${idx}`,
      kind: 'gift',
      x: gx,
      y: 0,
      z: gz,
      rotY: gRot,
      scale: 1.08,
    });
  });
  // Interactive Flying Reindeer Sleigh now lives at (11.4, 0, -10.2) in FlyingReindeerSleigh.tsx!
  chunk.reindeer.push({ x: -10.6, y: 0, z: 9.2, rotY: 2.3, scale: 1.65 });

  // 2. SOUTH TRAIN STATION (0, 0, 17) & MAP-WIDE GIFT DELIVERY RAILWAY LOOP
  const [stX, , stZ] = STATION_POS;
  const railLoop = buildMapWideRailwayInstances();
  chunk.kkTracksStation.push(...railLoop.stations);
  chunk.kkTracksStraight.push(...railLoop.straights);
  chunk.kkTracksCurve.push(...railLoop.curves);

  chunk.bench.push({ x: stX - 2.1, y: 0, z: stZ, rotY: 0, scale: 1.6 });
  // Solid collider for the South Station Rooftop Bell Shelter rendered in SandboxProps at (stX, 0, stZ + 0.2)
  chunk.colliders.push({ x: stX, y: 1.35, z: stZ + 0.2, hx: 0.85, hy: 1.35, hz: 0.78 });
  addLantern(chunk, stX - 6.0, stZ - 1.0, 1.55);
  addLantern(chunk, stX + 6.0, stZ - 1.0, 1.55);
  chunk.kkLanternMini.push({ x: stX + 2.4, y: 0, z: stZ - 0.6, rotY: 0, scale: 0.9 });

  // 3. ZONE A — XÀO HUYỆT PHÁO ĐÀI TUYẾT (Villain Fortress Lair in the Northeast plateau!)
  {
    const zc = zoneCenters.snowfield;
    const fx = Math.sin(zc.rotY);
    const fz = Math.cos(zc.rotY);
    const rx = Math.cos(zc.rotY);
    const rz = -Math.sin(zc.rotY);
    const wp = (dx: number, dz: number): [number, number] => [
      zc.x + dx * rx + dz * fx,
      zc.z + dx * rz + dz * fz,
    ];

    // 3-segment curved snow rampart wall enclosing the stolen gift mountain (widened arena!)
    const [bCx, bCz] = wp(0, -8.2);
    const [bLx, bLz] = wp(-4.8, -7.5);
    const [bRx, bRz] = wp(4.8, -7.5);
    chunk.snowBunker.push({ x: bCx, y: 0, z: bCz, rotY: zc.rotY, scale: 2.15 });
    chunk.snowBunker.push({ x: bLx, y: 0, z: bLz, rotY: zc.rotY + 0.34, scale: 1.92 });
    chunk.snowBunker.push({ x: bRx, y: 0, z: bRz, rotY: zc.rotY - 0.34, scale: 1.92 });

    // Craggy snowy boulders anchoring the widened villain fortress wings (connects flush with ±10.2 fences!)
    chunk.rocksLarge.push({ x: wp(-8.6, -7.0)[0], y: 0, z: wp(-8.6, -7.0)[1], rotY: 0.4, scale: 2.25 });
    chunk.rocksLarge.push({ x: wp(8.6, -7.0)[0], y: 0, z: wp(8.6, -7.0)[1], rotY: -0.6, scale: 2.25 });
    chunk.rocksMedium.push({ x: wp(-9.9, -4.6)[0], y: 0, z: wp(-9.9, -4.6)[1], rotY: 1.1, scale: 1.9 });
    chunk.rocksMedium.push({ x: wp(9.9, -4.6)[0], y: 0, z: wp(9.9, -4.6)[1], rotY: -1.2, scale: 1.9 });
    chunk.rocksMedium.push({ x: wp(0, -9.6)[0], y: 0, z: wp(0, -9.6)[1], rotY: 0.2, scale: 2.0 });

    // Continuous flush wooden bandit barricade fences framing both widened flanks (±10.2m -> 20.4m wide arena!)
    for (const side of [-1, 1]) {
      for (const fzOff of [-2.8, -1.12, 0.56, 2.24, 3.92]) {
        const [fxP, fzP] = wp(side * 10.2, fzOff);
        chunk.fence.push({ x: fxP, y: 0, z: fzP, rotY: zc.rotY + Math.PI / 2, scale: 1.55 });
      }
    }

    addLantern(chunk, wp(-9.9, 6.2)[0], wp(-9.9, 6.2)[1], 1.6);
    addLantern(chunk, wp(9.9, 6.2)[0], wp(9.9, 6.2)[1], 1.6);

    // Knight's forward scouting hideout (snowy rock + snow mound + pine tree)
    chunk.rocksMedium.push({ x: wp(7.2, 8.1)[0], y: 0, z: wp(7.2, 8.1)[1], rotY: zc.rotY + 0.3, scale: 1.45 });
    chunk.snowPile.push({ x: wp(5.8, 8.3)[0], y: 0, z: wp(5.8, 8.3)[1], rotY: zc.rotY - 0.5, scale: 1.25 });
    addPine(chunk, rng, wp(8.8, 8.6)[0], wp(8.8, 8.6)[1], 1.9);
  }

  // 3B. FESTIVE REINDEER SLEIGH RUNWAY & SNOWMAN GARDEN (hosts the live Flying Reindeer Sleigh!)
  let sleighHome = { x: decorSlot.x, y: 0, z: decorSlot.z, yaw: decorSlot.rotY };
  {
    const dc = decorSlot;
    const fx = Math.sin(dc.rotY);
    const fz = Math.cos(dc.rotY);
    const rx = Math.cos(dc.rotY);
    const rz = -Math.sin(dc.rotY);
    const wp = (dx: number, dz: number): [number, number] => [
      dc.x + dx * rx + dz * fx,
      dc.z + dx * rz + dz * fz,
    ];

    // Live FlyingReindeerSleigh parks cleanly at the center facing straight out down the wide avenue!
    const [shx, shz] = wp(0, -0.6);
    sleighHome = { x: shx, y: 0, z: shz, yaw: dc.rotY };

    // Cheerful Snowman duo & Nutcracker honor guards framing the runway
    const [sm1x, sm1z] = wp(-4.4, -2.4);
    const [sm2x, sm2z] = wp(4.4, -2.2);
    chunk.snowmanHat.push({ x: sm1x, y: 0, z: sm1z, rotY: dc.rotY + 0.4, scale: 1.65 });
    chunk.snowman.push({ x: sm2x, y: 0, z: sm2z, rotY: dc.rotY - 0.4, scale: 1.55 });
    const [n1x, n1z] = wp(-4.8, 3.4);
    const [n2x, n2z] = wp(4.8, 3.4);
    chunk.nutcracker.push({ x: n1x, y: 0, z: n1z, rotY: dc.rotY + 0.2, scale: 1.65 });
    chunk.nutcracker.push({ x: n2x, y: 0, z: n2z, rotY: dc.rotY - 0.2, scale: 1.65 });

    // Cozy wooden park benches, flanking runway lanterns (clear center takeoff lane & flanking rail lanes!), fairy garland & pines
    const [b1x, b1z] = wp(-5.8, 0.5);
    const [b2x, b2z] = wp(5.8, 0.5);
    chunk.bench.push({ x: b1x, y: 0, z: b1z, rotY: dc.rotY + Math.PI / 2, scale: 1.5 });
    chunk.bench.push({ x: b2x, y: 0, z: b2z, rotY: dc.rotY - Math.PI / 2, scale: 1.5 });
    addLantern(chunk, wp(-5.8, -3.6)[0], wp(-5.8, -3.6)[1], 1.6);
    addLantern(chunk, wp(5.8, -3.6)[0], wp(5.8, -3.6)[1], 1.6);
    addLantern(chunk, wp(-5.8, 5.2)[0], wp(-5.8, 5.2)[1], 1.55);
    addLantern(chunk, wp(5.8, 5.2)[0], wp(5.8, 5.2)[1], 1.55);
    chunk.lightsColored.push({ x: wp(0, -3.6)[0], y: 2.75, z: wp(0, -3.6)[1], rotY: dc.rotY, scale: 11.2 });
    addPine(chunk, rng, wp(-2.2, -3.5)[0], wp(-2.2, -3.5)[1], 2.15);
    addPine(chunk, rng, wp(0, -3.6)[0], wp(0, -3.6)[1], 2.45);
    addPine(chunk, rng, wp(2.2, -3.5)[0], wp(2.2, -3.5)[1], 2.15);
    chunk.beings.push({
      id: 'garden_deer_0',
      kind: 'pet',
      species: 'deer',
      x: wp(3.2, 3.2)[0],
      z: wp(3.2, 3.2)[1],
      patrolRadius: 2.0,
      rotY: dc.rotY,
    });
  }

  // 4. ZONE B — GÓC NHÀ GỖ MAGE (Mage Corner)
  {
    const zc = zoneCenters.mageCorner;
    const fx = Math.sin(zc.rotY);
    const fz = Math.cos(zc.rotY);
    const rx = Math.cos(zc.rotY);
    const rz = -Math.sin(zc.rotY);
    const wp = (dx: number, dz: number): [number, number] => [
      zc.x + dx * rx + dz * fx,
      zc.z + dx * rz + dz * fz,
    ];

    addCocoaLounge(chunk, zc.x, zc.z, zc.rotY);
    const [gx, gz] = wp(0, -3.7);
    chunk.kkGingerbreadHouse.push({ x: gx, y: 0, z: gz, rotY: zc.rotY, scale: 1.55 });
    const [gmx, gmz] = wp(-2.4, -1.2);
    chunk.kkGingerbreadMan.push({ x: gmx, y: 0, z: gmz, rotY: zc.rotY + 0.3, scale: 1.65 });

    const [l1x, l1z] = wp(-5.8, 3.8);
    const [l2x, l2z] = wp(5.8, 3.8);
    addLantern(chunk, l1x, l1z, 1.55);
    addLantern(chunk, l2x, l2z, 1.55);
    chunk.beings.push({
      id: 'mage_cat_0',
      kind: 'pet',
      species: 'cat',
      x: wp(3.8, 1.6)[0],
      z: wp(3.8, 1.6)[1],
      patrolRadius: 2.0,
      rotY: zc.rotY,
    });
  }

  // 5. ZONE C — TRẠM ĐIỀU PHỐI GA TÀU (Cozy tabletop wooden depot, ZERO ice pond!)
  {
    const zc = zoneCenters.railPond;
    const fx = Math.sin(zc.rotY);
    const fz = Math.cos(zc.rotY);
    const rx = Math.cos(zc.rotY);
    const rz = -Math.sin(zc.rotY);
    const wp = (dx: number, dz: number): [number, number] => [
      zc.x + dx * rx + dz * fx,
      zc.z + dx * rz + dz * fz,
    ];

    // Wooden depot bench set neatly on the snow parallel to the road curb, facing inward toward the avenue
    const [bX, bZ] = wp(5.8, 1.2);
    chunk.bench.push({ x: bX, y: 0, z: bZ, rotY: zc.rotY - Math.PI / 2, scale: 1.55 });
    addLantern(chunk, wp(-5.6, 1.8)[0], wp(-5.6, 1.8)[1], 1.55);
    addLantern(chunk, wp(5.6, 1.8)[0], wp(5.6, 1.8)[1], 1.55);
  }

  // 6. ALL 10 CABINS NEATLY FRAMING THE SCENIC VILLAGE-WEAVING RAILWAY
  const lots: Array<{ x: number; z: number; rotY: number }> = [
    { x: -12.0, z: -13.0, rotY: Math.PI / 2 },
    { x: 12.0, z: -13.0, rotY: -Math.PI / 2 },
    { x: -12.0, z: 13.0, rotY: Math.PI / 2 },
    { x: 12.0, z: 13.0, rotY: -Math.PI / 2 },
    { x: -26.0, z: -15.0, rotY: 0 },
    { x: 26.0, z: -15.0, rotY: 0 },
    { x: -26.0, z: 15.0, rotY: Math.PI },
    { x: 26.0, z: 15.0, rotY: Math.PI },
    { x: -11.5, z: -25.8, rotY: Math.PI / 2 },
    { x: 11.5, z: -25.8, rotY: -Math.PI / 2 },
  ];
  const cabinDoors: CabinDoorPlacement[] = [];
  const greeterVariants: readonly NpcVariant[] = ['soldier', 'maleB', 'mage', 'rogue'];
  lots.forEach((lot, idx) => {
    const archetype = pick(rng, CABIN_TYPES);
    placeCabin(chunk, rng, archetype, lot.x, lot.z, lot.rotY);

    const [dlx, dlz] = CABIN_DOOR_LOCAL[archetype];
    const lx = dlx * CABIN_SCALE;
    const lz = dlz * CABIN_SCALE;
    const c = Math.cos(lot.rotY);
    const s = Math.sin(lot.rotY);
    cabinDoors.push({
      id: `cabin_door_${idx}`,
      cabinIdx: idx,
      x: lot.x + lx * c + lz * s,
      z: lot.z - lx * s + lz * c,
      rotY: lot.rotY,
      archetype,
      greeterVariant: greeterVariants[idx % greeterVariants.length],
      greeterPaletteSlot: idx % 2,
    });
  });

  // Perimeter pines strictly OUTSIDE the scenic railway loop and NE Snowfield Boss Arena!
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2;
    const dist = 38.5 + rng() * 3.8;
    const tx = Math.cos(a) * dist;
    const tz = Math.sin(a) * dist;
    if (tx > -36.0 && tx < 36.0 && tz > -37.0 && tz < 23.8) continue;
    if (tx > 20.5 && tz < -18.5) continue;
    if (Math.abs(tx) < 7 && tz > 16) continue;
    addPine(chunk, rng, tx, tz, range(rng, 2.0, 2.9));
  }

  // Village residents positioned on wide-open avenues & plaza margins (strictly clear of all 10 cabin footprints!)
  chunk.beings.push(
    { id: 'plaza_npc_0', kind: 'npc', npcVariant: pick(rng, ALL_NPCS), x: -5.2, z: -7.0, patrolRadius: 1.4, rotY: 0.9 },
    { id: 'village_npc_1', kind: 'npc', npcVariant: pick(rng, ALL_NPCS), x: 11.8, z: 4.2, patrolRadius: 1.5, rotY: -0.6 },
    { id: 'village_npc_2', kind: 'npc', npcVariant: pick(rng, ALL_NPCS), x: -11.8, z: -4.2, patrolRadius: 1.5, rotY: 1.4 },
    { id: 'plaza_pet_0', kind: 'pet', species: pick(rng, ['bunny', 'dog']), x: 4.8, z: 6.8, patrolRadius: 1.6, rotY: -0.7 },
    { id: 'plaza_pet_1', kind: 'pet', species: pick(rng, ['deer', 'fox']), x: -7.0, z: 3.8, patrolRadius: 1.6, rotY: 0.5 },
    { id: 'plaza_pet_2', kind: 'pet', species: 'penguin', x: 5.2, z: -6.8, patrolRadius: 1.5, rotY: 1.8 },
    { id: 'village_pet_3', kind: 'pet', species: 'polar', x: -12.2, z: 4.2, patrolRadius: 1.5, rotY: -1.1 }
  );

  appendPropColliders(chunk);

  return {
    seed,
    companionSpecies,
    zoneCenters,
    sleighHome,
    stationPos: STATION_POS,
    cabinDoors,
    chunk,
  };
}
