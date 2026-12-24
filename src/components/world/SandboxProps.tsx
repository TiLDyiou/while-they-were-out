import { useMemo, useRef, useState } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MODEL_URLS, STATION_POS } from '../../config/world';
import {
  cookieDropsRef,
  snowfieldGiftHaulRef,
  useGameStore,
} from '../../stores/useGameStore';

export function SandboxProps() {
  const { scene: cookieScene } = useGLTF(MODEL_URLS.kkCookie);
  const { scene: roofBellScene } = useGLTF(MODEL_URLS.kkBellDecorated);
  const { scene: giftRedScene } = useGLTF(MODEL_URLS.kkPresentRed);
  const { scene: giftYellowScene } = useGLTF(MODEL_URLS.kkPresentYellow);
  const { scene: giftGreenScene } = useGLTF(MODEL_URLS.kkPresentGreen);
  const gameMode = useGameStore((s) => s.gameMode);
  const snowfieldDone = useGameStore((s) => s.zonesDone.snowfield);
  const activeCutscene = useGameStore((s) => s.activeCutscene);

  const clonedRoofBell = useMemo(() => roofBellScene.clone(), [roofBellScene]);
  const finaleGiftBox = useMemo(() => giftYellowScene.clone(), [giftYellowScene]);
  // 10 festive presents placed around the central tree base ONLY on Title screen or once recovered from the Snowfield villains!
  const plazaPresents = useMemo(() => {
    const srcs = [giftRedScene, giftRedScene, giftYellowScene, giftGreenScene];
    const scales = [1.02, 0.94, 1.08, 0.98];
    return Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2 + 0.25;
      const k = i % 4;
      return {
        obj: srcs[k].clone(),
        x: Math.cos(a) * 2.35,
        z: Math.sin(a) * 2.35,
        rotY: a + 0.6,
        scale: scales[k],
      };
    });
  }, [giftRedScene, giftYellowScene, giftGreenScene]);
  const finaleGiftRef = useRef<THREE.Group | null>(null);
  const plazaPresentsRef = useRef<THREE.Group | null>(null);
  const lastCookieCheckAtRef = useRef(0);
  const [cookies, setCookies] = useState<
    Array<{ x: number; z: number; key: string; obj: THREE.Object3D }>
  >([]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;

    if (cookieDropsRef.current.length > 0 || cookies.length > 0) {
      const now = performance.now();
      if (now - lastCookieCheckAtRef.current >= 250) {
        lastCookieCheckAtRef.current = now;
        cookieDropsRef.current = cookieDropsRef.current.filter((c) => c.expiresAt > now);
        setCookies((prev) => {
          const cur = cookieDropsRef.current;
          if (prev.length === cur.length && prev.every((p, i) => p.x === cur[i].x && p.z === cur[i].z)) {
            return prev;
          }
          return cur.map((c, i) => {
            const existing = prev.find((p) => p.x === c.x && p.z === c.z);
            return {
              x: c.x,
              z: c.z,
              key: `${i}_${c.expiresAt}`,
              obj: existing ? existing.obj : cookieScene.clone(),
            };
          });
        });
      }
    }

    if (plazaPresentsRef.current) {
      plazaPresentsRef.current.visible =
        gameMode === 'title' || (snowfieldDone && !snowfieldGiftHaulRef.active);
    }

    // Special Thank-You Gift Box presented to the player by the whole town during the finale cutscene!
    if (finaleGiftRef.current) {
      const showFinaleGift = activeCutscene === 'finale_gift_cutscene';
      finaleGiftRef.current.visible = showFinaleGift;
      if (showFinaleGift) {
        finaleGiftRef.current.position.set(0, 0.25 + Math.sin(t * 3.4) * 0.14, 3.6);
        finaleGiftRef.current.rotation.y = t * 1.1;
        const sc = 1.45 + Math.sin(t * 4.5) * 0.08;
        finaleGiftRef.current.scale.setScalar(sc);
      }
    }
  });

  return (
    <group name="sandbox-props">
      {/* Recovered Plaza Present Pile around the central Christmas Tree base */}
      <group
        ref={plazaPresentsRef}
        visible={gameMode === 'title' || (snowfieldDone && !snowfieldGiftHaulRef.active)}
      >
        {plazaPresents.map((p, idx) => (
          <primitive
            key={`plaza_gift_${idx}`}
            object={p.obj}
            position={[p.x, 0, p.z]}
            rotation={[0, p.rotY, 0]}
            scale={p.scale}
          />
        ))}
      </group>

      {/* Cozy South Station Rooftop Bell Shelter (snugly beside the station bench, clear of both rail exits!) */}
      <group position={[STATION_POS[0], 0, STATION_POS[2] + 0.2]}>
        {[-0.65, 0.65].map((px) =>
          [-0.55, 0.55].map((pz) => (
            <mesh key={`${px}_${pz}`} position={[px, 1.05, pz]}>
              <boxGeometry args={[0.14, 2.1, 0.14]} />
              <meshStandardMaterial color="#5c3b28" roughness={0.85} />
            </mesh>
          ))
        )}
        <mesh position={[0, 2.38, 0]} rotation={[0, Math.PI / 4, 0]}>
          <coneGeometry args={[1.38, 0.85, 4]} />
          <meshStandardMaterial color="#eef5ff" roughness={0.9} flatShading />
        </mesh>
        <mesh position={[0, 2.12, 0]}>
          <boxGeometry args={[1.7, 0.16, 1.5]} />
          <meshStandardMaterial color="#7a462a" roughness={0.82} />
        </mesh>
        <primitive object={clonedRoofBell} position={[0, 2.75, 0]} scale={0.92} />
      </group>

      {/* Special Glowing Gift Box presented to the player in the finale cutscene */}
      <group ref={finaleGiftRef} position={[0, 0.25, 3.6]} visible={false}>
        <primitive object={finaleGiftBox} />
        <pointLight position={[0, 0.9, 0]} color="#fde047" intensity={4.2} distance={8} />
      </group>

      {cookies.map((c) => (
        <primitive
          key={c.key}
          object={c.obj}
          position={[c.x, 0.05, c.z]}
          scale={1.35}
        />
      ))}
    </group>
  );
}

useGLTF.preload(MODEL_URLS.kkCookie);
