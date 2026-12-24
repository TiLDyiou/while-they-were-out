import { useEffect, useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AUTHOR_CONFIG } from '../../config/greetings';
import { MODEL_URLS } from '../../config/world';
import { useGameStore } from '../../stores/useGameStore';
import { createRadialGlowTexture } from '../../utils/geometryUtils';
import { useKayKitClips } from '../../utils/kayKitAnimations';

function createNameplateTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.font = '700 36px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(10, 16, 30, 0.85)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#fef3c7';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Recolors KayKit Rogue_Hooded's 8x4 palette texture at runtime into a warm
 * White & Brown hoodie outfit with natural black hair & eyebrows (preserving skin tones and eyes).
 */
function createWhiteBrownTexture(sourceTex: THREE.Texture): THREE.CanvasTexture | null {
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

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255;
    const g = d[i + 1] / 255;
    const b = d[i + 2] / 255;

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const l = (max + min) * 0.5;
    const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));

    let hue = 0;
    if (delta !== 0) {
      if (max === r) hue = ((g - b) / delta) % 6;
      else if (max === g) hue = (b - r) / delta + 2;
      else hue = (r - g) / delta + 4;
      hue *= 60;
      if (hue < 0) hue += 360;
    }

    // 0) Swatch (col=1, row=0): Hair & eyebrows -> natural jet black (preserving vertical shading)
    const pIdx = i >> 2;
    const u = (pIdx % w) / w;
    const v = Math.floor(pIdx / w) / h;
    if (u >= 0.125 && u < 0.25 && v < 0.25) {
      const shade = 0.45 + l * 0.65;
      d[i] = Math.min(255, Math.round(24 * shade));
      d[i + 1] = Math.min(255, Math.round(24 * shade));
      d[i + 2] = Math.min(255, Math.round(28 * shade));
      continue;
    }

    // 1) Green / teal tunic & hood swatches -> warm cream white (preserving vertical gradient shading)
    if (s > 0.18 && hue >= 75 && hue <= 215) {
      const shade = 0.74 + l * 0.34;
      d[i] = Math.min(255, Math.round(244 * shade));
      d[i + 1] = Math.min(255, Math.round(237 * shade));
      d[i + 2] = Math.min(255, Math.round(226 * shade));
      continue;
    }

    // 2) Cool slate / medium-dark grey cloak, sleeves & pants -> rich warm brown
    if (s < 0.2 && l > 0.11 && l < 0.72) {
      const shade = 0.52 + l * 0.92;
      d[i] = Math.min(255, Math.round(138 * shade));
      d[i + 1] = Math.min(255, Math.round(88 * shade));
      d[i + 2] = Math.min(255, Math.round(52 * shade));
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
 * The town author (tildy) sitting on the quiet desk-edge bench in BOTH Story & Sandbox modes.
 * Uses Rogue_Hooded (mask hidden) recolored to warm White & Brown, and freezes in sync with Toy Freeze.
 */
export function AuthorBenchNpc() {
  const gameMode = useGameStore((s) => s.gameMode);
  const activeCutscene = useGameStore((s) => s.activeCutscene);
  const cardOpen = useGameStore((s) => s.cardOpen);
  const storyPoseMode = useGameStore((s) => s.storyPoseMode);
  const freezeActive = useGameStore((s) => s.freezeActive);
  const sandboxFreezeActive = useGameStore((s) => s.sandboxFreezeActive);

  const { scene: charScene } = useGLTF(MODEL_URLS.authorNpc);
  const { scene: cocoaScene } = useGLTF(MODEL_URLS.kkHotChocolate);
  const { scene: lanternScene } = useGLTF(MODEL_URLS.kkLanternDecorated);
  const kayKitClips = useKayKitClips();

  const { clonedChar, createdTextures, createdMaterials } = useMemo(() => {
    const c = skeletonClone(charScene);
    const texCache = new Map<THREE.Texture, THREE.CanvasTexture>();
    const mats: THREE.Material[] = [];

    c.traverse((obj) => {
      // Hide bandit mask so the hooded author looks warm and approachable
      if (obj.name.toLowerCase().includes('mask')) {
        obj.visible = false;
      }
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;

        const orig = obj.material as THREE.MeshStandardMaterial | undefined;
        if (orig && orig.isMeshStandardMaterial) {
          const mat = orig.clone();
          if (orig.map) {
            let recolored = texCache.get(orig.map);
            if (!recolored) {
              const built = createWhiteBrownTexture(orig.map);
              if (built) {
                texCache.set(orig.map, built);
                recolored = built;
              }
            }
            if (recolored) mat.map = recolored;
          }
          mat.needsUpdate = true;
          obj.material = mat;
          mats.push(mat);
        }
      }
    });

    return {
      clonedChar: c,
      createdTextures: Array.from(texCache.values()),
      createdMaterials: mats,
    };
  }, [charScene]);

  const clonedCocoa = useMemo(() => cocoaScene.clone(), [cocoaScene]);
  const clonedLantern = useMemo(() => lanternScene.clone(), [lanternScene]);

  const { mixer, sitAction } = useMemo(() => {
    const m = new THREE.AnimationMixer(clonedChar);
    const clip =
      kayKitClips.find((cl) => cl.name === 'Sit_Chair_Idle') ??
      kayKitClips.find((cl) => cl.name === 'Idle_A');
    return { mixer: m, sitAction: clip ? m.clipAction(clip) : null };
  }, [clonedChar, kayKitClips]);

  const glowTex = useMemo(
    () =>
      createRadialGlowTexture(
        'rgba(255, 200, 120, 0.42)',
        'rgba(255, 175, 95, 0.14)'
      ),
    []
  );
  const nameTex = useMemo(() => createNameplateTexture(AUTHOR_CONFIG.name), []);

  useEffect(() => {
    sitAction?.reset().fadeIn(0.2).play();
    return () => {
      mixer.stopAllAction();
    };
  }, [mixer, sitAction]);

  useEffect(() => {
    return () => {
      glowTex.dispose();
      nameTex.dispose();
      createdTextures.forEach((t) => t.dispose());
      createdMaterials.forEach((m) => m.dispose());
    };
  }, [glowTex, nameTex, createdTextures, createdMaterials]);

  const isFrozen =
    freezeActive ||
    sandboxFreezeActive ||
    storyPoseMode === 'freeze_ok' ||
    storyPoseMode === 'freeze_dead';

  const hideLabel =
    gameMode === 'title' ||
    cardOpen ||
    activeCutscene === 'finale_gift_cutscene' ||
    isFrozen;

  useFrame((_, delta) => {
    if (!isFrozen) {
      mixer.update(Math.min(delta, 0.05));
    }
  });

  return (
    <group
      name="author-bench-npc"
      position={AUTHOR_CONFIG.position}
      rotation={[0, AUTHOR_CONFIG.rotY, 0]}
    >
      {/* Author seated on the bench in warm White & Brown hoodie */}
      <group position={[-0.24, 0.19, 0.22]} scale={0.72}>
        <primitive object={clonedChar} />
      </group>

      {/* Floating nameplate hidden during cinematic & Toy Freeze moments */}
      {!hideLabel && (
        <sprite position={[-0.24, 2.08, 0.14]} scale={[1.3, 0.4, 1]}>
          <spriteMaterial map={nameTex} transparent depthWrite={false} />
        </sprite>
      )}

      {/* Hot chocolate cup resting flush on the bench seat */}
      <primitive object={clonedCocoa} position={[0.42, 0.526, 0.04]} scale={0.72} />

      {/* Warm streetlamp beside tildy's bench: the ONLY lit spot from start to finish */}
      <primitive object={clonedLantern} position={[1.22, 0, -0.05]} scale={1.1} />
      <mesh position={[1.22, 2.36, -0.05]}>
        <sphereGeometry args={[0.16, 10, 10]} />
        <meshStandardMaterial
          color="#fff4cc"
          emissive="#ffca66"
          emissiveIntensity={2.8}
          toneMapped={false}
        />
      </mesh>
      <pointLight
        position={[1.22, 2.55, 0.14]}
        color="#ffbf66"
        intensity={5.8}
        distance={9.5}
        decay={2}
      />

      {/* Always-on warm ground glow pool under tildy's streetlamp */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.55, 0.036, 0.22]}>
        <planeGeometry args={[5.8, 5.8]} />
        <meshBasicMaterial
          map={glowTex}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

useGLTF.preload(MODEL_URLS.authorNpc);
useGLTF.preload(MODEL_URLS.kkHotChocolate);
useGLTF.preload(MODEL_URLS.kkLanternDecorated);
