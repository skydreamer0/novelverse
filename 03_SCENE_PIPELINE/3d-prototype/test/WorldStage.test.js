import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldTickWorld, WorldStage } from '../src/world/WorldStage.js';

function createZone(id) {
  const calls = {
    active: [],
    lights: [],
    story: [],
    updates: [],
    dispose: 0,
  };
  const root = { visible: true };
  const portal = {
    visible: true,
    removed: 0,
    removeFromParent() { this.removed += 1; },
  };
  const zone = {
    id,
    root,
    portal,
    active: false,
    setActive(active) {
      this.active = active;
      this.root.visible = active;
      calls.active.push(active);
    },
    setLightsActive(active) { calls.lights.push(active); },
    applyStory(snapshot) { calls.story.push(snapshot); },
    update(delta, context) { calls.updates.push([delta, context]); },
    dispose() { calls.dispose += 1; },
  };
  return { zone, calls };
}

test('WorldStage activates one linear zone and exposes only its next portal', () => {
  const maintenance = createZone('maintenance');
  const terminal = createZone('terminal');
  const market = createZone('black-market');
  const stage = new WorldStage([maintenance.zone, terminal.zone, market.zone]);

  assert.equal(stage.activate('maintenance'), true);
  assert.equal(stage.activeIndex, 0);
  assert.strictEqual(stage.activeZone, maintenance.zone);
  assert.strictEqual(stage.getActiveRoot(), maintenance.zone.root);
  assert.deepEqual([
    maintenance.zone.root.visible,
    terminal.zone.root.visible,
    market.zone.root.visible,
  ], [true, false, false]);
  assert.deepEqual([
    maintenance.zone.portal.visible,
    terminal.zone.portal.visible,
    market.zone.portal.visible,
  ], [false, true, false]);
  assert.deepEqual(maintenance.calls.lights, [true]);
  assert.deepEqual(terminal.calls.lights, [false]);
  assert.deepEqual(market.calls.lights, [false]);

  stage.update(0.25, { frame: 1 });
  assert.deepEqual(maintenance.calls.updates, [[0.25, { frame: 1 }]]);
  assert.deepEqual(terminal.calls.updates, []);
  assert.deepEqual(market.calls.updates, []);

  assert.equal(stage.activate('terminal'), true);
  assert.equal(stage.activeIndex, 1);
  assert.strictEqual(stage.activeZone, terminal.zone);
  assert.deepEqual([
    maintenance.zone.root.visible,
    terminal.zone.root.visible,
    market.zone.root.visible,
  ], [false, true, false]);
  assert.deepEqual([
    maintenance.zone.portal.visible,
    terminal.zone.portal.visible,
    market.zone.portal.visible,
  ], [false, false, true]);

  stage.applyStory({ beat: 'terminal' });
  assert.deepEqual(maintenance.calls.story, []);
  assert.deepEqual(terminal.calls.story, [{ beat: 'terminal' }]);
  assert.deepEqual(market.calls.story, []);
});

test('WorldStage rejects an unknown id without partially changing the active zone', () => {
  const maintenance = createZone('maintenance');
  const terminal = createZone('terminal');
  const stage = new WorldStage([maintenance.zone, terminal.zone]);
  stage.activate('maintenance');
  const callCounts = [maintenance.calls.active.length, terminal.calls.active.length];

  assert.equal(stage.activate('missing'), false);
  assert.equal(stage.activeIndex, 0);
  assert.strictEqual(stage.activeZone, maintenance.zone);
  assert.deepEqual([
    maintenance.calls.active.length,
    terminal.calls.active.length,
  ], callCounts);
  assert.deepEqual([
    maintenance.zone.root.visible,
    terminal.zone.root.visible,
  ], [true, false]);
});

test('WorldStage ignores invalid deltas before active-zone animation', () => {
  const maintenance = createZone('maintenance');
  const stage = new WorldStage([maintenance.zone]);
  stage.activate('maintenance');

  stage.update(Number.NaN, { frame: 1 });
  stage.update(Number.POSITIVE_INFINITY, { frame: 2 });
  stage.update(-0.1, { frame: 3 });

  assert.deepEqual(maintenance.calls.updates, []);
  stage.update(0.1, { frame: 4 });
  assert.deepEqual(maintenance.calls.updates, [[0.1, { frame: 4 }]]);
});

test('shouldTickWorld accepts only an active, bounded frame', () => {
  const activeFrame = {
    hidden: false,
    modalOpen: false,
    controlsAvailable: true,
    delta: 0.1,
  };

  assert.equal(shouldTickWorld(activeFrame), true);
  assert.equal(shouldTickWorld({ ...activeFrame, delta: 0.12 }), true);
  assert.equal(shouldTickWorld({ ...activeFrame, hidden: true }), false);
  assert.equal(shouldTickWorld({ ...activeFrame, modalOpen: true }), false);
  assert.equal(shouldTickWorld({ ...activeFrame, controlsAvailable: false }), false);
  assert.equal(shouldTickWorld({ ...activeFrame, delta: Number.NaN }), false);
  assert.equal(shouldTickWorld({ ...activeFrame, delta: Number.POSITIVE_INFINITY }), false);
  assert.equal(shouldTickWorld({ ...activeFrame, delta: -0.01 }), false);
  assert.equal(shouldTickWorld({ ...activeFrame, delta: 0 }), false);
  assert.equal(shouldTickWorld({ ...activeFrame, delta: 0.120_001 }), false);
});

test('WorldStage disposes each adapter and portal at most once', () => {
  const maintenance = createZone('maintenance');
  const terminal = createZone('terminal');
  const stage = new WorldStage([maintenance.zone, terminal.zone]);

  stage.dispose();
  stage.dispose();

  assert.equal(maintenance.calls.dispose, 1);
  assert.equal(terminal.calls.dispose, 1);
  assert.equal(maintenance.zone.portal.removed, 1);
  assert.equal(terminal.zone.portal.removed, 1);
  assert.equal(maintenance.zone.portal.visible, false);
  assert.equal(terminal.zone.portal.visible, false);
});
