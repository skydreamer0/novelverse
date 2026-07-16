import test from 'node:test';
import assert from 'node:assert/strict';
import { MaintenanceChallenge, MAINTENANCE_PHASES } from '../src/core/MaintenanceChallenge.js';
import { MaintenanceInput } from '../src/core/MaintenanceInput.js';
import { MaintenanceRuntime, shouldTickMaintenance } from '../src/core/MaintenanceRuntime.js';

function setup({ inputFactory = null } = {}) {
  const calls = [];
  const challenge = new MaintenanceChallenge({ targetCable: 'cable-c' });
  const fallbackInput = {
    active: false,
    setActive(value) { this.active = value; calls.push(['input-active', value]); },
    update() {
      return {
        active: this.active,
        alignment: challenge.weldTarget,
        engaged: true,
        pulling: challenge.valveResistance <= challenge.valveSafeThreshold,
        braced: true,
      };
    },
  };
  const input = inputFactory?.({ calls, challenge }) ?? fallbackInput;
  const ui = {
    setMaintenanceActive: (value) => calls.push(['ui-active', value]),
    renderMaintenance: (value) => calls.push(['ui-render', value.phase]),
  };
  const world = {
    applyMaintenance(value, renderContext) {
      calls.push(['world', value.phase, renderContext]);
      return value.lastSoftFailure === 'valve-slip' ? { cameraImpulse: 0.65 } : { cameraImpulse: 0 };
    },
  };
  const posture = {
    setPosture: (value) => calls.push(['posture', value]),
    addCameraImpulse: (value) => calls.push(['impulse', value]),
  };
  const director = { completeMaintenance: (value) => { calls.push(['complete', value]); return { ok: true }; } };
  const audio = { signal: (value) => calls.push(['audio', value]) };
  const runtime = new MaintenanceRuntime({ challenge, input, ui, world, director, audio, posture });
  return { calls, challenge, input, runtime };
}

function fakeInputTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) { listeners.set(type, listener); },
    removeEventListener(type) { listeners.delete(type); },
    dispatch(type, code, options = {}) {
      listeners.get(type)?.({ code, preventDefault() {}, ...options });
    },
  };
}

function setupWithRealInput() {
  const target = fakeInputTarget();
  let releaseCount = 0;
  const result = setup({
    inputFactory() {
      const input = new MaintenanceInput({ target });
      const releaseTransient = input.releaseTransient?.bind(input);
      input.releaseTransient = () => {
        releaseCount += 1;
        return releaseTransient?.();
      };
      return input;
    },
  });
  return { ...result, target, releaseCount: () => releaseCount };
}

const ACTIVE_FRAME = Object.freeze({ hidden: false, modalOpen: false, controlsAvailable: true });

test('runtime pauses for hidden pages, modal UI, and suspended controls', () => {
  assert.equal(shouldTickMaintenance({ active: true, hidden: false, modalOpen: false, controlsAvailable: true, delta: 0.1 }), true);
  assert.equal(shouldTickMaintenance({ active: true, hidden: true, modalOpen: false, controlsAvailable: true, delta: 0.1 }), false);
  assert.equal(shouldTickMaintenance({ active: true, hidden: false, modalOpen: true, controlsAvailable: true, delta: 0.1 }), false);
  assert.equal(shouldTickMaintenance({ active: true, hidden: false, modalOpen: false, controlsAvailable: false, delta: 0.1 }), false);
  assert.equal(shouldTickMaintenance({ active: true, hidden: false, modalOpen: false, controlsAvailable: true, delta: 0.5 }), false);
});

test('paused maintenance actions are consumed without mutating state or reapplying the world', () => {
  const pauseContexts = [
    { ...ACTIVE_FRAME, hidden: true },
    { ...ACTIVE_FRAME, modalOpen: true },
    { ...ACTIVE_FRAME, controlsAvailable: false },
  ];

  for (const context of pauseContexts) {
    const { calls, challenge, runtime } = setup();
    runtime.start();
    assert.equal(runtime.syncPauseState(context), true);
    const before = challenge.snapshot();
    const worldCalls = calls.filter(([type]) => type === 'world').length;

    assert.deepEqual(runtime.handleAction('probe-cable', { cableId: 'cable-c' }), {
      handled: true,
      ok: false,
      reason: 'paused',
    });
    assert.deepEqual(challenge.snapshot(), before);
    assert.equal(calls.filter(([type]) => type === 'world').length, worldCalls);
  }

  const inactive = setup();
  const before = inactive.challenge.snapshot();
  assert.deepEqual(inactive.runtime.handleAction('probe-cable', { cableId: 'cable-c' }), {
    handled: true,
    ok: false,
    reason: 'paused',
  });
  assert.deepEqual(inactive.challenge.snapshot(), before);
  assert.equal(inactive.calls.some(([type]) => type === 'world'), false);
});

test('focus pause clears the probe target and blocks paused or inactive probe refreshes', () => {
  const active = setup();
  active.runtime.start();
  active.runtime.setProbeTarget({ cableId: 'cable-c', distance: 1.4 });
  assert.ok(active.challenge.signalStrength > 0);

  const worldCalls = active.calls.filter(([type]) => type === 'world').length;
  assert.equal(active.runtime.syncPauseState({ ...ACTIVE_FRAME, hidden: true }), true);
  assert.equal(active.challenge.signalStrength, 0);
  assert.equal(active.runtime.setProbeTarget({ cableId: 'cable-c', distance: 0.2 }), 0);
  assert.equal(active.challenge.signalStrength, 0);
  assert.equal(active.calls.filter(([type]) => type === 'world').length, worldCalls);

  const inactive = setup();
  assert.equal(inactive.runtime.setProbeTarget({ cableId: 'cable-c', distance: 0.2 }), 0);
  assert.equal(inactive.challenge.signalStrength, 0);
  assert.equal(inactive.calls.some(([type]) => type === 'world'), false);
});

test('probe action preserves cable identity and starts sustained welding', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();

  const result = runtime.handleAction('probe-cable', { cableId: 'cable-c' });

  assert.equal(result.ok, true);
  assert.equal(challenge.phase, MAINTENANCE_PHASES.WELD);
  assert.equal(runtime.suspendsMovement(), true);
  assert.equal(calls.at(-1)[0], 'posture');
  assert.equal(calls.at(-1)[1], 'maintenance');
  assert.ok(calls.some(([type, value]) => type === 'audio' && value === 'probe-pulse'));
});

test('wrong probe remains recoverable and updates world feedback', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();

  const result = runtime.handleAction('probe-cable', { id: 'cable-a' });

  assert.equal(result.softFailure, 'wrong-cable');
  assert.equal(challenge.phase, MAINTENANCE_PHASES.LOCATE);
  assert.equal(runtime.suspendsMovement(), false);
  assert.ok(calls.some(([type, value]) => type === 'audio' && value === 'wrong-cable'));
  assert.ok(calls.some(([type, value]) => type === 'audio' && value === 'breaker-trip'));
  assert.ok(calls.some(([type]) => type === 'world'));
  const feedbackCall = calls.findLast(([type]) => type === 'world');
  assert.deepEqual(feedbackCall[2], { attemptedCableId: 'cable-a' });
});

test('aiming the probe updates the diegetic signal meter', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();

  runtime.setProbeTarget({ cableId: 'cable-c', distance: 1.4 });

  assert.ok(challenge.snapshot().signalStrength >= 0.7);
  assert.ok(calls.some(([type]) => type === 'ui-render'));
  runtime.setProbeTarget(null);
  assert.equal(challenge.snapshot().signalStrength, 0);
});

test('hidden page does not consume maintenance time', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();
  const before = challenge.elapsed;

  runtime.update(0.1, { hidden: true, modalOpen: false, controlsAvailable: true });

  assert.equal(challenge.elapsed, before);
  assert.deepEqual(calls.at(-1), ['posture', 'standing']);
});

test('modal and control-loss pauses restore standing and valid input resumes tool posture', () => {
  const { calls, runtime } = setup();
  runtime.start();
  runtime.handleAction('probe-cable', { cableId: 'cable-c' });

  runtime.update(0.1, { hidden: false, modalOpen: true, controlsAvailable: true });
  assert.deepEqual(calls.at(-1), ['posture', 'standing']);
  runtime.update(0.1, { hidden: false, modalOpen: false, controlsAvailable: false });
  assert.deepEqual(calls.at(-1), ['posture', 'standing']);
  runtime.update(0.1, { hidden: false, modalOpen: false, controlsAvailable: true });
  assert.deepEqual(calls.at(-1), ['posture', 'maintenance']);
});

test('invalid maintenance deltas preserve the current sustained tool posture', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();
  runtime.handleAction('probe-cable', { cableId: 'cable-c' });
  const elapsed = challenge.elapsed;

  for (const delta of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
    const before = calls.length;
    runtime.update(delta, { hidden: true, modalOpen: true, controlsAvailable: false });
    assert.equal(calls.length, before);
    assert.equal(challenge.elapsed, elapsed);
  }
  assert.deepEqual(calls.at(-1), ['posture', 'maintenance']);
});

test('invalid delta alone never enters focus pause or clears held maintenance input', () => {
  const { calls, input, releaseCount, runtime, target } = setupWithRealInput();
  runtime.start();
  runtime.handleAction('probe-cable', { cableId: 'cable-c' });
  target.dispatch('keydown', 'Space');
  const beforeCalls = calls.length;

  runtime.update(Number.NaN, { ...ACTIVE_FRAME, hidden: true });

  assert.equal(releaseCount(), 0);
  assert.equal(input.snapshot().engaged, true);
  assert.equal(calls.length, beforeCalls);
  input.dispose();
});

test('synchronous hidden lifecycle clears held weld input without waiting for an animation frame', () => {
  const { calls, challenge, input, releaseCount, runtime, target } = setupWithRealInput();
  runtime.start();
  runtime.handleAction('probe-cable', { cableId: 'cable-c' });
  input.alignment = challenge.weldTarget;
  target.dispatch('keydown', 'Space');
  runtime.update(0.1, ACTIVE_FRAME);
  const beforePause = challenge.weldProgress;
  assert.ok(beforePause > 0);

  assert.equal(runtime.syncPauseState({ ...ACTIVE_FRAME, hidden: true }), true);
  assert.equal(runtime.syncPauseState({ ...ACTIVE_FRAME, hidden: true }), true);
  assert.equal(releaseCount(), 1);
  assert.equal(input.active, true);
  assert.equal(challenge.phase, MAINTENANCE_PHASES.WELD);
  assert.equal(input.snapshot().engaged, false);

  assert.equal(runtime.syncPauseState(ACTIVE_FRAME), false);
  target.dispatch('keydown', 'Space', { repeat: true });
  runtime.update(0.1, ACTIVE_FRAME);
  assert.equal(challenge.weldProgress, beforePause);
  assert.deepEqual(calls.at(-1), ['posture', 'standing']);

  target.dispatch('keyup', 'Space');
  target.dispatch('keydown', 'Space');
  runtime.update(0.1, ACTIVE_FRAME);
  assert.ok(challenge.weldProgress > beforePause);
  assert.deepEqual(calls.at(-1), ['posture', 'maintenance']);
  input.dispose();
});

test('synchronous modal lifecycle clears missed valve pull and Shift without a paused frame', () => {
  const { calls, challenge, input, runtime, target } = setupWithRealInput();
  runtime.start();
  runtime.prepareQaPhase(MAINTENANCE_PHASES.VALVE);
  challenge.elapsed = (Math.PI * 1.5) / 2.15;
  target.dispatch('keydown', 'Space');
  target.dispatch('keydown', 'ShiftLeft');
  runtime.update(0.1, ACTIVE_FRAME);
  const beforePause = challenge.valveProgress;
  assert.ok(beforePause > 0);

  assert.equal(runtime.syncPauseState({ ...ACTIVE_FRAME, modalOpen: true }), true);
  assert.equal(runtime.syncPauseState({ ...ACTIVE_FRAME, modalOpen: true }), true);
  assert.equal(input.snapshot().pulling, false);
  assert.equal(input.snapshot().braced, false);
  assert.equal(runtime.syncPauseState(ACTIVE_FRAME), false);
  runtime.update(0.1, ACTIVE_FRAME);
  assert.equal(challenge.valveProgress, beforePause);
  assert.deepEqual(calls.at(-1), ['posture', 'standing']);

  target.dispatch('keydown', 'ShiftLeft');
  runtime.update(0.1, ACTIVE_FRAME);
  assert.equal(challenge.valveProgress, beforePause);
  assert.deepEqual(calls.at(-1), ['posture', 'braced']);

  target.dispatch('keydown', 'Space');
  runtime.update(0.1, ACTIVE_FRAME);
  assert.ok(challenge.valveProgress > beforePause);
  input.dispose();
});

test('sustained input completes repair and hands result to chapter director', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();
  runtime.handleAction('probe-cable', { cableId: 'cable-c' });

  for (let frame = 0; frame < 2600 && !challenge.complete; frame += 1) {
    runtime.update(0.1, { hidden: false, modalOpen: false, controlsAvailable: true });
  }

  assert.equal(challenge.complete, true);
  assert.equal(runtime.suspendsMovement(), false);
  assert.ok(calls.some(([type]) => type === 'complete'));
  assert.deepEqual(calls.at(-1), ['posture', 'standing']);
});

test('QA phase preparation uses normal challenge transitions', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();

  assert.equal(runtime.prepareQaPhase('valve'), true);
  assert.equal(challenge.phase, MAINTENANCE_PHASES.VALVE);
  assert.deepEqual(calls.at(-1), ['posture', 'braced']);
  assert.equal(runtime.prepareQaPhase('unknown'), false);
});

test('valve posture follows real brace input and returns to maintenance on release', () => {
  const { calls, input, runtime } = setup();
  runtime.start();
  runtime.prepareQaPhase(MAINTENANCE_PHASES.VALVE);

  input.update = () => ({
    active: true,
    pulling: false,
    braced: false,
  });
  runtime.update(0.1, { hidden: false, modalOpen: false, controlsAvailable: true });
  assert.deepEqual(calls.at(-1), ['posture', 'maintenance']);

  input.update = () => ({
    active: true,
    pulling: false,
    braced: true,
  });
  runtime.update(0.1, { hidden: false, modalOpen: false, controlsAvailable: true });
  assert.deepEqual(calls.at(-1), ['posture', 'braced']);
});

test('physical feedback reaches the controller only through the camera impulse port', () => {
  const { calls, challenge, runtime } = setup();
  runtime.start();
  challenge.lastSoftFailure = 'valve-slip';
  challenge.failureCount += 1;

  runtime.setProbeTarget(null);

  assert.ok(calls.some(([type, value]) => type === 'impulse' && value === 0.65));
});

test('QA condition preparation preserves real soft-failure and assistance rules', () => {
  const wrong = setup();
  assert.equal(wrong.runtime.prepareQaCondition('wrong-cable'), true);
  assert.equal(wrong.challenge.lastSoftFailure, 'wrong-cable');
  assert.equal(wrong.challenge.failureCount, 1);

  const overheated = setup();
  assert.equal(overheated.runtime.prepareQaCondition('weld-overheat'), true);
  assert.equal(overheated.challenge.lastSoftFailure, 'weld-overheat');
  assert.equal(overheated.challenge.phase, MAINTENANCE_PHASES.WELD);

  const assisted = setup();
  assert.equal(assisted.runtime.prepareQaCondition('assisted'), true);
  assert.ok(assisted.challenge.assistLevel >= 1);
  assert.equal(assisted.runtime.prepareQaCondition('unknown'), false);
});
