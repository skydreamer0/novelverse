import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveMaintenanceFeedback } from '../src/world/MaintenanceFeedback.js';

test('wrong cable trips the breaker without erasing locate progress', () => {
  const previous = { phase: 'locate', failureCount: 0, excludedCables: [] };
  const next = {
    phase: 'locate',
    failureCount: 1,
    lastSoftFailure: 'wrong-cable',
    excludedCables: ['cable-a'],
  };

  const feedback = deriveMaintenanceFeedback(previous, next);

  assert.ok(feedback.events.includes('breaker-blackout'));
  assert.equal(feedback.events.includes('pressure-fog'), false);
  assert.equal(feedback.fogBurst, 0);
  assert.deepEqual(feedback.excludedCables, ['cable-a']);
  assert.equal(feedback.powerSections, 0);
  assert.deepEqual(feedback.sparkBurst, {
    cableId: 'cable-a',
    direction: [-0.72, 0.46, 0.52],
    intensity: 1,
  });
});

test('directional cable spark is deterministic, detached, and tied only to the new attempt', () => {
  const previous = { phase: 'locate', failureCount: 1, excludedCables: ['cable-a'] };
  const next = {
    phase: 'locate',
    failureCount: 2,
    lastSoftFailure: 'wrong-cable',
    excludedCables: ['cable-a', 'cable-b'],
  };
  const first = deriveMaintenanceFeedback(previous, next);
  const second = deriveMaintenanceFeedback(previous, next);

  assert.deepEqual(first.sparkBurst, second.sparkBurst);
  assert.equal(first.sparkBurst.cableId, 'cable-b');
  assert.notEqual(first.sparkBurst.direction, second.sparkBurst.direction);
  assert.ok(first.events.includes('directional-spark-burst'));
});

test('explicit attempted cable keeps repeated wrong probes spatially anchored', () => {
  const feedback = deriveMaintenanceFeedback(
    { phase: 'locate', failureCount: 1, excludedCables: ['cable-a'] },
    {
      phase: 'locate',
      failureCount: 2,
      lastSoftFailure: 'wrong-cable',
      excludedCables: ['cable-a'],
    },
    { attemptedCableId: 'cable-a' },
  );

  assert.equal(feedback.sparkBurst.cableId, 'cable-a');
});

test('weld overheat and valve slip produce distinct physical feedback', () => {
  const overheat = deriveMaintenanceFeedback(
    { phase: 'weld', failureCount: 0 },
    { phase: 'weld', failureCount: 1, lastSoftFailure: 'weld-overheat', weldHeat: 0.2 },
  );
  const slip = deriveMaintenanceFeedback(
    { phase: 'valve', failureCount: 1 },
    { phase: 'valve', failureCount: 2, lastSoftFailure: 'valve-slip', valveProgress: 0.2 },
  );

  assert.ok(overheat.events.includes('weld-spark-burst'));
  assert.equal(overheat.blackout, 1);
  assert.equal(overheat.weldFlare, 1);
  assert.equal(overheat.toolRecoil, 1);
  assert.equal(overheat.cavitySmoke, 1);
  assert.equal(overheat.fogBurst, 1);
  assert.ok(slip.events.includes('valve-kick'));
  assert.equal(slip.cameraImpulse > 0, true);
  assert.equal(slip.braceCompression, 1);
  assert.equal(slip.valveKick, 1);
  assert.equal(slip.gaugeImpulse, 1);
});

test('phase changes and completion drive near-to-far power restoration', () => {
  const phaseChange = deriveMaintenanceFeedback(
    { phase: 'locate', complete: false },
    { phase: 'weld', complete: false, weldProgress: 0 },
  );
  const complete = deriveMaintenanceFeedback(
    { phase: 'valve', complete: false },
    { phase: 'complete', complete: true, repairQuality: 78, valveProgress: 1 },
  );

  assert.ok(phaseChange.events.includes('phase-weld'));
  assert.ok(complete.events.includes('power-cascade'));
  assert.ok(complete.events.indexOf('local-route-restore') < complete.events.indexOf('power-cascade'));
  assert.equal(complete.localRouteTarget, 1);
  assert.ok(complete.cascadeDelay > 0);
  assert.equal(complete.powerSections, 6);
  assert.equal(complete.powerStability, 0.78);
});

test('reduced motion preserves outcomes while suppressing violent flashes and camera motion', () => {
  const overheat = deriveMaintenanceFeedback(
    { phase: 'weld', failureCount: 0 },
    { phase: 'weld', failureCount: 1, lastSoftFailure: 'weld-overheat' },
    { reducedMotion: true },
  );
  const slip = deriveMaintenanceFeedback(
    { phase: 'valve', failureCount: 0 },
    { phase: 'valve', failureCount: 1, lastSoftFailure: 'valve-slip' },
    { reducedMotion: true },
  );

  assert.ok(overheat.events.includes('weld-spark-burst'));
  assert.equal(overheat.weldFlare <= 0.25, true);
  assert.equal(overheat.toolRecoil, 0);
  assert.equal(overheat.cavitySmoke, 1);
  assert.equal(slip.cameraImpulse, 0);
  assert.equal(slip.braceCompression > 0, true);
  assert.equal(slip.valveKick <= 0.2, true);
  assert.equal(slip.gaugeImpulse <= 0.25, true);
});

test('feedback clamps malformed visual values', () => {
  const feedback = deriveMaintenanceFeedback({}, {
    phase: 'weld',
    weldHeat: 5,
    weldProgress: -2,
    valveProgress: Number.NaN,
    repairQuality: 1000,
    excludedCables: null,
  });

  assert.equal(feedback.weldHeat, 1);
  assert.equal(feedback.weldProgress, 0);
  assert.equal(feedback.valveProgress, 0);
  assert.deepEqual(feedback.excludedCables, []);
});
