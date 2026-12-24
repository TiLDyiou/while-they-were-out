import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { Physics } from '@react-three/rapier';
import * as THREE from 'three';
import { GRAPHICS_PRESETS, LIGHTING_PRESETS } from '../../config/graphics';
import {
  captureSnapshotRequestRef,
  playerPosRef,
  useGameStore,
} from '../../stores/useGameStore';
import { PetCompanion } from '../player/PetCompanion';
import { Player } from '../player/Player';
import { DioramaTown } from './DioramaTown';
import { SnowParticles } from './SnowParticles';

/** Captures a clean live 3D frame directly from WebGL for the custom greeting card. */
function CanvasSnapshotBridge() {
  const { gl, scene, camera } = useThree();
  const setCardSnapshotDataUrl = useGameStore((s) => s.setCardSnapshotDataUrl);

  useFrame(() => {
    if (!captureSnapshotRequestRef.pending) return;
    captureSnapshotRequestRef.pending = false;
    try {
      gl.render(scene, camera);
      setCardSnapshotDataUrl(gl.domElement.toDataURL('image/png'));
    } catch {
      // ignore snapshot errors
    }
  });

  return null;
}

function SkyAtmosphere() {
  const lighting = useGameStore((s) => s.lighting);
  const quality = useGameStore((s) => s.quality);
  const preset = LIGHTING_PRESETS[lighting];
  const groupRef = useRef<THREE.Group | null>(null);
  const auroraMatRef = useRef<THREE.ShaderMaterial | null>(null);
  const skyMatRef = useRef<THREE.ShaderMaterial | null>(null);

  const starGeo = useMemo(() => {
    const count = 320;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.18 + Math.random() * 0.82);
      const r = 104;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return geo;
  }, []);

  // 360-degree low-poly snowy mountain / pine ridge silhouette ring
  const ridgeGeo = useMemo(() => {
    const segs = 72;
    const geo = new THREE.CylinderGeometry(72, 78, 16, segs, 2, true);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 2) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const a = Math.atan2(z, x);
        const peak =
          Math.sin(a * 5) * 4.5 +
          Math.cos(a * 11 + 1.2) * 3.1 +
          Math.sin(a * 19 + 0.5) * 1.4;
        pos.setY(i, 7 + Math.max(0.5, peak + 4.5));
      } else if (y < -2) {
        pos.setY(i, -6);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }, []);

  const skyShader = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uTop: { value: new THREE.Color(preset.skyTop) },
          uHorizon: { value: new THREE.Color(preset.skyHorizon) },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          void main() {
            vWorldPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uTop;
          uniform vec3 uHorizon;
          varying vec3 vWorldPos;
          void main() {
            float h = clamp(normalize(vWorldPos).y * 1.45 + 0.08, 0.0, 1.0);
            vec3 col = mix(uHorizon, uTop, pow(h, 0.72));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    []
  );

  const auroraShader = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: preset.auroraOpacity },
        },
        vertexShader: `
          uniform float uTime;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 p = position;
            p.z += sin(p.x * 0.07 + uTime * 0.55) * 5.0 + cos(p.x * 0.13 - uTime * 0.35) * 2.5;
            p.y += sin(p.x * 0.05 + uTime * 0.4) * 2.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float edgeX = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
            float edgeY = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.2, vUv.y);
            float bands = 0.6 + 0.4 * sin(vUv.x * 26.0 + uTime * 0.9);
            vec3 col = mix(vec3(0.18, 0.92, 0.72), vec3(0.54, 0.36, 0.96), vUv.y * 0.85);
            gl_FragColor = vec4(col, edgeX * edgeY * bands * uOpacity);
          }
        `,
      }),
    []
  );

  useEffect(() => {
    skyShader.uniforms.uTop.value.set(preset.skyTop);
    skyShader.uniforms.uHorizon.value.set(preset.skyHorizon);
    auroraShader.uniforms.uOpacity.value =
      preset.auroraOpacity * (quality === 'low' ? 0.92 : 0.68);
  }, [preset.skyTop, preset.skyHorizon, preset.auroraOpacity, quality, skyShader, auroraShader]);

  useEffect(
    () => () => {
      starGeo.dispose();
      ridgeGeo.dispose();
      skyShader.dispose();
      auroraShader.dispose();
    },
    [starGeo, ridgeGeo, skyShader, auroraShader]
  );

  useFrame((state) => {
    if (groupRef.current) {
      groupRef.current.position.set(playerPosRef.x, 0, playerPosRef.z);
    }
    auroraShader.uniforms.uTime.value = state.clock.elapsedTime;
  });

  const starOpacity = preset.starOpacity;

  return (
    <>
      <mesh geometry={ridgeGeo} position={[0, 0, 0]}>
        <meshStandardMaterial
          color={lighting === 'dusk' ? '#2c1e3d' : '#0f1c34'}
          roughness={0.95}
          side={THREE.BackSide}
        />
      </mesh>

      <group ref={groupRef}>
        <mesh renderOrder={-2}>
          <sphereGeometry args={[124, 24, 16]} />
          <primitive ref={skyMatRef} object={skyShader} attach="material" />
        </mesh>

        {starOpacity > 0.01 && (
          <points geometry={starGeo} frustumCulled={false}>
            <pointsMaterial
              color="#dcebff"
              size={1.25}
              sizeAttenuation
              transparent
              opacity={starOpacity}
              depthWrite={false}
              fog={false}
            />
          </points>
        )}

        <group position={[-38, 42, -78]}>
          <mesh>
            <circleGeometry args={[5.2, 28]} />
            <meshBasicMaterial
              color={preset.moonColor}
              transparent
              opacity={0.94}
              fog={false}
            />
          </mesh>
          <mesh position={[0, 0, -0.4]}>
            <circleGeometry args={[11.5, 28]} />
            <meshBasicMaterial
              color={preset.moonColor}
              transparent
              opacity={0.18}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              fog={false}
            />
          </mesh>
        </group>

        {preset.auroraOpacity > 0.01 && (
          <mesh position={[0, 34, -74]} rotation={[0.16, 0, -0.05]}>
            <planeGeometry args={[150, 26, 36, 4]} />
            <primitive ref={auroraMatRef} object={auroraShader} attach="material" />
          </mesh>
        )}
      </group>
    </>
  );
}

function ActivePerfTracker() {
  const setPerfStats = useGameStore((s) => s.setPerfStats);
  const accRef = useRef({ time: 0, frames: 0 });

  useFrame((_, delta) => {
    const acc = accRef.current;
    acc.time += delta;
    acc.frames += 1;
    if (acc.time >= 0.25) {
      const fps = Math.round(acc.frames / acc.time);
      setPerfStats(fps);
      acc.time = 0;
      acc.frames = 0;
    }
  });

  return null;
}

function PerfTracker() {
  const showStats = useGameStore((s) => s.showStats);
  return showStats ? <ActivePerfTracker /> : null;
}

export function Scene() {
  const gameMode = useGameStore((s) => s.gameMode);
  const quality = useGameStore((s) => s.quality);
  const lighting = useGameStore((s) => s.lighting);
  const treeStage = useGameStore((s) => s.treeStage);
  const townPowerOn = useGameStore((s) => s.townPowerOn);
  const fairyLightTheme = useGameStore((s) => s.fairyLightTheme);
  const cardOpen = useGameStore((s) => s.cardOpen);
  const isTitleBright = gameMode === 'title' || cardOpen;

  const plazaLightColor =
    fairyLightTheme === 'aurora'
      ? '#5eead4'
      : fairyLightTheme === 'violet'
        ? '#c084fc'
        : fairyLightTheme === 'rose'
          ? '#fb7185'
          : fairyLightTheme === 'festive'
            ? '#f87171'
            : fairyLightTheme === 'multicolor'
              ? '#93c5fd'
              : '#ffbe6b';

  const preset = GRAPHICS_PRESETS[quality];
  const lightPreset = LIGHTING_PRESETS[lighting];
  const isLow = quality === 'low';
  const { gl } = useThree();

  // Compensate gently for disabled postprocessing Bloom on Low while preserving cozy night contrast
  useEffect(() => {
    gl.toneMappingExposure = isLow ? (townPowerOn ? 1.2 : 1.12) : 1.08;
  }, [gl, isLow, townPowerOn]);

  const bgColor = !townPowerOn ? '#091428' : lightPreset.bg;
  const fogDensity = lightPreset.baseFogDensity * preset.fogDensityScale;

  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
  const shadowTarget = useMemo(() => new THREE.Object3D(), []);
  const shadowSnapRef = useRef({ sx: NaN, sz: NaN, lighting: '' });

  useFrame(() => {
    const light = dirLightRef.current;
    if (!light) return;
    const frustumSize = 56;
    const texel = frustumSize / preset.shadowMapSize;
    const sx = Math.round(playerPosRef.x / texel) * texel;
    const sz = Math.round(playerPosRef.z / texel) * texel;
    const snap = shadowSnapRef.current;
    if (sx === snap.sx && sz === snap.sz && lighting === snap.lighting) return;
    snap.sx = sx;
    snap.sz = sz;
    snap.lighting = lighting;
    light.position.set(
      sx + lightPreset.dirOffset[0],
      lightPreset.dirOffset[1],
      sz + lightPreset.dirOffset[2]
    );
    shadowTarget.position.set(sx, 0, sz);
    shadowTarget.updateMatrixWorld();
  });

  return (
    <>
      <color attach="background" args={[bgColor]} />
      <fogExp2 attach="fog" args={[bgColor, fogDensity]} />

      {/* Subtle warm fill on Low quality so cabins & roads stay readable without washing out night mood */}
      {isLow && (
        <ambientLight
          color={townPowerOn ? '#f5e4cf' : '#9bb8e8'}
          intensity={townPowerOn ? 0.2 : 0.1}
        />
      )}

      <hemisphereLight
        color={townPowerOn ? lightPreset.hemiSky : '#4f73b0'}
        groundColor={
          townPowerOn ? (isLow ? '#364566' : lightPreset.hemiGround) : '#182a4c'
        }
        intensity={
          townPowerOn
            ? lightPreset.hemiIntensity * (isTitleBright ? 1.22 : 1) * (isLow ? 1.12 : 1)
            : lightPreset.hemiIntensity * (isLow ? 0.9 : 0.8)
        }
      />
      <primitive object={shadowTarget} />
      <directionalLight
        ref={dirLightRef}
        target={shadowTarget}
        position={lightPreset.dirOffset}
        color={townPowerOn ? lightPreset.dirColor : '#8ab0ea'}
        intensity={
          townPowerOn
            ? lightPreset.dirIntensity * (isTitleBright ? 1.22 : 1) * (isLow ? 1.12 : 1)
            : lightPreset.dirIntensity * (isLow ? 0.9 : 0.8)
        }
        castShadow={preset.shadows}
        shadow-mapSize={[preset.shadowMapSize, preset.shadowMapSize]}
        shadow-camera-left={-28}
        shadow-camera-right={28}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-camera-near={1}
        shadow-camera-far={95}
        shadow-bias={-0.0006}
        shadow-normalBias={0.04}
      />

      {/* Central plaza streetlamp & hearth bounce light (tinted by Mage's theme!) */}
      <pointLight
        position={[0, 5.5, 0]}
        color={plazaLightColor}
        intensity={
          !townPowerOn
            ? 0
            : (isTitleBright ? 6.4 : treeStage === 'lit' ? 4.6 : 1.8) * (isLow ? 1.35 : 1)
        }
        distance={isTitleBright ? 34 : isLow ? 36 : 26}
        decay={isLow ? 1.55 : 1.8}
      />

      <SkyAtmosphere />

      <Physics gravity={[0, -20, 0]}>
        <DioramaTown />
        <Suspense fallback={null}>
          <Player />
        </Suspense>
      </Physics>

      <Suspense fallback={null}>
        <PetCompanion />
      </Suspense>

      <SnowParticles />

      {preset.bloom && (
        <EffectComposer multisampling={0}>
          <Bloom mipmapBlur levels={5} radius={0.62} luminanceThreshold={0.86} intensity={0.58} />
          <Vignette eskil={false} offset={0.22} darkness={0.48} />
        </EffectComposer>
      )}

      <CanvasSnapshotBridge />
      <PerfTracker />
    </>
  );
}
