import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  collectSceneMetrics,
  countActiveAnalyticLights,
  sampleRendererInfo,
} from '../src/dev/SceneMetrics.js';

test('collectSceneMetrics counts submitted geometry from the live scene graph', () => {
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

test('collectSceneMetrics multiplies submitted triangles by instance count', () => {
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

test('countActiveAnalyticLights excludes dark and effectively hidden lights', () => {
  const root = new THREE.Group();
  const hiddenBranch = new THREE.Group();
  hiddenBranch.visible = false;
  hiddenBranch.add(new THREE.PointLight(0xffffff, 1));
  root.add(
    new THREE.PointLight(0xffffff, 1),
    new THREE.PointLight(0xffffff, 0),
    hiddenBranch,
    new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()),
  );

  assert.equal(countActiveAnalyticLights(root), 1);
});
