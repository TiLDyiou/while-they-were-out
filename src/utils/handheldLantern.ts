import * as THREE from 'three';

export interface HandheldLanternRig {
  group: THREE.Group;
  light: THREE.PointLight;
  dispose: () => void;
}

/**
 * GLTFLoader sanitizes node names (stripping `.`), so `handslot.l` becomes `handslotl`.
 * Look up both forms so attachment always resolves.
 */
export function getHandSlot(root: THREE.Object3D, side: 'l' | 'r'): THREE.Object3D | undefined {
  return root.getObjectByName(`handslot${side}`) ?? root.getObjectByName(`handslot.${side}`);
}

/**
 * Low-poly handheld lantern (đèn lồng cầm tay) whose origin (0, 0, 0) sits at
 * the top carry bail gripped by the character's fist, dangling downward to y = -0.44.
 */
export function createHandheldLantern(): HandheldLanternRig {
  const group = new THREE.Group();
  group.name = 'handheld-lantern';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const ironMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#333a45',
      metalness: 0.45,
      roughness: 0.55,
    })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#c49a45',
      metalness: 0.5,
      roughness: 0.4,
    })
  );
  const baseMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#3b322c',
      metalness: 0.25,
      roughness: 0.65,
    })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ffe08a',
      emissive: '#ffaa33',
      emissiveIntensity: 2.2,
      roughness: 0.25,
    })
  );
  const flameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#fff9e6',
      emissive: '#ffd266',
      emissiveIntensity: 3.2,
      roughness: 0.1,
    })
  );

  // Carry handle arch (gripped at y = 0)
  const handle = new THREE.Mesh(track(new THREE.TorusGeometry(0.085, 0.016, 6, 12, Math.PI)), ironMat);
  handle.position.set(0, -0.075, 0);
  group.add(handle);

  // Top finial, roof cone, and brass collar
  const finial = new THREE.Mesh(track(new THREE.CylinderGeometry(0.03, 0.03, 0.035, 6)), brassMat);
  finial.position.set(0, -0.095, 0);
  group.add(finial);

  const roof = new THREE.Mesh(track(new THREE.ConeGeometry(0.145, 0.085, 6)), ironMat);
  roof.position.set(0, -0.14, 0);
  group.add(roof);

  const collar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.115, 0.125, 0.024, 6)), brassMat);
  collar.position.set(0, -0.185, 0);
  group.add(collar);

  // Warm glowing glass chamber + inner flame core
  const glass = new THREE.Mesh(track(new THREE.CylinderGeometry(0.092, 0.082, 0.19, 6)), glassMat);
  glass.position.set(0, -0.285, 0);
  group.add(glass);

  const flame = new THREE.Mesh(track(new THREE.SphereGeometry(0.038, 8, 8)), flameMat);
  flame.position.set(0, -0.285, 0);
  group.add(flame);

  // 4 dark iron cage bars around the glass
  const barGeo = track(new THREE.BoxGeometry(0.017, 0.2, 0.017));
  for (const sx of [-0.072, 0.072]) {
    for (const sz of [-0.072, 0.072]) {
      const bar = new THREE.Mesh(barGeo, ironMat);
      bar.position.set(sx, -0.285, sz);
      group.add(bar);
    }
  }

  // Bottom base plate
  const base = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.128, 0.048, 6)), baseMat);
  base.position.set(0, -0.395, 0);
  group.add(base);

  // Warm local point light inside the chamber
  const light = new THREE.PointLight('#ffca6a', 2.4, 5.8, 2);
  light.position.set(0, -0.285, 0);
  group.add(light);

  return {
    group,
    light,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/**
 * Cancels parent bone & character rotation so the lantern hangs vertically
 * under gravity with subtle pendulum sway and warm candle flicker.
 */
export function updateGravityLantern(
  rig: HandheldLanternRig,
  parentBone: THREE.Object3D,
  elapsed: number,
  swayAmp: number,
  tmpQuat: THREE.Quaternion,
  tmpSway: THREE.Quaternion,
  tmpEuler: THREE.Euler
): void {
  parentBone.getWorldQuaternion(tmpQuat);
  rig.group.quaternion.copy(tmpQuat).invert();
  tmpEuler.set(
    Math.sin(elapsed * 3.4) * swayAmp,
    0,
    Math.cos(elapsed * 2.7) * swayAmp * 0.7
  );
  tmpSway.setFromEuler(tmpEuler);
  rig.group.quaternion.multiply(tmpSway);
  rig.light.intensity = 2.25 + Math.sin(elapsed * 9.5) * 0.22 + Math.cos(elapsed * 15.1) * 0.1;
}
