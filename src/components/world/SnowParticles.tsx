import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GRAPHICS_PRESETS } from '../../config/graphics';
import { useGameStore } from '../../stores/useGameStore';
import { createSnowflakeTexture } from '../../utils/geometryUtils';

const HEIGHT = 26;

/**
 * 100% GPU-animated town-wide snowfall covering the entire diorama evenly from every camera angle
 * (Title tour, Intro, cutscenes, ground play, and flying sleigh) with zero per-frame JS loops.
 */
export function SnowParticles() {
  const quality = useGameStore((s) => s.quality);
  const { gl } = useThree();
  const preset = GRAPHICS_PRESETS[quality];
  const count = preset.snowCount;
  const area = preset.snowArea;

  const { geometry, material, texture } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const spd = new Float32Array(count);
    const ph = new Float32Array(count);
    const sz = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * area;
      pos[i * 3 + 1] = Math.random() * HEIGHT;
      pos[i * 3 + 2] = (Math.random() - 0.5) * area;
      spd[i] = 1.4 + Math.random() * 1.9;
      ph[i] = Math.random() * Math.PI * 2;
      sz[i] = 0.13 + Math.random() * 0.11;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(spd, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));

    const tex = createSnowflakeTexture();
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uArea: { value: area },
        uHeight: { value: HEIGHT },
        uScale: { value: 400 },
        uMap: { value: tex },
      },
      vertexShader: `
        attribute float aSpeed;
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uArea;
        uniform float uHeight;
        uniform float uScale;
        varying float vAlpha;

        void main() {
          float halfA = uArea * 0.5;
          float y = mod(position.y - uTime * aSpeed, uHeight);
          float driftX = position.x + uTime * 0.45 + sin(uTime * 1.1 + aPhase) * 0.42;
          float driftZ = position.z + uTime * 0.20 + cos(uTime * 0.9 + aPhase) * 0.34;
          float x = mod(driftX + halfA, uArea) - halfA;
          float z = mod(driftZ + halfA, uArea) - halfA;

          vec4 mvPos = modelViewMatrix * vec4(x, y, z, 1.0);
          gl_Position = projectionMatrix * mvPos;
          float dist = max(1.0, -mvPos.z);
          gl_PointSize = clamp(aSize * uScale / dist, 1.5, 20.0);

          float fadeY = smoothstep(0.0, 1.4, y) * smoothstep(uHeight, uHeight - 2.8, y);
          float fadeRim = smoothstep(halfA, halfA - 4.0, max(abs(x), abs(z)));
          vAlpha = 0.8 * fadeY * fadeRim;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying float vAlpha;

        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float a = tex.a * vAlpha;
          if (a < 0.02) discard;
          gl_FragColor = vec4(vec3(0.91, 0.95, 1.0) * tex.rgb, a);
        }
      `,
    });

    return { geometry: geo, material: mat, texture: tex };
  }, [count, area]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    };
  }, [geometry, material, texture]);

  useFrame((state) => {
    material.uniforms.uTime.value = state.clock.elapsedTime;
    material.uniforms.uScale.value = gl.domElement.height * 0.5;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
