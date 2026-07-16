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
  assert.equal(
    metrics.triangles,
    32854,
    'instance triangle potential must preserve the pre-optimization high-tier topology',
  );
  world.dispose();
});
