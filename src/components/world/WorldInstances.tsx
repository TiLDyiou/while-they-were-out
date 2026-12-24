import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LIGHTING_PRESETS } from '../../config/graphics';
import {
  CABIN_ARCHETYPES,
  CABIN_SCALE,
  CHUNK_SIZE,
  MODEL_URLS,
  type CabinArchetypeId,
} from '../../config/world';
import { snowfieldGiftHaulRef, useGameStore, type FairyLightTheme } from '../../stores/useGameStore';
import type { ChunkData, InstanceTransform } from '../../utils/chunkGenerator';
import {
  buildCabinArchetypes,
  createRadialGlowTexture,
  extractMergedGeometry,
  extractSplitKayKitGeometry,
  findFirstMaterial,
} from '../../utils/geometryUtils';

interface WorldInstancesProps {
  chunks: ChunkData[];
  shadows: boolean;
}

const CAPS = {
  cabin: 24,
  cabinGlow: 24,
  tree: 64,
  kkTreeLit: 8,
  kkTreeBare: 8,
  lantern: 32,
  warmGlow: 120,
  fence: 32,
  snowman: 24,
  present: 48,
  bench: 24,
  reindeer: 12,
  rocks: 24,
  snowPile: 24,
  snowBunker: 12,
  garlandBulb: 240,
  nutcracker: 24,
  lounge: 16,
  tracks: 160,
  interactiveGift: 16,
  bell: 8,
} as const;

const ARCHETYPE_IDS: readonly CabinArchetypeId[] = [
  'cottage_2x2',
  'cabin_3x2',
  'lodge_3x2',
  'chalet_2x3',
];

const FAIRY_THEMES: Record<FairyLightTheme, THREE.Color[]> = {
  warm: ['#ffcf70', '#ffaa44', '#ffe4a8'].map((hex) => new THREE.Color(hex).multiplyScalar(1.95)),
  aurora: ['#5eead4', '#38bdf8', '#7dd3fc', '#34d399'].map((hex) =>
    new THREE.Color(hex).multiplyScalar(1.9)
  ),
  violet: ['#c084fc', '#a855f7', '#e879f9', '#818cf8'].map((hex) =>
    new THREE.Color(hex).multiplyScalar(1.9)
  ),
  rose: ['#fb7185', '#f472b6', '#fda4af', '#f9a8d4'].map((hex) =>
    new THREE.Color(hex).multiplyScalar(1.9)
  ),
  festive: ['#ff3b3b', '#36e67a', '#ff3b3b', '#36e67a'].map((hex) =>
    new THREE.Color(hex).multiplyScalar(1.9)
  ),
  multicolor: ['#ff4d4d', '#4dff88', '#ffd24d', '#5cc8ff', '#d946ef'].map((hex) =>
    new THREE.Color(hex).multiplyScalar(1.85)
  ),
};

const STREETLAMP_THEMES: Record<FairyLightTheme, THREE.Color[]> = {
  warm: ['#ffd27d'].map((hex) => new THREE.Color(hex).multiplyScalar(2.1)),
  aurora: ['#5eead4', '#38bdf8'].map((hex) => new THREE.Color(hex).multiplyScalar(2.05)),
  violet: ['#c084fc', '#a855f7'].map((hex) => new THREE.Color(hex).multiplyScalar(2.05)),
  rose: ['#fb7185', '#f472b6'].map((hex) => new THREE.Color(hex).multiplyScalar(2.05)),
  festive: ['#ff4545', '#34d399'].map((hex) => new THREE.Color(hex).multiplyScalar(2.05)),
  multicolor: ['#ffd24d', '#38bdf8', '#f472b6', '#34d399', '#c084fc'].map((hex) =>
    new THREE.Color(hex).multiplyScalar(2.0)
  ),
};

const GROUND_GLOW_THEMES: Record<FairyLightTheme, THREE.Color[]> = {
  warm: ['#ffbe55'].map((hex) => new THREE.Color(hex)),
  aurora: ['#38bdf8', '#2dd4bf'].map((hex) => new THREE.Color(hex)),
  violet: ['#a855f7', '#c084fc'].map((hex) => new THREE.Color(hex)),
  rose: ['#f472b6', '#fb7185'].map((hex) => new THREE.Color(hex)),
  festive: ['#f87171', '#34d399'].map((hex) => new THREE.Color(hex)),
  multicolor: ['#fbbf24', '#38bdf8', '#f472b6', '#34d399', '#c084fc'].map(
    (hex) => new THREE.Color(hex)
  ),
};

const DUMMY = new THREE.Object3D();

function fillInstanced(
  mesh: THREE.InstancedMesh | null,
  chunks: ChunkData[],
  key: keyof ChunkData,
  maxCap: number,
  yOffset = 0,
  scaleOverride?: number,
  skip?: (wx: number, wz: number) => boolean
) {
  if (!mesh) return;
  let idx = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const ox = c.cx * CHUNK_SIZE;
    const oz = c.cz * CHUNK_SIZE;
    const list = c[key] as InstanceTransform[];
    for (let j = 0; j < list.length && idx < maxCap; j++) {
      const t = list[j];
      const wx = ox + t.x;
      const wz = oz + t.z;
      if (skip && skip(wx, wz)) continue;
      const s = scaleOverride ?? t.scale;
      DUMMY.position.set(wx, t.y + yOffset * t.scale, wz);
      DUMMY.rotation.set(0, t.rotY, 0);
      DUMMY.scale.set(s, s, s);
      DUMMY.updateMatrix();
      mesh.setMatrixAt(idx++, DUMMY.matrix);
    }
  }
  mesh.count = idx;
  mesh.instanceMatrix.needsUpdate = true;
}

export function WorldInstances({ chunks, shadows }: WorldInstancesProps) {
  const gameMode = useGameStore((s) => s.gameMode);
  const quality = useGameStore((s) => s.quality);
  const snowfieldDone = useGameStore((s) => s.zonesDone.snowfield);
  const finaleUnlocked = useGameStore((s) => s.finaleUnlocked);
  const lighting = useGameStore((s) => s.lighting);
  const townPowerOn = useGameStore((s) => s.townPowerOn);
  const treeStage = useGameStore((s) => s.treeStage);
  const fairyLightTheme = useGameStore((s) => s.fairyLightTheme);
  const openedGifts = useGameStore((s) => s.openedGifts);
  const litTrees = useGameStore((s) => s.litTrees);
  const preset = LIGHTING_PRESETS[lighting];
  const isLow = quality === 'low';

  // Kenney modular cabin pieces
  const wallGltf = useGLTF(MODEL_URLS.cabinWall);
  const wallWreathGltf = useGLTF(MODEL_URLS.cabinWallWreath);
  const wallRoofGltf = useGLTF(MODEL_URLS.cabinWallRoof);
  const doorGltf = useGLTF(MODEL_URLS.cabinDoor);
  const overhangDoorGltf = useGLTF(MODEL_URLS.cabinOverhangDoor);
  const winAGltf = useGLTF(MODEL_URLS.cabinWindowA);
  const winBGltf = useGLTF(MODEL_URLS.cabinWindowB);
  const winCGltf = useGLTF(MODEL_URLS.cabinWindowC);
  const winLargeGltf = useGLTF(MODEL_URLS.cabinWindowLarge);
  const cornerLogsGltf = useGLTF(MODEL_URLS.cabinCornerLogs);
  const roofSnowGltf = useGLTF(MODEL_URLS.cabinRoofSnow);
  const roofSnowChimneyGltf = useGLTF(MODEL_URLS.cabinRoofSnowChimney);
  const roofSnowDormerGltf = useGLTF(MODEL_URLS.cabinRoofSnowDormer);

  // Kenney world props actively placed in DioramaTown
  const treeAGltf = useGLTF(MODEL_URLS.treeSnowA);
  const treeBGltf = useGLTF(MODEL_URLS.treeSnowB);
  const treeCGltf = useGLTF(MODEL_URLS.treeSnowC);
  const fenceGltf = useGLTF(MODEL_URLS.cabinFence);
  const snowmanGltf = useGLTF(MODEL_URLS.snowman);
  const snowmanHatGltf = useGLTF(MODEL_URLS.snowmanHat);
  const presentCubeGltf = useGLTF(MODEL_URLS.presentCube);
  const benchGltf = useGLTF(MODEL_URLS.bench);
  const reindeerGltf = useGLTF(MODEL_URLS.reindeer);
  const rocksMedGltf = useGLTF(MODEL_URLS.rocksMedium);
  const rocksLargeGltf = useGLTF(MODEL_URLS.rocksLarge);
  const snowPileGltf = useGLTF(MODEL_URLS.snowPile);
  const snowBunkerGltf = useGLTF(MODEL_URLS.snowBunker);
  const nutcrackerGltf = useGLTF(MODEL_URLS.nutcracker);

  // KayKit Holiday Bits actively placed in DioramaTown
  const kkTreeBareGltf = useGLTF(MODEL_URLS.kkTreeBare);
  const kkTreeLitGltf = useGLTF(MODEL_URLS.kkTreeDecorated);
  const kkTreeUnlitGltf = useGLTF(MODEL_URLS.kkTreeUnlit);
  const kkTreeBaseGltf = useGLTF(MODEL_URLS.kkTreeBase);
  const kkLanternGltf = useGLTF(MODEL_URLS.kkLanternDecorated);
  const kkLanternMiniGltf = useGLTF(MODEL_URLS.kkLanternMini);
  const kkBellGltf = useGLTF(MODEL_URLS.kkBellDecorated);
  const kkGingerHouseGltf = useGLTF(MODEL_URLS.kkGingerbreadHouse);
  const kkGingerManGltf = useGLTF(MODEL_URLS.kkGingerbreadMan);
  const kkCarpetGltf = useGLTF(MODEL_URLS.kkCarpetLarge);
  const kkChairRedGltf = useGLTF(MODEL_URLS.kkChairRed);
  const kkChairGreenGltf = useGLTF(MODEL_URLS.kkChairGreen);
  const kkChairBlueGltf = useGLTF(MODEL_URLS.kkChairBlue);
  const kkFootstoolRedGltf = useGLTF(MODEL_URLS.kkFootstoolRed);
  const kkFootstoolGreenGltf = useGLTF(MODEL_URLS.kkFootstoolGreen);
  const kkStoolGltf = useGLTF(MODEL_URLS.kkStool);
  const kkCocoaGltf = useGLTF(MODEL_URLS.kkHotChocolate);
  const kkCookieGltf = useGLTF(MODEL_URLS.kkCookie);
  const kkMilkGltf = useGLTF(MODEL_URLS.kkMilk);
  const kkPlateGltf = useGLTF(MODEL_URLS.kkPlateDecorated);
  const kkPresentRedGltf = useGLTF(MODEL_URLS.kkPresentRed);
  const kkPresentYellowGltf = useGLTF(MODEL_URLS.kkPresentYellow);
  const kkPresentGreenGltf = useGLTF(MODEL_URLS.kkPresentGreen);
  const kkTracksCurveGltf = useGLTF(MODEL_URLS.kkTracksCurve);
  const kkTracksStraightGltf = useGLTF(MODEL_URLS.kkTracksStraight);
  const kkTracksStationGltf = useGLTF(MODEL_URLS.kkTracksStation);

  const assets = useMemo(() => {
    const sharedMat = findFirstMaterial(wallGltf.scene);
    const parts = {
      wall: extractMergedGeometry(wallGltf.scene),
      wallWreath: extractMergedGeometry(wallWreathGltf.scene),
      wallRoof: extractMergedGeometry(wallRoofGltf.scene),
      door: extractMergedGeometry(doorGltf.scene, 'door'),
      overhangDoor: extractMergedGeometry(overhangDoorGltf.scene, 'door'),
      windowA: extractMergedGeometry(winAGltf.scene),
      windowB: extractMergedGeometry(winBGltf.scene),
      windowC: extractMergedGeometry(winCGltf.scene),
      windowLarge: extractMergedGeometry(winLargeGltf.scene),
      cornerLogs: extractMergedGeometry(cornerLogsGltf.scene),
      roofSnow: extractMergedGeometry(roofSnowGltf.scene),
      roofSnowChimney: extractMergedGeometry(roofSnowChimneyGltf.scene),
      roofSnowDormer: extractMergedGeometry(roofSnowDormerGltf.scene),
    };
    const cabins = buildCabinArchetypes(parts);
    Object.values(parts).forEach((g) => g.dispose());

    const fenceGeo = extractMergedGeometry(fenceGltf.scene);
    fenceGeo.translate(0.55, 0, -0.95);
    fenceGeo.computeBoundingSphere();

    // Split KayKit tree & lantern so fairy lights glow independently with Bloom!
    const kkTreeLitSplit = extractSplitKayKitGeometry(kkTreeLitGltf.scene);
    const kkTreeNoGiftsSplit = extractSplitKayKitGeometry(kkTreeBareGltf.scene);
    const kkLanternSplit = extractSplitKayKitGeometry(kkLanternGltf.scene);
    const kkBodyMat = kkTreeLitSplit.bodyMat;
    const kkGlowMat = kkTreeLitSplit.glowMat!;
    if (kkTreeNoGiftsSplit.glow) kkTreeNoGiftsSplit.glow.dispose();
    if (kkTreeNoGiftsSplit.glowMat) kkTreeNoGiftsSplit.glowMat.dispose();
    if (kkTreeNoGiftsSplit.bodyMat !== kkBodyMat) kkTreeNoGiftsSplit.bodyMat.dispose();
    if (kkLanternSplit.glowMat) kkLanternSplit.glowMat.dispose();
    if (kkLanternSplit.bodyMat !== kkBodyMat) kkLanternSplit.bodyMat.dispose();

    const kenney = {
      treeSnowA: extractMergedGeometry(treeAGltf.scene),
      treeSnowB: extractMergedGeometry(treeBGltf.scene),
      treeSnowC: extractMergedGeometry(treeCGltf.scene),
      fence: fenceGeo,
      snowman: extractMergedGeometry(snowmanGltf.scene),
      snowmanHat: extractMergedGeometry(snowmanHatGltf.scene),
      presentCube: extractMergedGeometry(presentCubeGltf.scene),
      bench: extractMergedGeometry(benchGltf.scene),
      reindeer: extractMergedGeometry(reindeerGltf.scene),
      rocksMedium: extractMergedGeometry(rocksMedGltf.scene),
      rocksLarge: extractMergedGeometry(rocksLargeGltf.scene),
      snowPile: extractMergedGeometry(snowPileGltf.scene),
      snowBunker: extractMergedGeometry(snowBunkerGltf.scene),
      nutcracker: extractMergedGeometry(nutcrackerGltf.scene),
    };

    const kaykit = {
      treeBare: extractMergedGeometry(kkTreeUnlitGltf.scene),
      treeLitBody: kkTreeLitSplit.body,
      treeLitNoGiftsBody: kkTreeNoGiftsSplit.body,
      treeLitGlow: kkTreeLitSplit.glow!,
      treeBase: extractMergedGeometry(kkTreeBaseGltf.scene),
      lanternBody: kkLanternSplit.body,
      lanternGlow: kkLanternSplit.glow!,
      lanternMini: extractMergedGeometry(kkLanternMiniGltf.scene),
      bell: extractMergedGeometry(kkBellGltf.scene),
      gingerHouse: extractMergedGeometry(kkGingerHouseGltf.scene),
      gingerMan: extractMergedGeometry(kkGingerManGltf.scene),
      carpet: extractMergedGeometry(kkCarpetGltf.scene),
      chairRed: extractMergedGeometry(kkChairRedGltf.scene),
      chairGreen: extractMergedGeometry(kkChairGreenGltf.scene),
      chairBlue: extractMergedGeometry(kkChairBlueGltf.scene),
      footstoolRed: extractMergedGeometry(kkFootstoolRedGltf.scene),
      footstoolGreen: extractMergedGeometry(kkFootstoolGreenGltf.scene),
      stool: extractMergedGeometry(kkStoolGltf.scene),
      cocoa: extractMergedGeometry(kkCocoaGltf.scene),
      cookie: extractMergedGeometry(kkCookieGltf.scene),
      milk: extractMergedGeometry(kkMilkGltf.scene),
      plate: extractMergedGeometry(kkPlateGltf.scene),
      presentRed: extractMergedGeometry(kkPresentRedGltf.scene),
      presentYellow: extractMergedGeometry(kkPresentYellowGltf.scene),
      presentGreen: extractMergedGeometry(kkPresentGreenGltf.scene),
      tracksCurve: extractMergedGeometry(kkTracksCurveGltf.scene),
      tracksStraight: extractMergedGeometry(kkTracksStraightGltf.scene),
      tracksStation: extractMergedGeometry(kkTracksStationGltf.scene),
    };

    const glowBoxGeo = new THREE.BoxGeometry(1, 1, 1);
    const bulbGeo = new THREE.SphereGeometry(0.075, 6, 5);
    const bellPostGeo = new THREE.CylinderGeometry(0.09, 0.14, 1.9, 8);
    bellPostGeo.translate(0, 0.95, 0);
    const glowPlaneGeo = new THREE.PlaneGeometry(1, 1);
    glowPlaneGeo.rotateX(-Math.PI / 2);

    // Pure white radial gradient so per-instance colors tint snow glow pools to ANY streetlamp color!
    const glowTex = createRadialGlowTexture(
      'rgba(255, 255, 255, 0.62)',
      'rgba(255, 255, 255, 0.16)'
    );

    const lanternGlowMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      toneMapped: false,
    });

    const windowGlowMat = new THREE.MeshStandardMaterial({
      color: '#ffd080',
      emissive: '#ffad42',
      emissiveIntensity: 2.35,
      roughness: 0.4,
      metalness: 0,
      toneMapped: false,
    });
    const bulbMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      toneMapped: false,
    });
    const postMat = new THREE.MeshStandardMaterial({
      color: '#4c382c',
      roughness: 0.85,
      metalness: 0.1,
    });
    const groundGlowMat = new THREE.MeshBasicMaterial({
      map: glowTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.72,
    });

    // Cheap 1-draw-call additive halo sprites for Low quality (compensates for disabled Bloom)
    kaykit.lanternGlow.computeBoundingBox();
    const lanternHaloY = kaykit.lanternGlow.boundingBox
      ? (kaykit.lanternGlow.boundingBox.min.y + kaykit.lanternGlow.boundingBox.max.y) * 0.5
      : 2.3;
    kaykit.treeLitGlow.computeBoundingBox();
    const treeTopY = kaykit.treeLitGlow.boundingBox
      ? kaykit.treeLitGlow.boundingBox.max.y * 0.96
      : 3.4;
    const lowHaloGeo = new THREE.BufferGeometry();
    const lowHaloMat = new THREE.PointsMaterial({
      map: glowTex,
      size: 3.1,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      toneMapped: false,
    });

    return {
      sharedMat,
      kkBodyMat,
      kkGlowMat,
      lanternGlowMat,
      cabins,
      kenney,
      kaykit,
      glowBoxGeo,
      bulbGeo,
      bellPostGeo,
      glowPlaneGeo,
      glowTex,
      windowGlowMat,
      bulbMat,
      postMat,
      groundGlowMat,
      lanternHaloY,
      treeTopY,
      lowHaloGeo,
      lowHaloMat,
    };
  }, [
    wallGltf.scene, wallWreathGltf.scene, wallRoofGltf.scene, doorGltf.scene,
    overhangDoorGltf.scene, winAGltf.scene, winBGltf.scene, winCGltf.scene,
    winLargeGltf.scene, cornerLogsGltf.scene, roofSnowGltf.scene,
    roofSnowChimneyGltf.scene, roofSnowDormerGltf.scene,
    treeAGltf.scene, treeBGltf.scene, treeCGltf.scene, fenceGltf.scene,
    snowmanGltf.scene, snowmanHatGltf.scene, presentCubeGltf.scene,
    benchGltf.scene, reindeerGltf.scene, rocksMedGltf.scene, rocksLargeGltf.scene,
    snowPileGltf.scene, snowBunkerGltf.scene, nutcrackerGltf.scene,
    kkTreeBareGltf.scene, kkTreeLitGltf.scene, kkTreeUnlitGltf.scene, kkTreeBaseGltf.scene,
    kkLanternGltf.scene, kkLanternMiniGltf.scene,
    kkBellGltf.scene, kkGingerHouseGltf.scene, kkGingerManGltf.scene,
    kkCarpetGltf.scene, kkChairRedGltf.scene, kkChairGreenGltf.scene, kkChairBlueGltf.scene,
    kkFootstoolRedGltf.scene, kkFootstoolGreenGltf.scene,
    kkStoolGltf.scene, kkCocoaGltf.scene, kkCookieGltf.scene, kkMilkGltf.scene, kkPlateGltf.scene,
    kkPresentRedGltf.scene, kkPresentYellowGltf.scene, kkPresentGreenGltf.scene,
    kkTracksCurveGltf.scene, kkTracksStraightGltf.scene, kkTracksStationGltf.scene,
  ]);

  useEffect(() => {
    const powered = townPowerOn;
    assets.windowGlowMat.emissiveIntensity = powered ? preset.emissiveBoost : 0;
    const glowScale = !powered ? 0.08 : lighting === 'dusk' ? 1.75 : 2.25;
    assets.kkGlowMat.color.setRGB(glowScale, glowScale * 0.94, glowScale * 0.8);
    assets.groundGlowMat.opacity = !powered
      ? 0
      : isLow
        ? lighting === 'dusk'
          ? 0.6
          : 0.86
        : lighting === 'dusk'
          ? 0.52
          : 0.78;
    assets.lowHaloMat.opacity = lighting === 'dusk' ? 0.45 : 0.62;
    if (cabinGlowRef.current) cabinGlowRef.current.visible = powered;
    if (refs.current.kkLanternGlow) refs.current.kkLanternGlow.visible = powered;
    if (refs.current.warmGlow) refs.current.warmGlow.visible = powered;
  }, [assets, preset.emissiveBoost, lighting, townPowerOn, isLow]);

  useEffect(() => {
    return () => {
      assets.sharedMat.dispose();
      assets.kkBodyMat.dispose();
      assets.kkGlowMat.dispose();
      assets.lanternGlowMat.dispose();
      Object.values(assets.cabins).forEach((c) => {
        c.shell.dispose();
      });
      new Set(Object.values(assets.kenney)).forEach((g) => g.dispose());
      new Set(Object.values(assets.kaykit)).forEach((g) => g.dispose());
      assets.glowBoxGeo.dispose();
      assets.bulbGeo.dispose();
      assets.bellPostGeo.dispose();
      assets.glowPlaneGeo.dispose();
      assets.glowTex.dispose();
      assets.windowGlowMat.dispose();
      assets.bulbMat.dispose();
      assets.postMat.dispose();
      assets.groundGlowMat.dispose();
      assets.lowHaloGeo.dispose();
      assets.lowHaloMat.dispose();
    };
  }, [assets]);

  // Refs for InstancedMeshes
  const cabinRefs = useRef<Record<CabinArchetypeId, THREE.InstancedMesh | null>>({
    cottage_2x2: null,
    cabin_3x2: null,
    lodge_3x2: null,
    chalet_2x3: null,
  });
  const cabinGlowRef = useRef<THREE.InstancedMesh | null>(null);
  const refs = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const setRef = (k: string) => (el: THREE.InstancedMesh | null) => {
    refs.current[k] = el;
  };

  useLayoutEffect(() => {
    // 1. Cabins & consolidated interior glow box
    let glowIdx = 0;
    for (const id of ARCHETYPE_IDS) {
      fillInstanced(cabinRefs.current[id], chunks, id, CAPS.cabin);
      const def = CABIN_ARCHETYPES[id];
      const sx = (def.tilesW - 0.16) * CABIN_SCALE;
      const sy = (def.floors - 0.08) * CABIN_SCALE;
      const sz = (def.tilesD - 0.16) * CABIN_SCALE;
      const gy = (def.floors / 2) * CABIN_SCALE;
      if (cabinGlowRef.current) {
        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i];
          const ox = c.cx * CHUNK_SIZE;
          const oz = c.cz * CHUNK_SIZE;
          const list = c[id];
          for (let j = 0; j < list.length && glowIdx < CAPS.cabinGlow; j++) {
            const t = list[j];
            DUMMY.position.set(ox + t.x, t.y + gy, oz + t.z);
            DUMMY.rotation.set(0, t.rotY, 0);
            DUMMY.scale.set(sx, sy, sz);
            DUMMY.updateMatrix();
            cabinGlowRef.current.setMatrixAt(glowIdx++, DUMMY.matrix);
          }
        }
      }
    }
    if (cabinGlowRef.current) {
      cabinGlowRef.current.count = glowIdx;
      cabinGlowRef.current.instanceMatrix.needsUpdate = true;
      cabinGlowRef.current.visible = townPowerOn;
    }

    // 2. Static Kenney & KayKit props
    fillInstanced(refs.current.treeSnowA, chunks, 'treeSnowA', CAPS.tree);
    fillInstanced(refs.current.treeSnowB, chunks, 'treeSnowB', CAPS.tree);
    fillInstanced(refs.current.treeSnowC, chunks, 'treeSnowC', CAPS.tree);
    fillInstanced(refs.current.fence, chunks, 'fence', CAPS.fence);
    fillInstanced(refs.current.snowman, chunks, 'snowman', CAPS.snowman);
    fillInstanced(refs.current.snowmanHat, chunks, 'snowmanHat', CAPS.snowman);
    fillInstanced(refs.current.presentCube, chunks, 'presentCube', CAPS.present);
    fillInstanced(refs.current.bench, chunks, 'bench', CAPS.bench);
    fillInstanced(refs.current.reindeer, chunks, 'reindeer', CAPS.reindeer);
    fillInstanced(refs.current.rocksMedium, chunks, 'rocksMedium', CAPS.rocks);
    fillInstanced(refs.current.rocksLarge, chunks, 'rocksLarge', CAPS.rocks);
    fillInstanced(refs.current.snowPile, chunks, 'snowPile', CAPS.snowPile);
    fillInstanced(refs.current.snowBunker, chunks, 'snowBunker', CAPS.snowBunker);
    fillInstanced(refs.current.nutcracker, chunks, 'nutcracker', CAPS.nutcracker);

    fillInstanced(refs.current.kkTreeBase, chunks, 'kkTreeBase', CAPS.kkTreeLit);
    fillInstanced(refs.current.kkLanternBody, chunks, 'kkLanternDecorated', CAPS.lantern);
    fillInstanced(refs.current.kkLanternGlow, chunks, 'kkLanternDecorated', CAPS.lantern);
    if (refs.current.kkLanternGlow) {
      const lampPalette = STREETLAMP_THEMES[fairyLightTheme];
      for (let idx = 0; idx < refs.current.kkLanternGlow.count; idx++) {
        refs.current.kkLanternGlow.setColorAt(idx, lampPalette[idx % lampPalette.length]);
      }
      if (refs.current.kkLanternGlow.instanceColor) {
        refs.current.kkLanternGlow.instanceColor.needsUpdate = true;
      }
    }
    fillInstanced(refs.current.kkLanternMini, chunks, 'kkLanternMini', CAPS.lantern);
    fillInstanced(refs.current.kkGingerHouse, chunks, 'kkGingerbreadHouse', CAPS.lounge);
    fillInstanced(refs.current.kkGingerMan, chunks, 'kkGingerbreadMan', CAPS.lounge);
    fillInstanced(refs.current.kkCarpet, chunks, 'kkCarpetLarge', CAPS.lounge);
    fillInstanced(refs.current.kkChairRed, chunks, 'kkChairRed', CAPS.lounge);
    fillInstanced(refs.current.kkChairGreen, chunks, 'kkChairGreen', CAPS.lounge);
    fillInstanced(refs.current.kkChairBlue, chunks, 'kkChairBlue', CAPS.lounge);
    fillInstanced(refs.current.kkFootstoolRed, chunks, 'kkFootstoolRed', CAPS.lounge);
    fillInstanced(refs.current.kkFootstoolGreen, chunks, 'kkFootstoolGreen', CAPS.lounge);
    fillInstanced(refs.current.kkStool, chunks, 'kkStool', CAPS.lounge);
    fillInstanced(refs.current.kkCocoa, chunks, 'kkHotChocolate', CAPS.lounge);
    fillInstanced(refs.current.kkCookie, chunks, 'kkCookie', CAPS.lounge);
    fillInstanced(refs.current.kkMilk, chunks, 'kkMilk', CAPS.lounge);
    fillInstanced(refs.current.kkPlate, chunks, 'kkPlateDecorated', CAPS.lounge);
    fillInstanced(refs.current.kkPresentRed, chunks, 'kkPresentRed', CAPS.present);
    fillInstanced(refs.current.kkPresentYellow, chunks, 'kkPresentYellow', CAPS.present);
    fillInstanced(refs.current.kkPresentGreen, chunks, 'kkPresentGreen', CAPS.present);
    fillInstanced(refs.current.kkTracksCurve, chunks, 'kkTracksCurve', CAPS.tracks);
    fillInstanced(refs.current.kkTracksStraight, chunks, 'kkTracksStraight', CAPS.tracks);
    fillInstanced(refs.current.kkTracksStation, chunks, 'kkTracksStation', CAPS.tracks);

    // 3. Delicate colored fairy-light bulbs along gentle catenary curves (hidden when power is off!)
    let bulbIdx = 0;
    const bulbMesh = refs.current.garlandBulbs;
    if (bulbMesh) {
      if (townPowerOn) {
        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i];
          const ox = c.cx * CHUNK_SIZE;
          const oz = c.cz * CHUNK_SIZE;
          for (let j = 0; j < c.lightsColored.length; j++) {
            const g = c.lightsColored[j];
            const cosR = Math.cos(g.rotY);
            const sinR = Math.sin(g.rotY);
            const count = g.scale > 9 ? 9 : 7;
            const sagDepth = g.scale > 9 ? 0.42 : 0.2;
            for (let b = 0; b < count && bulbIdx < CAPS.garlandBulb; b++) {
              const tNorm = b / (count - 1);
              const centered = tNorm * 2 - 1;
              const u = centered * g.scale * 0.48;
              const sag = -sagDepth * (1 - centered * centered);
              DUMMY.position.set(ox + g.x + u * cosR, g.y + sag, oz + g.z - u * sinR);
              DUMMY.rotation.set(0, 0, 0);
              const bulbScale = isLow ? 1.18 : 1;
              DUMMY.scale.set(bulbScale, bulbScale, bulbScale);
              DUMMY.updateMatrix();
              bulbMesh.setMatrixAt(bulbIdx, DUMMY.matrix);
              const palette = FAIRY_THEMES[fairyLightTheme];
              bulbMesh.setColorAt(bulbIdx, palette[(b + j) % palette.length]);
              bulbIdx++;
            }
          }
        }
      }
      bulbMesh.count = bulbIdx;
      bulbMesh.instanceMatrix.needsUpdate = true;
      if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
    }

    // 4. State-driven interactive objects (bare/lit tree, gifts, bells) & glows
    let litIdx = 0;
    let bareIdx = 0;
    let giftIdx = 0;
    let bellIdx = 0;
    let glowPoolIdx = 0;

    const groundPalette = GROUND_GLOW_THEMES[fairyLightTheme];
    const glowScaleMul = isLow ? 1.18 : 1;
    const pushGlow = (x: number, y: number, z: number, scale: number, tint?: THREE.Color) => {
      if (!refs.current.warmGlow || glowPoolIdx >= CAPS.warmGlow) return;
      const s = scale * glowScaleMul;
      DUMMY.position.set(x, y, z);
      DUMMY.rotation.set(0, 0, 0);
      DUMMY.scale.set(s, s, s);
      DUMMY.updateMatrix();
      refs.current.warmGlow.setMatrixAt(glowPoolIdx, DUMMY.matrix);
      refs.current.warmGlow.setColorAt(
        glowPoolIdx,
        tint ?? groundPalette[glowPoolIdx % groundPalette.length]
      );
      glowPoolIdx++;
    };

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      const ox = c.cx * CHUNK_SIZE;
      const oz = c.cz * CHUNK_SIZE;

      for (const g of c.warmGlow) {
        pushGlow(ox + g.x, g.y, oz + g.z, g.scale);
      }

      for (const it of c.interactables) {
        const wx = ox + it.x;
        const wz = oz + it.z;
        if (it.kind === 'tree') {
          DUMMY.position.set(wx, it.y, wz);
          DUMMY.rotation.set(0, it.rotY, 0);
          DUMMY.scale.set(it.scale, it.scale, it.scale);
          DUMMY.updateMatrix();
          const effectiveStage = litTrees[it.id] ? 'lit' : treeStage;
          if (effectiveStage === 'lit') {
            if (litIdx < CAPS.kkTreeLit) {
              refs.current.kkTreeLitBody?.setMatrixAt(litIdx, DUMMY.matrix);
              refs.current.kkTreeLitNoGiftsBody?.setMatrixAt(litIdx, DUMMY.matrix);
              refs.current.kkTreeLitGlow?.setMatrixAt(litIdx, DUMMY.matrix);
              litIdx++;
              pushGlow(wx, 0.04, wz, it.id === 'tree_0_0_grand' ? 17.5 : 9.5);
            }
          } else if (bareIdx < CAPS.kkTreeBare) {
            refs.current.kkTreeBare?.setMatrixAt(bareIdx++, DUMMY.matrix);
          }
        } else if (it.kind === 'gift') {
          if (finaleUnlocked && gameMode === 'play' && !openedGifts[it.id] && giftIdx < CAPS.interactiveGift) {
            DUMMY.position.set(wx, it.y, wz);
            DUMMY.rotation.set(0, it.rotY, 0);
            DUMMY.scale.set(it.scale, it.scale, it.scale);
            DUMMY.updateMatrix();
            refs.current.interactiveGifts?.setMatrixAt(giftIdx++, DUMMY.matrix);
            pushGlow(wx, 0.035, wz, 3.6);
          }
        } else if (it.kind === 'bell' && bellIdx < CAPS.bell) {
          DUMMY.position.set(wx, 0, wz);
          DUMMY.rotation.set(0, it.rotY, 0);
          DUMMY.scale.set(1, 1, 1);
          DUMMY.updateMatrix();
          refs.current.bellPosts?.setMatrixAt(bellIdx, DUMMY.matrix);

          DUMMY.position.set(wx, 1.85, wz);
          DUMMY.rotation.set(0, it.rotY, 0);
          DUMMY.scale.set(it.scale, it.scale, it.scale);
          DUMMY.updateMatrix();
          refs.current.bells?.setMatrixAt(bellIdx, DUMMY.matrix);
          bellIdx++;
        }
      }
    }

    const finalize = (k: string, count: number) => {
      const m = refs.current[k];
      if (!m) return;
      m.count = count;
      m.instanceMatrix.needsUpdate = true;
    };
    finalize('kkTreeLitBody', litIdx);
    finalize('kkTreeLitNoGiftsBody', litIdx);
    finalize('kkTreeLitGlow', litIdx);
    finalize('kkTreeBare', bareIdx);
    finalize('interactiveGifts', giftIdx);
    finalize('bellPosts', bellIdx);
    finalize('bells', bellIdx);
    finalize('warmGlow', glowPoolIdx);
    if (refs.current.warmGlow?.instanceColor) {
      refs.current.warmGlow.instanceColor.needsUpdate = true;
    }
    if (refs.current.kkLanternGlow) refs.current.kkLanternGlow.visible = townPowerOn;
    if (refs.current.warmGlow) refs.current.warmGlow.visible = townPowerOn;

    // Populate lightweight fake-Bloom halo points for streetlamps & lit trees on Low quality
    if (isLow && townPowerOn) {
      const haloPos: number[] = [];
      const haloCol: number[] = [];
      const starCol = new THREE.Color('#ffd478');
      let lampIdx = 0;
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        const ox = c.cx * CHUNK_SIZE;
        const oz = c.cz * CHUNK_SIZE;
        for (const l of c.kkLanternDecorated) {
          haloPos.push(ox + l.x, l.y + assets.lanternHaloY * l.scale, oz + l.z);
          const col = groundPalette[lampIdx++ % groundPalette.length];
          haloCol.push(col.r, col.g, col.b);
        }
        for (const l of c.kkLanternMini) {
          haloPos.push(ox + l.x, l.y + 0.35 * l.scale, oz + l.z);
          haloCol.push(starCol.r, starCol.g, starCol.b);
        }
        for (const it of c.interactables) {
          if (it.kind === 'tree' && (litTrees[it.id] || treeStage === 'lit')) {
            haloPos.push(ox + it.x, it.y + assets.treeTopY * it.scale, oz + it.z);
            haloCol.push(starCol.r, starCol.g, starCol.b);
          }
        }
      }
      assets.lowHaloGeo.setAttribute('position', new THREE.Float32BufferAttribute(haloPos, 3));
      assets.lowHaloGeo.setAttribute('color', new THREE.Float32BufferAttribute(haloCol, 3));
      assets.lowHaloGeo.computeBoundingSphere();
    }
  }, [assets, chunks, shadows, openedGifts, litTrees, treeStage, townPowerOn, fairyLightTheme, isLow, finaleUnlocked, gameMode]);

  const visCacheRef = useRef<{ gifts: boolean | null; sandboxGifts: boolean | null; tracks: boolean | null }>({
    gifts: null,
    sandboxGifts: null,
    tracks: null,
  });

  // Hide ALL town presents while Final Boss is hoarding them at the Snowfield (visible on Title & once recovered!)
  // Scattered Easter-egg mystery gifts appear exclusively in Free-Play / Sandbox mode (finaleUnlocked)!
  useFrame(() => {
    const gs = useGameStore.getState();
    const showGifts = gameMode === 'title' || (snowfieldDone && !snowfieldGiftHaulRef.active);
    if (showGifts !== visCacheRef.current.gifts) {
      visCacheRef.current.gifts = showGifts;
      const giftKeys = [
        'presentCube',
        'kkPresentRed',
        'kkPresentYellow',
        'kkPresentGreen',
      ];
      for (const k of giftKeys) {
        const m = refs.current[k];
        if (m) m.visible = showGifts;
      }
      if (refs.current.kkTreeLitBody) refs.current.kkTreeLitBody.visible = showGifts;
      if (refs.current.kkTreeLitNoGiftsBody) refs.current.kkTreeLitNoGiftsBody.visible = !showGifts;
    }

    const showSandboxGifts = gs.gameMode === 'play' && gs.finaleUnlocked;
    if (showSandboxGifts !== visCacheRef.current.sandboxGifts) {
      visCacheRef.current.sandboxGifts = showSandboxGifts;
      if (refs.current.interactiveGifts) refs.current.interactiveGifts.visible = showSandboxGifts;
    }

    const showDefaultTracks = gameMode === 'title' || (gs.railTracksBuilt && gs.railVersion === 0);
    if (showDefaultTracks !== visCacheRef.current.tracks) {
      visCacheRef.current.tracks = showDefaultTracks;
      if (refs.current.kkTracksStraight) refs.current.kkTracksStraight.visible = showDefaultTracks;
      if (refs.current.kkTracksCurve) refs.current.kkTracksCurve.visible = showDefaultTracks;
    }
  });

  return (
    <group name="world-instances">
      {/* Cabins (Kenney) + consolidated warm window glow */}
      {ARCHETYPE_IDS.map((id) => (
        <instancedMesh
          key={id}
          ref={(el) => {
            cabinRefs.current[id] = el;
          }}
          args={[assets.cabins[id].shell, assets.sharedMat, CAPS.cabin]}
          castShadow={shadows}
          receiveShadow={shadows}
          frustumCulled={false}
        />
      ))}
      <instancedMesh
        ref={cabinGlowRef}
        args={[assets.glowBoxGeo, assets.windowGlowMat, CAPS.cabinGlow]}
        frustumCulled={false}
      />

      {/* Kenney Snowy Pines & Props */}
      <instancedMesh ref={setRef('treeSnowA')} args={[assets.kenney.treeSnowA, assets.sharedMat, CAPS.tree]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('treeSnowB')} args={[assets.kenney.treeSnowB, assets.sharedMat, CAPS.tree]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('treeSnowC')} args={[assets.kenney.treeSnowC, assets.sharedMat, CAPS.tree]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('fence')} args={[assets.kenney.fence, assets.sharedMat, CAPS.fence]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('snowman')} args={[assets.kenney.snowman, assets.sharedMat, CAPS.snowman]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('snowmanHat')} args={[assets.kenney.snowmanHat, assets.sharedMat, CAPS.snowman]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('presentCube')} args={[assets.kenney.presentCube, assets.sharedMat, CAPS.present]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('bench')} args={[assets.kenney.bench, assets.sharedMat, CAPS.bench]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('reindeer')} args={[assets.kenney.reindeer, assets.sharedMat, CAPS.reindeer]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('rocksMedium')} args={[assets.kenney.rocksMedium, assets.sharedMat, CAPS.rocks]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('rocksLarge')} args={[assets.kenney.rocksLarge, assets.sharedMat, CAPS.rocks]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('snowPile')} args={[assets.kenney.snowPile, assets.sharedMat, CAPS.snowPile]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('snowBunker')} args={[assets.kenney.snowBunker, assets.sharedMat, CAPS.snowBunker]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('garlandBulbs')} args={[assets.bulbGeo, assets.bulbMat, CAPS.garlandBulb]} frustumCulled={false} />
      <instancedMesh ref={setRef('nutcracker')} args={[assets.kenney.nutcracker, assets.sharedMat, CAPS.nutcracker]} receiveShadow={shadows} frustumCulled={false} />

      {/* KayKit Holiday Bits (trees, glowing lights, cocoa lounge, tracks, colorful presents) */}
      <instancedMesh ref={setRef('kkTreeLitBody')} args={[assets.kaykit.treeLitBody, assets.kkBodyMat, CAPS.kkTreeLit]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkTreeLitNoGiftsBody')} args={[assets.kaykit.treeLitNoGiftsBody, assets.kkBodyMat, CAPS.kkTreeLit]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} visible={false} />
      <instancedMesh ref={setRef('kkTreeLitGlow')} args={[assets.kaykit.treeLitGlow, assets.kkGlowMat, CAPS.kkTreeLit]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkTreeBare')} args={[assets.kaykit.treeBare, assets.kkBodyMat, CAPS.kkTreeBare]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkTreeBase')} args={[assets.kaykit.treeBase, assets.kkBodyMat, CAPS.kkTreeLit]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkLanternBody')} args={[assets.kaykit.lanternBody, assets.kkBodyMat, CAPS.lantern]} castShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkLanternGlow')} args={[assets.kaykit.lanternGlow, assets.lanternGlowMat, CAPS.lantern]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkLanternMini')} args={[assets.kaykit.lanternMini, assets.kkBodyMat, CAPS.lantern]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkGingerHouse')} args={[assets.kaykit.gingerHouse, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkGingerMan')} args={[assets.kaykit.gingerMan, assets.kkBodyMat, CAPS.lounge]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkCarpet')} args={[assets.kaykit.carpet, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkChairRed')} args={[assets.kaykit.chairRed, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkChairGreen')} args={[assets.kaykit.chairGreen, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkChairBlue')} args={[assets.kaykit.chairBlue, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkFootstoolRed')} args={[assets.kaykit.footstoolRed, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkFootstoolGreen')} args={[assets.kaykit.footstoolGreen, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkStool')} args={[assets.kaykit.stool, assets.kkBodyMat, CAPS.lounge]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkCocoa')} args={[assets.kaykit.cocoa, assets.kkBodyMat, CAPS.lounge]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkCookie')} args={[assets.kaykit.cookie, assets.kkBodyMat, CAPS.lounge]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkMilk')} args={[assets.kaykit.milk, assets.kkBodyMat, CAPS.lounge]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkPlate')} args={[assets.kaykit.plate, assets.kkBodyMat, CAPS.lounge]} frustumCulled={false} />
      <instancedMesh ref={setRef('kkPresentRed')} args={[assets.kaykit.presentRed, assets.kkBodyMat, CAPS.present]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkPresentYellow')} args={[assets.kaykit.presentYellow, assets.kkBodyMat, CAPS.present]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkPresentGreen')} args={[assets.kaykit.presentGreen, assets.kkBodyMat, CAPS.present]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkTracksCurve')} args={[assets.kaykit.tracksCurve, assets.kkBodyMat, CAPS.tracks]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkTracksStraight')} args={[assets.kaykit.tracksStraight, assets.kkBodyMat, CAPS.tracks]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('kkTracksStation')} args={[assets.kaykit.tracksStation, assets.kkBodyMat, CAPS.tracks]} receiveShadow={shadows} frustumCulled={false} />

      {/* Interactive Props */}
      <instancedMesh ref={setRef('interactiveGifts')} args={[assets.kaykit.presentRed, assets.kkBodyMat, CAPS.interactiveGift]} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('bellPosts')} args={[assets.bellPostGeo, assets.postMat, CAPS.bell]} castShadow={shadows} receiveShadow={shadows} frustumCulled={false} />
      <instancedMesh ref={setRef('bells')} args={[assets.kaykit.bell, assets.kkBodyMat, CAPS.bell]} castShadow={shadows} frustumCulled={false} />

      {/* Warm snow glow decals */}
      <instancedMesh
        ref={setRef('warmGlow')}
        args={[assets.glowPlaneGeo, assets.groundGlowMat, CAPS.warmGlow]}
        frustumCulled={false}
        renderOrder={1}
      />

      {/* Lightweight additive lamp & tree-star halos on Low quality (1 draw call, replaces Bloom) */}
      {isLow && townPowerOn && (
        <points
          geometry={assets.lowHaloGeo}
          material={assets.lowHaloMat}
          frustumCulled={false}
          renderOrder={2}
        />
      )}
    </group>
  );
}

// Preload ONLY the world prop models that are actually used in DioramaTown
const WORLD_PRELOAD_URLS: readonly string[] = [
  MODEL_URLS.cabinWall,
  MODEL_URLS.cabinWallWreath,
  MODEL_URLS.cabinWallRoof,
  MODEL_URLS.cabinDoor,
  MODEL_URLS.cabinOverhangDoor,
  MODEL_URLS.cabinWindowA,
  MODEL_URLS.cabinWindowB,
  MODEL_URLS.cabinWindowC,
  MODEL_URLS.cabinWindowLarge,
  MODEL_URLS.cabinCornerLogs,
  MODEL_URLS.cabinRoofSnow,
  MODEL_URLS.cabinRoofSnowChimney,
  MODEL_URLS.cabinRoofSnowDormer,
  MODEL_URLS.treeSnowA,
  MODEL_URLS.treeSnowB,
  MODEL_URLS.treeSnowC,
  MODEL_URLS.cabinFence,
  MODEL_URLS.snowman,
  MODEL_URLS.snowmanHat,
  MODEL_URLS.presentCube,
  MODEL_URLS.bench,
  MODEL_URLS.reindeer,
  MODEL_URLS.sled,
  MODEL_URLS.rocksMedium,
  MODEL_URLS.rocksLarge,
  MODEL_URLS.snowPile,
  MODEL_URLS.snowBunker,
  MODEL_URLS.nutcracker,
  MODEL_URLS.kkTreeBare,
  MODEL_URLS.kkTreeDecorated,
  MODEL_URLS.kkTreeUnlit,
  MODEL_URLS.kkTreeBase,
  MODEL_URLS.kkLanternDecorated,
  MODEL_URLS.kkLanternMini,
  MODEL_URLS.kkBellDecorated,
  MODEL_URLS.kkGingerbreadHouse,
  MODEL_URLS.kkGingerbreadMan,
  MODEL_URLS.kkCarpetLarge,
  MODEL_URLS.kkChairRed,
  MODEL_URLS.kkChairGreen,
  MODEL_URLS.kkChairBlue,
  MODEL_URLS.kkFootstoolRed,
  MODEL_URLS.kkFootstoolGreen,
  MODEL_URLS.kkStool,
  MODEL_URLS.kkHotChocolate,
  MODEL_URLS.kkCookie,
  MODEL_URLS.kkMilk,
  MODEL_URLS.kkPlateDecorated,
  MODEL_URLS.kkPresentRed,
  MODEL_URLS.kkPresentYellow,
  MODEL_URLS.kkPresentGreen,
  MODEL_URLS.kkTracksCurve,
  MODEL_URLS.kkTracksStraight,
  MODEL_URLS.kkTracksStation,
  MODEL_URLS.kkTrainLoco,
  MODEL_URLS.kkTrainCoal,
  MODEL_URLS.kkTrainEmpty,
  MODEL_URLS.kkTrainPresents,
  MODEL_URLS.kkSnowballCannon,
];
WORLD_PRELOAD_URLS.forEach((url) => useGLTF.preload(url));
