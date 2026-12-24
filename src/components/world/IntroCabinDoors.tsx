import { useEffect, useMemo, useRef } from 'react';
import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CABIN_SCALE, MODEL_URLS, NPC_INFO } from '../../config/world';
import { cabinGiftArrivalRef, useGameStore } from '../../stores/useGameStore';
import { applyDuplicateNpcPalette } from '../../utils/characterRecolor';
import type { CabinDoorPlacement } from '../../utils/dioramaGenerator';
import { useKayKitClips } from '../../utils/kayKitAnimations';

// Event-driven gift-greeting timeline (triggered ONLY when a train gift lands at this cabin!):
// 0.00 - 0.85s: Door swings open ('open' clip)
// 0.45 - 1.45s: Resident emerges smoothly from inside doorway (fade/scale in, walk z: 0.4 -> 2.55)
// 1.45 - 2.95s: Resident stands waving warmly for 1.5 seconds ('Waving')
// 2.95 - 4.00s: Resident turns and walks smoothly back inside (z: 2.55 -> 0.4, smooth fade out)
// 3.75 - 4.75s: Door swings gently shut ('close' clip)
const GREET_TOTAL_SEC = 4.9;

function GiftGreetingCabinDoor({ door }: { door: CabinDoorPlacement }) {
  const { scene: doorGltfScene, animations: doorAnims } = useGLTF(MODEL_URLS.cabinDoor);
  const { scene: charGltfScene } = useGLTF(NPC_INFO[door.greeterVariant].url);
  const kayKitClips = useKayKitClips();

  // Extract ONLY the 'door' child mesh into a clean visible wrapper group!
  // (Setting visible=false on parent mesh 'cabin-door-rotate' would hide its child 'door' in Three.js!)
  const clonedDoorRoot = useMemo(() => {
    const wrapper = new THREE.Group();
    const origDoor = doorGltfScene.getObjectByName('door');
    if (origDoor) {
      const leaf = origDoor.clone(true);
      leaf.visible = true;
      leaf.rotation.set(0, 0, 0);
      leaf.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.visible = true;
          obj.castShadow = false;
          obj.receiveShadow = false;
          obj.frustumCulled = false;
        }
      });
      wrapper.add(leaf);
    }
    return wrapper;
  }, [doorGltfScene]);

  const { doorMixer, openAction, closeAction } = useMemo(() => {
    const m = new THREE.AnimationMixer(clonedDoorRoot);
    const openClip = doorAnims.find((a) => a.name === 'open');
    const closeClip = doorAnims.find((a) => a.name === 'close');
    const oA = openClip ? m.clipAction(openClip) : null;
    const cA = closeClip ? m.clipAction(closeClip) : null;
    if (oA) {
      oA.setLoop(THREE.LoopOnce, 1);
      oA.clampWhenFinished = true;
    }
    if (cA) {
      cA.setLoop(THREE.LoopOnce, 1);
      cA.clampWhenFinished = true;
    }
    return { doorMixer: m, openAction: oA, closeAction: cA };
  }, [clonedDoorRoot, doorAnims]);

  const { clonedChar, createdTextures, createdMaterials } = useMemo(() => {
    const c = skeletonClone(charGltfScene);
    c.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        obj.frustumCulled = false;
      }
    });
    const { textures, materials } = applyDuplicateNpcPalette(
      c,
      door.greeterVariant,
      door.greeterPaletteSlot
    );
    // Enable smooth alpha fade when stepping in/out of the doorway!
    for (const mat of materials) {
      mat.transparent = true;
      mat.opacity = 0;
    }
    return { clonedChar: c, createdTextures: textures, createdMaterials: materials };
  }, [charGltfScene, door.greeterVariant, door.greeterPaletteSlot]);

  const { charMixer, charActions } = useMemo(() => {
    const m = new THREE.AnimationMixer(clonedChar);
    const map: Record<string, THREE.AnimationAction> = {};
    for (const clip of kayKitClips) map[clip.name] = m.clipAction(clip);
    return { charMixer: m, charActions: map };
  }, [clonedChar, kayKitClips]);

  const charWrapRef = useRef<THREE.Group | null>(null);
  const doorStateRef = useRef<'closed' | 'open'>('closed');
  const charClipRef = useRef('');
  const lastArrivalTsRef = useRef(0);
  const activeElapsedRef = useRef<number | null>(null);
  const introNextGreetRef = useRef(1.0 + Math.random() * 10.5);

  useEffect(() => {
    // Pre-bind Walking_A immediately at full weight so the skeleton is NEVER in raw T-Pose!
    const walk = charActions['Walking_A'] ?? charActions['Idle_A'];
    if (walk) {
      walk.reset().setEffectiveWeight(1).play();
      charMixer.update(0.02);
      charClipRef.current = walk.getClip().name;
    }
    return () => {
      doorMixer.stopAllAction();
      charMixer.stopAllAction();
      charClipRef.current = '';
      createdTextures.forEach((t) => t.dispose());
      createdMaterials.forEach((m) => m.dispose());
    };
  }, [doorMixer, charMixer, charActions, createdTextures, createdMaterials]);

  const playCharClip = (name: string) => {
    if (charClipRef.current === name) return;
    const prev = charActions[charClipRef.current];
    const next = charActions[name] ?? charActions['Idle_A'];
    if (!next) return;
    if (prev) {
      prev.fadeOut(0.14);
      next.reset().fadeIn(0.14).play();
    } else {
      // Never fadeIn from empty T-Pose bind pose!
      next.reset().setEffectiveWeight(1).play();
    }
    charClipRef.current = name;
  };

  const setCharOpacity = (alpha: number) => {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    for (const mat of createdMaterials) {
      mat.opacity = a;
    }
  };

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const gs = useGameStore.getState();
    const isFrozen =
      gs.freezeActive ||
      gs.sandboxFreezeActive ||
      gs.storyPoseMode === 'freeze_ok' ||
      gs.storyPoseMode === 'freeze_dead';
    if (isFrozen) return;

    // Check if a brand-new sleigh gift just landed at this cabin
    const latestTs = cabinGiftArrivalRef.current[door.cabinIdx] ?? 0;
    if (latestTs > lastArrivalTsRef.current) {
      lastArrivalTsRef.current = latestTs;
      activeElapsedRef.current = 0;
    }

    // During Intro/Title drone tour, residents randomly open doors, step out and wave cheerfully!
    if (gs.gameMode === 'title' && activeElapsedRef.current === null) {
      introNextGreetRef.current -= dt;
      if (introNextGreetRef.current <= 0) {
        activeElapsedRef.current = 0;
        introNextGreetRef.current = 7.5 + Math.random() * 13.5;
      }
    }

    if (activeElapsedRef.current === null) return;

    activeElapsedRef.current += dt;
    const t = activeElapsedRef.current;

    // Door opens at 0.0s, begins closing smoothly at 3.75s as resident steps back inside
    const shouldBeOpen = t < 3.75;
    if (shouldBeOpen && doorStateRef.current !== 'open') {
      doorStateRef.current = 'open';
      closeAction?.stop();
      openAction?.reset().play();
    } else if (!shouldBeOpen && doorStateRef.current !== 'closed') {
      doorStateRef.current = 'closed';
      openAction?.stop();
      closeAction?.reset().play();
    }

    const wrap = charWrapRef.current;
    if (wrap) {
      if (t >= 0.45 && t < 4.0) {
        wrap.visible = true;
        if (t < 1.45) {
          // Step smoothly out from inside the warm doorway (fade in over first 0.45s)
          const u = THREE.MathUtils.clamp((t - 0.45) / 1.0, 0, 1);
          const smooth = u * u * (3 - 2 * u);
          const fadeIn = THREE.MathUtils.clamp((t - 0.45) / 0.45, 0, 1);
          wrap.position.set(0, 0, THREE.MathUtils.lerp(0.4, 2.55, smooth));
          wrap.rotation.y = 0;
          wrap.scale.setScalar(0.72 * THREE.MathUtils.lerp(0.86, 1.0, fadeIn));
          setCharOpacity(fadeIn);
          playCharClip('Walking_A');
        } else if (t < 2.95) {
          // Stand on doorstep waving warmly for 1.5 seconds
          wrap.position.set(0, 0, 2.55);
          wrap.rotation.y = Math.sin((t - 1.45) * 2.6) * 0.2;
          wrap.scale.setScalar(0.72);
          setCharOpacity(1);
          playCharClip('Waving');
        } else {
          // Turn and walk smoothly back inside, fading gently away inside the doorway
          const u = THREE.MathUtils.clamp((t - 2.95) / 1.05, 0, 1);
          const smooth = u * u * (3 - 2 * u);
          const fadeOut = 1 - THREE.MathUtils.clamp((t - 3.45) / 0.52, 0, 1);
          wrap.position.set(0, 0, THREE.MathUtils.lerp(2.55, 0.4, smooth));
          wrap.rotation.y = Math.PI;
          wrap.scale.setScalar(0.72 * THREE.MathUtils.lerp(0.86, 1.0, fadeOut));
          setCharOpacity(fadeOut);
          playCharClip('Walking_A');
        }
      } else {
        wrap.visible = false;
        setCharOpacity(0);
      }
    }

    // Update mixers AFTER selecting clips so first visible frame is already animated (zero T-Pose!)
    doorMixer.update(dt);
    charMixer.update(dt);

    if (t >= GREET_TOTAL_SEC) {
      activeElapsedRef.current = null;
      if (wrap) wrap.visible = false;
      setCharOpacity(0);
    }
  });

  return (
    <group position={[door.x, 0, door.z]} rotation={[0, door.rotY, 0]}>
      <primitive object={clonedDoorRoot} scale={CABIN_SCALE} />
      <group ref={charWrapRef} position={[0, 0, 0.4]} scale={0.72} visible={false}>
        <primitive object={clonedChar} />
      </group>
    </group>
  );
}

export function IntroCabinDoors({ doors }: { doors: CabinDoorPlacement[] }) {
  return (
    <group name="intro-cabin-doors">
      {doors.map((d) => (
        <GiftGreetingCabinDoor key={d.id} door={d} />
      ))}
    </group>
  );
}

useGLTF.preload(MODEL_URLS.cabinDoor);
