import * as THREE from 'three';
import { addGratedFloor, addHullRibs, statusLight } from './materials.js';
import { createInstancedMesh } from './SceneResourcePool.js';
import { buildExteriorScaleLayers } from './buildExteriorScaleLayers.js';
import { buildFractureWound } from './FractureMaterial.js';
import { AIRLOCK_LAYOUT } from './AirlockLayout.js';
import { buildAssemblyPoint } from './buildAssemblyPoint.js';

export function buildAirlock(materials, pool) {
  const airlock = new THREE.Group();
  airlock.name = 'pressure-airlock';

  const frameMaterial = materials.rib.clone();
  frameMaterial.color.setHex(0x4d595e);
  const darkFrame = materials.hullDark.clone();
  darkFrame.color.setHex(0x101619);
  const unitBox = pool.geometry('unit-box', () => new THREE.BoxGeometry(1, 1, 1));

  const chamber = new THREE.Group();
  chamber.name = 'airlock-pressure-chamber';
  chamber.position.z = AIRLOCK_LAYOUT.chamber.localZ;
  const shellTransforms = [
    new THREE.Matrix4().makeScale(0.72, 7.3, 4.55).setPosition(-4.65, 3.55, 0),
    new THREE.Matrix4().makeScale(0.72, 7.3, 4.55).setPosition(4.65, 3.55, 0),
    new THREE.Matrix4().makeScale(10, 0.52, 4.55).setPosition(0, 7.12, 0),
    new THREE.Matrix4().makeScale(10, 0.32, 4.55).setPosition(0, 0.08, 0),
  ];
  const chamberShell = createInstancedMesh({ geometry: unitBox, material: darkFrame, transforms: shellTransforms });
  chamberShell.name = 'airlock-chamber-shell';
  const ribTransforms = [];
  for (const z of [-1.75, -0.55, 0.55, 1.75]) {
    ribTransforms.push(
      new THREE.Matrix4().makeScale(0.22, 6.65, 0.2).setPosition(-4.25, 3.45, z),
      new THREE.Matrix4().makeScale(0.22, 6.65, 0.2).setPosition(4.25, 3.45, z),
      new THREE.Matrix4().makeScale(8.3, 0.2, 0.2).setPosition(0, 6.75, z),
    );
  }
  const chamberRibs = createInstancedMesh({ geometry: unitBox, material: frameMaterial, transforms: ribTransforms });
  chamberRibs.name = 'airlock-chamber-ribs';
  chamber.add(chamberShell, chamberRibs);
  airlock.add(chamber);

  const sealTransforms = [AIRLOCK_LAYOUT.innerDoor.localZ, AIRLOCK_LAYOUT.outerDoor.localZ].map(
    (z) => new THREE.Matrix4().makeTranslation(0, 3.45, z),
  );
  const sealRings = createInstancedMesh({
    geometry: pool.geometry('airlock-seal-ring', () => new THREE.TorusGeometry(4.3, 0.2, 7, 28)),
    material: frameMaterial,
    transforms: sealTransforms,
  });
  sealRings.name = 'airlock-seal-rings';
  airlock.add(sealRings);

  const thresholdTransforms = [AIRLOCK_LAYOUT.innerDoor.localZ, AIRLOCK_LAYOUT.outerDoor.localZ].map(
    (z) => new THREE.Matrix4().makeScale(9.35, 0.34, 0.86).setPosition(0, 0.12, z),
  );
  const threshold = createInstancedMesh({ geometry: unitBox, material: darkFrame, transforms: thresholdTransforms });
  threshold.name = 'airlock-threshold';
  airlock.add(threshold);

  const doorMaterial = materials.hull.clone();
  doorMaterial.color.setHex(0x2b373c);
  const leafGeometry = pool.geometry('airlock-thick-leaf', () => new THREE.BoxGeometry(4.05, 6.55, 0.68));
  const innerDoor = new THREE.Group();
  innerDoor.name = 'airlock-inner-door';
  innerDoor.position.set(0, AIRLOCK_LAYOUT.innerDoor.openLift, AIRLOCK_LAYOUT.innerDoor.localZ);
  const innerTransforms = [-2.04, 2.04].map((x) => new THREE.Matrix4().makeTranslation(x, 3.45, 0));
  const innerPanels = createInstancedMesh({ geometry: leafGeometry, material: doorMaterial, transforms: innerTransforms });
  innerPanels.name = 'airlock-inner-panels';
  innerPanels.castShadow = true;
  innerPanels.receiveShadow = true;
  innerDoor.add(innerPanels);
  airlock.add(innerDoor);

  const clawTransforms = [];
  for (const y of [1.15, 2.65, 4.15, 5.65]) {
    clawTransforms.push(
      new THREE.Matrix4().makeScale(0.42, 0.18, 0.32).setPosition(-0.34, y, AIRLOCK_LAYOUT.innerDoor.localZ - 0.4),
      new THREE.Matrix4().makeScale(0.42, 0.18, 0.32).setPosition(0.34, y, AIRLOCK_LAYOUT.innerDoor.localZ - 0.4),
    );
  }
  const lockClaws = createInstancedMesh({ geometry: unitBox, material: materials.rust, transforms: clawTransforms });
  lockClaws.name = 'airlock-lock-claws';
  lockClaws.scale.x = 0.45;
  airlock.add(lockClaws);

  const outerDoor = new THREE.Group();
  outerDoor.name = 'airlock-outer-door';
  outerDoor.position.z = AIRLOCK_LAYOUT.outerDoor.localZ;
  const outerPort = new THREE.Mesh(leafGeometry, doorMaterial);
  outerPort.name = 'airlock-outer-leaf-port';
  outerPort.position.set(-2.04, 3.45, 0);
  outerPort.userData.closedX = outerPort.position.x;
  const outerStarboard = new THREE.Mesh(leafGeometry, doorMaterial);
  outerStarboard.name = 'airlock-outer-leaf-starboard';
  outerStarboard.position.set(2.04, 3.45, 0);
  outerStarboard.userData.closedX = outerStarboard.position.x;
  outerPort.castShadow = true;
  outerStarboard.castShadow = true;
  outerDoor.add(outerPort, outerStarboard);
  airlock.add(outerDoor);

  const frostMaterial = new THREE.MeshBasicMaterial({
    color: 0xa9c2c4,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const frostTransforms = [];
  for (const z of [AIRLOCK_LAYOUT.innerDoor.localZ - 0.38, AIRLOCK_LAYOUT.outerDoor.localZ + 0.38]) {
    for (const x of [-2.45, 0, 2.45]) {
      frostTransforms.push(new THREE.Matrix4().makeScale(1.5, 0.95, 1).setPosition(x, 1.25 + Math.abs(x) * 0.28, z));
    }
  }
  const frostCards = createInstancedMesh({
    geometry: pool.geometry('unit-plane', () => new THREE.PlaneGeometry(1, 1)),
    material: frostMaterial,
    transforms: frostTransforms,
  });
  frostCards.name = 'airlock-frost-cards';
  airlock.add(frostCards);

  const warningMaterial = new THREE.MeshStandardMaterial({
    color: 0xe06432,
    emissive: 0xff5a2e,
    emissiveIntensity: 1.1,
    roughness: 0.5,
  });
  const warningTransforms = [];
  for (const x of [-4.35, 4.35]) {
    for (const y of [1.2, 2.55, 3.9, 5.25, 6.6]) {
      warningTransforms.push(new THREE.Matrix4().makeScale(0.16, 0.22, 0.1).setPosition(x, y, -1.75));
    }
  }
  const warningBatch = createInstancedMesh({ geometry: unitBox, material: warningMaterial, transforms: warningTransforms });
  warningBatch.name = 'airlock-warning-lights';
  airlock.add(warningBatch);

  const fogBase = new THREE.MeshBasicMaterial({
    color: 0xb8d7dc,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const fogGeometry = pool.geometry('airlock-pressure-fog-plane', () => new THREE.PlaneGeometry(8.25, 2.1));
  const pressureFog = {};
  for (const [name, z, y] of [
    ['inner', -0.05, 2.4],
    ['chamber', AIRLOCK_LAYOUT.chamber.localZ, 3.2],
    ['outer', -3.48, 2.7],
  ]) {
    const fog = new THREE.Mesh(fogGeometry, fogBase.clone());
    fog.name = `airlock-${name}-pressure-fog`;
    fog.position.set(0, y, z);
    airlock.add(fog);
    pressureFog[name] = fog;
  }
  fogBase.dispose();

  function applyReveal({ innerSeal = 0, pressureMix = 0, outerDoorOpen = 0 } = {}) {
    const seal = THREE.MathUtils.clamp(Number.isFinite(innerSeal) ? innerSeal : 0, 0, 1);
    const pressure = THREE.MathUtils.clamp(Number.isFinite(pressureMix) ? pressureMix : 0, 0, 1);
    const outer = THREE.MathUtils.clamp(Number.isFinite(outerDoorOpen) ? outerDoorOpen : 0, 0, 1);
    innerDoor.position.y = AIRLOCK_LAYOUT.innerDoor.openLift * (1 - seal);
    lockClaws.scale.x = 0.45 + seal * 0.55;
    outerPort.position.x = outerPort.userData.closedX - AIRLOCK_LAYOUT.outerDoor.leafTravel * outer;
    outerStarboard.position.x = outerStarboard.userData.closedX + AIRLOCK_LAYOUT.outerDoor.leafTravel * outer;
    pressureFog.inner.material.opacity = pressure * seal * 0.045;
    pressureFog.chamber.material.opacity = pressure * 0.16;
    pressureFog.outer.material.opacity = pressure * (0.04 + outer * 0.06);
    pressureFog.inner.scale.x = 0.9 + pressure * 0.35;
    pressureFog.chamber.scale.x = 0.9 + pressure * 0.7;
    pressureFog.outer.scale.x = 0.9 + outer * 1.1;
    frostCards.material.opacity = 0.06 + (1 - outer) * 0.18;
  }
  applyReveal();

  return {
    root: airlock,
    layout: AIRLOCK_LAYOUT,
    innerDoor,
    outerDoor,
    outerLeaves: [outerPort, outerStarboard],
    lockClaws,
    warningLights: [warningBatch],
    pressureFog,
    frostCards,
    applyReveal,
    door: outerDoor,
    fogPlanes: Object.values(pressureFog),
  };
}

export function buildDeploymentBelt(materials, pool, {
  qualityTier = 'high',
  reducedMotion = false,
  palette,
} = {}) {
  const root = new THREE.Group();
  root.name = 'deployment-belt';
  addGratedFloor(root, -125, 48, materials.grate, pool);
  addHullRibs(root, -102, -142, materials.rib, 6, pool);

  const airlock = buildAirlock(materials, pool);
  airlock.root.position.z = AIRLOCK_LAYOUT.rootWorldZ;
  root.add(airlock.root);

  const control = statusLight(0xff8b39, 2.2, pool);
  control.name = 'airlock-chamber-control';
  control.geometry = pool.geometry('airlock-control-box', () => new THREE.BoxGeometry(0.8, 0.8, 0.3));
  control.position.set(...AIRLOCK_LAYOUT.control.localPosition);
  airlock.root.add(control);

  const exterior = buildExteriorScaleLayers(materials, pool, { qualityTier, palette });
  const assembly = buildAssemblyPoint(materials, pool, { qualityTier, palette });
  exterior.layers.foreground.add(assembly.root);

  const fracture = buildFractureWound({ qualityTier, reducedMotion });
  fracture.root.position.set(0, 11.5, -210);
  fracture.root.visible = false;
  exterior.root.add(fracture.root);

  return {
    root,
    exteriorRoot: exterior.root,
    interactables: [
      { id: 'airlock', object: control, action: 'open-airlock', label: '開啟氣閘', maxDistance: 3.5, priority: 3, enabled: false },
      { id: 'fracture', object: fracture.root, action: 'enter-fracture', label: '進入裂隙', maxDistance: 7.5, priority: 4, enabled: false },
    ],
    handles: {
      airlock: airlock.root,
      airlockControl: control,
      airlockReveal: airlock,
      innerDoor: airlock.innerDoor,
      outerDoor: airlock.outerDoor,
      outerLeaves: airlock.outerLeaves,
      lockClaws: airlock.lockClaws,
      door: airlock.outerDoor,
      warningLights: airlock.warningLights,
      pressureFog: airlock.pressureFog,
      pressureFogList: airlock.fogPlanes,
      exterior: exterior.root,
      layers: exterior.layers,
      ...exterior.handles,
      assemblyPoint: assembly.root,
      assembly,
      workLights: [assembly.handles.roofSpotlight],
      fracture: fracture.root,
      fractureWound: fracture,
    },
  };
}
