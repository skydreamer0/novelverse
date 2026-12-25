import test from 'node:test';
import assert from 'node:assert/strict';
import { qaScenePreset } from '../src/dev/QaScene.js';

test('QA presets preserve chapter order and never invent story events', () => {
  const reveal = qaScenePreset('reveal');
  assert.deepEqual(reveal.events.map((item) => item.action), [
    'complete-maintenance', 'scan-wristband', 'choose-bargain', 'open-airlock',
  ]);
  assert.deepEqual(reveal.position, [0, 1.65, -166]);
  assert.equal(reveal.pitch, -0.12);
  assert.equal(reveal.revealElapsed, 21.5);
  assert.equal(qaScenePreset('unknown'), null);
});

test('QA presets expose every exterior reveal phase through the real timeline', () => {
  const expected = {
    'reveal-sealed': ['sealed', 0],
    'reveal-inner-lock': ['sealed', 0.55],
    'reveal-pressure': ['depressurizing', 2.5],
    'reveal-slit': ['slit', 5.8],
    'reveal-assembly': ['hull-reveal', 9.5],
    'reveal-hull': ['hull-reveal', 9.5],
    'reveal-d9': ['power-echo', 14.5],
    'reveal-fracture': ['fracture-active', 21.5],
  };
  for (const [name, [phase, elapsed]] of Object.entries(expected)) {
    const preset = qaScenePreset(name);
    assert.equal(preset.revealPhase, phase);
    assert.equal(preset.revealElapsed, elapsed);
    assert.equal(preset.events.at(-1).action, 'open-airlock');
  }
});

test('airlock hero QA views use authored chapter state, yaw, and safe framing', () => {
  assert.deepEqual(qaScenePreset('reveal-inner-lock').position, [1.2, 1.65, -137.8]);
  assert.equal(qaScenePreset('reveal-inner-lock').yaw, 0.25);
  assert.equal(qaScenePreset('reveal-inner-lock').pitch, 0.15);
  assert.deepEqual(qaScenePreset('reveal-pressure').position, [-0.7, 1.65, -143.4]);
  assert.equal(qaScenePreset('reveal-pressure').yaw, -0.18);
  assert.equal(qaScenePreset('reveal-pressure').pitch, 0.17);
  assert.deepEqual(qaScenePreset('reveal-slit').position, [-0.7, 1.65, -143.4]);
  assert.equal(qaScenePreset('reveal-slit').yaw, -0.16);
  assert.equal(qaScenePreset('reveal-slit').pitch, 0.04);
  assert.deepEqual(qaScenePreset('reveal-assembly').position, [-0.6, 1.65, -145]);
  assert.equal(qaScenePreset('reveal-assembly').yaw, -0.38);
  assert.equal(qaScenePreset('reveal-assembly').pitch, -0.03);
  for (const name of ['reveal-inner-lock', 'reveal-pressure', 'reveal-slit', 'reveal-assembly']) {
    assert.deepEqual(qaScenePreset(name).events.map(({ action }) => action), [
      'complete-maintenance', 'scan-wristband', 'choose-bargain', 'open-airlock',
    ]);
  }
});

test('QA presets expose every maintenance phase without inventing story outcomes', () => {
  assert.equal(qaScenePreset('maintenance-locate').maintenancePhase, 'locate');
  assert.equal(qaScenePreset('maintenance-weld').maintenancePhase, 'weld');
  assert.equal(qaScenePreset('maintenance-valve').maintenancePhase, 'valve');
  assert.equal(qaScenePreset('maintenance-complete').maintenancePhase, 'complete');
  assert.deepEqual(qaScenePreset('maintenance-weld').events, []);
  assert.deepEqual(qaScenePreset('maintenance-locate').position, [0, 1.65, -2.6]);
  assert.equal(qaScenePreset('maintenance-locate').posture, 'standing');
  assert.equal(qaScenePreset('maintenance-locate').pitch, -0.06);
  assert.deepEqual(qaScenePreset('maintenance-weld').position, [0.12, 1.65, -3.35]);
  assert.equal(qaScenePreset('maintenance-weld').posture, 'maintenance');
  assert.equal(qaScenePreset('maintenance-weld').pitch, -0.1);
  assert.deepEqual(qaScenePreset('maintenance-valve').position, [0.1, 1.65, -3.35]);
  assert.equal(qaScenePreset('maintenance-valve').posture, 'braced');
  assert.equal(qaScenePreset('maintenance-valve').pitch, 0.26);
});

test('QA presets expose recoverable maintenance failure states', () => {
  assert.equal(qaScenePreset('maintenance-wrong-cable').maintenanceCondition, 'wrong-cable');
  assert.equal(qaScenePreset('maintenance-overheat').maintenanceCondition, 'weld-overheat');
  assert.equal(qaScenePreset('maintenance-assisted').maintenanceCondition, 'assisted');
});
