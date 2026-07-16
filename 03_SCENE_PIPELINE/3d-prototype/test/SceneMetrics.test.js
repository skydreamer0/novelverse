import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  collectSceneMetrics,
  countActiveAnalyticLights,
  createSceneMetricsSampler,
  sampleRendererInfo,
} from '../src/dev/SceneMetrics.js';
import { MothershipWorld } from '../src/world/MothershipWorld.js';
import { SURFACE_PROFILES } from '../src/world/SurfaceLibrary.js';

test('collectSceneMetrics counts graph potential from live scene objects', () => {
  const root = new THREE.Group();
  const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  const boxMaterial = new THREE.MeshStandardMaterial();
  const planeGeometry = new THREE.PlaneGeometry(1, 1);
  const transparentMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5 });
  const pointsMaterial = new THREE.PointsMaterial();

  root.add(
    new THREE.Mesh(boxGeometry, boxMaterial),
    new THREE.Mesh(boxGeometry, boxMaterial),
    new THREE.Mesh(planeGeometry, transparentMaterial),
    new THREE.Points(planeGeometry, pointsMaterial),
    new THREE.PointLight(),
  );

  assert.deepEqual(collectSceneMetrics(root), {
    meshes: 3,
    instancedMeshes: 0,
    points: 1,
    lights: 1,
    transparentObjects: 1,
    uniqueGeometries: 2,
    uniqueMaterials: 3,
    triangles: 26,
  });
});

test('collectSceneMetrics multiplies graph-potential triangles by instance count', () => {
  const root = new THREE.Group();
  root.add(new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial(),
    3,
  ));

  const metrics = collectSceneMetrics(root);

  assert.equal(metrics.meshes, 1);
  assert.equal(metrics.instancedMeshes, 1);
  assert.equal(metrics.triangles, 36);
});

test('collectSceneMetrics counts transparent Points exactly once', () => {
  const root = new THREE.Group();
  root.add(new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ transparent: true, opacity: 0.5 }),
  ));

  assert.equal(collectSceneMetrics(root).transparentObjects, 1);
});

test('sampleRendererInfo snapshots post-render counters and active lights', () => {
  const renderer = {
    info: {
      render: { calls: 7, triangles: 42, points: 3, lines: 2 },
      programs: [{}, {}],
      memory: { geometries: 12, textures: 4 },
    },
  };

  assert.deepEqual(sampleRendererInfo(renderer, 5), {
    calls: 7,
    triangles: 42,
    points: 3,
    lines: 2,
    programs: 2,
    memory: { geometries: 12, textures: 4 },
    activeLights: 5,
  });
});

test('sampleRendererInfo returns a detached memory snapshot', () => {
  const renderer = {
    info: {
      render: { calls: 1, triangles: 2, points: 3, lines: 4 },
      programs: [],
      memory: { geometries: 5, textures: 6 },
    },
  };

  const snapshot = sampleRendererInfo(renderer, 0);
  renderer.info.memory.geometries = 99;

  assert.deepEqual(snapshot.memory, { geometries: 5, textures: 6 });
});

test('countActiveAnalyticLights includes explicit analytic types at zero intensity', () => {
  const root = new THREE.Group();
  root.add(
    new THREE.DirectionalLight(0xffffff, 0),
    new THREE.PointLight(0xffffff, 0),
    new THREE.SpotLight(0xffffff, 0),
    new THREE.RectAreaLight(0xffffff, 0),
    new THREE.AmbientLight(0xffffff, 1),
    new THREE.HemisphereLight(0xffffff, 0x000000, 1),
  );

  assert.equal(countActiveAnalyticLights(root), 4);
});

test('countActiveAnalyticLights follows ancestor visibility and camera layers', () => {
  const root = new THREE.Group();
  const camera = new THREE.PerspectiveCamera();
  const hiddenBranch = new THREE.Group();
  hiddenBranch.visible = false;
  hiddenBranch.add(new THREE.DirectionalLight(0xffffff, 1));
  const layerMismatch = new THREE.SpotLight(0xffffff, 1);
  layerMismatch.layers.set(1);
  root.add(
    new THREE.PointLight(0xffffff, 1),
    hiddenBranch,
    layerMismatch,
  );

  assert.equal(countActiveAnalyticLights(root, camera), 1);
});

test('createSceneMetricsSampler refreshes graph potential only at a bounded interval', () => {
  const root = new THREE.Group();
  const camera = new THREE.PerspectiveCamera();
  root.add(
    new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()),
    new THREE.PointLight(),
  );
  const traverse = root.traverse.bind(root);
  let traversals = 0;
  root.traverse = (callback) => {
    traversals += 1;
    return traverse(callback);
  };
  const sample = createSceneMetricsSampler(root, { refreshIntervalMs: 1000 });

  const first = sample(250, camera);
  const firstTraversalCount = traversals;
  assert.equal(first.graph.meshes, 1);
  assert.equal(first.activeLights, 1);
  assert.ok(firstTraversalCount > 0);

  root.add(
    new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()),
    new THREE.DirectionalLight(),
  );
  const cached = sample(1249, camera);
  assert.strictEqual(cached, first);
  assert.equal(traversals, firstTraversalCount);

  const refreshed = sample(1250, camera);
  assert.notStrictEqual(refreshed, first);
  assert.equal(refreshed.graph.meshes, 2);
  assert.equal(refreshed.activeLights, 2);
  assert.ok(traversals > firstTraversalCount);
});

test('high-tier world instances static repetition below interim graph ceilings', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'high', reducedMotion: true });

  const metrics = collectSceneMetrics(scene);

  assert.ok(metrics.instancedMeshes > 0);
  assert.ok(metrics.meshes < 280, `expected fewer than 280 meshes, received ${metrics.meshes}`);
  assert.ok(
    metrics.uniqueGeometries < 200,
    `expected fewer than 200 unique geometries, received ${metrics.uniqueGeometries}`,
  );
  assert.ok(
    metrics.triangles < 34000,
    `hero workspace must stay below the measured interim topology ceiling, received ${metrics.triangles}`,
  );
  const active = collectSceneMetrics(world.getActiveStageRoot());
  const foreground = collectSceneMetrics(world.maintenance.foreground.root);
  assert.ok(active.meshes + foreground.meshes < 80);
  assert.ok(active.triangles + foreground.triangles < 5600);
  assert.ok(active.transparentObjects + foreground.transparentObjects <= 16);
  world.dispose();
});

test('MothershipWorld maps story beats to isolated linear stage roots', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'high', reducedMotion: true });
  const entries = [
    ['maintenance', 'maintenance', world.maintenance.root, 'portal-terminal'],
    ['terminal', 'terminal', world.terminal.root, 'portal-black-market'],
    ['black-market', 'black-market', world.market.root, 'portal-deployment'],
    ['deployment', 'deployment', world.deployment.root, 'portal-exterior'],
    ['reveal', 'exterior', world.exterior.root, null],
    ['complete', 'exterior', world.exterior.root, null],
  ];
  const roots = [
    world.maintenance.root,
    world.terminal.root,
    world.market.root,
    world.deployment.root,
    world.exterior.root,
  ];
  const portalNames = [
    'portal-maintenance',
    'portal-terminal',
    'portal-black-market',
    'portal-deployment',
    'portal-exterior',
  ];
  const allWorld = collectSceneMetrics(scene);

  for (const [beat, zoneId, expectedRoot, nextPortalName] of entries) {
    assert.equal(world.activateStage(beat), true);
    assert.equal(world.worldStage.activeZone.id, zoneId);
    assert.equal(world.getActiveStageRoot() === expectedRoot, true);
    roots.forEach((root) => assert.equal(root.visible, root === expectedRoot));
    portalNames.forEach((name) => {
      assert.equal(scene.getObjectByName(name)?.visible, name === nextPortalName, `${beat}: ${name}`);
    });
    const active = collectSceneMetrics(world.getActiveStageRoot());
    assert.ok(active.meshes < allWorld.meshes, `${zoneId} active meshes must stay below all-world graph potential`);
    assert.ok(active.triangles < allWorld.triangles, `${zoneId} active triangles must stay below all-world graph potential`);
  }

  world.dispose();
});

test('maintenance foreground follows stage activation and restores only its current phase', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const camera = new THREE.PerspectiveCamera();
  scene.add(camera);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  world.attachPlayerCamera(camera);
  world.applyMaintenance({ phase: 'weld', complete: false, failureCount: 0, excludedCables: [] });

  const foreground = world.maintenance.foreground;
  assert.equal(foreground.root.visible, true);
  assert.equal(foreground.proxies.weld.visible, true);
  world.activateStage('terminal');
  assert.equal(foreground.root.visible, false);
  assert.equal(Object.values(foreground.proxies).some((proxy) => proxy.visible), false);
  world.activateStage('maintenance');
  assert.equal(foreground.root.visible, true);
  assert.equal(foreground.proxies.weld.visible, true);
  assert.equal(foreground.proxies.locate.visible, false);
  assert.equal(foreground.proxies.valve.visible, false);
  world.dispose();
});

test('maintenance failure and route clocks freeze on pause and while the stage is inactive', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: false });
  world.applyMaintenance({ phase: 'locate', complete: false, failureCount: 0, excludedCables: [] });
  world.applyMaintenance(
    { phase: 'locate', complete: false, failureCount: 1, lastSoftFailure: 'wrong-cable', excludedCables: ['cable-a'] },
    { attemptedCableId: 'cable-a' },
  );
  world.applyMaintenance({ phase: 'weld', complete: false, failureCount: 2, lastSoftFailure: 'weld-overheat', excludedCables: ['cable-a'] });
  world.applyMaintenance({ phase: 'valve', complete: false, failureCount: 3, lastSoftFailure: 'valve-slip', excludedCables: ['cable-a'] });
  world.applyMaintenance({ phase: 'complete', complete: true, failureCount: 3, repairQuality: 82, excludedCables: ['cable-a'] });

  const capture = () => [
    world.maintenanceAnimationElapsed,
    world.maintenanceSparkElapsed,
    world.maintenanceWeldEffectElapsed,
    world.maintenanceValveEffectElapsed,
    world.maintenanceLocalRouteProgress,
    world.maintenanceCascadeElapsed,
    world.maintenance.handles.directionalSpark.scale.x,
    world.maintenance.handles.weldFlare.scale.x,
    world.maintenance.handles.valvePivot.rotation.z,
    world.maintenance.handles.gaugeNeedle.rotation.z,
  ];
  const triggered = capture();
  world.update(0.1, { hidden: true, modalOpen: false, controlsAvailable: true });
  assert.deepEqual(capture(), triggered);
  world.update(0.1, { hidden: false, modalOpen: true, controlsAvailable: true });
  assert.deepEqual(capture(), triggered);
  world.update(0.1, { hidden: false, modalOpen: false, controlsAvailable: false });
  assert.deepEqual(capture(), triggered);

  world.update(0.1);
  assert.notDeepEqual(capture(), triggered);
  world.activateStage('black-market');
  const inactive = capture();
  world.update(0.1);
  assert.deepEqual(capture(), inactive);
  world.activateStage('maintenance');
  world.update(0.1);
  assert.notDeepEqual(capture(), inactive);
  world.dispose();
});

test('completed maintenance restores the local D9 route before the far power chain and terminal handoff', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const camera = new THREE.PerspectiveCamera();
  scene.add(camera);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  world.attachPlayerCamera(camera);
  world.applyMaintenance({ phase: 'valve', complete: false, failureCount: 0, repairQuality: 86, excludedCables: [] });
  world.applyMaintenance({ phase: 'complete', complete: true, failureCount: 0, repairQuality: 86, excludedCables: [] });

  assert.equal(world.activateStage('terminal'), true);
  assert.equal(world.worldStage.activeZone.id, 'maintenance', 'terminal waits for the local causal route');
  const farIntensities = () => world.maintenance.handles.powerChain.map((light) => light.material.emissiveIntensity);
  const advance = (seconds) => {
    let remaining = seconds;
    while (remaining > 1e-9) {
      const step = Math.min(0.1, remaining);
      world.update(step);
      remaining -= step;
    }
  };
  advance(0.45);
  assert.ok(world.maintenanceLocalRouteProgress > 0 && world.maintenanceLocalRouteProgress < 1);
  assert.equal(farIntensities().every((value) => value === 0.08), true);
  advance(0.46);
  assert.equal(world.maintenanceLocalRouteProgress, 1);
  assert.equal(farIntensities().every((value) => value === 0.08), true);
  assert.equal(
    world.maintenance.handles.routeSegments.every((segment) => segment.material.color.getHex() === 0x245a5d),
    true,
  );
  advance(0.42);
  assert.ok(farIntensities()[0] > 2);
  assert.equal(farIntensities().slice(1).every((value) => value === 0.08), true);

  for (let frame = 0; frame < 40; frame += 1) world.update(0.1);
  assert.equal(world.worldStage.activeZone.id, 'terminal');
  assert.equal(world.maintenance.foreground.root.visible, false);
  world.dispose();
});

test('enabling reduced motion mid-failure snaps violent proxy and hardware motion but keeps smoke', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const camera = new THREE.PerspectiveCamera();
  scene.add(camera);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: false });
  world.attachPlayerCamera(camera);
  world.applyMaintenance({ phase: 'weld', complete: false, failureCount: 0, excludedCables: [] });
  world.applyMaintenance({ phase: 'weld', complete: false, failureCount: 1, lastSoftFailure: 'weld-overheat', excludedCables: [] });
  world.applyMaintenance({ phase: 'valve', complete: false, failureCount: 2, lastSoftFailure: 'valve-slip', excludedCables: [] });
  world.update(0.05);

  world.setReducedMotion(true);
  assert.equal(world.maintenance.foreground.proxies.weld.position.z, 0);
  assert.equal(world.maintenance.foreground.proxies.valve.scale.y, 1);
  assert.equal(world.maintenance.root.position.x, 0);
  world.update(0.05);
  assert.ok(Math.abs(world.maintenance.handles.valvePivot.rotation.z - world.maintenanceValveBaseRotation) < 1e-9);
  assert.ok(Math.abs(world.maintenance.handles.gaugeNeedle.rotation.z - world.maintenanceGaugeBaseRotation) < 1e-9);
  assert.ok(world.maintenance.handles.cavitySmoke.some((smoke) => smoke.material.opacity > 0));
  world.dispose();
});

test('enabling reduced motion mid-spark caps the current peak and decays monotonically', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: false });
  world.applyMaintenance({ phase: 'locate', complete: false, failureCount: 0, excludedCables: [] });
  world.applyMaintenance(
    { phase: 'locate', complete: false, failureCount: 1, lastSoftFailure: 'wrong-cable', excludedCables: ['cable-a'] },
    { attemptedCableId: 'cable-a' },
  );
  assert.ok(world.maintenance.handles.sparkMaterial.emissiveIntensity > 0.25);

  world.setReducedMotion(true);
  let previous = world.maintenance.handles.sparkMaterial.emissiveIntensity;
  assert.ok(previous <= 0.25);
  for (let frame = 0; frame < 6; frame += 1) {
    world.update(0.05);
    const next = world.maintenance.handles.sparkMaterial.emissiveIntensity;
    assert.ok(next <= previous + 1e-9, `${next} rebounded above ${previous}`);
    previous = next;
  }
  world.dispose();
});

test('inactive maintenance and exterior ambient animation stays frozen', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: false });
  const fan = world.maintenance.handles.fanBlades[0];
  const train = world.deployment.handles.serviceTrain;
  const initialFan = fan.rotation.z;
  const initialTrain = train.position.z;

  world.update(0.1);
  assert.notEqual(fan.rotation.z, initialFan);
  assert.equal(train.position.z, initialTrain);

  world.activateStage('reveal');
  const activeFan = fan.rotation.z;
  world.update(0.1);
  assert.equal(fan.rotation.z, activeFan);
  assert.notEqual(train.position.z, initialTrain);
  world.dispose();
});

test('invalid world deltas cannot corrupt active animation clocks', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: false });

  world.update(Number.NaN);
  world.update(Number.POSITIVE_INFINITY);
  world.update(-0.1);

  assert.equal(world.elapsed, 0);
  assert.equal(world.maintenanceAnimationElapsed, 0);
  world.update(0.1);
  assert.equal(world.elapsed, 0.1);
  assert.equal(world.maintenanceAnimationElapsed, 0.1);
  world.dispose();
});

for (const {
  label,
  beat,
  pausedContext,
  animationElapsed,
  getTransform,
} of [
  {
    label: 'hidden maintenance',
    beat: 'maintenance',
    pausedContext: { hidden: true, modalOpen: false, controlsAvailable: true },
    animationElapsed: 'maintenanceAnimationElapsed',
    getTransform: (world) => world.maintenance.handles.fanBlades[0].rotation.z,
  },
  {
    label: 'modal exterior',
    beat: 'reveal',
    pausedContext: { hidden: false, modalOpen: true, controlsAvailable: true },
    animationElapsed: 'exteriorAnimationElapsed',
    getTransform: (world) => world.deployment.handles.serviceTrain.position.z,
  },
]) {
  test(`paused ${label} frames freeze world and active-zone animation`, () => {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x10151a, 0.018);
    const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: false });
    world.activateStage(beat);
    const initialTransform = getTransform(world);

    world.update(0.1, pausedContext);

    assert.equal(world.elapsed, 0);
    assert.equal(world[animationElapsed], 0);
    assert.equal(getTransform(world), initialTransform);

    world.update(0.1, { hidden: false, modalOpen: false, controlsAvailable: true });

    assert.equal(world.elapsed, 0.1);
    assert.equal(world[animationElapsed], 0.1);
    assert.notEqual(getTransform(world), initialTransform);
    world.dispose();
  });
}

test('MothershipWorld update defaults omitted frame context to an active programmatic frame', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: false });
  const fanRotation = world.maintenance.handles.fanBlades[0].rotation.z;

  world.update(0.1);

  assert.equal(world.elapsed, 0.1);
  assert.equal(world.maintenanceAnimationElapsed, 0.1);
  assert.notEqual(world.maintenance.handles.fanBlades[0].rotation.z, fanRotation);
  world.dispose();
});

test('the airlock threshold follows the active side of the deployment handoff', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'high', reducedMotion: true });
  const airlock = world.deployment.handles.airlock;
  world.deployment.root.position.set(3, 1, -2);
  world.deployment.root.rotation.y = 0.18;
  world.exterior.root.position.set(-7, 2, 5);
  world.exterior.root.rotation.y = -0.24;
  scene.updateMatrixWorld(true);
  const initialWorldPosition = airlock.getWorldPosition(new THREE.Vector3());

  world.activateStage('deployment');
  assert.equal(airlock.parent === world.deployment.root, true);
  world.activateStage('reveal');
  assert.equal(airlock.parent === world.exterior.root, true);
  assert.equal(airlock.visible, true);
  assert.ok(airlock.getWorldPosition(new THREE.Vector3()).distanceTo(initialWorldPosition) < 1e-6);
  world.activateStage('deployment');
  assert.equal(airlock.parent === world.deployment.root, true);
  assert.ok(airlock.getWorldPosition(new THREE.Vector3()).distanceTo(initialWorldPosition) < 1e-6);
  world.dispose();
});

test('airlock analytic lights follow active ownership without losing authored visibility', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'high', reducedMotion: true });
  const airlock = world.deployment.handles.airlock;
  const visibleLight = new THREE.PointLight(0xffffff, 2);
  const authoredHiddenLight = new THREE.PointLight(0xffffff, 1);
  authoredHiddenLight.visible = false;
  airlock.add(visibleLight, authoredHiddenLight);

  world.activateStage('deployment');
  assert.equal(visibleLight.visible, true);
  assert.equal(authoredHiddenLight.visible, false);
  world.activateStage('reveal');
  assert.equal(visibleLight.visible, true);
  assert.equal(authoredHiddenLight.visible, false);

  visibleLight.visible = false;
  authoredHiddenLight.visible = true;
  world.activateStage('terminal');
  assert.equal(visibleLight.visible, false);
  assert.equal(authoredHiddenLight.visible, false);
  world.activateStage('reveal');
  assert.equal(visibleLight.visible, false);
  assert.equal(authoredHiddenLight.visible, true);
  world.dispose();
});

test('zone light gating preserves analytic light intensities across activation', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'high', reducedMotion: true });
  const marketLight = world.market.handles.lights[0];
  const intensity = marketLight.intensity;

  assert.equal(marketLight.visible, false);
  assert.equal(marketLight.intensity, intensity);
  world.activateStage('black-market');
  assert.equal(marketLight.visible, true);
  assert.equal(marketLight.intensity, intensity);
  world.activateStage('terminal');
  assert.equal(marketLight.visible, false);
  assert.equal(marketLight.intensity, intensity);
  world.dispose();
});

for (const tier of ['low', 'high']) {
  test(`${tier} quality keeps every active stage inside its analytic-light budget`, () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    scene.fog = new THREE.FogExp2(0x10151a, 0.018);
    const world = new MothershipWorld(scene, { qualityTier: tier, reducedMotion: true });
    const foundation = scene.getObjectByName('mothership-nonanalytic-foundation');
    assert.equal(foundation?.isHemisphereLight, true);
    assert.equal(countActiveAnalyticLights(foundation, camera), 0);
    for (const name of [
      'maintenance-task-key',
      'terminal-institutional-key',
      'black-market-practical-key',
      'deployment-airlock-key',
      'exterior-cold-hull-key',
    ]) {
      const mainLight = scene.getObjectByName(name);
      assert.equal(mainLight?.castShadow, tier === 'high', `${tier}:${name} shadow policy`);
      if (mainLight.castShadow) {
        assert.ok(mainLight.shadow.mapSize.width <= 1024, `${tier}:${name} shadow width`);
        assert.ok(mainLight.shadow.mapSize.height <= 1024, `${tier}:${name} shadow height`);
      }
    }
    const expectedLights = {
      maintenance: 2,
      terminal: 1,
      'black-market': 2,
      deployment: 1,
      reveal: 4,
    };

    Object.entries(expectedLights).forEach(([beat, expected]) => {
      world.activateStage(beat);
      const active = countActiveAnalyticLights(scene, camera);
      assert.equal(active, expected, `${tier}:${beat}`);
      assert.ok(active <= SURFACE_PROFILES[tier].maxAnalyticLights, `${tier}:${beat} exceeds profile budget`);
    });
    world.dispose();
  });
}

test('each interaction target belongs to the stage that owns its object', () => {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x10151a, 0.018);
  const world = new MothershipWorld(scene, { qualityTier: 'low', reducedMotion: true });
  const expected = {
    'cable-a': 'maintenance',
    'cable-b': 'maintenance',
    'cable-c': 'maintenance',
    joint: 'maintenance',
    valve: 'maintenance',
    terminal: 'terminal',
    sulan: 'black-market',
    airlock: 'deployment',
    fracture: 'exterior',
  };

  world.getInteractables().forEach((target) => {
    assert.equal(target.zone?.id, expected[target.id], target.id);
  });
  world.dispose();
});
