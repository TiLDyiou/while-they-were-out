import { Suspense, useEffect, useLayoutEffect, useMemo } from 'react';
import { CuboidCollider, RigidBody } from '@react-three/rapier';
import * as THREE from 'three';
import { GRAPHICS_PRESETS, LIGHTING_PRESETS } from '../../config/graphics';
import { PLAZA_RADIUS, ROAD_WIDTH, STATION_POS } from '../../config/world';
import {
  activeCabinAABBsRef,
  activePropAABBsRef,
  activeSnowmenRef,
  dioramaZonesRef,
  useGameStore,
  type SnowmanTarget,
  type WorldAABB,
} from '../../stores/useGameStore';
import { generateDioramaTown } from '../../utils/dioramaGenerator';
import { setActiveRailObstacles } from '../../utils/railNetwork';
import { AuthorBenchNpc } from './AuthorBenchNpc';
import { FlyingReindeerSleigh } from './FlyingReindeerSleigh';
import { HolidayTrain } from './HolidayTrain';
import { InteractionSystem } from './InteractionSystem';
import { IntroCabinDoors } from './IntroCabinDoors';
import { LivingBeings } from './LivingBeings';
import { PhysicalMiniGames } from './PhysicalMiniGames';
import { QuestWaypoints } from './QuestWaypoints';
import { SandboxProps } from './SandboxProps';
import { StoryActors } from './StoryActors';
import { WorldInstances } from './WorldInstances';

export function DioramaTown() {
  const seed = useGameStore((s) => s.seed);
  const gameMode = useGameStore((s) => s.gameMode);
  const quality = useGameStore((s) => s.quality);
  const lighting = useGameStore((s) => s.lighting);
  const isSharedView = useGameStore((s) => s.isSharedView);
  const setCompanionSpecies = useGameStore((s) => s.setCompanionSpecies);

  const preset = GRAPHICS_PRESETS[quality];
  const lightPreset = LIGHTING_PRESETS[lighting];

  const diorama = useMemo(() => generateDioramaTown(seed), [seed]);
  const chunks = useMemo(() => [diorama.chunk], [diorama]);

  useEffect(() => {
    dioramaZonesRef.current = diorama.zoneCenters;
    if (gameMode === 'title' && !isSharedView) {
      setCompanionSpecies(diorama.companionSpecies);
    }
  }, [diorama, gameMode, isSharedView, setCompanionSpecies]);

  useLayoutEffect(() => {
    const c = diorama.chunk;
    const aabbs: WorldAABB[] = [];
    const propAabbs: WorldAABB[] = [];
    for (const col of c.colliders) {
      const box: WorldAABB = {
        minX: col.x - col.hx,
        maxX: col.x + col.hx,
        minY: col.y - col.hy,
        maxY: col.y + col.hy,
        minZ: col.z - col.hz,
        maxZ: col.z + col.hz,
      };
      if (col.hx >= 2.0 && col.hz >= 2.0 && col.hx < 30 && col.hz < 30) {
        aabbs.push(box);
      }
      if (col.hx < 30 && col.hz < 30) {
        propAabbs.push(box);
      }
    }
    // Include parked Flying Reindeer Sleigh footprint
    const sh = diorama.sleighHome;
    propAabbs.push({
      minX: sh.x - 1.5,
      maxX: sh.x + 1.5,
      minY: 0,
      maxY: 1.5,
      minZ: sh.z - 2.0,
      maxZ: sh.z + 2.0,
    });
    const snowmen: SnowmanTarget[] = [];
    for (const s of c.snowman) snowmen.push({ x: s.x, z: s.z, scale: s.scale });
    for (const s of c.snowmanHat) snowmen.push({ x: s.x, z: s.z, scale: s.scale });

    // Block fixed structures, street lampposts & benches (cabin AABBs already include full window sills & corner logs)
    const CABIN_RAIL_CLEARANCE = 0.25;
    const structureBoxes: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> =
      aabbs.map((b) => ({
        minX: b.minX - CABIN_RAIL_CLEARANCE,
        maxX: b.maxX + CABIN_RAIL_CLEARANCE,
        minZ: b.minZ - CABIN_RAIL_CLEARANCE,
        maxZ: b.maxZ + CABIN_RAIL_CLEARANCE,
      }));
    for (const l of c.kkLanternDecorated) {
      const r = 0.55;
      structureBoxes.push({ minX: l.x - r, maxX: l.x + r, minZ: l.z - r, maxZ: l.z + r });
    }
    for (const b of c.bench) {
      const rot90 = Math.abs(Math.sin(b.rotY)) > 0.5;
      const hx = (rot90 ? 0.42 : 0.65) * b.scale;
      const hz = (rot90 ? 0.65 : 0.42) * b.scale;
      structureBoxes.push({ minX: b.x - hx, maxX: b.x + hx, minZ: b.z - hz, maxZ: b.z + hz });
    }
    for (const g of c.kkGingerbreadHouse) {
      const r = 1.45 * g.scale;
      structureBoxes.push({ minX: g.x - r, maxX: g.x + r, minZ: g.z - r, maxZ: g.z + r });
    }
    for (const rug of c.kkCarpetLarge) {
      // Cover the entire Mage lounge rug + surrounding red/green/blue armchairs so no rail ever clips through!
      const r = 1.85 * rug.scale;
      structureBoxes.push({ minX: rug.x - r, maxX: rug.x + r, minZ: rug.z - r, maxZ: rug.z + r });
    }
    for (const sb of c.snowBunker) {
      const r = 1.2 * sb.scale;
      structureBoxes.push({ minX: sb.x - r, maxX: sb.x + r, minZ: sb.z - r, maxZ: sb.z + r });
    }
    for (const rk of c.rocksLarge) {
      const r = 0.9 * rk.scale;
      structureBoxes.push({ minX: rk.x - r, maxX: rk.x + r, minZ: rk.z - r, maxZ: rk.z + r });
    }
    for (const tr of c.kkTreeBase) {
      structureBoxes.push({ minX: tr.x - 1.8, maxX: tr.x + 1.8, minZ: tr.z - 1.8, maxZ: tr.z + 1.8 });
    }
    for (const it of c.interactables) {
      if (it.kind === 'bell') {
        const r = 1.1;
        structureBoxes.push({ minX: it.x - r, maxX: it.x + r, minZ: it.z - r, maxZ: it.z + r });
      }
    }
    // South Station Rooftop Bell Shelter (snugly beside the station bench, clear of both rail lanes!)
    structureBoxes.push({
      minX: STATION_POS[0] - 0.95,
      maxX: STATION_POS[0] + 0.95,
      minZ: STATION_POS[2] + 0.2 - 0.9,
      maxZ: STATION_POS[2] + 0.2 + 0.9,
    });
    structureBoxes.push({
      minX: sh.x - 1.5,
      maxX: sh.x + 1.5,
      minZ: sh.z - 2.0,
      maxZ: sh.z + 2.0,
    });

    activeCabinAABBsRef.current = aabbs;
    activePropAABBsRef.current = propAabbs;
    setActiveRailObstacles(structureBoxes);
    activeSnowmenRef.current = snowmen;
  }, [diorama]);

  const mats = useMemo(() => {
    return {
      snow: new THREE.MeshStandardMaterial({ color: '#eef5ff', roughness: 0.94, metalness: 0 }),
      woodRim: new THREE.MeshStandardMaterial({ color: '#4a3222', roughness: 0.82, metalness: 0.05 }),
      road: new THREE.MeshStandardMaterial({ color: '#4e5d75', roughness: 0.9, metalness: 0.04 }),
      curb: new THREE.MeshStandardMaterial({ color: '#ceddf2', roughness: 0.94, metalness: 0 }),
      plaza: new THREE.MeshStandardMaterial({ color: '#5f6f8a', roughness: 0.88, metalness: 0.04 }),
    };
  }, []);

  useEffect(() => {
    mats.snow.color.set(lightPreset.snowTint);
    mats.road.color.set(lightPreset.roadTint);
    mats.curb.color.set(lightPreset.curbTint);
    mats.plaza.color.set(lightPreset.plazaTint);
  }, [mats, lightPreset]);

  useEffect(() => {
    return () => {
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [mats]);

  return (
    <group name="diorama-town">
      {/* Ground slab */}
      <RigidBody type="fixed" colliders={false} position={[0, -0.5, 0]}>
        <CuboidCollider args={[50, 0.5, 50]} restitution={0} friction={0} />
      </RigidBody>

      {/* Tabletop snow surface (92 x 92m) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow={preset.shadows} material={mats.snow}>
        <planeGeometry args={[92, 92]} />
      </mesh>

      {/* Warm wooden tabletop diorama frame border */}
      <mesh position={[0, -0.35, -46.6]} material={mats.woodRim}>
        <boxGeometry args={[94.4, 1.4, 1.4]} />
      </mesh>
      <mesh position={[0, -0.35, 46.6]} material={mats.woodRim}>
        <boxGeometry args={[94.4, 1.4, 1.4]} />
      </mesh>
      <mesh position={[-46.6, -0.35, 0]} material={mats.woodRim}>
        <boxGeometry args={[1.4, 1.4, 94.4]} />
      </mesh>
      <mesh position={[46.6, -0.35, 0]} material={mats.woodRim}>
        <boxGeometry args={[1.4, 1.4, 94.4]} />
      </mesh>

      {/* Cross avenues connecting Central Plaza to North / South Station / West / East */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, -4]} material={mats.curb} receiveShadow={preset.shadows}>
        <planeGeometry args={[ROAD_WIDTH + 0.7, 52]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, -4]} material={mats.road} receiveShadow={preset.shadows}>
        <planeGeometry args={[ROAD_WIDTH, 52]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} material={mats.curb} receiveShadow={preset.shadows}>
        <planeGeometry args={[56, ROAD_WIDTH + 0.7]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.017, 0]} material={mats.road} receiveShadow={preset.shadows}>
        <planeGeometry args={[56, ROAD_WIDTH]} />
      </mesh>

      {/* Central Plaza circle */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.022, 0]} material={mats.plaza} receiveShadow={preset.shadows}>
        <circleGeometry args={[PLAZA_RADIUS, 36]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]} material={mats.curb} receiveShadow={preset.shadows}>
        <ringGeometry args={[PLAZA_RADIUS - 0.35, PLAZA_RADIUS + 0.25, 36]} />
      </mesh>

      {/* Full Solid Rapier Colliders */}
      <RigidBody type="fixed" colliders={false}>
        {diorama.chunk.colliders.map((col, i) => (
          <CuboidCollider
            key={i}
            args={[col.hx, col.hy, col.hz]}
            position={[col.x, col.y, col.z]}
            restitution={0}
          />
        ))}
      </RigidBody>

      <WorldInstances chunks={chunks} shadows={preset.shadows} />
      <Suspense fallback={null}>
        <HolidayTrain chunks={chunks} />
      </Suspense>
      <Suspense fallback={null}>
        <FlyingReindeerSleigh home={diorama.sleighHome} />
      </Suspense>
      <Suspense fallback={null}>
        <IntroCabinDoors doors={diorama.cabinDoors} />
      </Suspense>
      <Suspense fallback={null}>
        <LivingBeings chunks={chunks} />
      </Suspense>
      <Suspense fallback={null}>
        <SandboxProps />
      </Suspense>
      <Suspense fallback={null}>
        <StoryActors zoneCenters={diorama.zoneCenters} />
      </Suspense>
      <Suspense fallback={null}>
        <PhysicalMiniGames zoneCenters={diorama.zoneCenters} />
      </Suspense>
      <QuestWaypoints />
      {/* AuthorBenchNpc sits in BOTH Story and Sandbox modes (White & Brown hoodie, freezes on Toy Freeze!) */}
      <Suspense fallback={null}>
        <AuthorBenchNpc />
      </Suspense>
      <InteractionSystem chunks={chunks} />
    </group>
  );
}
