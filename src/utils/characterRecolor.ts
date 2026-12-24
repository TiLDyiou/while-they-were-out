import * as THREE from 'three';
import type { NpcVariant } from '../config/world';

type RGB = [number, number, number];
type SwatchPatch = Record<string, RGB>; // key = `${col}_${row}` in KayKit's 8x4 palette

/**
 * Winter holiday recolor palettes for duplicate KayKit character models.
 * Skin cell (0,0) and eyes cell (2,0) are NEVER modified.
 * Hair cell (1,0) and outfit cells (row 1 & row 2) are recolored cleanly while preserving shading.
 */
const WINTER_VARIANTS: Record<NpcVariant, readonly SwatchPatch[]> = {
  soldier: [
    // Variant 1: Winter Pine-Green & Snow Cream + Warm Chestnut Hair
    {
      '1_0': [106, 62, 38],
      '0_1': [38, 114, 72],
      '2_2': [38, 114, 72],
      '4_1': [240, 200, 112],
      '1_1': [234, 226, 212],
      '0_2': [234, 226, 212],
    },
    // Variant 2: Royal Midnight-Blue & Frost Silver + Jet-Black Hair
    {
      '1_0': [26, 26, 32],
      '0_1': [42, 82, 148],
      '2_2': [42, 82, 148],
      '4_1': [218, 224, 234],
      '1_1': [220, 228, 238],
      '0_2': [220, 228, 238],
    },
  ],
  maleB: [
    // Variant 1: Festive Crimson Tunic & Ivory Fleece + Golden-Blonde Hair
    {
      '1_0': [212, 168, 92],
      '5_0': [212, 168, 92],
      '6_0': [184, 140, 72],
      '0_1': [178, 46, 52],
      '2_1': [238, 230, 218],
      '0_2': [238, 230, 218],
      '2_2': [68, 94, 76],
    },
    // Variant 2: Evergreen Spruce & Warm Shearling + Deep Espresso Hair
    {
      '1_0': [46, 32, 24],
      '5_0': [46, 32, 24],
      '6_0': [36, 24, 18],
      '0_1': [44, 112, 82],
      '2_1': [208, 184, 152],
      '0_2': [208, 184, 152],
      '2_2': [112, 58, 48],
    },
  ],
  mage: [
    // Variant 1: Frost-Blue & Snow-White Robe + Copper-Auburn Hair
    {
      '1_0': [162, 74, 42],
      '0_1': [54, 118, 168],
      '1_1': [54, 118, 168],
      '7_1': [34, 74, 114],
      '2_1': [232, 236, 244],
      '1_2': [232, 236, 244],
      '2_2': [218, 174, 82],
    },
    // Variant 2: Holly-Berry Crimson & Cream Robe + Silver-White Hair
    {
      '1_0': [216, 218, 224],
      '0_1': [156, 40, 54],
      '1_1': [156, 40, 54],
      '7_1': [102, 24, 36],
      '2_1': [238, 224, 194],
      '1_2': [238, 224, 194],
      '2_2': [52, 124, 84],
    },
  ],
  rogue: [
    // Variant 1: Cranberry-Burgundy & Cream Coat + Jet-Black Hair
    {
      '1_0': [26, 26, 32],
      '0_1': [152, 42, 62],
      '1_2': [152, 42, 62],
      '1_1': [188, 158, 126],
      '7_1': [188, 158, 126],
      '2_1': [242, 236, 226],
      '0_2': [242, 236, 226],
    },
    // Variant 2: Pine-Emerald & Cocoa Coat + Golden-Chestnut Hair
    {
      '1_0': [198, 146, 86],
      '0_1': [42, 116, 88],
      '1_2': [42, 116, 88],
      '1_1': [128, 86, 58],
      '7_1': [128, 86, 58],
      '2_1': [234, 198, 134],
      '0_2': [234, 198, 134],
    },
  ],
};

function recolorPaletteTexture(
  sourceTex: THREE.Texture,
  patch: SwatchPatch
): THREE.CanvasTexture | null {
  const img = sourceTex.image as HTMLImageElement | HTMLCanvasElement | ImageBitmap | undefined;
  if (!img) return null;
  const w = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 0;
  const h = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 0;
  if (!w || !h) return null;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(img as CanvasImageSource, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Sample average luminance of each target swatch cell so we preserve smooth internal gradients
  const cellBaseLum = new Map<string, number>();
  for (const key of Object.keys(patch)) {
    const [col, row] = key.split('_').map(Number);
    const cx = Math.min(w - 1, Math.floor((col + 0.5) * (w / 8)));
    const cy = Math.min(h - 1, Math.floor((row + 0.5) * (h / 4)));
    const idx = (cy * w + cx) * 4;
    const lum = (0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2]) / 255;
    cellBaseLum.set(key, Math.max(0.12, lum));
  }

  for (let y = 0; y < h; y++) {
    const row = Math.min(3, Math.floor((y / h) * 4));
    for (let x = 0; x < w; x++) {
      const col = Math.min(7, Math.floor((x / w) * 8));
      const key = `${col}_${row}`;
      const target = patch[key];
      if (!target) continue;

      const idx = (y * w + x) * 4;
      const lum = (0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2]) / 255;
      const baseLum = cellBaseLum.get(key) ?? 0.5;
      const rel = THREE.MathUtils.clamp(0.45 + 0.55 * (lum / baseLum), 0.58, 1.24);

      d[idx] = Math.min(255, Math.round(target[0] * rel));
      d[idx + 1] = Math.min(255, Math.round(target[1] * rel));
      d[idx + 2] = Math.min(255, Math.round(target[2] * rel));
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const out = new THREE.CanvasTexture(canvas);
  out.colorSpace = THREE.SRGBColorSpace;
  out.flipY = sourceTex.flipY;
  out.wrapS = sourceTex.wrapS;
  out.wrapT = sourceTex.wrapT;
  out.needsUpdate = true;
  return out;
}

/**
 * Applies a distinct winter outfit + hair color variant to a cloned KayKit NPC scene
 * so two characters of the same model NEVER look identical.
 * Returns created textures & materials for clean disposal on unmount.
 */
export function applyDuplicateNpcPalette(
  root: THREE.Object3D,
  npcVariant: NpcVariant,
  paletteSlot = 0
): { textures: THREE.CanvasTexture[]; materials: THREE.Material[] } {
  const list = WINTER_VARIANTS[npcVariant];
  const patch = list[Math.abs(paletteSlot) % list.length];
  const texCache = new Map<THREE.Texture, THREE.CanvasTexture>();
  const materials: THREE.Material[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const orig = obj.material as THREE.MeshStandardMaterial | undefined;
    if (!orig || !orig.isMeshStandardMaterial || !orig.map) return;

    const mat = orig.clone();
    let recolored = texCache.get(orig.map);
    if (!recolored) {
      const built = recolorPaletteTexture(orig.map, patch);
      if (built) {
        texCache.set(orig.map, built);
        recolored = built;
      }
    }
    if (recolored) {
      mat.map = recolored;
      mat.needsUpdate = true;
    }
    obj.material = mat;
    materials.push(mat);
  });

  return { textures: Array.from(texCache.values()), materials };
}
