import * as THREE from 'three';
import { createInstancedMesh } from './SceneResourcePool.js';
import { SURFACE_PALETTE } from './SurfaceLibrary.js';

const ARMOR_COLORS = Object.freeze([
  0x48545a,
  0x39474c,
  0x5a5045,
  0x43504a,
  0x625746,
  0x374248,
]);

function matrix(position, scale, rotation = new THREE.Euler()) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(rotation),
    new THREE.Vector3(...scale),
  );
}

function markReplacementAnchor(root, contract) {
  root.userData.assetAnchor = true;
  root.userData.replacementContract = contract;
  return root;
}

function disableRaycast(root) {
  root.traverse((object) => {
    object.userData.nonInteractive = true;
    if (object.isMesh) object.raycast = () => {};
  });
}

export function buildAssemblyPoint(materials, pool, {
  qualityTier = 'high',
  palette = SURFACE_PALETTE,
} = {}) {
  const root = markReplacementAnchor(new THREE.Group(), 'chapter-1-assembly-point');
  root.name = 'chapter-1-assembly-point';
  root.position.set(5.35, 0.05, -154.6);

  const unitBox = pool.geometry('unit-box', () => new THREE.BoxGeometry(1, 1, 1));
  const carrierMaterial = pool.material('assembly-carrier-shell', () => new THREE.MeshStandardMaterial({
    color: 0x283238,
    roughness: 0.92,
    metalness: 0.64,
  }));
  const armorMaterial = pool.material('assembly-mismatched-armor', () => new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.7,
  }));
  const weldMaterial = pool.material('assembly-weld-metal', () => new THREE.MeshStandardMaterial({
    color: 0x6d5a42,
    emissive: 0x7a3e1d,
    emissiveIntensity: 0.16,
    roughness: 0.76,
    metalness: 0.8,
  }));
  const sensorMaterial = pool.material('assembly-sensor-band', () => new THREE.MeshStandardMaterial({
    color: 0x12252a,
    emissive: 0x4f8d91,
    emissiveIntensity: 0.38,
    roughness: 0.35,
    metalness: 0.62,
  }));

  const carrier = markReplacementAnchor(new THREE.Group(), 'patched-carrier');
  carrier.name = 'patched-carrier';
  const body = new THREE.Mesh(unitBox, carrierMaterial);
  body.name = 'carrier-armored-body';
  body.position.y = 1.4;
  body.scale.set(6.6, 2.6, 7.8);
  body.castShadow = true;
  body.receiveShadow = true;
  carrier.add(body);

  const armorTransforms = [
    matrix([-2.35, 1.72, -3.96], [1.55, 1.18, 0.12], new THREE.Euler(0, 0, -0.025)),
    matrix([-0.55, 1.54, -3.97], [1.78, 1.48, 0.13], new THREE.Euler(0, 0, 0.018)),
    matrix([1.45, 1.62, -3.98], [1.94, 1.28, 0.14], new THREE.Euler(0, 0, -0.014)),
    matrix([-3.36, 1.42, -1.82], [0.14, 1.62, 2.08], new THREE.Euler(0, 0, 0.022)),
    matrix([3.36, 1.34, 0.32], [0.14, 1.45, 2.02], new THREE.Euler(0, 0, -0.018)),
    matrix([0.72, 2.74, 0.55], [2.28, 0.12, 2.08], new THREE.Euler(0, 0.015, 0)),
  ];
  const armor = createInstancedMesh({ geometry: unitBox, material: armorMaterial, transforms: armorTransforms });
  armor.name = 'carrier-armor-bank';
  ARMOR_COLORS.forEach((color, index) => armor.setColorAt(index, new THREE.Color(color)));
  armor.instanceColor.needsUpdate = true;
  armor.castShadow = true;
  carrier.add(armor);

  const weldTransforms = [
    matrix([-1.42, 1.34, -4.08], [0.055, 1.5, 0.035]),
    matrix([0.38, 1.35, -4.09], [0.055, 1.58, 0.035]),
    matrix([-3.48, 1.45, -0.76], [0.035, 1.3, 0.08]),
    matrix([3.48, 1.35, 1.42], [0.035, 1.18, 0.08]),
    matrix([0.65, 2.84, -0.5], [1.9, 0.035, 0.055]),
  ];
  const weldStrips = createInstancedMesh({ geometry: unitBox, material: weldMaterial, transforms: weldTransforms });
  weldStrips.name = 'carrier-weld-strips';
  carrier.add(weldStrips);

  const wheelGeometry = pool.geometry('assembly-wheel', () => new THREE.CylinderGeometry(0.52, 0.52, 0.34, 10));
  const wheelTransforms = [];
  for (const x of [-3.28, 3.28]) {
    for (const z of [-2.55, 2.55]) {
      wheelTransforms.push(matrix([x, 0.52, z], [1, 1, 1], new THREE.Euler(0, 0, Math.PI / 2)));
    }
  }
  const wheels = createInstancedMesh({ geometry: wheelGeometry, material: materials.hullDark, transforms: wheelTransforms });
  wheels.name = 'carrier-wheel-bank';
  carrier.add(wheels);

  const structuralTransforms = [
    matrix([0.65, 2.72, 1.18], [3.15, 0.38, 2.35]),
    matrix([0.58, 3.08, 1.58], [3.05, 0.5, 0.16]),
    matrix([0, 0.46, -4.02], [5.85, 0.42, 0.22]),
  ];
  const structural = createInstancedMesh({ geometry: unitBox, material: materials.rust, transforms: structuralTransforms });
  structural.name = 'carrier-roof-and-bumper-bank';
  carrier.add(structural);
  root.add(carrier);

  const crewSilhouettes = new THREE.Group();
  crewSilhouettes.name = 'crew-silhouettes';
  crewSilhouettes.userData.compatibilityAnchor = true;
  root.add(crewSilhouettes);
  const crewGeometry = pool.geometry('assembly-crew-capsule', () => new THREE.CapsuleGeometry(0.31, 1.02, 4, 8));
  const hetie = markReplacementAnchor(new THREE.Group(), 'hetie-knife-silhouette');
  hetie.name = 'hetie-knife-silhouette';
  hetie.position.set(-1.05, 3.12, 1.08);
  hetie.rotation.z = -0.14;
  const hetieBody = new THREE.Mesh(crewGeometry, materials.hullDark);
  hetieBody.name = 'hetie-roofline-body';
  hetieBody.position.y = 0.8;
  const knife = new THREE.Mesh(unitBox, materials.rib);
  knife.name = 'hetie-grinding-knife';
  knife.position.set(0.42, 0.7, -0.48);
  knife.rotation.y = -0.42;
  knife.scale.set(0.075, 0.055, 1.25);
  hetie.add(hetieBody, knife);
  crewSilhouettes.add(hetie);

  const gunner = markReplacementAnchor(new THREE.Group(), 'heavy-gunner-silhouette');
  gunner.name = 'heavy-gunner-silhouette';
  gunner.position.set(-3.72, 0.02, -1.75);
  gunner.rotation.y = -0.18;
  const gunnerBody = new THREE.Mesh(crewGeometry, materials.hullDark);
  gunnerBody.name = 'heavy-gunner-body';
  gunnerBody.position.y = 0.92;
  gunnerBody.scale.set(1.08, 1.16, 1.08);
  const cannon = new THREE.Mesh(unitBox, materials.hullDark);
  cannon.name = 'heavy-gunner-cannon';
  cannon.position.set(0.36, 1.03, -0.64);
  cannon.rotation.x = -0.04;
  cannon.scale.set(0.28, 0.32, 2.08);
  const tallyTransforms = Array.from({ length: 7 }, (_, index) => (
    matrix([0.515, 1.12, -0.18 - index * 0.13], [0.018, 0.16, 0.035], new THREE.Euler(0, 0, 0.22))
  ));
  const tallies = createInstancedMesh({ geometry: unitBox, material: weldMaterial, transforms: tallyTransforms });
  tallies.name = 'heavy-gunner-tally-marks';
  gunner.add(gunnerBody, cannon, tallies);
  crewSilhouettes.add(gunner);

  const sensor = markReplacementAnchor(new THREE.Group(), 'sensor-band-silhouette');
  sensor.name = 'sensor-band-silhouette';
  sensor.position.set(-2.45, 0.02, 1.9);
  sensor.rotation.set(0.2, 0.22, 0.1);
  const sensorBody = new THREE.Mesh(crewGeometry, materials.hullDark);
  sensorBody.name = 'sensor-operator-body';
  sensorBody.position.y = 0.72;
  sensorBody.scale.set(0.88, 0.82, 0.88);
  const sensorNode = new THREE.Mesh(unitBox, sensorMaterial);
  sensorNode.name = 'sensor-band-node';
  sensorNode.position.set(0, 1.38, -0.16);
  sensorNode.scale.set(0.48, 0.075, 0.16);
  sensor.add(sensorBody, sensorNode);
  crewSilhouettes.add(sensor);

  const roofSpotlight = new THREE.SpotLight(
    palette.warmWork ?? 0xd28a52,
    0,
    72,
    Math.PI / 8.5,
    0.62,
    1.45,
  );
  roofSpotlight.name = 'carrier-roof-spotlight';
  roofSpotlight.position.set(-0.1, 5.65, 1.2);
  roofSpotlight.target.name = 'carrier-roof-spotlight-target';
  roofSpotlight.target.position.set(-2.9, 0.7, -5.8);
  roofSpotlight.userData.baseIntensity = qualityTier === 'low' ? 230 : 285;
  root.add(roofSpotlight, roofSpotlight.target);

  disableRaycast(root);
  let exposure = 0;
  function setExposure(value) {
    exposure = Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
    root.visible = exposure > 0;
    roofSpotlight.intensity = roofSpotlight.userData.baseIntensity * exposure;
    weldMaterial.emissiveIntensity = 0.08 + exposure * 0.22;
    return exposure;
  }
  setExposure(0);

  return {
    root,
    setExposure,
    get exposure() { return exposure; },
    handles: {
      carrier,
      armor,
      weldStrips,
      hetie,
      gunner,
      sensor,
      crewSilhouettes,
      roofSpotlight,
    },
  };
}
