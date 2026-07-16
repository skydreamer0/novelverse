import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPageHideHandler,
  shouldTeardownForPageHide,
} from '../src/core/PageLifecycle.js';

test('BFCache pagehide preserves the live page while a real departure tears it down', () => {
  assert.equal(shouldTeardownForPageHide({ persisted: true }), false);
  assert.equal(shouldTeardownForPageHide({ persisted: false }), true);
  assert.equal(shouldTeardownForPageHide(), true);
});

test('pagehide handler survives BFCache and tears down only once on a later departure', () => {
  let teardownCalls = 0;
  const handler = createPageHideHandler(() => { teardownCalls += 1; });

  assert.equal(handler({ persisted: true }), false);
  assert.equal(teardownCalls, 0);
  assert.equal(handler({ persisted: false }), true);
  assert.equal(teardownCalls, 1);
  assert.equal(handler({ persisted: false }), false);
  assert.equal(handler({ persisted: true }), false);
  assert.equal(teardownCalls, 1);
});

test('pagehide handler rejects a missing teardown callback', () => {
  assert.throws(() => createPageHideHandler(), TypeError);
});
