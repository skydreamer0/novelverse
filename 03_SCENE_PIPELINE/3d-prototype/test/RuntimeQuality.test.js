import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { chooseQualityTier, QualityManager, QUALITY_PRESETS } from '../src/core/QualityManager.js';
import { AUDIO_LOOPS, AUDIO_SIGNALS, shouldPauseAudio } from '../src/core/AudioDirector.js';
import { createFractureProfile } from '../src/world/FractureMaterial.js';
import { SURFACE_PROFILES } from '../src/world/SurfaceLibrary.js';

test('quality selection honors forced tier and conserves weak devices', () => {
  assert.equal(chooseQualityTier({ force: 'low' }), 'low');
  assert.equal(chooseQualityTier({ maxTextureSize: 4096, hardwareConcurrency: 2, devicePixelRatio: 3 }), 'low');
  assert.equal(chooseQualityTier({ maxTextureSize: 8192, hardwareConcurrency: 8, devicePixelRatio: 1 }), 'high');
  assert.equal(QUALITY_PRESETS.low.particles < QUALITY_PRESETS.high.particles, true);
});

test('runtime quality tiers reference one surface-profile authority', () => {
  assert.deepEqual(Object.keys(QUALITY_PRESETS), Object.keys(SURFACE_PROFILES));
  for (const tier of Object.keys(QUALITY_PRESETS)) {
    assert.strictEqual(QUALITY_PRESETS[tier].surfaceProfile, SURFACE_PROFILES[tier]);
    assert.equal(Object.hasOwn(QUALITY_PRESETS[tier], 'shadows'), false);
  }
});

test('QualityManager applies the selected surface renderer policy with runtime scaling', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const renderer = {
    outputColorSpace: null,
    toneMapping: null,
    toneMappingExposure: 0,
    shadowMap: { enabled: false, type: null },
    pixelRatio: null,
    setPixelRatio(value) { this.pixelRatio = value; },
  };
  const quality = Object.create(QualityManager.prototype);
  quality.renderer = renderer;
  quality.tier = 'high';
  quality.preset = QUALITY_PRESETS.high;
  quality.surfaceProfile = SURFACE_PROFILES.high;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.document = { documentElement: { dataset: {} } };

  try {
    quality.apply();
    assert.equal(renderer.pixelRatio, QUALITY_PRESETS.high.pixelRatio);
    assert.equal(renderer.outputColorSpace, THREE.SRGBColorSpace);
    assert.equal(renderer.toneMapping, THREE.ACESFilmicToneMapping);
    assert.equal(renderer.toneMappingExposure, SURFACE_PROFILES.high.exposure);
    assert.equal(renderer.shadowMap.type, THREE.PCFSoftShadowMap);
    assert.equal(renderer.shadowMap.enabled, true);
    assert.equal(globalThis.document.documentElement.dataset.quality, 'high');

    quality.tier = 'low';
    quality.preset = QUALITY_PRESETS.low;
    quality.surfaceProfile = SURFACE_PROFILES.low;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = null;
    quality.apply();
    assert.equal(renderer.shadowMap.type, THREE.PCFSoftShadowMap);
    assert.equal(renderer.shadowMap.enabled, false);
    assert.equal(globalThis.document.documentElement.dataset.quality, 'low');
  } finally {
    globalThis.window = originalWindow;
    globalThis.document = originalDocument;
  }
});

test('fracture quality scales samples without changing its silhouette', () => {
  const low = createFractureProfile('low');
  const high = createFractureProfile('high');
  assert.equal(low.silhouette, high.silhouette);
  assert.deepEqual(low.bounds, high.bounds);
  assert.ok(low.subdivisions < high.subdivisions);
  assert.ok(low.arcParticles < high.arcParticles);
});

test('audio language covers every material story action', () => {
  for (const action of ['locate-short', 'secure-joint', 'pull-valve', 'scan-wristband', 'choose-bargain', 'open-airlock', 'enter-fracture']) {
    assert.equal(Object.hasOwn(AUDIO_SIGNALS, action), true, `missing audio signal: ${action}`);
  }
});

test('causal audio covers maintenance mistakes and every exterior reveal beat', () => {
  for (const action of [
    'probe-pulse', 'wrong-cable', 'breaker-trip', 'stable-weld', 'valve-strain',
    'maintenance-complete', 'airlock-depressurize', 'd9-power-echo',
    'spotlight-bend', 'fracture-activate',
  ]) {
    assert.equal(Object.hasOwn(AUDIO_SIGNALS, action), true, `missing causal signal: ${action}`);
  }
  for (const loop of ['electrical-search', 'welding', 'pressure', 'breathing', 'hull-groan', 'fracture-whine']) {
    assert.equal(Object.hasOwn(AUDIO_LOOPS, loop), true, `missing controllable loop: ${loop}`);
    assert.ok(AUDIO_LOOPS[loop].gain > 0);
  }
});

test('audio pauses whenever active play loses control or opens an overlay', () => {
  assert.equal(shouldPauseAudio({ hasStarted: false, hidden: true, modalOpen: false, controlsAvailable: false }), false);
  assert.equal(shouldPauseAudio({ hasStarted: true, hidden: true, modalOpen: false, controlsAvailable: true }), true);
  assert.equal(shouldPauseAudio({ hasStarted: true, hidden: false, modalOpen: true, controlsAvailable: true }), true);
  assert.equal(shouldPauseAudio({ hasStarted: true, hidden: false, modalOpen: false, controlsAvailable: false }), true);
  assert.equal(shouldPauseAudio({ hasStarted: true, hidden: false, modalOpen: false, controlsAvailable: true }), false);
});
