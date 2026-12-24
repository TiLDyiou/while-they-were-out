import type { InstanceTransform } from './chunkGenerator';

/**
 * Single source of truth for the Scenic Village-Weaving Closed-Loop Railway.
 * Instead of a plain outer rectangle, this 12-curve, 4-S-bend route weaves right
 * through all 4 residential neighborhoods so the gift train passes every single house!
 *
 * Geometry at KayKit track scale = 2.0:
 * - tracks_straight: 2.0m along local Z (rotY=0 -> N/S, rotY=PI/2 -> E/W)
 * - tracks_straight_station: 6.0m along local Z
 * - tracks_curve: quarter circle R = 4.0m in local (+X, +Z) quadrant
 */
export const RAIL_MAX_Z = 20;
export const RAIL_CORNER_R = 4;
export const RAIL_SCALE = 2.0;

type RailSegment =
  | {
      kind: 'straight';
      x0: number;
      z0: number;
      x1: number;
      z1: number;
      length: number;
    }
  | {
      kind: 'arc';
      cx: number;
      cz: number;
      r: number;
      startAngle: number;
      endAngle: number; // +PI/2 (clockwise in x-z) or -PI/2 (counter-clockwise)
      curveRotY: number; // exact KayKit tracks_curve rotY for this quadrant
      length: number;
    };

const R = RAIL_CORNER_R;
const ARC_LEN = (Math.PI * R) / 2;

function lineSeg(x0: number, z0: number, x1: number, z1: number): RailSegment {
  return { kind: 'straight', x0, z0, x1, z1, length: Math.hypot(x1 - x0, z1 - z0) };
}

function arcSeg(
  cx: number,
  cz: number,
  startAngle: number,
  endAngle: number,
  curveRotY: number
): RailSegment {
  return { kind: 'arc', cx, cz, r: R, startAngle, endAngle, curveRotY, length: ARC_LEN };
}

/**
 * 12-curve symmetric meandering closed loop starting at South Station (0, +20) heading East (+X):
 * - South Station (0,20) -> SE inner cabin -> SE alley between inner & outer cabins ->
 *   SE avenue -> East scenic behind East Zone -> NE avenue -> NE alley between cabins ->
 *   North scenic past north cabins -> NW alley -> NW avenue -> West scenic -> SW avenue ->
 *   SW alley -> South-West inner cabin -> back into South Station (0,20)!
 */
const LOOP_SEGMENTS: readonly RailSegment[] = [
  // 1. South-East straight from Station (0, 20) to (15, 20)
  lineSeg(0, 20, 15, 20),
  // 2. Curve 1: SE-inner (15,20) -> (19,16) around (15,16) [+X,+Z]
  arcSeg(15, 16, Math.PI / 2, 0, 0),
  // 3. SE Alley straight (19, 16) -> (19, 12) between SE inner & outer cabins
  lineSeg(19, 16, 19, 12),
  // 4. Curve 2: SE-alley-turn (19,12) -> (23,8) around (23,12) [-X,-Z]
  arcSeg(23, 12, Math.PI, Math.PI * 1.5, Math.PI),
  // 5. SE Avenue straight (23, 8) -> (29, 8)
  lineSeg(23, 8, 29, 8),
  // 6. Curve 3: E-south-outer (29,8) -> (33,4) around (29,4) [+X,+Z]
  arcSeg(29, 4, Math.PI / 2, 0, 0),
  // 7. East Scenic straight (33, 4) -> (33, -4)
  lineSeg(33, 4, 33, -4),
  // 8. Curve 4: E-north-outer (33,-4) -> (29,-8) around (29,-4) [+X,-Z]
  arcSeg(29, -4, 0, -Math.PI / 2, Math.PI / 2),
  // 9. NE Avenue straight (29, -8) -> (23, -8)
  lineSeg(29, -8, 23, -8),
  // 10. Curve 5: NE-alley-turn (23,-8) -> (19,-12) around (23,-12) [-X,+Z]
  arcSeg(23, -12, Math.PI / 2, Math.PI, -Math.PI / 2),
  // 11. NE Alley straight (19, -12) -> (19, -30) between NE inner/outer & north cabins
  lineSeg(19, -12, 19, -30),
  // 12. Curve 6: NE-top (19,-30) -> (15,-34) around (15,-30) [+X,-Z]
  arcSeg(15, -30, 0, -Math.PI / 2, Math.PI / 2),
  // 13. North Scenic straight (15, -34) -> (-15, -34)
  lineSeg(15, -34, -15, -34),
  // 14. Curve 7: NW-top (-15,-34) -> (-19,-30) around (-15,-30) [-X,-Z]
  arcSeg(-15, -30, -Math.PI / 2, -Math.PI, Math.PI),
  // 15. NW Alley straight (-19, -30) -> (-19, -12) between NW inner/outer & north cabins
  lineSeg(-19, -30, -19, -12),
  // 16. Curve 8: NW-alley-turn (-19,-12) -> (-23,-8) around (-23,-12) [+X,+Z]
  arcSeg(-23, -12, 0, Math.PI / 2, 0),
  // 17. NW Avenue straight (-23, -8) -> (-29, -8)
  lineSeg(-23, -8, -29, -8),
  // 18. Curve 9: W-north-outer (-29,-8) -> (-33,-4) around (-29,-4) [-X,-Z]
  arcSeg(-29, -4, -Math.PI / 2, -Math.PI, Math.PI),
  // 19. West Scenic straight (-33, -4) -> (-33, 4)
  lineSeg(-33, -4, -33, 4),
  // 20. Curve 10: W-south-outer (-33,4) -> (-29,8) around (-29,4) [-X,+Z]
  arcSeg(-29, 4, Math.PI, Math.PI / 2, -Math.PI / 2),
  // 21. SW Avenue straight (-29, 8) -> (-23, 8)
  lineSeg(-29, 8, -23, 8),
  // 22. Curve 11: SW-alley-turn (-23,8) -> (-19,12) around (-23,12) [+X,-Z]
  arcSeg(-23, 12, -Math.PI / 2, 0, Math.PI / 2),
  // 23. SW Alley straight (-19, 12) -> (-19, 16) between SW inner & outer cabins
  lineSeg(-19, 12, -19, 16),
  // 24. Curve 12: SW-inner (-19,16) -> (-15,20) around (-15,16) [-X,+Z]
  arcSeg(-15, 16, Math.PI, Math.PI / 2, -Math.PI / 2),
  // 25. South-West straight (-15, 20) back to Station (0, 20)
  lineSeg(-15, 20, 0, 20),
];

export let RAIL_TOTAL_LENGTH = LOOP_SEGMENTS.reduce((sum, seg) => sum + seg.length, 0);
let activeSegments: readonly RailSegment[] = LOOP_SEGMENTS;
let activeCustomGridCells: Array<[number, number]> | null = null;

export const RAIL_GRID_CELL = 4;
export const RAIL_GRID_MIN_X = -8;
export const RAIL_GRID_MAX_X = 8;
export const RAIL_GRID_MIN_Z = -9;
export const RAIL_GRID_MAX_Z = 5;
export const RAIL_STATION_CELL: readonly [number, number] = [0, 5];
export const RAIL_START_CELL: readonly [number, number] = [1, 5];
export const RAIL_END_CELL: readonly [number, number] = [-1, 5];
export const RAIL_MAX_BUDGET = 60;
const RAIL_BUDGET_MARGIN = 6;
/** Any pure-snow rail tile within 9.0m of a cabin's center cleanly serves that house. */
export const CABIN_SERVE_RADIUS = 9.0;

let activeRailBudget = RAIL_MAX_BUDGET;
let guaranteedRailSolution: Array<[number, number]> = [];
let activeRailCheckpoints: Array<{ cabinIdx: number; gx: number; gz: number; x: number; z: number }> = [];

export function getRailBudget(): number {
  return activeRailBudget;
}

export function getGuaranteedRailSolution(): ReadonlyArray<readonly [number, number]> {
  return guaranteedRailSolution;
}

export function getActiveRailCheckpoints(): ReadonlyArray<{
  cabinIdx: number;
  gx: number;
  gz: number;
  x: number;
  z: number;
}> {
  if (activeRailCheckpoints.length === 0) {
    activeRailCheckpoints = DEFAULT_RAIL_CHECKPOINTS.map((c) => ({ ...c }));
  }
  return activeRailCheckpoints;
}

export const CABIN_LOT_CENTERS: ReadonlyArray<readonly [number, number]> = [
  [-12.0, -13.0],
  [12.0, -13.0],
  [-12.0, 13.0],
  [12.0, 13.0],
  [-26.0, -15.0],
  [26.0, -15.0],
  [-26.0, 15.0],
  [26.0, 15.0],
  [-11.5, -25.8],
  [11.5, -25.8],
];

/** Front-door aerial gift-drop targets used by FlyingReindeerSleigh during the Finale 10-house delivery. */
export const CABIN_CHECKPOINTS: ReadonlyArray<{
  cabinIdx: number;
  gx: number;
  gz: number;
  x: number;
  z: number;
  doorRotY: number;
}> = [
  { cabinIdx: 0, gx: -1, gz: -3, x: -4, z: -12, doorRotY: Math.PI / 2 },
  { cabinIdx: 1, gx: 1, gz: -3, x: 4, z: -12, doorRotY: -Math.PI / 2 },
  { cabinIdx: 2, gx: -1, gz: 3, x: -4, z: 12, doorRotY: Math.PI / 2 },
  { cabinIdx: 3, gx: 1, gz: 3, x: 4, z: 12, doorRotY: -Math.PI / 2 },
  { cabinIdx: 4, gx: -6, gz: -2, x: -24, z: -8, doorRotY: 0 },
  { cabinIdx: 5, gx: 6, gz: -2, x: 24, z: -8, doorRotY: 0 },
  { cabinIdx: 6, gx: -6, gz: 2, x: -24, z: 8, doorRotY: Math.PI },
  { cabinIdx: 7, gx: 6, gz: 2, x: 24, z: 8, doorRotY: Math.PI },
  { cabinIdx: 8, gx: -1, gz: -7, x: -4, z: -26, doorRotY: Math.PI / 2 },
  { cabinIdx: 9, gx: 1, gz: -7, x: 4, z: -26, doorRotY: -Math.PI / 2 },
];

/** Pure-snow residential alley fallback rail checkpoints (strictly zero road or plaza contact). */
const DEFAULT_RAIL_CHECKPOINTS: ReadonlyArray<{
  cabinIdx: number;
  gx: number;
  gz: number;
  x: number;
  z: number;
}> = [
  { cabinIdx: 0, gx: -5, gz: -3, x: -20, z: -12 },
  { cabinIdx: 1, gx: 5, gz: -3, x: 20, z: -12 },
  { cabinIdx: 2, gx: -3, gz: 5, x: -12, z: 20 },
  { cabinIdx: 3, gx: 3, gz: 5, x: 12, z: 20 },
  { cabinIdx: 4, gx: -7, gz: -2, x: -28, z: -8 },
  { cabinIdx: 5, gx: 7, gz: -2, x: 28, z: -8 },
  { cabinIdx: 6, gx: -7, gz: 2, x: -28, z: 8 },
  { cabinIdx: 7, gx: 7, gz: 2, x: 28, z: 8 },
  { cabinIdx: 8, gx: -3, gz: -8, x: -12, z: -32 },
  { cabinIdx: 9, gx: 3, gz: -8, x: 12, z: -32 },
];

export const CABIN_GRID_FOOTPRINTS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> =
  CABIN_LOT_CENTERS.map(([cx, cz]) => {
    const out: Array<readonly [number, number]> = [];
    for (let gz = RAIL_GRID_MIN_Z; gz <= RAIL_GRID_MAX_Z; gz++) {
      for (let gx = RAIL_GRID_MIN_X; gx <= RAIL_GRID_MAX_X; gx++) {
        if (Math.abs(gx * RAIL_GRID_CELL - cx) < 5.2 && Math.abs(gz * RAIL_GRID_CELL - cz) < 5.2) {
          out.push([gx, gz]);
        }
      }
    }
    return out;
  });

/**
 * True if grid cell (gx, gz) sits on or overlaps the circular Central Plaza or any of the 4 asphalt avenues/curbs.
 * Railways are strictly planned on pure snow corridors around neighborhoods — never on streets or plaza pavement!
 */
export function isRailOnRoadOrPlaza(gx: number, gz: number): boolean {
  if (gx === 0 && gz === 5) return false; // South Station itself is handled separately
  const wx = gx * RAIL_GRID_CELL;
  const wz = gz * RAIL_GRID_CELL;
  // 1. Central Plaza circle (R = 8.85m) + generous snow buffer
  if (wx * wx + wz * wz <= 11.5 * 11.5) return true;
  // 2. North-South Asphalt Avenue + both curb buffers (z in [-28m .. +16m], x in [-4m .. +4m])
  if (Math.abs(gx) <= 1 && gz >= -7 && gz <= 4) return true;
  // 3. East-West Asphalt Avenue + both curb buffers (x in [-28m .. +28m], z in [-4m .. +4m])
  if (Math.abs(gz) <= 1 && Math.abs(gx) <= 7) return true;
  return false;
}

/**
 * Prevents cramped 2x2 hairpin blisters / back-and-forth S-wiggle clumps so player-built railways
 * always maintain clean, architectural straight lines, 90-degree curves, and smooth lane transitions.
 */
export function wouldFormRailCluster(
  nx: number,
  nz: number,
  occupied: ReadonlySet<string>
): boolean {
  const stationKey = `${RAIL_STATION_CELL[0]},${RAIL_STATION_CELL[1]}`;
  for (const ox of [-1, 0]) {
    for (const oz of [-1, 0]) {
      let count = 0;
      for (const dx of [0, 1]) {
        for (const dz of [0, 1]) {
          const qx = nx + ox + dx;
          const qz = nz + oz + dz;
          if (qx === nx && qz === nz) {
            count += 1;
          } else {
            const k = `${qx},${qz}`;
            if (k === stationKey || occupied.has(k)) count += 1;
          }
        }
      }
      if (count === 4) return true;
    }
  }
  return false;
}

export interface RailObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

let activeObstacleBoxes: readonly RailObstacleBox[] = [];

/**
 * Computes a guaranteed-valid, zero-crossing closed railway loop starting at (1,5),
 * passing through ALL 10 mandatory front-door checkpoints, and closing at (-1,5)
 * on the live obstacle map.
 */
function bfsSegment(
  from: readonly [number, number],
  to: readonly [number, number],
  used: ReadonlySet<string>
): Array<[number, number]> | null {
  const toKey = `${to[0]},${to[1]}`;
  const queue: Array<{ gx: number; gz: number; path: Array<[number, number]> }> = [
    { gx: from[0], gz: from[1], path: [] },
  ];
  const visited = new Set<string>([`${from[0]},${from[1]}`]);
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.gx === to[0] && cur.gz === to[1]) return cur.path;
    const occNow = new Set<string>(used);
    for (const [px, pz] of cur.path) occNow.add(`${px},${pz}`);
    for (const [dx, dz] of dirs) {
      const nx = cur.gx + dx;
      const nz = cur.gz + dz;
      const key = `${nx},${nz}`;
      if (visited.has(key) || isRailCellBlocked(nx, nz) || isRailEdgeBlocked(cur.gx, cur.gz, nx, nz)) continue;
      if (occNow.has(key) && key !== toKey) continue;
      if (wouldFormRailCluster(nx, nz, occNow)) continue;
      visited.add(key);
      queue.push({ gx: nx, gz: nz, path: [...cur.path, [nx, nz]] });
    }
  }
  return null;
}

// 6 distinct aesthetic snow-corridor route templates (100% off all roads, off Central Plaza, zero 2x2 clumps!)
const AESTHETIC_LOOP_TEMPLATES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // T0: Classic Symmetric Village Weave (mirrors Title Screen scenic loop through all 4 snowy residential alleys)
  [[1, 5], [5, 5], [5, 2], [8, 2], [8, -2], [5, -2], [5, -8], [-5, -8], [-5, -2], [-8, -2], [-8, 2], [-5, 2], [-5, 5], [-1, 5]],
  // T1: Grand Northern Snow Panorama along z = -36m
  [[1, 5], [5, 5], [5, 2], [8, 2], [8, -2], [5, -2], [5, -9], [-5, -9], [-5, -2], [-8, -2], [-8, 2], [-5, 2], [-5, 5], [-1, 5]],
  // T2: Far-Northwest Forest Rim sweeping out around NW outer cabin via (-8, -8) -> (-8, -6)
  [[1, 5], [5, 5], [5, 2], [8, 2], [8, -2], [5, -2], [5, -8], [-8, -8], [-8, -6], [-5, -6], [-5, -2], [-8, -2], [-8, 2], [-5, 2], [-5, 5], [-1, 5]],
  // T3: Grand Northwest Panorama sweeping (-8, -9) -> (-8, -6) -> inner NW/SW alleys
  [[1, 5], [5, 5], [5, 2], [8, 2], [8, -2], [5, -2], [5, -9], [-8, -9], [-8, -6], [-5, -6], [-5, -2], [-8, -2], [-8, 2], [-5, 2], [-5, 5], [-1, 5]],
  // T4: Stepped North Snow Terrace ((5, -8) -> (0, -8) -> (0, -9) -> (-5, -9))
  [[1, 5], [5, 5], [5, 2], [8, 2], [8, -2], [5, -2], [5, -8], [0, -8], [0, -9], [-5, -9], [-5, -2], [-8, -2], [-8, 2], [-5, 2], [-5, 5], [-1, 5]],
  // T5: Northwest Mid-Promenade ((-7, -8) -> (-7, -6) -> (-5, -6))
  [[1, 5], [5, 5], [5, 2], [8, 2], [8, -2], [5, -2], [5, -8], [-7, -8], [-7, -6], [-5, -6], [-5, -2], [-8, -2], [-8, 2], [-5, 2], [-5, 5], [-1, 5]],
];

function buildLoopFromWaypoints(
  waypoints: ReadonlyArray<readonly [number, number]>
): Array<[number, number]> | null {
  if (isRailCellBlocked(waypoints[0][0], waypoints[0][1])) return null;
  const path: Array<[number, number]> = [[waypoints[0][0], waypoints[0][1]]];
  const used = new Set<string>([`${waypoints[0][0]},${waypoints[0][1]}`]);
  for (let i = 1; i < waypoints.length; i++) {
    const seg = bfsSegment(waypoints[i - 1], waypoints[i], used);
    if (!seg) return null;
    for (const pt of seg) {
      path.push(pt);
      used.add(`${pt[0]},${pt[1]}`);
    }
  }
  const allNear = CABIN_LOT_CENTERS.every(([cx, cz]) =>
    path.some(([px, pz]) => Math.hypot(px * RAIL_GRID_CELL - cx, pz * RAIL_GRID_CELL - cz) <= CABIN_SERVE_RADIUS)
  );
  return allNear ? path : null;
}

function pickRandomCheckpointsOnLoop(
  loop: ReadonlyArray<readonly [number, number]>
): Array<{ cabinIdx: number; gx: number; gz: number; x: number; z: number }> {
  const blocked = new Set<string>([
    `${RAIL_START_CELL[0]},${RAIL_START_CELL[1]}`,
    `${RAIL_END_CELL[0]},${RAIL_END_CELL[1]}`,
  ]);
  const covered = new Set<number>();
  const out: Array<{ cabinIdx: number; gx: number; gz: number; x: number; z: number }> = [];

  // Process cabins with fewest candidate cells first so every cabin is served on strictly 1 face!
  const cabinOrder = CABIN_LOT_CENTERS.map(([cx, cz], cabinIdx) => {
    const candidates = loop.filter(
      ([gx, gz]) =>
        Math.hypot(gx * RAIL_GRID_CELL - cx, gz * RAIL_GRID_CELL - cz) <= CABIN_SERVE_RADIUS &&
        !blocked.has(`${gx},${gz}`)
    );
    return { cabinIdx, cx, cz, candidates };
  }).sort((a, b) => a.candidates.length - b.candidates.length);

  for (const item of cabinOrder) {
    if (covered.has(item.cabinIdx)) continue;
    // Never place a checkpoint touching any already-covered cabin (guarantees at most 1 face per house!)
    const clean = item.candidates.filter(([gx, gz]) => {
      const wx = gx * RAIL_GRID_CELL;
      const wz = gz * RAIL_GRID_CELL;
      for (const oci of covered) {
        const [ocx, ocz] = CABIN_LOT_CENTERS[oci];
        if (Math.hypot(wx - ocx, wz - ocz) <= CABIN_SERVE_RADIUS) return false;
      }
      return out.every((p) => Math.hypot(wx - p.x, wz - p.z) >= 8.5);
    });
    const pool = clean.length > 0 ? clean : item.candidates;
    if (pool.length === 0) continue;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    const wx = picked[0] * RAIL_GRID_CELL;
    const wz = picked[1] * RAIL_GRID_CELL;
    out.push({
      cabinIdx: item.cabinIdx,
      gx: picked[0],
      gz: picked[1],
      x: wx,
      z: wz,
    });
    // A checkpoint in an alley between two facing houses covers both houses at once -> zero double-face rings!
    CABIN_LOT_CENTERS.forEach(([ocx, ocz], oci) => {
      if (Math.hypot(wx - ocx, wz - ocz) <= CABIN_SERVE_RADIUS) {
        covered.add(oci);
      }
    });
  }
  out.sort((a, b) => a.cabinIdx - b.cabinIdx);
  return out;
}

/**
 * Generates a fresh randomized set of 10 near-house checkpoints (front, side, OR back of each house!)
 * guaranteed to sit on a clean, aesthetic, structure-free closed loop so players can never memorize one map!
 */
export function randomizeRailPuzzle(): void {
  const indices = AESTHETIC_LOOP_TEMPLATES.map((_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  let solution: Array<[number, number]> | null = null;
  for (const idx of indices) {
    solution = buildLoopFromWaypoints(AESTHETIC_LOOP_TEMPLATES[idx]);
    if (solution) break;
  }

  guaranteedRailSolution = solution ?? [];
  if (guaranteedRailSolution.length > 0) {
    activeRailCheckpoints = pickRandomCheckpointsOnLoop(guaranteedRailSolution);
    activeRailBudget = guaranteedRailSolution.length + RAIL_BUDGET_MARGIN;
  } else {
    activeRailCheckpoints = DEFAULT_RAIL_CHECKPOINTS.map((c) => ({ ...c }));
    activeRailBudget = RAIL_MAX_BUDGET;
  }
}

/**
 * Syncs all live world structure colliders from DioramaTown and generates a guaranteed-solvable
 * randomized 10-checkpoint aesthetic railway puzzle!
 */
export function setActiveRailObstacles(boxes: readonly RailObstacleBox[]): void {
  activeObstacleBoxes = boxes;
  randomizeRailPuzzle();
}

/**
 * Fast real-time feasibility check: returns false if the player's current partial path has
 * boxed off any unvisited randomized checkpoint or the return gate (-1, 5).
 */
export function checkRailPathFeasible(
  cells: ReadonlyArray<readonly [number, number]>,
  closed: boolean
): boolean {
  if (cells.length === 0) return true;
  if (closed) return getServedCabinsForPath(cells).every(Boolean);

  const head = cells[cells.length - 1];
  const occupied = new Set(cells.map(([x, z]) => `${x},${z}`));
  const visited = new Set<string>([`${head[0]},${head[1]}`]);
  const distMap = new Map<string, number>([[`${head[0]},${head[1]}`, 0]]);
  const queue: Array<[number, number]> = [[head[0], head[1]]];
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const [cx, cz] = queue.shift()!;
    const cd = distMap.get(`${cx},${cz}`) ?? 0;
    for (const [dx, dz] of dirs) {
      const nx = cx + dx;
      const nz = cz + dz;
      const key = `${nx},${nz}`;
      if (
        visited.has(key) ||
        occupied.has(key) ||
        isRailCellBlocked(nx, nz) ||
        isRailEdgeBlocked(cx, cz, nx, nz) ||
        wouldFormRailCluster(nx, nz, occupied)
      ) {
        continue;
      }
      visited.add(key);
      distMap.set(key, cd + 1);
      queue.push([nx, nz]);
    }
  }

  const endKey = `${RAIL_END_CELL[0]},${RAIL_END_CELL[1]}`;
  if (!occupied.has(endKey) && !visited.has(endKey)) return false;

  const remaining = activeRailBudget - cells.length;
  const endDist = distMap.get(endKey) ?? 0;
  if (!occupied.has(endKey) && endDist > remaining) return false;

  const served = getServedCabinsForPath(cells);
  for (let i = 0; i < activeRailCheckpoints.length; i++) {
    if (served[i]) continue;
    const cp = activeRailCheckpoints[i];
    const cpKey = `${cp.gx},${cp.gz}`;
    if (!visited.has(cpKey)) return false;
    const d = distMap.get(cpKey) ?? 0;
    if (d > remaining) return false;
  }
  return true;
}

export function isRailCellBlocked(gx: number, gz: number): boolean {
  if (gx < RAIL_GRID_MIN_X || gx > RAIL_GRID_MAX_X || gz < RAIL_GRID_MIN_Z || gz > RAIL_GRID_MAX_Z) {
    return true;
  }
  if (gx === 0 && gz === 5) return true; // South Station
  if (isRailOnRoadOrPlaza(gx, gz)) return true; // Strictly forbid ALL asphalt streets, curbs & Central Plaza
  if (gx >= 6 && gz <= -5) return true; // NE Villain Lair + Safe Zone + Combat Perimeter (x >= 21.2, z <= -20.3)
  // Block 1-tile dead-end cul-de-sacs behind outer cabins so players can never trap or lock out inner cabins
  if (Math.abs(gx) >= 2 && Math.abs(gx) <= 4 && gz === -5) return true;
  if (Math.abs(gx) === 8 && gz >= -5 && Math.abs(gz) >= 3) return true;
  for (let i = 0; i < CABIN_GRID_FOOTPRINTS.length; i++) {
    for (const [cx, cz] of CABIN_GRID_FOOTPRINTS[i]) {
      if (cx === gx && cz === gz) return true;
    }
  }
  // Check every existing built structure in the live diorama
  const wx = gx * RAIL_GRID_CELL;
  const wz = gz * RAIL_GRID_CELL;
  const railHalf = 0.85;
  for (let i = 0; i < activeObstacleBoxes.length; i++) {
    const b = activeObstacleBoxes[i];
    if (
      wx + railHalf > b.minX &&
      wx - railHalf < b.maxX &&
      wz + railHalf > b.minZ &&
      wz - railHalf < b.maxZ
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether the full 4m track segment connecting two adjacent grid cells cuts across
 * any road/plaza or fixed obstacle (street lamppost, bench, shelter, house, etc.).
 */
export function isRailEdgeBlocked(ax: number, az: number, bx: number, bz: number): boolean {
  if (isRailOnRoadOrPlaza(ax, az) || isRailOnRoadOrPlaza(bx, bz)) return true;
  const railHalf = 0.85;
  const minX = Math.min(ax, bx) * RAIL_GRID_CELL - railHalf;
  const maxX = Math.max(ax, bx) * RAIL_GRID_CELL + railHalf;
  const minZ = Math.min(az, bz) * RAIL_GRID_CELL - railHalf;
  const maxZ = Math.max(az, bz) * RAIL_GRID_CELL + railHalf;
  for (let i = 0; i < activeObstacleBoxes.length; i++) {
    const b = activeObstacleBoxes[i];
    if (maxX > b.minX && minX < b.maxX && maxZ > b.minZ && minZ < b.maxZ) {
      return true;
    }
  }
  return false;
}

/** Returns boolean[10] indicating which of the 10 randomized near-house checkpoints are crossed by the drawn path. */
export function getServedCabinsForPath(cells: ReadonlyArray<readonly [number, number]>): boolean[] {
  return activeRailCheckpoints.map((cp) => cells.some(([px, pz]) => px === cp.gx && pz === cp.gz));
}

/**
 * Tiny orthogonal BFS (up to maxSteps = 4) connecting the current path head to a nearby
 * target cell swept over by the flying reindeer sleigh, avoiding blocked & already-occupied cells.
 */
export function findShortGridBridge(
  from: readonly [number, number],
  to: readonly [number, number],
  occupied: ReadonlySet<string>,
  maxSteps = 4
): Array<[number, number]> | null {
  if (from[0] === to[0] && from[1] === to[1]) return [];
  const manhattan = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
  if (manhattan > maxSteps) return null;
  if (isRailCellBlocked(to[0], to[1])) return null;
  const toKey = `${to[0]},${to[1]}`;
  if (occupied.has(toKey)) return null;
  if (manhattan === 1 && !isRailEdgeBlocked(from[0], from[1], to[0], to[1])) {
    return wouldFormRailCluster(to[0], to[1], occupied) ? null : [[to[0], to[1]]];
  }

  const queue: Array<{ gx: number; gz: number; path: Array<[number, number]> }> = [
    { gx: from[0], gz: from[1], path: [] },
  ];
  const visited = new Set<string>([`${from[0]},${from[1]}`]);
  const dirs: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.path.length >= maxSteps) continue;
    const occNow = new Set<string>(occupied);
    for (const [px, pz] of cur.path) occNow.add(`${px},${pz}`);
    for (const [dx, dz] of dirs) {
      const nx = cur.gx + dx;
      const nz = cur.gz + dz;
      const key = `${nx},${nz}`;
      if (
        visited.has(key) ||
        occNow.has(key) ||
        isRailCellBlocked(nx, nz) ||
        isRailEdgeBlocked(cur.gx, cur.gz, nx, nz) ||
        wouldFormRailCluster(nx, nz, occNow)
      ) {
        continue;
      }
      const nextPath: Array<[number, number]> = [...cur.path, [nx, nz]];
      if (nx === to[0] && nz === to[1]) return nextPath;
      visited.add(key);
      queue.push({ gx: nx, gz: nz, path: nextPath });
    }
  }
  return null;
}

/**
 * Builds smooth rounded-corner RailSegments (R = 2.0m arcs at 90° turns, straight segments elsewhere)
 * from a closed grid loop starting at South Station (0,5) -> (1,5) -> ... -> (-1,5) -> (0,5).
 */
export function buildSegmentsFromGridLoop(
  userCells: ReadonlyArray<readonly [number, number]>
): { segments: RailSegment[]; totalLength: number } {
  const full: Array<readonly [number, number]> = [[0, 5], ...userCells];
  const n = full.length;
  const segs: RailSegment[] = [];
  const half = RAIL_GRID_CELL * 0.5; // 2.0m

  for (let i = 0; i < n; i++) {
    const prev = full[(i - 1 + n) % n];
    const cur = full[i];
    const next = full[(i + 1) % n];

    const cx = cur[0] * RAIL_GRID_CELL;
    const cz = cur[1] * RAIL_GRID_CELL;
    const inDx = cur[0] - prev[0];
    const inDz = cur[1] - prev[1];
    const outDx = next[0] - cur[0];
    const outDz = next[1] - cur[1];

    const enterX = cx - inDx * half;
    const enterZ = cz - inDz * half;
    const exitX = cx + outDx * half;
    const exitZ = cz + outDz * half;

    if (inDx === outDx && inDz === outDz) {
      segs.push(lineSeg(enterX, enterZ, exitX, exitZ));
    } else {
      // 90-degree rounded corner of radius R = 2.0m inside this 4m x 4m cell!
      const arcCx = cx + (outDx - inDx) * half;
      const arcCz = cz + (outDz - inDz) * half;
      const startAngle = Math.atan2(enterZ - arcCz, enterX - arcCx);
      let endAngle = Math.atan2(exitZ - arcCz, exitX - arcCx);
      let diff = endAngle - startAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      endAngle = startAngle + diff;
      segs.push({
        kind: 'arc',
        cx: arcCx,
        cz: arcCz,
        r: half,
        startAngle,
        endAngle,
        curveRotY: 0,
        length: (Math.PI * half) / 2,
      });
    }
  }
  const totalLength = segs.reduce((s, seg) => s + seg.length, 0);
  return { segments: segs, totalLength };
}

export function sampleSegments(
  segs: readonly RailSegment[],
  totalLen: number,
  distance: number
): { x: number; z: number; rotY: number; tx: number; tz: number } {
  let s = ((distance % totalLen) + totalLen) % totalLen;
  for (const seg of segs) {
    if (s <= seg.length || seg === segs[segs.length - 1]) {
      const u = Math.min(1, Math.max(0, s / seg.length));
      if (seg.kind === 'straight') {
        const x = seg.x0 + (seg.x1 - seg.x0) * u;
        const z = seg.z0 + (seg.z1 - seg.z0) * u;
        const tx = (seg.x1 - seg.x0) / seg.length;
        const tz = (seg.z1 - seg.z0) / seg.length;
        return { x, z, rotY: Math.atan2(tx, tz), tx, tz };
      } else {
        const phi = seg.startAngle + (seg.endAngle - seg.startAngle) * u;
        const x = seg.cx + Math.cos(phi) * seg.r;
        const z = seg.cz + Math.sin(phi) * seg.r;
        const dir = seg.endAngle >= seg.startAngle ? 1 : -1;
        const tx = -Math.sin(phi) * dir;
        const tz = Math.cos(phi) * dir;
        return { x, z, rotY: Math.atan2(tx, tz), tx, tz };
      }
    }
    s -= seg.length;
  }
  return { x: 0, z: RAIL_MAX_Z, rotY: Math.PI / 2, tx: 1, tz: 0 };
}

export function getCustomRailGridCells(): Array<[number, number]> | null {
  return activeCustomGridCells;
}

export function setCustomRailGridPath(userCells: Array<[number, number]> | null) {
  if (!userCells || userCells.length < 4) {
    activeCustomGridCells = null;
    activeSegments = LOOP_SEGMENTS;
    RAIL_TOTAL_LENGTH = LOOP_SEGMENTS.reduce((sum, seg) => sum + seg.length, 0);
  } else {
    activeCustomGridCells = userCells.map(([x, z]) => [x, z]);
    const built = buildSegmentsFromGridLoop(activeCustomGridCells);
    activeSegments = built.segments;
    RAIL_TOTAL_LENGTH = built.totalLength;
  }
  // Recompute delivery stop arc-lengths along the active loop so the train delivers to all 10 houses!
  GIFT_DELIVERY_STOPS = CABIN_DELIVERY_YARDS.map((h) => ({
    id: h.id,
    cabinIdx: h.cabinIdx,
    s: findClosestLoopS(h.x, h.z),
    targetX: h.x,
    targetZ: h.z,
  }));
}

export interface GiftDeliveryStop {
  id: string;
  cabinIdx: number;
  s: number;
  targetX: number;
  targetZ: number;
}

/**
 * Generates all static instanced track pieces directly from LOOP_SEGMENTS,
 * omitting only the South Station span ([-3, +3] at z=20).
 */
export function buildMapWideRailwayInstances(): {
  straights: InstanceTransform[];
  curves: InstanceTransform[];
  stations: InstanceTransform[];
} {
  const straights: InstanceTransform[] = [];
  const curves: InstanceTransform[] = [];
  const trackY = 0.045;
  const stations: InstanceTransform[] = [
    { x: 0, y: trackY, z: RAIL_MAX_Z, rotY: Math.PI / 2, scale: RAIL_SCALE },
  ];

  for (const seg of LOOP_SEGMENTS) {
    if (seg.kind === 'arc') {
      curves.push({ x: seg.cx, y: trackY, z: seg.cz, rotY: seg.curveRotY, scale: RAIL_SCALE });
      continue;
    }

    // Trim South Station footprint (x in [-3, +3] at z = RAIL_MAX_Z) cleanly so every straight span is an exact multiple of 2m
    let x0 = seg.x0;
    const z0 = seg.z0;
    let x1 = seg.x1;
    const z1 = seg.z1;
    if (z0 === RAIL_MAX_Z && z1 === RAIL_MAX_Z) {
      if (x0 === 0 && x1 > 3) x0 = 3;
      if (x1 === 0 && x0 < -3) x1 = -3;
    }

    const dx = x1 - x0;
    const dz = z1 - z0;
    const segLen = Math.hypot(dx, dz);
    const horiz = Math.abs(dx) > Math.abs(dz);
    const rotY = horiz ? Math.PI / 2 : 0;

    // Step along segment in exact 2.0m increments (tile centers at +1, +3, +5...)
    const count = Math.round(segLen / 2);
    const stepX = dx / count;
    const stepZ = dz / count;

    for (let i = 0; i < count; i++) {
      const mx = Math.round(x0 + stepX * (i + 0.5));
      const mz = Math.round(z0 + stepZ * (i + 0.5));
      straights.push({ x: mx, y: trackY, z: mz, rotY, scale: RAIL_SCALE });
    }
  }

  return { straights, curves, stations };
}

/**
 * Samples exact position & forward heading along the 12-curve village-weaving loop.
 */
export function sampleRailLoop(distance: number): {
  x: number;
  z: number;
  rotY: number;
  tx: number;
  tz: number;
} {
  return sampleSegments(activeSegments, RAIL_TOTAL_LENGTH, distance);
}

/** Finds closest arc-length `s` along the railway to a cabin so gifts launch cleanly onto its yard. */
function findClosestLoopS(targetX: number, targetZ: number): number {
  let bestS = 0;
  let bestD2 = Infinity;
  const steps = 400;
  for (let i = 0; i < steps; i++) {
    const s = (i / steps) * RAIL_TOTAL_LENGTH;
    const pt = sampleRailLoop(s);
    const d2 = (pt.x - targetX) ** 2 + (pt.z - targetZ) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      bestS = s;
    }
  }
  return bestS;
}

/**
 * All 10 village cabins now sit directly alongside the meandering railway!
 * `cabinIdx` matches the exact `lots` order (0..9) in dioramaGenerator.ts.
 */
const CABIN_DELIVERY_YARDS: ReadonlyArray<{ id: string; cabinIdx: number; x: number; z: number }> = [
  { id: 'house_se_inner', cabinIdx: 3, x: 12.0, z: 16.4 },
  { id: 'house_se_outer', cabinIdx: 7, x: 24.5, z: 11.4 },
  { id: 'house_ne_outer', cabinIdx: 5, x: 24.5, z: -11.4 },
  { id: 'house_ne_inner', cabinIdx: 1, x: 15.2, z: -13.0 },
  { id: 'house_ne_north', cabinIdx: 9, x: 12.0, z: -29.2 },
  { id: 'house_nw_north', cabinIdx: 8, x: -12.0, z: -29.2 },
  { id: 'house_nw_inner', cabinIdx: 0, x: -15.2, z: -13.0 },
  { id: 'house_nw_outer', cabinIdx: 4, x: -24.5, z: -11.4 },
  { id: 'house_sw_outer', cabinIdx: 6, x: -24.5, z: 11.4 },
  { id: 'house_sw_inner', cabinIdx: 2, x: -12.0, z: 16.4 },
];

export let GIFT_DELIVERY_STOPS: readonly GiftDeliveryStop[] = CABIN_DELIVERY_YARDS.map((h) => ({
  id: h.id,
  cabinIdx: h.cabinIdx,
  s: findClosestLoopS(h.x, h.z),
  targetX: h.x,
  targetZ: h.z,
}));
