import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { collectSceneMetrics } from '../src/dev/SceneMetrics.js';
import { buildAssemblyPoint } from '../src/world/buildAssemblyPoint.js';
import { buildAirlock, buildDeploymentBelt } from '../src/world/buildDeploymentBelt.js';
import { AIRLOCK_LAYOUT } from '../src/world/AirlockLayout.js';
import { createMaterials } from '../src/world/materials.js';
import { SceneResourcePool } from '../src/world/SceneResourcePool.js';

function fixture() {
  const pool = new SceneResourcePool();
  return { pool, materials: createMaterials(pool) };
}

function worldBounds(object) {
  object.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(object);
}

test('airlock separates a thick inner door, pressure chamber, and outer door by 3-5 metres', () => {
  const { pool, materials } = fixture();
  const airlock = buildAirlock(materials, pool);
  const inner = airlock.root.getObjectByName('airlock-inner-door');
  const chamber = airlock.root.getObjectByName('airlock-pressure-chamber');
  const outer = airlock.root.getObjectByName('airlock-outer-door');

  assert.ok(inner && chamber && outer);
  const depth = Math.abs(inner.position.z - outer.position.z);
  assert.ok(depth >= 3 && depth <= 5, `expected 3-5m chamber, received ${depth}`);
  assert.equal(depth, AIRLOCK_LAYOUT.chamberDepth);
  assert.ok(airlock.root.getObjectByName('airlock-threshold'));
  assert.ok(airlock.root.getObjectByName('airlock-seal-rings'));
  assert.ok(airlock.root.getObjectByName('airlock-lock-claws'));
  assert.ok(airlock.root.getObjectByName('airlock-frost-cards'));
  assert.equal(collectSceneMetrics(airlock.root).meshes <= 18, true);
  pool.dispose();
});

test('airlock exposes independent pressure volumes and double outer leaves forming a vertical slit', () => {
  const { pool, materials } = fixture();
  const airlock = buildAirlock(materials, pool);

  assert.deepEqual(Object.keys(airlock.pressureFog), ['inner', 'chamber', 'outer']);
  assert.notEqual(airlock.pressureFog.inner, airlock.pressureFog.chamber);
  assert.notEqual(airlock.pressureFog.chamber, airlock.pressureFog.outer);
  const port = airlock.root.getObjectByName('airlock-outer-leaf-port');
  const starboard = airlock.root.getObjectByName('airlock-outer-leaf-starboard');
  assert.ok(port && starboard);
  assert.equal(port.geometry, starboard.geometry);
  assert.ok(Math.abs(port.position.y - starboard.position.y) < 1e-9);
  pool.dispose();
});

test('chapter-1 assembly point has patched carrier, six mismatched plates, and signature crew silhouettes', () => {
  const { pool, materials } = fixture();
  const point = buildAssemblyPoint(materials, pool, { qualityTier: 'high' });
  const carrier = point.root.getObjectByName('patched-carrier');
  const armor = point.root.getObjectByName('carrier-armor-bank');
  const hetie = point.root.getObjectByName('hetie-knife-silhouette');
  const gunner = point.root.getObjectByName('heavy-gunner-silhouette');
  const sensor = point.root.getObjectByName('sensor-band-silhouette');

  assert.equal(point.root.name, 'chapter-1-assembly-point');
  assert.ok(carrier && armor && hetie && gunner && sensor);
  assert.equal(armor.isInstancedMesh, true);
  assert.equal(armor.count, 6);
  const colors = Array.from({ length: armor.count }, (_, index) => {
    const color = new THREE.Color();
    armor.getColorAt(index, color);
    return color.getHex();
  });
  assert.ok(new Set(colors).size >= 3, 'armor needs at least three low-chroma industrial colors');
  assert.ok(point.root.getObjectByName('carrier-weld-strips'));
  assert.ok(point.root.getObjectByName('carrier-roof-spotlight')?.isSpotLight);

  const carrierSize = worldBounds(carrier).getSize(new THREE.Vector3());
  assert.ok(carrierSize.x >= 6.2 && carrierSize.x <= 7.2, `carrier width ${carrierSize.x}`);
  assert.ok(carrierSize.y >= 2.8 && carrierSize.y <= 4.2, `carrier height ${carrierSize.y}`);
  assert.ok(carrierSize.z >= 7.4 && carrierSize.z <= 8.5, `carrier length ${carrierSize.z}`);
  assert.ok(worldBounds(hetie).min.y >= worldBounds(carrier).min.y + 2.4, 'Hè Tiě must grind on the roofline');
  assert.ok(worldBounds(gunner).getSize(new THREE.Vector3()).y > worldBounds(sensor).getSize(new THREE.Vector3()).y);
  assert.ok(worldBounds(point.root.getObjectByName('heavy-gunner-cannon')).getSize(new THREE.Vector3()).z >= 1.8);
  assert.equal(point.root.getObjectByName('heavy-gunner-tally-marks')?.count, 7);
  assert.ok(point.root.getObjectByName('sensor-band-node'));
  pool.dispose();
});

for (const [qualityTier, meshLimit] of [['low', 12], ['high', 14]]) {
  test(`${qualityTier} assembly point stays inside its authored graph budget`, () => {
    const { pool, materials } = fixture();
    const point = buildAssemblyPoint(materials, pool, { qualityTier });
    const metrics = collectSceneMetrics(point.root);
    assert.ok(metrics.meshes <= meshLimit, `${qualityTier} meshes ${metrics.meshes}`);
    assert.ok(metrics.transparentObjects <= 2, `${qualityTier} transparent ${metrics.transparentObjects}`);
    pool.dispose();
  });
}

test('deployment mounts assembly under exterior foreground and removes generic duplicate carrier and crew', () => {
  const { pool, materials } = fixture();
  const deployment = buildDeploymentBelt(materials, pool, { qualityTier: 'high' });
  const assembly = deployment.handles.assemblyPoint;

  assert.equal(assembly.parent, deployment.handles.layers.foreground);
  assert.notEqual(assembly.parent, deployment.handles.airlock);
  assert.deepEqual(assembly.position.toArray(), [5.35, 0.05, -154.6]);
  assert.equal(deployment.root.getObjectByName('deployment-carrier'), undefined);
  const crew = deployment.exteriorRoot.getObjectByName('crew-silhouettes');
  assert.equal(crew.parent, assembly);
  assert.deepEqual(crew.children.map(({ name }) => name), [
    'hetie-knife-silhouette', 'heavy-gunner-silhouette', 'sensor-band-silhouette',
  ]);
  assert.equal(deployment.exteriorRoot.getObjectByName('exterior-representative-work-light'), undefined);
  assert.equal(deployment.handles.workLights.length, 1);
  assert.equal(deployment.handles.workLights[0].name, 'carrier-roof-spotlight');
  pool.dispose();
});

test('airlock layout aligns visible doors, chamber limits, control and collision AABBs', () => {
  const { pool, materials } = fixture();
  const deployment = buildDeploymentBelt(materials, pool, { qualityTier: 'low' });
  const airlock = deployment.handles.airlock;
  airlock.updateWorldMatrix(true, true);

  for (const side of ['inner', 'outer']) {
    const visible = worldBounds(airlock.getObjectByName(`airlock-${side}-door`));
    const collider = AIRLOCK_LAYOUT.collision[side];
    assert.ok(collider.minX <= visible.min.x && collider.maxX >= visible.max.x, `${side} collider width`);
    assert.ok(collider.minZ <= visible.min.z && collider.maxZ >= visible.max.z, `${side} collider depth`);
  }
  assert.deepEqual(deployment.handles.airlockControl.position.toArray(), AIRLOCK_LAYOUT.control.localPosition);
  assert.ok(AIRLOCK_LAYOUT.playerLimits.chamberMinZ < AIRLOCK_LAYOUT.collision.inner.minZ);
  assert.ok(AIRLOCK_LAYOUT.playerLimits.chamberMinZ > AIRLOCK_LAYOUT.collision.outer.minZ);
  pool.dispose();
});
