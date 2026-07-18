import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { collectSceneMetrics } from '../src/dev/SceneMetrics.js';
import { MothershipWorld, WORLD_MANIFEST } from '../src/world/MothershipWorld.js';
import { buildMaintenanceBay } from '../src/world/buildMaintenanceBay.js';
import { createMaterials } from '../src/world/materials.js';
import { SceneResourcePool } from '../src/world/SceneResourcePool.js';
import { DEFAULT_COLLISION_BLOCKERS } from '../src/core/FirstPersonController.js';

test('world zones follow chapter 1 order with unique ids', () => {
  assert.deepEqual(WORLD_MANIFEST.zones.map((zone) => zone.id), [
    'maintenance', 'terminal', 'black-market', 'deployment', 'exterior',
  ]);
  assert.equal(new Set(WORLD_MANIFEST.zones.map((zone) => zone.id)).size, WORLD_MANIFEST.zones.length);
});

test('world carries mothership identity cues instead of generic debris', () => {
  const cues = new Set(WORLD_MANIFEST.identityCues);
  for (const cue of ['curved-hull', 'life-support-pipes', 'maintenance-abyss', 'airlock', 'hull-exterior', 'navigation-lights', 'fracture']) {
    assert.equal(cues.has(cue), true, `missing identity cue: ${cue}`);
  }
});

test('exterior reveal is dominated by a readable curved hull', () => {
  assert.equal(WORLD_MANIFEST.exteriorHullStrips >= 9, true);
  assert.equal(WORLD_MANIFEST.exteriorHullSeams >= 9, true);
  assert.equal(WORLD_MANIFEST.exteriorFillLights >= 2, true);
  assert.equal(WORLD_MANIFEST.exteriorFillIntensity >= 600, true);
  assert.equal(WORLD_MANIFEST.airlockPlane, 'xy');
});

test('exterior preserves scale evidence at every quality tier', () => {
  assert.deepEqual(WORLD_MANIFEST.exterior.layers, ['foreground', 'midground', 'far-hull']);
  for (const reference of ['crew-silhouettes', 'service-train', 'd9-power-band']) {
    assert.ok(WORLD_MANIFEST.exterior.scaleReferences.includes(reference), `missing scale reference: ${reference}`);
  }
  assert.ok(WORLD_MANIFEST.exterior.movingReferences >= 3);
  assert.deepEqual(Object.keys(WORLD_MANIFEST.exterior.qualityTiers), ['low', 'medium', 'high']);
  for (const tier of Object.values(WORLD_MANIFEST.exterior.qualityTiers)) {
    assert.ok(tier.hullSections >= 7);
    assert.ok(tier.navigationLights >= 18);
  }
});

test('maintenance pipe jungle preserves a readable player aisle', () => {
  assert.equal(WORLD_MANIFEST.maintenanceClearance >= 3.6, true);
  assert.equal(WORLD_MANIFEST.ribPlane, 'xy');
});

test('maintenance bay exposes skill interaction and power-chain cues', () => {
  assert.equal(WORLD_MANIFEST.maintenance.cableCandidates, 3);
  assert.deepEqual(WORLD_MANIFEST.maintenance.phases, ['locate', 'weld', 'valve']);
  assert.ok(WORLD_MANIFEST.maintenance.powerChainSections >= 5);
  assert.ok(WORLD_MANIFEST.maintenance.softFailureCues.includes('breaker-blackout'));
  assert.ok(WORLD_MANIFEST.maintenance.softFailureCues.includes('pressure-fog'));
});

test('candidate cables begin with identical visual treatment', () => {
  const pool = new SceneResourcePool();
  const bay = buildMaintenanceBay(createMaterials(pool), pool);
  const sheathColors = bay.handles.cableCandidates.map((cable) => cable.children[0].material.color.getHex());
  const sparkColors = bay.handles.sparkAnchors.map((spark) => spark.material.color.getHex());
  const sparkIntensity = bay.handles.sparkAnchors.map((spark) => spark.material.emissiveIntensity);
  const sparkScales = bay.handles.sparkAnchors.map((spark) => spark.scale.x);

  assert.equal(new Set(sheathColors).size, 1);
  assert.equal(new Set(sparkColors).size, 1);
  assert.equal(new Set(sparkIntensity).size, 1);
  assert.equal(new Set(sparkScales).size, 1);
  pool.dispose();
});

test('maintenance hero workspace is layered behind equal cable hardware and keeps a wide aisle', () => {
  const pool = new SceneResourcePool();
  const bay = buildMaintenanceBay(createMaterials(pool), pool);
  const required = [
    'maintenance-console-recess',
    'bus-bar-bank',
    'cable-candidate-bank',
    'd9-life-route-local',
    'tool-hand-anchor',
    'prosthetic-brace-anchor',
  ];

  for (const name of required) {
    assert.ok(bay.root.getObjectByName(name), `missing ${name}`);
  }
  const recess = bay.root.getObjectByName('maintenance-console-recess');
  const frontLip = bay.root.getObjectByName('maintenance-console-front-lip');
  const socket = bay.root.getObjectByName('cable-socket-a');
  const busBars = bay.root.getObjectByName('bus-bar-bank');
  const backing = bay.root.getObjectByName('maintenance-cavity-backing');
  bay.root.updateMatrixWorld(true);
  const worldZ = (object) => object.getWorldPosition(new THREE.Vector3()).z;

  assert.equal(recess.isGroup, true, 'recess must be layered machinery, not one opaque mesh');
  assert.ok(worldZ(frontLip) > worldZ(socket), 'front lip must sit in front of cable sockets');
  assert.ok(worldZ(socket) > worldZ(busBars), 'cable sockets must sit in front of bus hardware');
  assert.ok(worldZ(busBars) > worldZ(backing), 'near-black backing must be deepest');
  assert.ok(bay.layout.aisleWidth >= 3.6);
  const collider = DEFAULT_COLLISION_BLOCKERS.find(({ id }) => id === 'maintenance-console-recess');
  assert.deepEqual(
    { minX: collider.minX, maxX: collider.maxX, minZ: collider.minZ, maxZ: collider.maxZ },
    bay.layout.consoleBounds,
  );
  const visibleRecessBounds = new THREE.Box3().setFromObject(recess);
  assert.ok(collider.minX <= visibleRecessBounds.min.x, 'collider must cover the visible port edge');
  assert.ok(collider.maxX >= visibleRecessBounds.max.x, 'collider must cover the visible starboard edge');
  assert.ok(collider.minZ <= visibleRecessBounds.min.z, 'collider must cover the visible rear edge');
  assert.ok(collider.maxZ >= visibleRecessBounds.max.z, 'collider must cover the visible front lip');
  assert.ok(bay.layout.aisleBounds.maxX - bay.layout.aisleBounds.minX >= 3.6);

  const socketSizes = ['a', 'b', 'c'].map((id) => {
    const mesh = bay.root.getObjectByName(`cable-socket-${id}`);
    mesh.geometry.computeBoundingBox();
    return mesh.geometry.boundingBox.getSize(new THREE.Vector3()).toArray();
  });
  assert.deepEqual(socketSizes[0], socketSizes[1]);
  assert.deepEqual(socketSizes[1], socketSizes[2]);
  assert.equal(new Set(bay.handles.cableSockets.map((item) => item.geometry)).size, 1);
  assert.equal(new Set(bay.handles.cableSockets.map((item) => item.material)).size, 1);
  assert.equal(new Set(bay.handles.cableSockets.map((item) => item.position.y)).size, 1);
  assert.equal(new Set(bay.handles.cableSockets.map((item) => item.position.z)).size, 1);
  const cableGaps = bay.handles.cableCandidates.slice(1).map(
    (cable, index) => cable.position.x - bay.handles.cableCandidates[index].position.x,
  );
  assert.ok(Math.abs(cableGaps[0] - cableGaps[1]) < 1e-9);
  for (const cable of bay.handles.cableCandidates) {
    const sheathBounds = new THREE.Box3().setFromObject(cable.children[0]);
    const socketBounds = new THREE.Box3().setFromObject(cable.children[1]);
    assert.equal(sheathBounds.intersectsBox(socketBounds), true, `${cable.userData.cableId} pigtail continuity`);
  }
  assert.equal(new Set(bay.handles.cableCandidates).size, 3, 'mutable cable identities must stay separate');
  assert.ok(Math.abs(bay.handles.valve.position.y - bay.handles.weldJoint.position.y) >= 0.55);

  let analyticLights = 0;
  bay.root.traverse((object) => {
    if (object.isDirectionalLight || object.isPointLight || object.isSpotLight || object.isRectAreaLight) {
      analyticLights += 1;
    }
  });
  assert.equal(analyticLights, 0, 'hero workspace must use emissive practicals only');
  pool.dispose();
});

test('maintenance foreground proxies attach to the camera and expose only the active tool phase', () => {
  const pool = new SceneResourcePool();
  const bay = buildMaintenanceBay(createMaterials(pool), pool);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  scene.add(camera);

  assert.equal(bay.foreground.attach(camera), true);
  bay.foreground.setStageActive(true);
  assert.equal(bay.foreground.root.parent, camera);
  assert.equal(bay.foreground.root.name, 'maintenance-foreground-root');
  const proxyRoots = {
    locate: bay.foreground.root.getObjectByName('locate-probe-proxy'),
    weld: bay.foreground.root.getObjectByName('weld-tool-proxy'),
    valve: bay.foreground.root.getObjectByName('valve-brace-proxy'),
  };
  for (const [phase, expected] of Object.entries(proxyRoots)) {
    bay.foreground.setPhase(phase);
    for (const [candidate, proxy] of Object.entries(proxyRoots)) {
      assert.equal(proxy.visible, candidate === phase, `${phase}:${candidate}`);
    }
    assert.equal(expected.visible, true);
  }
  bay.foreground.setPhase('complete');
  assert.equal(Object.values(proxyRoots).some((proxy) => proxy.visible), false);

  const interactionObjects = new Set(bay.interactables.map((target) => target.object));
  let proxyIsInteractive = false;
  bay.foreground.root.traverse((object) => {
    if (interactionObjects.has(object)) proxyIsInteractive = true;
  });
  assert.equal(proxyIsInteractive, false);
  assert.equal(bay.foreground.dispose(), true);
  assert.equal(bay.foreground.root.parent, null);
  assert.equal(bay.foreground.attach(camera), false, 'disposed foreground cannot be reattached');
  pool.dispose();
});

function projectedPixelBounds(object, camera, width, height) {
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  object.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(object);
  const points = [];
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) points.push(new THREE.Vector3(x, y, z).project(camera));
    }
  }
  const screenX = points.map(({ x }) => (x + 1) * width * 0.5);
  const screenY = points.map(({ y }) => (1 - y) * height * 0.5);
  return {
    minX: Math.min(...screenX),
    maxX: Math.max(...screenX),
    minY: Math.min(...screenY),
    maxY: Math.max(...screenY),
    width: Math.max(...screenX) - Math.min(...screenX),
    height: Math.max(...screenY) - Math.min(...screenY),
  };
}

test('maintenance foreground uses restrained functional glow over readable work-worn hardware', () => {
  const pool = new SceneResourcePool();
  const materials = createMaterials(pool);
  const bay = buildMaintenanceBay(materials, pool);
  const locate = bay.foreground.proxies.locate;
  const wristband = locate.getObjectByName('worn-wristband');
  const glow = locate.getObjectByName('wristband-functional-glow');
  const weld = bay.foreground.proxies.weld;
  const glove = weld.getObjectByName('weld-glove');
  const tool = weld.getObjectByName('procedural-welding-tool');
  const nozzle = weld.getObjectByName('welding-tool-nozzle');
  const valve = bay.foreground.proxies.valve;
  const brace = valve.getObjectByName('procedural-prosthetic-brace');

  assert.ok(wristband && glow, 'locate phase needs a dark wristband with a separate functional glow');
  assert.notEqual(wristband.material, materials.terminal, 'cyan terminal material cannot cover the wristband body');
  assert.equal(glow.material, materials.terminal);
  wristband.updateWorldMatrix(true, true);
  glow.updateWorldMatrix(true, true);
  const wristbandSize = new THREE.Box3().setFromObject(wristband).getSize(new THREE.Vector3());
  const glowSize = new THREE.Box3().setFromObject(glow).getSize(new THREE.Vector3());
  assert.ok(glowSize.x * glowSize.y < wristbandSize.x * wristbandSize.y * 0.28, 'cyan must remain a narrow functional surface');
  assert.ok(glove && tool && nozzle, 'weld phase needs a readable hand, tool body, and nozzle');
  assert.ok(brace, 'valve phase needs a readable prosthetic brace');
  assert.ok(tool.position.y < nozzle.position.y, 'welding tool silhouette must point upward toward the joint');
  pool.dispose();
});

test('maintenance hand tools stay in the world-visible safe area on desktop and portrait', () => {
  const pool = new SceneResourcePool();
  const bay = buildMaintenanceBay(createMaterials(pool), pool);
  const camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.08, 800);
  camera.add(bay.foreground.root);
  bay.foreground.setStageActive(true);

  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    const aspect = viewport.width / viewport.height;
    assert.equal(bay.foreground.setViewAspect(aspect), true);

    bay.foreground.setPhase('locate');
    const forearmBounds = projectedPixelBounds(
      bay.foreground.proxies.locate.getObjectByName('procedural-forearm'), camera, viewport.width, viewport.height,
    );
    const wristBounds = projectedPixelBounds(
      bay.foreground.proxies.locate.getObjectByName('worn-wristband'), camera, viewport.width, viewport.height,
    );
    assert.ok(forearmBounds.width >= wristBounds.width * 1.35, `${viewport.width}: forearm must read as an extending limb`);
    assert.ok(wristBounds.minX < viewport.width && wristBounds.maxX > 0, `${viewport.width}: wristband must remain in frame`);

    bay.foreground.setPhase('weld');
    for (const name of ['weld-glove', 'procedural-welding-tool', 'welding-tool-nozzle']) {
      const bounds = projectedPixelBounds(bay.foreground.proxies.weld.getObjectByName(name), camera, viewport.width, viewport.height);
      assert.ok(bounds.minX >= 0 && bounds.maxX <= viewport.width, `${viewport.width}: ${name} must stay horizontally visible`);
      assert.ok(bounds.minY >= 0 && bounds.maxY <= viewport.height * 0.58, `${viewport.width}: ${name} must remain above the HUD`);
      assert.ok(bounds.width >= 8 && bounds.height >= 8, `${viewport.width}: ${name} must remain legible`);
    }

    bay.foreground.setPhase('valve');
    const braceBounds = projectedPixelBounds(
      bay.foreground.proxies.valve.getObjectByName('procedural-prosthetic-brace'), camera, viewport.width, viewport.height,
    );
    assert.ok(braceBounds.minX >= viewport.width * 0.57, `${viewport.width}: brace must leave the central valve sightline open`);
    assert.ok(braceBounds.maxX <= viewport.width, `${viewport.width}: brace must stay in frame`);
    assert.ok(braceBounds.minY >= viewport.height * 0.28 && braceBounds.maxY <= viewport.height * 0.72, `${viewport.width}: brace must read below the valve`);
  }
  pool.dispose();
});

test('world owns foreground attachment without taking ownership of an existing camera', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const camera = new THREE.PerspectiveCamera();
  scene.add(camera);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });

  assert.equal(world.attachPlayerCamera(camera), true);
  assert.equal(world.maintenance.foreground.root.parent, camera);
  assert.equal(scene.children.includes(camera), true);
  world.dispose();
  assert.equal(world.maintenance.foreground.root.parent, null);
  assert.equal(scene.children.includes(camera), true);
});

test('world removes an orphan camera it adopted and disposes shared foreground resources once', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const camera = new THREE.PerspectiveCamera();
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  const proxyGeometry = world.maintenance.foreground.root.getObjectByName('procedural-forearm').geometry;
  let disposeCount = 0;
  proxyGeometry.addEventListener('dispose', () => { disposeCount += 1; });

  assert.equal(world.attachPlayerCamera(camera), true);
  assert.equal(camera.parent, scene);
  assert.equal(world.attachPlayerCamera(camera), true, 'repeat attachment remains idempotent');
  world.dispose();
  world.dispose();
  assert.equal(camera.parent === null, true);
  assert.equal(disposeCount, 1);
});

test('reduced motion freezes ambient travel and reveal pulses', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  const trainZ = world.deployment.handles.serviceTrain.position.z;

  world.update(0.1);
  assert.equal(world.deployment.handles.serviceTrain.position.z, trainZ);

  const reveal = {
    vacuumMix: 1,
    doorOpen: 0.5,
    pressureFog: 0,
    d9PowerProgress: 0,
    powerStability: 1,
    hullExposure: 1,
    fractureIntensity: 0,
    spotlightBend: 0,
    traversalOpen: false,
  };
  world.applyReveal({ ...reveal, elapsed: 0 });
  const warningIntensity = world.deployment.handles.warningLights[0].material.emissiveIntensity;
  world.applyReveal({ ...reveal, elapsed: 1 });
  assert.equal(world.deployment.handles.warningLights[0].material.emissiveIntensity, warningIntensity);

  world.activateStage('reveal');
  world.setReducedMotion(false);
  world.update(0.1);
  assert.notEqual(world.deployment.handles.serviceTrain.position.z, trainZ);
});

test('pre-optimization MothershipWorld baseline is measured from live scene objects', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  const baseline = collectSceneMetrics(world.scene);
  const marker = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial(),
  );

  scene.add(marker);
  const withMarker = collectSceneMetrics(scene);

  assert.ok(baseline.meshes > 0);
  assert.ok(baseline.lights > 0);
  assert.equal(withMarker.meshes, baseline.meshes + 1);
  assert.equal(withMarker.uniqueGeometries, baseline.uniqueGeometries + 1);
  assert.equal(withMarker.uniqueMaterials, baseline.uniqueMaterials + 1);
  assert.equal(withMarker.triangles, baseline.triangles + 12);
});

test('world exposes every required chapter interaction', () => {
  const actions = new Set(WORLD_MANIFEST.interactions.map((item) => item.action));
  for (const action of ['probe-cable', 'start-weld', 'start-valve', 'scan-wristband', 'choose-bargain', 'open-airlock', 'enter-fracture']) {
    assert.equal(actions.has(action), true, `missing action: ${action}`);
  }
});
