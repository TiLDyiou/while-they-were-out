import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CABIN_SCALE, type CabinArchetypeId } from '../config/world';

export interface CabinParts {
  wall: THREE.BufferGeometry;
  wallWreath: THREE.BufferGeometry;
  wallRoof: THREE.BufferGeometry;
  door: THREE.BufferGeometry;
  overhangDoor: THREE.BufferGeometry;
  windowA: THREE.BufferGeometry;
  windowB: THREE.BufferGeometry;
  windowC: THREE.BufferGeometry;
  windowLarge: THREE.BufferGeometry;
  cornerLogs: THREE.BufferGeometry;
  roofSnow: THREE.BufferGeometry;
  roofSnowChimney: THREE.BufferGeometry;
  roofSnowDormer: THREE.BufferGeometry;
}

export interface BuiltCabinArchetype {
  shell: THREE.BufferGeometry;
}

const KEEP_ATTRS = ['position', 'normal', 'uv'] as const;

function normalizeForMerge(raw: THREE.BufferGeometry, matrix?: THREE.Matrix4): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  for (const key of Object.keys(g.attributes)) {
    if (!KEEP_ATTRS.includes(key as (typeof KEEP_ATTRS)[number])) {
      g.deleteAttribute(key);
    }
  }
  if (!g.attributes.normal) {
    g.computeVertexNormals();
  }
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (matrix) {
    g.applyMatrix4(matrix);
  }
  return g;
}

export function extractMergedGeometry(
  scene: THREE.Object3D,
  excludeName?: string
): THREE.BufferGeometry {
  scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  scene.traverse((obj) => {
    if (excludeName && obj.name === excludeName) return;
    if (obj instanceof THREE.Mesh && obj.geometry) {
      parts.push(normalizeForMerge(obj.geometry, obj.matrixWorld));
    }
  });
  if (parts.length === 0) {
    throw new Error('No mesh geometry found in GLB scene');
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) {
    throw new Error('Failed to merge GLB geometries');
  }
  merged.computeBoundingSphere();
  return merged;
}

export interface SplitKayKitAsset {
  body: THREE.BufferGeometry;
  glow: THREE.BufferGeometry | null;
  bodyMat: THREE.MeshStandardMaterial;
  glowMat: THREE.MeshBasicMaterial | null;
}

export function extractSplitKayKitGeometry(scene: THREE.Object3D): SplitKayKitAsset {
  scene.updateMatrixWorld(true);
  const bodyParts: THREE.BufferGeometry[] = [];
  const glowParts: THREE.BufferGeometry[] = [];
  let bodyMat: THREE.MeshStandardMaterial | null = null;
  let glowTex: THREE.Texture | null = null;

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const mat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as THREE.MeshStandardMaterial | undefined;
    const isGlow = !!mat?.name?.toLowerCase().includes('glow');
    const norm = normalizeForMerge(obj.geometry, obj.matrixWorld);
    if (isGlow) {
      glowParts.push(norm);
      if (!glowTex && mat?.map) glowTex = mat.map;
    } else {
      bodyParts.push(norm);
      if (!bodyMat && mat instanceof THREE.MeshStandardMaterial) {
        bodyMat = mat.clone();
      }
    }
  });

  if (bodyParts.length === 0) {
    throw new Error('No body mesh geometry found in KayKit GLTF scene');
  }
  const body = mergeGeometries(bodyParts, false);
  bodyParts.forEach((g) => g.dispose());
  if (!body) throw new Error('Failed to merge KayKit body geometry');
  body.computeBoundingSphere();

  let glow: THREE.BufferGeometry | null = null;
  if (glowParts.length > 0) {
    glow = mergeGeometries(glowParts, false);
    glowParts.forEach((g) => g.dispose());
    glow?.computeBoundingSphere();
  }

  const finalBodyMat =
    bodyMat ?? new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0.02 });
  finalBodyMat.roughness = 0.82;
  finalBodyMat.metalness = 0.03;

  const glowMat = glow
    ? new THREE.MeshBasicMaterial({
        map: glowTex ?? finalBodyMat.map,
        color: new THREE.Color(1.9, 1.8, 1.55),
        toneMapped: false,
      })
    : null;

  return { body, glow, bodyMat: finalBodyMat, glowMat };
}

/**
 * Scales the Y component of 'root.position' keyframes in cloned animation clips
 * so characters and pets move smoothly without unnatural hopping/bouncing.
 */
export function sanitizeRootBounce(
  clips: THREE.AnimationClip[],
  yScales: Record<string, number>
): THREE.AnimationClip[] {
  return clips.map((clip) => {
    const scaleY = yScales[clip.name];
    if (scaleY === undefined) return clip;
    const cloned = clip.clone();
    for (const track of cloned.tracks) {
      if (track.name === 'root.position' || track.name.endsWith('.root.position')) {
        const vals = track.values;
        for (let i = 1; i < vals.length; i += 3) {
          vals[i] *= scaleY;
        }
      }
    }
    return cloned;
  });
}

export function findFirstMaterial(scene: THREE.Object3D): THREE.MeshStandardMaterial {
  let mat: THREE.MeshStandardMaterial | null = null;
  scene.traverse((obj) => {
    if (mat || !(obj instanceof THREE.Mesh)) return;
    const candidate = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (candidate instanceof THREE.MeshStandardMaterial) {
      mat = candidate.clone();
    }
  });
  if (!mat) {
    return new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0.0 });
  }
  const result = mat as THREE.MeshStandardMaterial;
  result.roughness = 0.88;
  result.metalness = 0.02;
  return result;
}

interface PlacedPart {
  geo: THREE.BufferGeometry;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

function assembleParts(list: PlacedPart[], scale: number): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);

  const geos = list.map((item) => {
    p.set(item.x, item.y, item.z);
    q.setFromAxisAngle(yAxis, item.rotY);
    m.compose(p, q, s);
    return normalizeForMerge(item.geo, m);
  });

  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  if (!merged) {
    throw new Error('Failed to merge modular cabin pieces');
  }
  merged.scale(scale, scale, scale);
  merged.computeBoundingSphere();
  return merged;
}

function pushWallRing(
  out: PlacedPart[],
  parts: CabinParts,
  W: number,
  D: number,
  floorY: number,
  chooseFront: (ix: number) => THREE.BufferGeometry,
  chooseBack: (ix: number) => THREE.BufferGeometry,
  chooseRight: (iz: number) => THREE.BufferGeometry,
  chooseLeft: (iz: number) => THREE.BufferGeometry
) {
  const xMax = (W - 1) / 2;
  const zMax = (D - 1) / 2;

  for (let ix = 0; ix < W; ix++) {
    const x = ix - xMax;
    out.push({ geo: chooseFront(ix), x, y: floorY, z: zMax, rotY: 0 });
    out.push({ geo: chooseBack(ix), x, y: floorY, z: -zMax, rotY: Math.PI });
  }
  for (let iz = 0; iz < D; iz++) {
    const z = iz - zMax;
    out.push({ geo: chooseRight(iz), x: xMax, y: floorY, z, rotY: Math.PI / 2 });
    out.push({ geo: chooseLeft(iz), x: -xMax, y: floorY, z, rotY: -Math.PI / 2 });
  }

  // Verified corner-log positions wrapping all four wall junctions.
  out.push({ geo: parts.cornerLogs, x: -xMax, y: floorY, z: zMax, rotY: 0 });
  out.push({ geo: parts.cornerLogs, x: -xMax, y: floorY, z: -zMax, rotY: -Math.PI / 2 });
  out.push({ geo: parts.cornerLogs, x: xMax, y: floorY, z: -zMax, rotY: Math.PI });
  out.push({ geo: parts.cornerLogs, x: xMax, y: floorY, z: zMax, rotY: Math.PI / 2 });
}

function pushRoofRidgeX(
  out: PlacedPart[],
  parts: CabinParts,
  W: number,
  yRoof: number,
  chimneyBay: number,
  dormerCenter: boolean
) {
  const xMax = (W - 1) / 2;
  for (let ix = 0; ix < W; ix++) {
    const x = ix - xMax;
    const zOffset = (ix % 2) * 0.004;
    out.push({ geo: parts.roofSnow, x, y: yRoof + zOffset, z: 0.5, rotY: -Math.PI / 2 });
    out.push({
      geo: ix === chimneyBay ? parts.roofSnowChimney : parts.roofSnow,
      x,
      y: yRoof + zOffset,
      z: -0.5,
      rotY: Math.PI / 2,
    });
  }
  if (dormerCenter) {
    out.push({ geo: parts.roofSnowDormer, x: 0, y: yRoof + 0.01, z: 0.5, rotY: 0 });
  }
  // Right gable (+X = +W/2)
  out.push({ geo: parts.wallRoof, x: xMax, y: yRoof, z: -0.5, rotY: Math.PI / 2 });
  out.push({ geo: parts.wallRoof, x: xMax + 1, y: yRoof, z: 0.5, rotY: -Math.PI / 2 });
  // Left gable (-X = -W/2)
  out.push({ geo: parts.wallRoof, x: -xMax, y: yRoof, z: 0.5, rotY: -Math.PI / 2 });
  out.push({ geo: parts.wallRoof, x: -xMax - 1, y: yRoof, z: -0.5, rotY: Math.PI / 2 });
}

function pushRoofRidgeZ(
  out: PlacedPart[],
  parts: CabinParts,
  D: number,
  yRoof: number,
  chimneyBay: number
) {
  const zMax = (D - 1) / 2;
  for (let iz = 0; iz < D; iz++) {
    const z = iz - zMax;
    const yEps = (iz % 2) * 0.004;
    out.push({
      geo: iz === chimneyBay ? parts.roofSnowChimney : parts.roofSnow,
      x: 0.5,
      y: yRoof + yEps,
      z,
      rotY: 0,
    });
    out.push({ geo: parts.roofSnow, x: -0.5, y: yRoof + yEps, z, rotY: Math.PI });
  }
  // Front gable (+Z = +D/2) facing road
  out.push({ geo: parts.wallRoof, x: 0.5, y: yRoof, z: zMax, rotY: 0 });
  out.push({ geo: parts.wallRoof, x: -0.5, y: yRoof, z: zMax + 1, rotY: Math.PI });
  // Back gable (-Z = -D/2)
  out.push({ geo: parts.wallRoof, x: -0.5, y: yRoof, z: -zMax, rotY: Math.PI });
  out.push({ geo: parts.wallRoof, x: 0.5, y: yRoof, z: -zMax - 1, rotY: 0 });
}

export function buildCabinArchetypes(
  parts: CabinParts
): Record<CabinArchetypeId, BuiltCabinArchetype> {
  // 1. cottage_2x2
  const cottageParts: PlacedPart[] = [];
  pushWallRing(
    cottageParts,
    parts,
    2,
    2,
    0,
    (ix) => (ix === 0 ? parts.overhangDoor : parts.windowA),
    (ix) => (ix === 0 ? parts.windowB : parts.wallWreath),
    (iz) => (iz === 0 ? parts.windowA : parts.wall),
    (iz) => (iz === 1 ? parts.windowC : parts.wall)
  );
  pushRoofRidgeX(cottageParts, parts, 2, 1, 1, false);

  // 2. cabin_3x2
  const cabin3Parts: PlacedPart[] = [];
  pushWallRing(
    cabin3Parts,
    parts,
    3,
    2,
    0,
    (ix) => (ix === 1 ? parts.overhangDoor : ix === 0 ? parts.windowLarge : parts.windowA),
    (ix) => (ix === 1 ? parts.windowB : ix === 0 ? parts.wallWreath : parts.windowC),
    (iz) => (iz === 0 ? parts.windowA : parts.wall),
    (iz) => (iz === 1 ? parts.windowB : parts.wall)
  );
  pushRoofRidgeX(cabin3Parts, parts, 3, 1, 2, true);

  // 3. lodge_3x2 (2-story)
  const lodgeParts: PlacedPart[] = [];
  pushWallRing(
    lodgeParts,
    parts,
    3,
    2,
    0,
    (ix) => (ix === 1 ? parts.overhangDoor : ix === 0 ? parts.windowLarge : parts.windowLarge),
    (ix) => (ix === 1 ? parts.windowA : parts.windowB),
    (iz) => (iz === 0 ? parts.windowB : parts.wallWreath),
    (iz) => (iz === 1 ? parts.windowC : parts.wall)
  );
  pushWallRing(
    lodgeParts,
    parts,
    3,
    2,
    1,
    (ix) => (ix === 1 ? parts.windowC : ix === 0 ? parts.windowA : parts.windowB),
    (ix) => (ix === 1 ? parts.wallWreath : parts.windowA),
    (iz) => (iz === 0 ? parts.windowC : parts.windowA),
    (iz) => (iz === 1 ? parts.windowB : parts.wall)
  );
  pushRoofRidgeX(lodgeParts, parts, 3, 2, 0, false);

  // 4. chalet_2x3 (deep, gable faces road +Z)
  const chaletParts: PlacedPart[] = [];
  pushWallRing(
    chaletParts,
    parts,
    2,
    3,
    0,
    (ix) => (ix === 0 ? parts.door : parts.windowLarge),
    (ix) => (ix === 0 ? parts.windowB : parts.wallWreath),
    (iz) => (iz === 1 ? parts.windowC : parts.windowA),
    (iz) => (iz === 1 ? parts.wallWreath : parts.windowB)
  );
  pushRoofRidgeZ(chaletParts, parts, 3, 1, 1);

  return {
    cottage_2x2: { shell: assembleParts(cottageParts, CABIN_SCALE) },
    cabin_3x2: { shell: assembleParts(cabin3Parts, CABIN_SCALE) },
    lodge_3x2: { shell: assembleParts(lodgeParts, CABIN_SCALE) },
    chalet_2x3: { shell: assembleParts(chaletParts, CABIN_SCALE) },
  };
}

export function createRadialGlowTexture(
  innerColor: string,
  outerColor: string
): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerColor);
  grad.addColorStop(0.45, outerColor);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(235,244,255,0.8)');
  grad.addColorStop(1, 'rgba(235,244,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
