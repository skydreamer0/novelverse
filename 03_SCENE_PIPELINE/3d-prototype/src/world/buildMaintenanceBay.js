import * as THREE from 'three';
import { addGratedFloor, addHullRibs, statusLight } from './materials.js';
import { MAINTENANCE_LAYOUT } from './MaintenanceLayout.js';
import { createInstancedMesh } from './SceneResourcePool.js';

const CABLE_IDS = Object.freeze(['cable-a', 'cable-b', 'cable-c']);
const VALID_PROXY_PHASES = new Set(['locate', 'weld', 'valve']);

function unitBox(pool) {
  return pool.geometry('unit-box', () => new THREE.BoxGeometry(1, 1, 1));
}

function box(pool, material, name, size, position) {
  const mesh = new THREE.Mesh(unitBox(pool), material);
  mesh.name = name;
  mesh.scale.set(...size);
  mesh.position.set(...position);
  return mesh;
}

function createD9Stencil(pool) {
  // A small line-built service stencil stays deterministic and does not depend
  // on browser font loading. Coordinates spell D9 LIFE in a maintenance-marking hand.
  const glyphs = [
    [[0, 0], [0, 1]], [[0, 1], [0.45, 1]], [[0.45, 1], [0.62, 0.82]], [[0.62, 0.82], [0.62, 0.18]], [[0.62, 0.18], [0.45, 0]], [[0.45, 0], [0, 0]],
    [[0.82, 0.55], [1.38, 0.55]], [[0.82, 0.55], [0.82, 1]], [[0.82, 1], [1.38, 1]], [[1.38, 1], [1.38, 0]], [[1.38, 0], [0.88, 0]],
    [[1.75, 1], [1.75, 0]], [[1.75, 0], [2.25, 0]],
    [[2.48, 1], [2.48, 0]],
    [[2.72, 0], [2.72, 1]], [[2.72, 1], [3.22, 1]], [[2.72, 0.55], [3.1, 0.55]],
    [[3.45, 0], [3.45, 1]], [[3.45, 1], [4, 1]], [[3.45, 0.55], [3.88, 0.55]], [[3.45, 0], [4, 0]],
  ];
  const points = glyphs.flatMap(([start, end]) => [
    new THREE.Vector3(start[0], start[1], 0),
    new THREE.Vector3(end[0], end[1], 0),
  ]);
  const geometry = pool.geometry(
    'd9-life-stencil-lines',
    () => new THREE.BufferGeometry().setFromPoints(points),
  );
  const material = pool.material(
    'd9-life-stencil-material',
    () => new THREE.LineBasicMaterial({ color: 0xd09a42 }),
  );
  const stencil = new THREE.LineSegments(geometry, material);
  stencil.name = 'd9-life-stencil';
  stencil.scale.setScalar(0.22);
  stencil.position.set(-0.44, 2.92, -5.63);
  return stencil;
}

function createForegroundProxy(materials, pool) {
  const root = new THREE.Group();
  root.name = 'maintenance-foreground-root';
  root.visible = false;
  root.renderOrder = 50;

  const cylinder = pool.geometry(
    'maintenance-proxy-cylinder',
    () => new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  );
  const toolCylinder = pool.geometry(
    'maintenance-proxy-tool-cylinder',
    () => new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  );

  const makeForearm = (parent, position, rotation) => {
    const sleeve = new THREE.Mesh(cylinder, materials.hullDark);
    sleeve.name = 'procedural-forearm';
    sleeve.scale.set(0.11, 0.56, 0.11);
    sleeve.position.set(...position);
    sleeve.rotation.set(...rotation);
    parent.add(sleeve);
    return sleeve;
  };

  const locate = new THREE.Group();
  locate.name = 'locate-probe-proxy';
  makeForearm(locate, [-0.42, -0.25, -0.94], [0.18, 0, -0.9]);
  const wristband = box(pool, materials.hullDark, 'worn-wristband', [0.2, 0.11, 0.15], [-0.17, -0.055, -0.88]);
  wristband.rotation.z = -0.9;
  const wristbandGlow = box(
    pool,
    materials.terminal,
    'wristband-functional-glow',
    [0.055, 0.025, 0.012],
    [-0.14, -0.025, -0.795],
  );
  wristbandGlow.rotation.z = -0.9;
  wristbandGlow.renderOrder = 51;
  locate.add(wristband, wristbandGlow);

  const weld = new THREE.Group();
  weld.name = 'weld-tool-proxy';
  makeForearm(weld, [0.43, -0.2, -0.98], [0.12, 0.08, 0.9]);
  const glove = box(pool, materials.hullDark, 'weld-glove', [0.18, 0.14, 0.13], [0.19, 0.035, -0.91]);
  glove.rotation.z = 0.72;
  const tool = new THREE.Mesh(toolCylinder, materials.rust);
  tool.name = 'procedural-welding-tool';
  tool.scale.set(0.07, 0.38, 0.075);
  tool.rotation.z = 0.62;
  tool.position.set(0.13, 0.09, -0.98);
  const nozzle = new THREE.Mesh(toolCylinder, materials.pipeCold);
  nozzle.name = 'welding-tool-nozzle';
  nozzle.scale.set(0.028, 0.3, 0.028);
  nozzle.rotation.z = 0.62;
  nozzle.position.set(-0.04, 0.34, -1.0);
  weld.add(glove, tool, nozzle);

  const valve = new THREE.Group();
  valve.name = 'valve-brace-proxy';
  makeForearm(valve, [0.48, -0.22, -1.02], [0.16, 0, 0.72]);
  const brace = box(pool, materials.pipeCold, 'procedural-prosthetic-brace', [0.13, 0.48, 0.09], [0.5, 0.02, -1.05]);
  brace.rotation.z = 0.64;
  const braceBand = box(pool, materials.rust, 'prosthetic-brace-band', [0.22, 0.1, 0.13], [0.35, -0.13, -0.98]);
  braceBand.rotation.z = 0.64;
  valve.add(brace, braceBand);

  for (const proxy of [locate, weld, valve]) {
    proxy.visible = false;
    proxy.traverse((object) => {
      object.frustumCulled = false;
      object.raycast = () => {};
    });
    root.add(proxy);
  }

  let phase = 'complete';
  let stageActive = false;
  let disposed = false;
  let toolRecoil = 0;
  let braceCompression = 0;
  const syncVisibility = () => {
    const hasProxy = VALID_PROXY_PHASES.has(phase);
    root.visible = stageActive && hasProxy && !disposed;
    locate.visible = root.visible && phase === 'locate';
    weld.visible = root.visible && phase === 'weld';
    valve.visible = root.visible && phase === 'valve';
  };

  return {
    root,
    proxies: Object.freeze({ locate, weld, valve }),
    get phase() { return phase; },
    get disposed() { return disposed; },
    attach(camera) {
      if (disposed || !camera?.isCamera) return false;
      camera.add(root);
      syncVisibility();
      return true;
    },
    detach() {
      if (!root.parent) return false;
      root.removeFromParent();
      return true;
    },
    setStageActive(active) {
      stageActive = active === true;
      syncVisibility();
    },
    setPhase(nextPhase) {
      phase = VALID_PROXY_PHASES.has(nextPhase) ? nextPhase : 'complete';
      syncVisibility();
    },
    setViewAspect(aspect) {
      if (!Number.isFinite(aspect) || aspect <= 0) return false;
      if (aspect < 0.7) {
        // Camera-local tools need anisotropic framing on portrait screens:
        // uniform scaling leaves their horizontal projection unchanged.
        root.scale.set(aspect / (16 / 9), 0.72, 1);
      } else {
        root.scale.set(1, 1, 1);
      }
      return true;
    },
    setFeedback(feedback = {}) {
      toolRecoil = Math.max(toolRecoil, Number.isFinite(feedback.toolRecoil) ? feedback.toolRecoil : 0);
      braceCompression = Math.max(
        braceCompression,
        Number.isFinite(feedback.braceCompression) ? feedback.braceCompression : 0,
      );
    },
    setReducedMotion(reducedMotion) {
      if (reducedMotion !== true) return;
      toolRecoil = 0;
      braceCompression = 0;
      weld.position.z = 0;
      valve.scale.y = 1;
      valve.position.y = 0;
    },
    update(delta) {
      if (!Number.isFinite(delta) || delta <= 0 || !stageActive || disposed) return;
      toolRecoil = Math.max(0, toolRecoil - delta * 3.8);
      braceCompression = Math.max(0, braceCompression - delta * 2.6);
      weld.position.z = toolRecoil * 0.12;
      valve.scale.y = 1 - braceCompression * 0.08;
      valve.position.y = -braceCompression * 0.025;
    },
    dispose() {
      if (disposed) return false;
      disposed = true;
      root.visible = false;
      root.removeFromParent();
      return true;
    },
  };
}

export function buildMaintenanceBay(materials, pool) {
  const root = new THREE.Group();
  root.name = 'maintenance-bay';
  addGratedFloor(root, 0, 24, materials.grate, pool);
  addHullRibs(root, 10, -12, materials.rib, 4, pool);

  const abyss = box(pool, materials.fracture, 'maintenance-abyss', [9, 18, 25], [0, -9.3, 0]);
  root.add(abyss);

  const pipeGeometry = pool.geometry(
    'maintenance-unit-pipe',
    () => new THREE.CylinderGeometry(1, 1, 1, 10),
  );
  const pipeLanes = [-4.35, -3.7, -3.05, -2.45, 2.45, 3.05, 3.7, 4.35];
  const pipeTransforms = new Map();
  for (let index = 0; index < 16; index += 1) {
    const radius = index % 3 === 0 ? 0.38 : 0.18;
    const materialKey = index % 2 ? 'warm' : 'cold';
    const batchKey = `${materialKey}-${radius}`;
    if (!pipeTransforms.has(batchKey)) pipeTransforms.set(batchKey, []);
    const transform = new THREE.Object3D();
    transform.scale.set(radius, 24, radius);
    transform.rotation.x = Math.PI / 2;
    transform.position.set(
      pipeLanes[index % pipeLanes.length],
      1.05 + Math.floor(index / pipeLanes.length) * 2.45,
      -1,
    );
    transform.updateMatrix();
    pipeTransforms.get(batchKey).push(transform.matrix.clone());
  }
  for (const [key, transforms] of pipeTransforms) {
    const pipes = createInstancedMesh({
      geometry: pipeGeometry,
      material: key.startsWith('warm') ? materials.pipe : materials.pipeCold,
      transforms,
    });
    pipes.name = `maintenance-service-pipes-${key}`;
    root.add(pipes);
  }

  const recess = new THREE.Group();
  recess.name = 'maintenance-console-recess';
  const backing = box(
    pool,
    materials.fracture,
    'maintenance-cavity-backing',
    [3.2, 2.5, 0.1],
    [0, 1.55, -6.7],
  );
  const frontLip = new THREE.Group();
  frontLip.name = 'maintenance-console-front-lip';
  frontLip.position.z = -5.56;
  frontLip.add(
    box(pool, materials.rib, 'maintenance-frame-top', [3.8, 0.28, 0.5], [0, 2.95, 0]),
    box(pool, materials.rust, 'maintenance-frame-bottom', [3.8, 0.28, 0.5], [0, 0.15, 0]),
    box(pool, materials.rib, 'maintenance-frame-port', [0.28, 2.9, 0.5], [-1.76, 1.55, 0]),
    box(pool, materials.rib, 'maintenance-frame-starboard', [0.28, 2.9, 0.5], [1.76, 1.55, 0]),
  );
  recess.add(backing, frontLip);

  const busBars = new THREE.Group();
  busBars.name = 'bus-bar-bank';
  busBars.position.z = -6.52;
  const ceramicGeometry = pool.geometry(
    'maintenance-ceramic-insulator',
    () => new THREE.CylinderGeometry(0.18, 0.22, 0.34, 10),
  );
  const ceramicMaterial = pool.material(
    'maintenance-ceramic',
    () => new THREE.MeshStandardMaterial({ color: 0xb9aa8d, roughness: 0.92, metalness: 0.02 }),
  );
  const insulatorTransforms = [];
  for (const [row, y] of [1, 2.15].entries()) {
    const bar = box(pool, materials.pipeCold, `maintenance-bus-bar-${row + 1}`, [2.6, 0.16, 0.12], [0, y, 0]);
    busBars.add(bar);
    for (let index = 0; index < 3; index += 1) {
      const transform = new THREE.Object3D();
      transform.rotation.x = Math.PI / 2;
      transform.position.set(-1 + index, y, 0.16);
      transform.updateMatrix();
      insulatorTransforms.push(transform.matrix.clone());
    }
  }
  const insulators = createInstancedMesh({
    geometry: ceramicGeometry,
    material: ceramicMaterial,
    transforms: insulatorTransforms,
  });
  insulators.name = 'ceramic-insulator-bank';
  busBars.add(insulators);
  recess.add(busBars, createD9Stencil(pool));

  const cableBank = new THREE.Group();
  cableBank.name = 'cable-candidate-bank';
  const cableCandidates = CABLE_IDS.map((id, index) => {
    const cable = new THREE.Group();
    cable.name = `${id}-visible-hardware`;
    const sheath = new THREE.Mesh(pipeGeometry, materials.pipe);
    sheath.name = `${id}-sheath`;
    sheath.scale.set(0.12, 0.72, 0.12);
    sheath.position.set(0, -0.42, -0.16);
    const socket = new THREE.Mesh(ceramicGeometry, ceramicMaterial);
    socket.name = `cable-socket-${id.at(-1)}`;
    socket.rotation.x = Math.PI / 2;
    socket.position.z = 0;
    const socketCollar = new THREE.Mesh(pipeGeometry, materials.rust);
    socketCollar.name = `${id}-socket-collar`;
    socketCollar.scale.set(0.29, 0.22, 0.29);
    socketCollar.rotation.x = Math.PI / 2;
    socketCollar.position.z = 0.08;
    const spark = statusLight(0xd28b42, 0.55, pool);
    spark.name = `${id}-spark-anchor`;
    spark.scale.setScalar(0.5);
    spark.position.set(0.1, 0.08, 0.18);
    cable.add(sheath, socket, socketCollar, spark);
    cable.position.set(-0.66 + index * 0.66, 1.45, -5.84);
    cable.userData.cableId = id;
    cableBank.add(cable);
    return { id, cable, spark, socket };
  });
  recess.add(cableBank);

  const joint = new THREE.Mesh(pipeGeometry, materials.pipeCold);
  joint.name = 'weld-joint';
  joint.scale.set(0.28, 0.8, 0.28);
  joint.rotation.z = Math.PI / 2;
  joint.position.set(1.82, 0.82, -5.82);
  const weldSeam = statusLight(0xff923d, 0.25, pool);
  weldSeam.name = 'weld-seam';
  weldSeam.scale.set(4, 0.44, 1);
  weldSeam.position.copy(joint.position).add(new THREE.Vector3(0, 0.2, 0.12));

  const valve = new THREE.Group();
  valve.name = 'backup-valve';
  const valvePivot = new THREE.Group();
  valvePivot.name = 'backup-valve-pivot';
  const wheelGeometry = pool.geometry(
    'maintenance-valve-wheel',
    () => new THREE.TorusGeometry(0.54, 0.08, 8, 20),
  );
  const wheel = new THREE.Mesh(wheelGeometry, materials.rust);
  wheel.name = 'backup-valve-wheel';
  const hub = new THREE.Mesh(pipeGeometry, materials.pipeCold);
  hub.name = 'backup-valve-hub';
  hub.scale.set(0.16, 0.18, 0.16);
  hub.rotation.x = Math.PI / 2;
  const spokeHorizontal = box(pool, materials.rust, 'backup-valve-spoke-horizontal', [1.05, 0.1, 0.1], [0, 0, 0.05]);
  const spokeVertical = box(pool, materials.rust, 'backup-valve-spoke-vertical', [0.1, 1.05, 0.1], [0, 0, 0.05]);
  valvePivot.add(wheel, hub, spokeHorizontal, spokeVertical);
  valve.add(valvePivot);
  valve.position.set(-0.78, 1.58, -5.82);

  const gauge = new THREE.Group();
  gauge.name = 'maintenance-pressure-gauge';
  const gaugeGeometry = pool.geometry(
    'maintenance-gauge-face',
    () => new THREE.CircleGeometry(0.42, 24),
  );
  const gaugeFace = new THREE.Mesh(gaugeGeometry, materials.hullDark);
  const gaugeNeedle = box(pool, materials.auditPaper, 'maintenance-gauge-needle', [0.04, 0.34, 0.04], [0, 0.15, 0.04]);
  gauge.add(gaugeFace, gaugeNeedle);
  gauge.position.set(-1.22, 2.28, -5.86);

  const toolHandAnchor = new THREE.Group();
  toolHandAnchor.name = 'tool-hand-anchor';
  toolHandAnchor.position.copy(joint.position).add(new THREE.Vector3(0, -0.18, 0.28));
  const braceAnchor = new THREE.Group();
  braceAnchor.name = 'prosthetic-brace-anchor';
  braceAnchor.position.copy(valve.position).add(new THREE.Vector3(0, -0.2, 0.28));

  const lights = [0xff382f, 0xe7a82b, 0x51df7b].map((color, index) => {
    const light = statusLight(color, index === 0 ? 2.3 : 0.15, pool);
    light.name = `maintenance-status-${index}`;
    light.position.set(-0.36 + index * 0.36, 2.78, -5.68);
    return light;
  });

  const localRoute = new THREE.Group();
  localRoute.name = 'd9-life-route-local';
  const routeSegments = Array.from({ length: 6 }, (_, index) => {
    const material = new THREE.MeshStandardMaterial({
      color: 0x6b451d,
      emissive: 0xe0a143,
      emissiveIntensity: 0.32,
      roughness: 0.62,
      metalness: 0.38,
    });
    const segment = new THREE.Mesh(unitBox(pool), material);
    segment.name = `d9-life-local-segment-${index + 1}`;
    segment.scale.set(index === 0 || index === 5 ? 0.14 : 0.72, 0.12, 0.08);
    if (index === 0) segment.position.set(-1.35, 2.5, -6.4);
    else if (index === 5) segment.position.set(1.35, 2.5, -6.4);
    else segment.position.set(-0.9 + (index - 1) * 0.6, 2.58, -6.4);
    if (index === 0 || index === 5) segment.scale.y = 0.92;
    localRoute.add(segment);
    return segment;
  });

  const powerChain = Array.from({ length: 6 }, (_, index) => {
    const light = statusLight(0xd79a3e, 0.08, pool);
    light.name = `maintenance-power-chain-${index + 1}`;
    light.scale.set(3.6, 0.66, 2);
    light.position.set(index % 2 ? 3.9 : -3.9, 3.7, -7.5 - index * 2.1);
    root.add(light);
    return light;
  });

  const fanBlades = Array.from({ length: 3 }, (_, index) => {
    const fanHub = new THREE.Group();
    fanHub.name = `maintenance-fan-${index + 1}`;
    const bladeTransforms = [];
    for (let bladeIndex = 0; bladeIndex < 4; bladeIndex += 1) {
      const transform = new THREE.Object3D();
      transform.scale.set(0.12, 0.95, 0.08);
      transform.position.set(0, 0.42, 0);
      transform.rotation.z = bladeIndex * Math.PI / 2;
      transform.updateMatrix();
      bladeTransforms.push(transform.matrix.clone());
    }
    const blades = createInstancedMesh({
      geometry: unitBox(pool),
      material: materials.hullDark,
      transforms: bladeTransforms,
    });
    blades.name = `maintenance-fan-blades-${index + 1}`;
    fanHub.add(blades);
    fanHub.position.set(index % 2 ? 4.15 : -4.15, 2.2 + index * 0.65, -8.5 - index * 3.4);
    root.add(fanHub);
    return fanHub;
  });

  const fogGeometry = pool.geometry(
    'maintenance-fog-plane',
    () => new THREE.PlaneGeometry(1, 1),
  );
  const makeFog = (name, index, cavity = false) => {
    const material = new THREE.MeshBasicMaterial({
      color: cavity ? 0xaab8b5 : 0xc4e6e6,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const fog = new THREE.Mesh(fogGeometry, material);
    fog.name = name;
    fog.scale.set(cavity ? 1.45 + index * 0.12 : 2.6 + index * 0.2, cavity ? 0.42 : 0.55, 1);
    fog.position.set(
      cavity ? 1.2 - index * 0.35 : (index % 2 ? 1 : -1) * (1.1 + index * 0.25),
      cavity ? 0.9 + index * 0.42 : 0.6 + index * 0.55,
      cavity ? -5.96 - index * 0.08 : -5.4 - (index % 2) * 0.4,
    );
    fog.rotation.y = (index - 1.5) * 0.18;
    return fog;
  };
  const fogPlanes = Array.from({ length: 4 }, (_, index) => makeFog(`maintenance-pressure-fog-${index}`, index));
  const cavitySmoke = Array.from({ length: 3 }, (_, index) => makeFog(`maintenance-cavity-smoke-${index}`, index, true));

  const directionalSpark = new THREE.Group();
  directionalSpark.name = 'maintenance-directional-spark-burst';
  directionalSpark.visible = false;
  const sparkMaterial = new THREE.MeshStandardMaterial({
    color: 0xffb35a,
    emissive: 0xff7b23,
    emissiveIntensity: 0,
    roughness: 0.3,
  });
  const sparkShards = Array.from({ length: 4 }, (_, index) => {
    const shard = new THREE.Mesh(unitBox(pool), sparkMaterial);
    shard.name = `directional-spark-shard-${index + 1}`;
    shard.scale.set(0.035, 0.025, 0.22 + index * 0.06);
    shard.position.set((index - 1.5) * 0.08, index * 0.04, index * 0.12);
    shard.rotation.z = (index - 1.5) * 0.14;
    directionalSpark.add(shard);
    return shard;
  });

  const weldFlare = statusLight(0xffe0a0, 0, pool);
  weldFlare.name = 'maintenance-weld-close-flare';
  weldFlare.position.copy(weldSeam.position).add(new THREE.Vector3(0, 0, 0.1));
  weldFlare.scale.setScalar(0.1);
  weldFlare.visible = false;

  root.add(
    recess,
    joint,
    weldSeam,
    weldFlare,
    valve,
    gauge,
    toolHandAnchor,
    braceAnchor,
    localRoute,
    directionalSpark,
    ...lights,
    ...fogPlanes,
    ...cavitySmoke,
  );

  const foreground = createForegroundProxy(materials, pool);
  return {
    root,
    foreground,
    layout: MAINTENANCE_LAYOUT,
    interactables: [
      ...cableCandidates.map(({ id, cable }) => ({ id, cableId: id, object: cable, action: 'probe-cable', label: '以腕環探測電纜', maxDistance: 3.2, priority: 2 })),
      { id: 'joint', object: joint, action: 'start-weld', label: '接上臨時焊具', maxDistance: 3.2, priority: 2, enabled: false },
      { id: 'valve', object: valve, action: 'start-valve', label: '握住備援閥', maxDistance: 3.2, priority: 2, enabled: false },
    ],
    handles: {
      valve,
      valvePivot,
      gaugeNeedle,
      weldJoint: joint,
      weldSeam,
      weldFlare,
      lights,
      cableCandidates: cableCandidates.map(({ cable }) => cable),
      cableSockets: cableCandidates.map(({ socket }) => socket),
      sparkAnchors: cableCandidates.map(({ spark }) => spark),
      directionalSpark,
      sparkShards,
      sparkMaterial,
      localRoute,
      routeSegments,
      powerChain,
      fanBlades,
      fogPlanes,
      cavitySmoke,
      toolHandAnchor,
      braceAnchor,
    },
  };
}
