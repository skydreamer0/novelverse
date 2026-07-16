import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldEnableMovement } from '../src/core/FirstPersonController.js';
import { syncReducedMotion } from '../src/UIManager.js';

test('movement remains available through drag-look fallback', () => {
  assert.equal(shouldEnableMovement({ locked: false, fallbackActive: true, modalOpen: false, ending: false }), true);
});

test('modal and ending states always suspend movement', () => {
  assert.equal(shouldEnableMovement({ locked: true, fallbackActive: false, modalOpen: true, ending: false }), false);
  assert.equal(shouldEnableMovement({ locked: false, fallbackActive: true, modalOpen: false, ending: true }), false);
});

test('sustained maintenance suspends walking without disabling fallback look', () => {
  assert.equal(shouldEnableMovement({
    locked: false,
    fallbackActive: true,
    modalOpen: false,
    ending: false,
    maintenanceActive: true,
  }), false);
});

test('OS initialization and manual reduced-motion changes share one full sync path', () => {
  const calls = [];
  const ports = {
    controller: { setReducedMotion: (value) => calls.push(['controller', value]) },
    world: { setReducedMotion: (value) => calls.push(['world', value]) },
    ui: { setReducedMotion: (value) => calls.push(['ui', value]) },
  };

  assert.equal(syncReducedMotion(true, ports), true);
  assert.deepEqual(calls, [
    ['controller', true],
    ['world', true],
    ['ui', true],
  ]);

  calls.length = 0;
  assert.equal(syncReducedMotion(false, ports), false);
  assert.deepEqual(calls, [
    ['controller', false],
    ['world', false],
    ['ui', false],
  ]);
});
