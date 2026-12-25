import test from 'node:test';
import assert from 'node:assert/strict';
import { ScaleRevealDirector, REVEAL_PHASES, shouldTickReveal } from '../src/core/ScaleRevealDirector.js';
import { getAirlockCollisionState } from '../src/core/FirstPersonController.js';

test('reveal begins sealed and preserves repair quality', () => {
  const reveal = new ScaleRevealDirector();
  const initial = reveal.snapshot();

  assert.equal(initial.phase, REVEAL_PHASES.SEALED);
  assert.equal(initial.active, false);
  assert.equal(initial.doorOpen, 0);

  reveal.start({ repairQuality: 82 });
  assert.equal(reveal.snapshot().active, true);
  assert.equal(reveal.snapshot().powerStability, 0.82);
});

test('reveal progresses through pressure, slit, hull, D9 echo, and fracture', () => {
  const reveal = new ScaleRevealDirector();
  reveal.start({ repairQuality: 82 });
  const seen = new Set();

  for (let frame = 0; frame < 320; frame += 1) {
    seen.add(reveal.update(0.1).phase);
  }

  for (const phase of Object.values(REVEAL_PHASES)) assert.ok(seen.has(phase), `missing reveal phase: ${phase}`);
  assert.equal(reveal.snapshot().fractureActive, true);
  assert.equal(reveal.snapshot().traversalOpen, true);
  assert.equal(reveal.snapshot().doorOpen, 1);
});

test('D9 power echo retains weak repair quality without blocking reveal', () => {
  const reveal = new ScaleRevealDirector();
  reveal.start({ repairQuality: 22 });

  for (let frame = 0; frame < 260; frame += 1) reveal.update(0.1);

  const snapshot = reveal.snapshot();
  assert.equal(snapshot.d9PowerVisible, true);
  assert.equal(snapshot.powerStability, 0.22);
  assert.equal(snapshot.traversalOpen, true);
});

test('timeline exposes continuous render values for every visual layer', () => {
  const reveal = new ScaleRevealDirector();
  reveal.start({ repairQuality: 90 });
  let snapshot;

  for (let frame = 0; frame < 120; frame += 1) snapshot = reveal.update(0.1);

  for (const key of ['innerSeal', 'pressureMix', 'outerDoorOpen', 'assemblyExposure', 'doorOpen', 'pressureFog', 'vacuumMix', 'hullExposure', 'd9PowerProgress', 'spotlightBend', 'fractureIntensity']) {
    assert.equal(Number.isFinite(snapshot[key]), true, `${key} must be finite`);
    assert.equal(snapshot[key] >= 0 && snapshot[key] <= 1, true, `${key} must be normalized`);
  }
  assert.equal(snapshot.doorOpen, snapshot.outerDoorOpen, 'legacy alias stays authoritative');
  assert.equal(snapshot.pressureFog, snapshot.pressureMix, 'legacy fog alias stays authoritative');
});

test('airlock and assembly channels remain orthogonal through the authored reveal beats', () => {
  const reveal = new ScaleRevealDirector();
  reveal.start({ repairQuality: 90 });
  const sample = (elapsed) => {
    reveal.elapsed = elapsed;
    return reveal.snapshot();
  };

  const locking = sample(0.55);
  assert.ok(locking.innerSeal > 0 && locking.innerSeal < 1);
  assert.equal(locking.pressureMix, 0);
  assert.equal(locking.outerDoorOpen, 0);
  assert.equal(locking.assemblyExposure, 0);

  const pressure = sample(2.5);
  assert.equal(pressure.innerSeal, 1);
  assert.ok(pressure.pressureMix > 0);
  assert.equal(pressure.outerDoorOpen, 0);
  assert.equal(pressure.assemblyExposure, 0);

  const slit = sample(5.8);
  assert.equal(slit.innerSeal, 1);
  assert.ok(slit.outerDoorOpen > 0 && slit.outerDoorOpen < 0.2);
  assert.equal(slit.assemblyExposure, 0);

  const assembly = sample(9.5);
  assert.ok(assembly.outerDoorOpen > 0.12 && assembly.outerDoorOpen < 1);
  assert.ok(assembly.assemblyExposure > 0 && assembly.assemblyExposure < 1);
});

test('physical airlock collision separates inner seal from outer passage and later story portal', () => {
  const reveal = new ScaleRevealDirector();
  reveal.start({ repairQuality: 90 });
  const sample = (elapsed) => {
    reveal.elapsed = elapsed;
    const snapshot = reveal.snapshot();
    return { snapshot, collision: getAirlockCollisionState(snapshot) };
  };

  const beforeOpen = sample(11.9);
  assert.ok(beforeOpen.snapshot.doorOpen < 1);
  assert.equal(beforeOpen.collision.fullyOpen, false);
  assert.equal(beforeOpen.collision.innerBlockerEnabled, true);
  assert.equal(beforeOpen.collision.outerBlockerEnabled, true);

  const doorRaised = sample(12);
  assert.equal(doorRaised.snapshot.doorOpen, 1);
  assert.equal(doorRaised.snapshot.traversalOpen, false);
  assert.equal(doorRaised.collision.fullyOpen, true);
  assert.equal(doorRaised.collision.minZ, -205);
  assert.equal(doorRaised.collision.innerBlockerEnabled, true);
  assert.equal(doorRaised.collision.outerBlockerEnabled, false);

  const beforePortal = sample(16.9);
  assert.equal(beforePortal.snapshot.doorOpen, 1);
  assert.equal(beforePortal.snapshot.traversalOpen, false);
  assert.equal(beforePortal.collision.fullyOpen, true);

  const portalOpen = sample(17);
  assert.equal(portalOpen.snapshot.traversalOpen, true);
  assert.equal(portalOpen.collision.fullyOpen, true);

  for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, undefined, {}, { innerSeal: 0, outerDoorOpen: Number.NaN }]) {
    assert.deepEqual(getAirlockCollisionState(invalid), {
      fullyOpen: false,
      minZ: -142,
      doorBlockersEnabled: true,
      innerBlockerEnabled: true,
      outerBlockerEnabled: true,
    });
  }
});

test('deployment state leaves the inner door open so the player can enter the pressure chamber', () => {
  const reveal = new ScaleRevealDirector();
  const snapshot = reveal.snapshot();
  const collision = getAirlockCollisionState(snapshot);

  assert.equal(snapshot.innerSeal, 0, '0 means inner door open');
  assert.equal(collision.innerBlockerEnabled, false);
  assert.equal(collision.outerBlockerEnabled, true);
  assert.ok(collision.minZ < -146, 'player bound reaches the outer side of the chamber');
});

test('invalid or suspended deltas never skip reveal beats', () => {
  const reveal = new ScaleRevealDirector();
  reveal.start({ repairQuality: Number.NaN });
  const before = reveal.snapshot();

  reveal.update(Number.NaN);
  reveal.update(5);

  assert.deepEqual(reveal.snapshot(), before);
  assert.equal(reveal.snapshot().powerStability, 1);
});

test('reveal pauses when the page, overlay, or controls suspend play', () => {
  const ready = { active: true, hidden: false, modalOpen: false, controlsAvailable: true, delta: 0.05 };
  assert.equal(shouldTickReveal(ready), true);
  assert.equal(shouldTickReveal({ ...ready, hidden: true }), false);
  assert.equal(shouldTickReveal({ ...ready, modalOpen: true }), false);
  assert.equal(shouldTickReveal({ ...ready, controlsAvailable: false }), false);
  assert.equal(shouldTickReveal({ ...ready, delta: 0.5 }), false);
});
