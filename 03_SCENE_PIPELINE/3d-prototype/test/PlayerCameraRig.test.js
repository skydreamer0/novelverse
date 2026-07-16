import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DEFAULT_COLLISION_BLOCKERS,
  FirstPersonController,
  applyAirlockCollisionState,
  applyMaintenanceCollisionState,
  damp,
  resolveCapsuleAabbHorizontal,
  resolvePosture,
} from '../src/core/FirstPersonController.js';
import { qaScenePreset } from '../src/dev/QaScene.js';

const previousDocument = globalThis.document;
const documentListeners = new Map();
globalThis.document = {
  pointerLockElement: null,
  addEventListener(type, listener) { documentListeners.set(type, listener); },
  removeEventListener(type, listener) {
    if (documentListeners.get(type) === listener) documentListeners.delete(type);
  },
};

after(() => {
  if (previousDocument === undefined) delete globalThis.document;
  else globalThis.document = previousDocument;
});

function createController(options = {}) {
  const elementListeners = new Map();
  const element = {
    style: {},
    addEventListener(type, listener) { elementListeners.set(type, listener); },
    removeEventListener(type, listener) {
      if (elementListeners.get(type) === listener) elementListeners.delete(type);
    },
  };
  const camera = new THREE.PerspectiveCamera(68, 1, 0.08, 800);
  let projectionUpdates = 0;
  camera.updateProjectionMatrix = () => { projectionUpdates += 1; };
  const controller = new FirstPersonController(camera, element, options);
  return { camera, controller, elementListeners, projectionUpdates: () => projectionUpdates };
}

test('exponential damping is stable across frame rates and guards invalid delta', () => {
  const oneStep = damp(0, 1, 10, 1 / 30);
  const twoSteps = damp(damp(0, 1, 10, 1 / 60), 1, 10, 1 / 60);
  assert.ok(Math.abs(oneStep - twoSteps) < 0.0001);
  assert.equal(damp(0.4, 1, 10, -1), 0.4);
  assert.equal(damp(0.4, 1, 10, Number.NaN), 0.4);
  assert.equal(Number.isFinite(damp(0.4, 1, Number.POSITIVE_INFINITY, 0.1)), true);
});

test('posture resolver supports only standing, maintenance, and braced', () => {
  assert.deepEqual(resolvePosture({ mode: 'standing' }), {
    height: 1.65,
    roll: 0,
    bob: 0.018,
  });
  assert.deepEqual(resolvePosture({ mode: 'maintenance', reducedMotion: true }), {
    height: 1.05,
    roll: 0,
    bob: 0,
  });
  const maintenance = resolvePosture({ mode: 'maintenance' });
  const braced = resolvePosture({ mode: 'braced' });
  assert.ok(braced.height < maintenance.height);
  assert.ok(Math.abs(braced.roll) < Math.abs(maintenance.roll));
  assert.ok(braced.bob < maintenance.bob);
  assert.deepEqual(resolvePosture({ mode: 'crawling' }), resolvePosture({ mode: 'standing' }));
});

test('horizontal capsule resolves an AABB deterministically and stays finite', () => {
  const blocker = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
  assert.deepEqual(
    resolveCapsuleAabbHorizontal({ x: 0, z: 1.1 }, 0.25, blocker),
    { x: 0, z: 1.25 },
  );
  assert.deepEqual(
    resolveCapsuleAabbHorizontal({ x: 1.1, z: 0 }, 0.25, blocker),
    { x: 1.25, z: 0 },
  );
  assert.deepEqual(
    resolveCapsuleAabbHorizontal({ x: 4, z: 5 }, 0.25, blocker),
    { x: 4, z: 5 },
  );
  assert.deepEqual(
    resolveCapsuleAabbHorizontal({ x: Number.NaN, z: 5 }, 0.25, blocker),
    { x: 0, z: 5 },
  );
});

test('collision resolver lets an already-overlapping spawn leave without a jump', () => {
  const blocker = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };
  assert.deepEqual(
    resolveCapsuleAabbHorizontal(
      { x: 0.05, z: 0 },
      0.25,
      blocker,
      { x: 0, z: 0 },
    ),
    { x: 0.05, z: 0 },
  );
  assert.deepEqual(
    resolveCapsuleAabbHorizontal(
      { x: 1.3, z: 0 },
      0.25,
      blocker,
      { x: 0, z: 0 },
    ),
    { x: 1.3, z: 0 },
  );
});

test('default blockers cover authored doors, rails, console, and platform edges', () => {
  const ids = DEFAULT_COLLISION_BLOCKERS.map(({ id }) => id);
  assert.ok(ids.some((id) => id.includes('airlock')));
  assert.ok(ids.some((id) => id.includes('rail')));
  assert.ok(ids.some((id) => id.includes('console')));
  assert.ok(ids.includes('maintenance-console-recess'));
  assert.ok(ids.some((id) => id.includes('platform')));
});

test('maintenance collision follows the actually visible world stage', () => {
  const calls = [];
  const controller = {
    setCollisionBlockerEnabled: (id, enabled) => calls.push([id, enabled]),
  };

  assert.equal(applyMaintenanceCollisionState(controller, 'maintenance'), true);
  assert.equal(applyMaintenanceCollisionState(controller, 'terminal'), false);
  assert.deepEqual(calls, [
    ['maintenance-console-recess', true],
    ['maintenance-console-recess', false],
  ]);
});

test('maintenance console collision stops the player before the visible front lip', () => {
  const collider = DEFAULT_COLLISION_BLOCKERS.find(({ id }) => id === 'maintenance-console-recess');
  const radius = 0.3;
  const resolved = resolveCapsuleAabbHorizontal(
    { x: 0, z: -5.2 },
    radius,
    collider,
    { x: 0, z: -4.9 },
  );

  assert.ok(Math.abs(resolved.z - (collider.maxZ + radius)) < 1e-9);
  assert.ok(resolved.z > -5.31, 'capsule must remain in front of the visible lip');
});

test('chapter QA spawns remain outside every default collision primitive', () => {
  for (const name of [
    'maintenance-locate', 'maintenance-weld', 'maintenance-valve', 'maintenance-complete',
    'terminal', 'market', 'deployment', 'reveal-hull', 'reveal-fracture', 'ending',
  ]) {
    const [x, , z] = qaScenePreset(name).position;
    for (const blocker of DEFAULT_COLLISION_BLOCKERS) {
      assert.deepEqual(
        resolveCapsuleAabbHorizontal({ x, z }, 0.3, blocker),
        { x, z },
        `${name} overlaps ${blocker.id}`,
      );
    }
  }
});

test('controller posture, roll, velocity, position, and FOV stay equivalent at 30/60 fps', () => {
  const first = createController();
  const second = createController();
  first.controller.setCollisionBlockers([]);
  second.controller.setCollisionBlockers([]);
  first.controller.keys.add('KeyW');
  second.controller.keys.add('KeyW');
  first.controller.setPosture('maintenance');
  second.controller.setPosture('maintenance');
  first.controller.setLegLoad(55);
  second.controller.setLegLoad(55);
  first.controller.addCameraImpulse(0.6);
  second.controller.addCameraImpulse(0.6);

  for (let frame = 0; frame < 30; frame += 1) first.controller.update(1 / 30);
  for (let frame = 0; frame < 60; frame += 1) second.controller.update(1 / 60);

  assert.ok(Math.abs(first.controller.velocity.z - second.controller.velocity.z) < 0.0001);
  assert.ok(Math.abs(first.controller.position.z - second.controller.position.z) < 0.0001);
  assert.ok(Math.abs(first.controller.postureHeight - second.controller.postureHeight) < 0.0001);
  assert.ok(Math.abs(first.controller.cameraRoll - second.controller.cameraRoll) < 0.0001);
  assert.ok(Math.abs(first.camera.fov - second.camera.fov) < 0.0001);
  first.controller.dispose();
  second.controller.dispose();
});

test('braced posture materially suppresses dynamic lateral sway under identical movement load', () => {
  const sampleDynamicSway = (mode) => {
    const { controller } = createController();
    controller.setCollisionBlockers([]);
    controller.setLegLoad(70);
    controller.setPosture(mode);
    controller.keys.add('KeyW');
    controller.update(1 / 30);
    const dynamicSway = Math.abs(controller.cameraRoll - controller.postureRoll);
    controller.dispose();
    return dynamicSway;
  };

  const maintenanceSway = sampleDynamicSway('maintenance');
  const bracedSway = sampleDynamicSway('braced');
  assert.ok(maintenanceSway > 0);
  assert.ok(
    bracedSway < maintenanceSway * 0.5,
    `braced sway ${bracedSway} should be materially lower than maintenance ${maintenanceSway}`,
  );
});

test('pointer look is applied directly and dispose clears transient input state', () => {
  const { camera, controller, elementListeners, projectionUpdates } = createController();
  controller.enableFallbackLook(true);
  elementListeners.get('pointerdown')({ button: 0 });
  controller.onMouseMove({ movementX: 12, movementY: -8 });

  assert.equal(controller.yaw, -12 * 0.0022);
  assert.equal(controller.pitch, 8 * 0.0018);
  controller.update(1 / 60, false);
  assert.equal(camera.rotation.y, controller.yaw);
  assert.equal(camera.rotation.x, controller.pitch);
  assert.equal(projectionUpdates(), 0);

  controller.keys.add('KeyW');
  controller.dispose();
  controller.dispose();
  assert.equal(controller.keys.size, 0);
  assert.equal(controller.dragging, false);
  assert.equal(controller.fallbackLook, false);
  assert.equal(controller.domElement.style.cursor, '');
});

test('controller snapshot is detached and exposes bounded QA state', () => {
  const { controller } = createController({ reducedMotion: true });
  controller.setPosture('braced');
  const snapshot = controller.snapshot();
  assert.deepEqual(Object.keys(snapshot), [
    'posture', 'height', 'fov', 'position', 'bob', 'roll', 'reducedMotion', 'lastCollision',
  ]);
  assert.equal(snapshot.posture, 'braced');
  assert.equal(snapshot.height, 0.92);
  assert.equal(snapshot.fov, 64);
  assert.equal(snapshot.reducedMotion, true);
  assert.equal(Object.isFrozen(snapshot.position), true);
  assert.notEqual(snapshot.position, controller.position);
  controller.dispose();
});

test('reduced motion snaps final framing and disables bob, roll, and impulse', () => {
  const { camera, controller, projectionUpdates } = createController({ reducedMotion: true });
  controller.setCollisionBlockers([]);
  controller.setPosture('maintenance');
  controller.addCameraImpulse(1);
  controller.keys.add('KeyW');
  controller.update(1 / 30);

  assert.equal(controller.position.y, 1.05);
  assert.equal(camera.position.y, 1.05);
  assert.equal(camera.rotation.z, 0);
  assert.equal(controller.cameraImpulse, 0);
  assert.equal(camera.fov, 66);
  assert.equal(projectionUpdates(), 1);
  controller.update(Number.NaN);
  controller.update(-1);
  controller.update(1000);
  assert.equal(Number.isFinite(controller.position.x), true);
  assert.equal(Number.isFinite(controller.position.z), true);
  assert.equal(Number.isFinite(camera.fov), true);
  assert.equal(projectionUpdates(), 1);
  controller.dispose();
});

test('controller collision prevents bounded-step tunneling and does not move an idle spawn', () => {
  const first = createController({
    start: new THREE.Vector3(0, 1.65, 0.72),
    blockers: [{ id: 'thin-door', minX: -2, maxX: 2, minZ: 0.2, maxZ: 0.3 }],
  });
  first.controller.velocity.z = -4.2;
  first.controller.keys.add('KeyW');
  first.controller.update(0.05);
  assert.ok(first.controller.position.z >= 0.58);
  first.controller.dispose();

  const second = createController({
    start: new THREE.Vector3(0, 1.65, 0.25),
    blockers: [{ id: 'spawn-overlap', minX: -2, maxX: 2, minZ: 0.2, maxZ: 0.3 }],
  });
  second.controller.update(0.05, false);
  assert.equal(second.controller.position.x, 0);
  assert.equal(second.controller.position.z, 0.25);
  second.controller.dispose();
});

test('door blockers stop a sealed airlock and disabling them opens real traversal', () => {
  const { controller } = createController({
    start: new THREE.Vector3(0, 1.65, -141.8),
  });
  const partial = applyAirlockCollisionState(controller, 0.999);
  assert.deepEqual(partial, {
    fullyOpen: false,
    minZ: -142,
    doorBlockersEnabled: true,
  });
  controller.keys.add('KeyW');
  for (let frame = 0; frame < 90; frame += 1) controller.update(1 / 60);
  assert.ok(controller.position.z >= -142, `sealed door leaked to ${controller.position.z}`);

  const open = applyAirlockCollisionState(controller, 1);
  assert.deepEqual(open, {
    fullyOpen: true,
    minZ: -205,
    doorBlockersEnabled: false,
  });
  for (let frame = 0; frame < 90; frame += 1) controller.update(1 / 60);
  assert.ok(controller.position.z < -143, `open door left an invisible wall at ${controller.position.z}`);
  controller.dispose();
});

test('collision is corner-correct and removes only inward normal velocity', () => {
  const corner = { minX: 0, maxX: 1, minZ: 0, maxZ: 1 };
  assert.deepEqual(
    resolveCapsuleAabbHorizontal({ x: -0.24, z: -0.24 }, 0.3, corner),
    { x: -0.24, z: -0.24 },
    'circle must not collide with the empty corner of an expanded square',
  );

  const { controller } = createController({
    start: new THREE.Vector3(0, 1.65, 0.61),
    blockers: [{ id: 'wall', minX: -2, maxX: 2, minZ: 0.2, maxZ: 0.3 }],
  });
  controller.velocity.set(1.25, 0, -4);
  controller.update(0.05, false);
  assert.ok(Math.abs(controller.velocity.z) < 1e-8, `normal velocity survived: ${controller.velocity.z}`);
  assert.ok(controller.velocity.x > 0, 'tangential slide velocity should survive');
  assert.equal(controller.lastCollision, 'wall');
  controller.dispose();
});

test('invalid deltas are a complete no-op and preserve sustained posture framing', () => {
  const { controller } = createController();
  controller.setPosture('maintenance');
  controller.update(1 / 60, false);
  const before = controller.snapshot();

  for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
    assert.deepEqual(controller.update(invalid, false), before);
  }
  assert.equal(controller.snapshot().posture, 'maintenance');
  controller.dispose();
});
