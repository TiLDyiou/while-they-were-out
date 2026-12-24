import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import type * as THREE from 'three';

export const KAYKIT_ANIM_URLS = {
  general: '/models/kaykit-chars/Rig_Medium_General.glb',
  movement: '/models/kaykit-chars/Rig_Medium_MovementBasic.glb',
  simulation: '/models/kaykit-chars/Rig_Medium_Simulation.glb',
  tools: '/models/kaykit-chars/Rig_Medium_Tools.glb',
  ranged: '/models/kaykit-chars/Rig_Medium_CombatRanged.glb',
} as const;

const NEEDED_CLIPS = new Set([
  'Idle_A',
  'Idle_B',
  'Interact',
  'Throw',
  'Hit_A',
  'Death_A',
  'Death_A_Pose',
  'T-Pose',
  'Walking_A',
  'Running_A',
  'Running_B',
  'Jump_Idle',
  'Sit_Chair_Idle',
  'Sit_Floor_Idle',
  'Push_Ups',
  'Waving',
  'Cheering',
  'Hammering',
  'Holding_B',
  'Ranged_Magic_Raise',
  'Ranged_Magic_Spellcasting',
  'Ranged_Magic_Spellcasting_Long',
]);

/**
 * Loads the exact shared KayKit Rig_Medium animation subset used by player (Rogue),
 * RPG story actors, town residents, and the seated author NPC.
 */
export function useKayKitClips(): THREE.AnimationClip[] {
  const { animations: general } = useGLTF(KAYKIT_ANIM_URLS.general);
  const { animations: movement } = useGLTF(KAYKIT_ANIM_URLS.movement);
  const { animations: simulation } = useGLTF(KAYKIT_ANIM_URLS.simulation);
  const { animations: tools } = useGLTF(KAYKIT_ANIM_URLS.tools);
  const { animations: ranged } = useGLTF(KAYKIT_ANIM_URLS.ranged);

  return useMemo(() => {
    const out: THREE.AnimationClip[] = [];
    const seen = new Set<string>();
    for (const clip of [...general, ...movement, ...simulation, ...tools, ...ranged]) {
      if (NEEDED_CLIPS.has(clip.name) && !seen.has(clip.name)) {
        seen.add(clip.name);
        out.push(clip);
      }
    }
    return out;
  }, [general, movement, simulation, tools, ranged]);
}

Object.values(KAYKIT_ANIM_URLS).forEach((url) => useGLTF.preload(url));
