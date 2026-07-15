# Mothership Scene Art Direction Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Turn the chapter 1 prototype from a procedural sci-fi corridor into a recognizable lower-belly mothership experience with a constrained maintenance workspace, thick airlock, shadow-canyon exterior, causal D9 power route, and hull-embedded fracture.

**Architecture:** Preserve `PrologueState`, `MaintenanceChallenge`, and the chapter sequence as renderer-independent authorities. Add a small render foundation (`SceneMetrics`, `SceneResourcePool`, `WorldStage`, and `SurfaceLibrary`), then let each zone absorb story snapshots and frame context through a narrow interface. Extend the reveal director with deterministic attention gates so visual beats wait for the player without forcing the camera.

**Tech Stack:** Vite 5, Three.js, native JavaScript modules, Web Audio API, Node test runner, Codex in-app Chromium QA.

**Design reference:** `docs/plans/2026-07-16-mothership-scene-art-direction-design.md`

---

## Guardrails

- Work only under `03_SCENE_PIPELINE/3d-prototype/`, `docs/plans/`, and the root QA documentation named by this plan.
- Do not edit `novel/`, reader application files, or chapter prose.
- Keep all reader-facing text chapter-1 safe.
- Use `@test-driven-development` for every production change.
- Run focused tests after each red/green loop and the full suite before every checkpoint commit.
- Keep quality and reduced-motion fallbacks behaviorally equivalent.
- Do not add a full mothership GLB, a game framework, a physics engine, or a general ECS.

## Target budgets

Treat these as acceptance targets to validate on the actual browser, not as constants that can make tests green without measuring the scene:

- High-quality active scene base pass: fewer than 150 draw calls.
- Low-quality active scene base pass: fewer than 90 draw calls.
- Simultaneously active analytic lights: at most 4.
- Transparent draw calls: at most 16 before optional high-tier fracture refraction.
- High/medium target: 60 FPS p95 under 16.7 ms on the QA device.
- Low target: 30 FPS p95 under 33 ms on the QA device.

### Task 1: Measure the real scene instead of manifest promises

**Files:**
- Create: `03_SCENE_PIPELINE/3d-prototype/src/dev/SceneMetrics.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/SceneMetrics.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/main.js:27-29`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/WorldManifest.test.js`

**Step 1: Write the failing synthetic scene test**

Create a tiny Three.js scene with two meshes sharing one geometry and material, one transparent mesh, one points object, and one light. Require exact counts so the collector cannot simply return manifest constants.

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { collectSceneMetrics } from '../src/dev/SceneMetrics.js';

test('scene metrics count live graph resources and transparent draws', () => {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  root.add(new THREE.Mesh(geometry, material));
  root.add(new THREE.Mesh(geometry, material));
  root.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ transparent: true })));
  root.add(new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial()));
  root.add(new THREE.PointLight());

  assert.deepEqual(collectSceneMetrics(root), {
    meshes: 3,
    instancedMeshes: 0,
    points: 1,
    lights: 1,
    transparentObjects: 1,
    uniqueGeometries: 2,
    uniqueMaterials: 3,
    triangles: 14,
  });
});
```

**Step 2: Run the test to verify it fails**

Run:

```powershell
node --test test/SceneMetrics.test.js
```

Expected: FAIL because `src/dev/SceneMetrics.js` does not exist.

**Step 3: Implement the collector**

```js
export function collectSceneMetrics(root) {
  const geometries = new Set();
  const materials = new Set();
  const metrics = {
    meshes: 0,
    instancedMeshes: 0,
    points: 0,
    lights: 0,
    transparentObjects: 0,
    uniqueGeometries: 0,
    uniqueMaterials: 0,
    triangles: 0,
  };

  root.traverse((object) => {
    if (object.isLight) metrics.lights += 1;
    if (object.isPoints) metrics.points += 1;
    if (!object.isMesh) return;
    metrics.meshes += 1;
    if (object.isInstancedMesh) metrics.instancedMeshes += 1;
    geometries.add(object.geometry);
    const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
    objectMaterials.forEach((material) => {
      materials.add(material);
      if (material?.transparent) metrics.transparentObjects += 1;
    });
    const baseTriangles = object.geometry.index
      ? object.geometry.index.count / 3
      : (object.geometry.attributes.position?.count ?? 0) / 3;
    metrics.triangles += baseTriangles * (object.isInstancedMesh ? object.count : 1);
  });

  metrics.uniqueGeometries = geometries.size;
  metrics.uniqueMaterials = materials.size;
  metrics.triangles = Math.round(metrics.triangles);
  return metrics;
}
```

**Step 4: Add a development-only renderer sampler**

Export `sampleRendererInfo(renderer, activeLights)` from the same module. It must read `renderer.info.render.calls`, `triangles`, `points`, `lines`, `renderer.info.programs?.length`, and `renderer.info.memory` after a rendered frame. In `main.js`, expose the sampler only when `?metrics=1`; do not add a production HUD.

**Step 5: Replace the manifest-only budget assertion**

Keep semantic manifest tests, but add an integration test that instantiates `MothershipWorld`, calls `collectSceneMetrics(scene)`, and proves the result comes from live objects. Do not assert the final budget yet; record the pre-optimization baseline in the test name or QA document, not as an accepted threshold.

**Step 6: Run focused and full tests**

Run:

```powershell
node --test test/SceneMetrics.test.js test/WorldManifest.test.js
npm test
```

Expected: PASS.

**Step 7: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/dev/SceneMetrics.js 03_SCENE_PIPELINE/3d-prototype/src/main.js 03_SCENE_PIPELINE/3d-prototype/test/SceneMetrics.test.js 03_SCENE_PIPELINE/3d-prototype/test/WorldManifest.test.js
git commit -m "test: measure live scene budgets"
```

### Task 2: Pool shared resources and instance static repetition

**Files:**
- Create: `03_SCENE_PIPELINE/3d-prototype/src/world/SceneResourcePool.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/SceneResourcePool.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/materials.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildMaintenanceBay.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildTerminalCorridor.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildBlackMarket.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildDeploymentBelt.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildExteriorScaleLayers.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js:49-82`

**Step 1: Write failing pool identity and disposal tests**

```js
test('resource pool shares named geometry and disposes it once', () => {
  let disposed = 0;
  const pool = new SceneResourcePool();
  const first = pool.geometry('unit-box', () => ({ dispose: () => { disposed += 1; } }));
  const second = pool.geometry('unit-box', () => assert.fail('factory called twice'));
  assert.equal(first, second);
  pool.dispose();
  assert.equal(disposed, 1);
});
```

Also test that `createInstances(geometry, material, matrices)` returns one `THREE.InstancedMesh` with the expected count and bounding sphere.

**Step 2: Run the focused test and verify RED**

Run:

```powershell
node --test test/SceneResourcePool.test.js
```

Expected: FAIL because the module is missing.

**Step 3: Implement the minimal pool**

```js
export class SceneResourcePool {
  constructor() {
    this.geometries = new Map();
    this.materials = new Map();
  }

  geometry(key, factory) {
    if (!this.geometries.has(key)) this.geometries.set(key, factory());
    return this.geometries.get(key);
  }

  material(key, factory) {
    if (!this.materials.has(key)) this.materials.set(key, factory());
    return this.materials.get(key);
  }

  dispose() {
    this.geometries.forEach((geometry) => geometry.dispose?.());
    this.materials.forEach((material) => material.dispose?.());
    this.geometries.clear();
    this.materials.clear();
  }
}
```

Add a pure `createInstancedMesh({ geometry, material, transforms })` helper that accepts complete matrices. Do not place interactive targets in an instance batch.

**Step 4: Route primitive helpers through the pool**

Change `createMaterials(pool)` so base hull, rib, rust, pipe, grate, glass, and terminal materials come from named pool entries. Change `addGratedFloor` to create two batches—cross bars and longitudinal rails—and `addHullRibs` to create one torus instance batch.

The helpers must still return their created objects so zone builders can name, show, hide, and inspect them.

**Step 5: Batch only safe repetition**

Convert these static or uniform groups first:

- floor bars and hull ribs in all zones;
- repeated airlock braces and static rail posts;
- far-hull cross ribs and armor strips that share a material;
- black-market shelves and noninteractive jars, with a low-tier non-transmission material;
- static service rail ties and distant standard hull markers.

Keep cable candidates, weld joint, valve, airlock controls, fracture, animated service train, D9 route, and any raycast target independent.

**Step 6: Add a real graph regression**

In `SceneMetrics.test.js`, instantiate the high-tier world and assert that `uniqueGeometries` and `meshes` are lower than the recorded Task 1 baseline. Use a meaningful interim ceiling derived from the actual result; do not claim the final draw-call budget until zone gating is implemented.

**Step 7: Run tests and build**

```powershell
node --test test/SceneResourcePool.test.js test/SceneMetrics.test.js test/InteractionSystem.test.js
npm test
npm run build
```

Expected: all PASS; build may retain the accepted bundle-size advisory.

**Step 8: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/world 03_SCENE_PIPELINE/3d-prototype/test/SceneResourcePool.test.js 03_SCENE_PIPELINE/3d-prototype/test/SceneMetrics.test.js
git commit -m "perf: pool repeated scene resources"
```

### Task 3: Activate only the current stage and its portal proxy

**Files:**
- Create: `03_SCENE_PIPELINE/3d-prototype/src/world/WorldStage.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/WorldStage.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/core/PrologueDirector.js:79-86`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/PrologueDirector.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/SceneMetrics.test.js`

**Step 1: Write the failing stage visibility test**

```js
test('world stage activates one zone and the next portal proxy', () => {
  const zones = ['maintenance', 'terminal', 'black-market'].map((id) => ({
    id,
    root: { visible: true },
    portal: { visible: false },
    setActive(value) { this.root.visible = value; },
    updateCalls: 0,
    update() { this.updateCalls += 1; },
  }));
  const stage = new WorldStage(zones);

  stage.activate('maintenance');
  stage.update(0.1, {});

  assert.equal(zones[0].root.visible, true);
  assert.equal(zones[1].portal.visible, true);
  assert.equal(zones[2].root.visible, false);
  assert.equal(zones[0].updateCalls, 1);
  assert.equal(zones[1].updateCalls, 0);
});
```

**Step 2: Verify RED**

```powershell
node --test test/WorldStage.test.js
```

Expected: FAIL because `WorldStage` is missing.

**Step 3: Implement a linear stage coordinator**

Implement only what this chapter needs: ordered zones, one active zone, one next-zone portal proxy, and no general graph traversal.

```js
export class WorldStage {
  constructor(zones) {
    this.zones = zones;
    this.activeIndex = -1;
  }

  activate(id) {
    this.activeIndex = this.zones.findIndex((zone) => zone.id === id);
    this.zones.forEach((zone, index) => {
      zone.setActive(index === this.activeIndex);
      if (zone.portal) zone.portal.visible = index === this.activeIndex + 1;
      zone.setLightsActive?.(index === this.activeIndex);
    });
  }

  update(delta, frameContext) {
    this.zones[this.activeIndex]?.update?.(delta, frameContext);
  }
}
```

**Step 4: Give each existing zone a narrow adapter**

Do not rewrite all builders. Wrap their existing `{ root, handles, interactables }` result with:

- `id`
- `setActive(active)`
- `setLightsActive(active)`
- `applyStory(snapshot)`
- `update(delta, frameContext)`
- `dispose()`

Use the chapter beat to select `maintenance`, `terminal`, `black-market`, `deployment`, or `exterior`. Keep the deployment airlock and exterior in separate stage entries even if they share one builder during the transition.

**Step 5: Preserve collision and interaction semantics**

`getInteractables()` may continue returning every target, but `InteractionSystem` must ignore targets whose zone is inactive or whose root is invisible. Add an integration assertion for this instead of depending on distance alone.

**Step 6: Assert inactive zones stop submitting**

Use `collectSceneMetrics()` on the active stage root, not on the entire scene. Assert that high-tier active metrics are materially lower than the all-zones baseline. Record the exact new number in `QA.md`.

**Step 7: Run tests**

```powershell
node --test test/WorldStage.test.js test/PrologueDirector.test.js test/InteractionSystem.test.js test/SceneMetrics.test.js
npm test
```

Expected: PASS.

**Step 8: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/world/WorldStage.js 03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js 03_SCENE_PIPELINE/3d-prototype/src/core/PrologueDirector.js 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "perf: gate inactive mothership zones"
```

### Task 4: Establish a shared surface and light foundation

**Files:**
- Create: `03_SCENE_PIPELINE/3d-prototype/src/world/SurfaceLibrary.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/SurfaceLibrary.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/materials.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js:66-82`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildBlackMarket.js:20-36`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/main.js:20-34`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/core/QualityManager.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/RuntimeQuality.test.js`

**Step 1: Write failing profile tests**

Require profiles to define tone mapping exposure, shadow mode, AO, bloom, transmission, and max active analytic lights.

```js
test('surface profiles preserve art direction while reducing expensive passes', () => {
  assert.deepEqual(Object.keys(SURFACE_PROFILES), ['low', 'medium', 'high']);
  assert.equal(SURFACE_PROFILES.low.transmission, false);
  assert.equal(SURFACE_PROFILES.low.ao, false);
  assert.equal(SURFACE_PROFILES.high.toneMapping, 'aces');
  assert.ok(SURFACE_PROFILES.high.maxAnalyticLights <= 4);
});
```

**Step 2: Verify RED**

```powershell
node --test test/SurfaceLibrary.test.js test/RuntimeQuality.test.js
```

Expected: FAIL because `SurfaceLibrary.js` is missing.

**Step 3: Implement deterministic texture helpers**

Use `THREE.DataTexture`, not DOM canvas, so Node tests can construct the library. Generate one small seeded grime mask and one ORM texture. Configure repeat wrapping, sRGB only for color textures, and linear color space for data maps.

```js
export function createNoiseDataTexture({ size = 64, seed = 0xd9a11 } = {}) {
  const data = new Uint8Array(size * size * 4);
  // Fill deterministically; RGB holds grime/roughness/metallic channels.
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
```

**Step 4: Configure output and environment reflection**

In `main.js`:

```js
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = surfaceProfile.exposure;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
```

Create a small PMREM environment scene through `PMREMGenerator`. Keep it reflection-only and low intensity; do not turn the lower decks into a studio. Dispose PMREM resources on teardown.

**Step 5: Build one active-zone light rig**

Replace global ambient plus many zone point lights with:

- one main directional or spot light;
- one cold fill;
- emissive practical meshes;
- at most one representative local point light.

Only the high/medium near-field main light casts shadows. Set `castShadow = true` explicitly, use a 1024 map, and restrict the shadow camera to the active hero area. Convert the black market's seven point lights to emissive jars plus one representative light.

**Step 6: Keep look differences semantic**

- Maintenance: sick amber task light, cold equipment spill, near-black void.
- Terminal: institutional green/cyan, flat and unforgiving.
- Black market: restrained purple/blue practicals, not full-scene neon.
- Exterior: cold gray hull, sparse warm work lights, fracture owns the brightest blue-white.

**Step 7: Run tests, build, and inspect four QA presets**

```powershell
node --test test/SurfaceLibrary.test.js test/RuntimeQuality.test.js
npm test
npm run build
```

Then use `@browser:control-in-app-browser` to inspect:

- `?qa=maintenance-locate`
- `?qa=market`
- `?qa=reveal-hull`
- `?qa=reveal-fracture&quality=low`

Expected: no shader errors; exterior highlights retain detail instead of clipping to flat cyan.

**Step 8: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src 03_SCENE_PIPELINE/3d-prototype/test/SurfaceLibrary.test.js 03_SCENE_PIPELINE/3d-prototype/test/RuntimeQuality.test.js
git commit -m "feat: establish mothership surface lighting"
```

### Task 5: Make first-person motion frame-stable and posture-aware

**Files:**
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/core/FirstPersonController.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/core/MaintenanceRuntime.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/UIManager.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/RuntimeControls.test.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/PlayerCameraRig.test.js`

**Step 1: Write failing damping and posture tests**

Export pure helpers:

```js
test('exponential damping is stable across frame rates', () => {
  const oneStep = damp(0, 1, 10, 1 / 30);
  const twoSteps = damp(damp(0, 1, 10, 1 / 60), 1, 10, 1 / 60);
  assert.ok(Math.abs(oneStep - twoSteps) < 0.0001);
});

test('reduced motion keeps posture height but removes roll and bob', () => {
  assert.deepEqual(resolvePosture({ mode: 'maintenance', reducedMotion: true }), {
    height: 1.05,
    roll: 0,
    bob: 0,
  });
});
```

**Step 2: Verify RED**

```powershell
node --test test/PlayerCameraRig.test.js test/RuntimeControls.test.js
```

Expected: FAIL because helpers are not exported.

**Step 3: Replace frame-dependent interpolation**

```js
export const damp = (current, target, lambda, delta) => (
  THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * Math.max(0, delta)))
);
```

Apply it to velocity, camera roll, posture height, and FOV response. Keep pointer look direct; do not add latency to mouse input.

**Step 4: Add posture modes**

Support only `standing`, `maintenance`, and `braced`. `MaintenanceRuntime` sets posture when a sustained tool starts and restores standing on completion or pause. `braced` lowers the viewpoint and reduces lateral sway during valve input.

**Step 5: Add minimal collision primitives**

Add a pure capsule-versus-AABB resolver and define blockers for airlock doors, rails, console, and exterior platform edges. Keep the existing chapter min-Z bounds as a safety net. Do not introduce a physics dependency.

**Step 6: Preserve accessibility**

The reduced-motion toggle must disable roll, bob, camera impulse, and nonessential posture transition animation while keeping the final posture height and tool framing.

**Step 7: Run tests**

```powershell
node --test test/PlayerCameraRig.test.js test/RuntimeControls.test.js test/MaintenanceRuntime.test.js
npm test
```

Expected: PASS.

**Step 8: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/core/FirstPersonController.js 03_SCENE_PIPELINE/3d-prototype/src/core/MaintenanceRuntime.js 03_SCENE_PIPELINE/3d-prototype/src/UIManager.js 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "feat: add constrained maintenance posture"
```

### Task 6: Rebuild the maintenance bay as a hero workspace

**Files:**
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildMaintenanceBay.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js:155-176`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MaintenanceFeedback.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/core/MaintenanceRuntime.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/WorldManifest.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/MaintenanceFeedback.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js`

**Step 1: Write failing semantic scene tests**

Require named hero components rather than checking only counts:

```js
test('maintenance hero workspace exposes constrained body and D9 power cues', () => {
  const bay = buildMaintenanceBay(createMaterials(new SceneResourcePool()));
  for (const name of [
    'maintenance-console-recess',
    'bus-bar-bank',
    'cable-candidate-bank',
    'd9-life-route-local',
    'tool-hand-anchor',
    'prosthetic-brace-anchor',
  ]) assert.ok(bay.root.getObjectByName(name), `missing ${name}`);
});
```

Also assert that the console recess is behind the cable bank, not a solid box occluding it, and that the player aisle remains at least 3.6 meters outside the hero cavity.

**Step 2: Verify RED**

```powershell
node --test test/WorldManifest.test.js test/MaintenanceFeedback.test.js
```

Expected: FAIL on missing named components.

**Step 3: Replace the slot box with a layered console**

Build, in depth order:

- outer armored frame;
- recessed cavity with near-black backing;
- ceramic insulators and bus bars;
- three visually equal cable sockets;
- weld joint and valve mounted at distinct body heights;
- local D9-LIFE route with stencil-like geometry or a small texture atlas;
- tool and prosthetic brace anchors for first-person proxies.

Keep interaction roots large and invisible if necessary, but render targets must match visible hardware.

**Step 4: Add constrained foreground proxies**

Create simple procedural forearm, wristband, welding tool, and prosthetic brace meshes parented to camera anchors. Show only the proxy relevant to the current phase. They must not block interaction raycasts.

**Step 5: Reconnect feedback**

- Wrong cable: local breaker blackout and a single directional spark burst.
- Weld overheat: close-range welding flare, tool recoil, and smoke inside the cavity.
- Valve slip: brace compression, valve kick, and pressure needle impulse.
- Completion: local D9 route runs from amber to cyan, then the existing near-to-far power cascade starts.

**Step 6: Update QA presets**

Tune `maintenance-locate`, `maintenance-weld`, and `maintenance-valve` positions, pitch, posture, and visible proxies. Add `maintenance-complete-route` only if it reuses real completion state and reveals no new story event.

**Step 7: Run automated and browser QA**

```powershell
node --test test/WorldManifest.test.js test/MaintenanceFeedback.test.js test/MaintenanceRuntime.test.js test/QaScene.test.js
npm test
npm run build
```

Use the in-app browser to verify all three maintenance phases at desktop and 390×844. Confirm the console no longer reads as a central opaque box.

**Step 8: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/world/buildMaintenanceBay.js 03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js 03_SCENE_PIPELINE/3d-prototype/src/world/MaintenanceFeedback.js 03_SCENE_PIPELINE/3d-prototype/src/core/MaintenanceRuntime.js 03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "feat: frame maintenance as constrained labor"
```

### Task 7: Build a thick airlock and chapter-1 assembly point

**Files:**
- Create: `03_SCENE_PIPELINE/3d-prototype/src/world/buildAssemblyPoint.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/AssemblyPoint.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildDeploymentBelt.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js:110-149`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/WorldManifest.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js`

**Step 1: Write failing airlock depth and silhouette tests**

```js
test('airlock has separate inner door, chamber, and outer door', () => {
  const deployment = buildDeploymentBelt(materials, { qualityTier: 'low' });
  const inner = deployment.root.getObjectByName('airlock-inner-door');
  const chamber = deployment.root.getObjectByName('airlock-pressure-chamber');
  const outer = deployment.root.getObjectByName('airlock-outer-door');
  assert.ok(inner && chamber && outer);
  assert.ok(Math.abs(inner.position.z - outer.position.z) >= 3);
});

test('assembly point has distinct human and carrier scale silhouettes', () => {
  const point = buildAssemblyPoint(materials, pool);
  assert.ok(point.root.getObjectByName('patched-carrier'));
  assert.ok(point.root.getObjectByName('hetie-knife-silhouette'));
  assert.ok(point.root.getObjectByName('heavy-gunner-silhouette'));
  assert.ok(point.root.getObjectByName('sensor-band-silhouette'));
});
```

**Step 2: Verify RED**

```powershell
node --test test/AssemblyPoint.test.js test/WorldManifest.test.js
```

Expected: FAIL on missing module and names.

**Step 3: Split the airlock into three volumes**

Export `buildAirlock()` for direct testing. Add inner and outer doors, a 3–5 meter chamber, lock claws, a thick threshold, seal rings, frost cards, and separate pressure fog handles. Animate inner lock before pressure and outer door after pressure.

**Step 4: Build the carrier and crew silhouettes**

Use small authored procedural groups first:

- six mismatched armor plates and exposed weld strips;
- roof spotlight with one representative `SpotLight`;
- Hè Tiě knife silhouette on top;
- heavy gunner and sensor-band silhouettes at different heights and poses.

Use stable object names and keep all reader-visible labels limited to chapter 1. A later GLB may replace each group without changing its anchor contract.

**Step 5: Connect reveal handles**

`applyReveal()` must independently drive inner lock, chamber fog, outer slit, roof spotlight, and crew visibility. Do not reuse a single `doorOpen` scalar for every component; expose continuous `innerSeal`, `pressureMix`, `outerDoorOpen`, and `assemblyExposure` values from the director in Task 9.

**Step 6: Update deterministic QA scenes**

Add or refine:

- `reveal-inner-lock`
- `reveal-pressure`
- `reveal-slit`
- `reveal-assembly`

Each preset must advance through the real chapter state and reveal director.

**Step 7: Run tests and browser QA**

```powershell
node --test test/AssemblyPoint.test.js test/WorldManifest.test.js test/QaScene.test.js
npm test
npm run build
```

Verify that the airlock reads as a pressure chamber at 1280×720 and 390×844.

**Step 8: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/world/buildAssemblyPoint.js 03_SCENE_PIPELINE/3d-prototype/src/world/buildDeploymentBelt.js 03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js 03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "feat: build thick airlock assembly point"
```

### Task 8: Recompose the exterior as a hull-belly shadow canyon

**Files:**
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildExteriorScaleLayers.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/src/world/buildD9PowerRoute.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/D9PowerRoute.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/WorldManifest.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js`

**Step 1: Write failing scale-grammar and D9 route tests**

```js
test('exterior exposes human vehicle carriage and hull-section scale anchors', () => {
  const exterior = buildExteriorScaleLayers(materials, { qualityTier: 'low', pool });
  for (const name of ['scale-human-2m', 'scale-carrier', 'scale-service-car-15m', 'scale-hull-door']) {
    assert.ok(exterior.root.getObjectByName(name), `missing ${name}`);
  }
});

test('D9 power route connects local threshold to far hull', () => {
  const route = buildD9PowerRoute(materials, pool);
  assert.ok(route.segments.length >= 3);
  assert.ok(route.segments[0].position.z > route.segments.at(-1).position.z);
  assert.deepEqual(route.labels, ['D9-LIFE']);
});
```

**Step 2: Verify RED**

```powershell
node --test test/D9PowerRoute.test.js test/WorldManifest.test.js
```

Expected: FAIL on missing route and anchors.

**Step 3: Recompose the three layers**

- Foreground: preserve thick airlock frame, rail, umbilicals, assembly point, and a visible drop below the grate.
- Midground: offset the service train and cranes from the central axis; let one moving object cross the slit.
- Far hull: move armor above and around the player so it occupies most of the upper frame; create a deep lower void and expose stars only through structural gaps.

Use instance batches for repeated standard doors, heat-sink fins, hull section labels, and distant work lights. Extend the visual repetition to 400–800 meters without building a complete hull.

**Step 4: Create a causal D9 route**

`buildD9PowerRoute()` returns local threshold, bridge, and far-hull segment groups plus shared uniforms or instance colors. Each segment accepts `progress` and `stability` without creating a material per light.

```js
route.setState({ progress: snapshot.d9PowerProgress, stability: snapshot.powerStability });
```

The local route starts amber and turns cyan. The far segment includes broad emissive channels and a small number of analytic spill lights, not 24 independent materials.

**Step 5: Make hull, D9, and fracture compositions distinct**

Tune QA cameras so:

- `reveal-hull` shows shadow-canyon geometry but no active route;
- `reveal-d9` clearly shows a cyan/amber route from threshold to hull;
- `reveal-fracture` shifts focus off-center to the wound.

**Step 6: Run tests, build, and capture before/after evidence**

```powershell
node --test test/D9PowerRoute.test.js test/WorldManifest.test.js test/QaScene.test.js test/SceneMetrics.test.js
npm test
npm run build
```

Use fixed 1280×720 screenshots. At 25% thumbnail size, a reviewer must still distinguish hull, D9, and fracture phases.

**Step 7: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/world/buildExteriorScaleLayers.js 03_SCENE_PIPELINE/3d-prototype/src/world/buildD9PowerRoute.js 03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js 03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "feat: shape exterior as hull shadow canyon"
```

### Task 9: Gate reveal beats on player attention without forcing the camera

**Files:**
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/core/ScaleRevealDirector.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/src/core/RevealAttention.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/RevealAttention.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/ScaleRevealDirector.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/main.js:139-166`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js`

**Step 1: Write failing attention helper tests**

```js
test('attention requires range and camera alignment', () => {
  const camera = { position: [0, 1.6, -140], forward: [0, 0, -1] };
  assert.equal(isTargetAttended(camera, { position: [0, 2, -160], maxDistance: 30, minDot: 0.82 }), true);
  assert.equal(isTargetAttended(camera, { position: [20, 2, -140], maxDistance: 30, minDot: 0.82 }), false);
});
```

Also test that invalid vectors return false and QA can explicitly acknowledge gates without inventing events.

**Step 2: Verify RED**

```powershell
node --test test/RevealAttention.test.js test/ScaleRevealDirector.test.js
```

Expected: FAIL because `RevealAttention.js` is missing.

**Step 3: Implement pure attention checks**

Use plain arrays or Three vectors passed by value. Do not let the state machine import the camera or Three.js.

```js
export function isTargetAttended(camera, target) {
  const direction = normalize(subtract(target.position, camera.position));
  return distance(camera.position, target.position) <= target.maxDistance
    && dot(normalize(camera.forward), direction) >= target.minDot;
}
```

**Step 4: Extend reveal state without breaking determinism**

`update(delta, context)` receives booleans:

- `sawDoorSlit`
- `sawPassingTrain`
- `reachedThreshold`
- `sawD9Route`
- `sawFractureSearch`

Each phase has a minimum time and an attention acknowledgment. Clamp progress at the end of a beat until acknowledged, but add a generous maximum hold that increases audio and light guidance rather than auto-moving the camera.

Expose continuous values:

- `innerSeal`
- `pressureMix`
- `outerDoorOpen`
- `assemblyExposure`
- `trainCue`
- `d9PowerProgress`
- `fractureSearch`

**Step 5: Build context in the world adapter**

`MothershipWorld.getRevealAttention(camera)` returns only plain data for the director. The world owns target anchors; the director owns acknowledged story-safe visual beats.

**Step 6: Preserve pause and QA behavior**

The existing `shouldTickReveal()` still gates delta. QA presets advance with explicit attention contexts that correspond to real visible anchors. Add tests proving that hidden pages and unresolved attention gates do not skip beats.

**Step 7: Run tests and browser QA**

```powershell
node --test test/RevealAttention.test.js test/ScaleRevealDirector.test.js test/QaScene.test.js
npm test
npm run build
```

In the browser, deliberately look away during slit and D9 phases. Verify time pauses at the visual gate, audio/lighting redirects attention, and returning gaze resumes without a camera snap.

**Step 8: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/core/RevealAttention.js 03_SCENE_PIPELINE/3d-prototype/src/core/ScaleRevealDirector.js 03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js 03_SCENE_PIPELINE/3d-prototype/src/main.js 03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "feat: gate reveal on player attention"
```

### Task 10: Embed the fracture into torn hull geometry

**Files:**
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/FractureMaterial.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/src/world/buildFractureSocket.js`
- Create: `03_SCENE_PIPELINE/3d-prototype/test/FractureSocket.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/buildDeploymentBelt.js:116-121`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js:138-149`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/FractureMaterial.test.js`

**Step 1: Write failing socket and quality tests**

```js
test('fracture socket surrounds the wound with inward torn hull layers', () => {
  const socket = buildFractureSocket(materials, { qualityTier: 'low' });
  assert.ok(socket.root.getObjectByName('fracture-dark-cavity'));
  assert.ok(socket.tornPlates.length >= 2);
  assert.ok(socket.tornPlates.every((plate) => plate.position.z > socket.wound.position.z));
});

test('low fracture reduces fragment layers while preserving wound bounds', () => {
  assert.ok(FRACTURE_QUALITY.low.edgeLayers < FRACTURE_QUALITY.high.edgeLayers);
  assert.deepEqual(FRACTURE_QUALITY.low.bounds, FRACTURE_QUALITY.high.bounds);
});
```

**Step 2: Verify RED**

```powershell
node --test test/FractureSocket.test.js test/FractureMaterial.test.js
```

Expected: FAIL because socket and new tier fields are missing.

**Step 3: Build the socket**

Create:

- near-black cavity geometry behind the wound;
- two or three asymmetric torn armor layers bent inward;
- scorched/frosted edge materials from `SurfaceLibrary`;
- broken structural beams that terminate inside the dark core;
- a spotlight target anchor offset from screen center.

Parent the existing fracture wound to the socket. Position the socket on the far-hull surface instead of adding the wound as a free-standing exterior child.

**Step 4: Make shader tiers real**

- High: two edge layers, current particles, optional half-resolution scene-color refraction.
- Medium: two edges, no scene-color capture, fewer arc particles.
- Low: one simplified edge shader, dark core, sparse particles, no refraction.

Keep reduced motion independent from quality. It lowers speed and flash contrast without removing the wound.

**Step 5: Connect light absorption**

Drive the work spotlight toward the offset target. Fade or bend its visible proxy near the core. Do not add a full volumetric renderer; use a tapered beam mesh or existing spotlight plus a transparent cone within the transparent draw budget.

**Step 6: Run tests and inspect all tiers**

```powershell
node --test test/FractureSocket.test.js test/FractureMaterial.test.js test/WorldManifest.test.js
npm test
npm run build
```

Inspect high, low, and reduced-motion fracture presets. Confirm the dark core hides stars and broken beams terminate inside it.

**Step 7: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/world/FractureMaterial.js 03_SCENE_PIPELINE/3d-prototype/src/world/buildFractureSocket.js 03_SCENE_PIPELINE/3d-prototype/src/world/buildDeploymentBelt.js 03_SCENE_PIPELINE/3d-prototype/src/world/MothershipWorld.js 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "feat: embed fracture in torn hull"
```

### Task 11: Add spatial scale audio and reveal HUD choreography

**Files:**
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/core/AudioDirector.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/UIManager.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/main.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/style.css`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/RuntimeQuality.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/ReaderSafeCopy.test.js`

**Step 1: Write failing mix and HUD-state tests**

Export pure policies:

```js
test('reveal mix removes interior hum and emphasizes spatial hull cues', () => {
  assert.deepEqual(resolveRevealMix({ vacuumMix: 1, fractureIntensity: 0 }), {
    interiorHum: 0,
    hullGroan: 0.28,
    serviceTrain: 0.7,
    fractureWhine: 0,
  });
});

test('reveal HUD collapses only nonessential panels', () => {
  assert.deepEqual(resolveHudMode({ beat: 'reveal', modalOpen: false }), {
    wristband: 'compact',
    objective: 'visible',
    settings: 'visible',
  });
});
```

**Step 2: Verify RED**

```powershell
node --test test/RuntimeQuality.test.js test/ReaderSafeCopy.test.js
```

Expected: FAIL because policies are missing.

**Step 3: Add spatial emitters without audio files**

Keep the current synthesized signal language. Add Web Audio `PannerNode` emitters for:

- electrical fault at the active cable;
- deep-well knocks;
- passing service train;
- D9 route power chase;
- fracture high-frequency source.

Update listener position and forward vector from the camera at a throttled rate. Suspend the entire context through the existing pause policy.

**Step 4: Choreograph the reveal mix**

As pressure drops, reduce interior hum and high-frequency room reflections. Let the train pan across the door slit, D9 chase move away from the player, and the fracture remain a fixed off-center source.

Provide mono-equivalent amplitude and visual cues so stereo is not required.

**Step 5: Compact the HUD during the visual payoff**

Add a `reveal-focus` class that lowers the wristband footprint and subtitle width without hiding oxygen, objective, settings, or accessibility controls. Restore the full wristband on interaction, Tab, modal, or ending.

**Step 6: Run tests and browser QA**

```powershell
node --test test/RuntimeQuality.test.js test/ReaderSafeCopy.test.js test/RuntimeControls.test.js
npm test
npm run build
```

Verify mute, pause, fallback controls, high contrast, reduced motion, and mono playback still expose equivalent cues.

**Step 7: Commit**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype/src/core/AudioDirector.js 03_SCENE_PIPELINE/3d-prototype/src/UIManager.js 03_SCENE_PIPELINE/3d-prototype/src/main.js 03_SCENE_PIPELINE/3d-prototype/style.css 03_SCENE_PIPELINE/3d-prototype/test
git commit -m "feat: stage spatial reveal feedback"
```

### Task 12: Enforce real budgets and close visual QA

**Files:**
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/dev/SceneMetrics.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/src/dev/QaScene.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/SceneMetrics.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/QaScene.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/test/WorldManifest.test.js`
- Modify: `03_SCENE_PIPELINE/3d-prototype/QA.md`
- Modify: `docs/plans/2026-07-16-mothership-scene-art-direction-design.md` only if implementation evidence requires an explicit approved deviation

**Step 1: Write failing final budget tests**

Instantiate each active high and low zone separately. Assert graph-level ceilings derived from the browser target and prove inactive zones are not visible. Keep renderer draw-call acceptance in browser QA because Node cannot reproduce WebGL passes.

```js
test('active high exterior stays inside graph budget', () => {
  const metrics = collectSceneMetrics(createActiveWorld('exterior', 'high'));
  assert.ok(metrics.meshes < HIGH_GRAPH_BUDGET.meshes);
  assert.ok(metrics.lights <= 4);
  assert.ok(metrics.transparentObjects <= 16);
});
```

**Step 2: Verify RED against provisional ceilings**

```powershell
node --test test/SceneMetrics.test.js
```

Expected: FAIL until ceilings match the measured, optimized graph. Never increase ceilings merely to pass; inspect the named zone and remove unintended submissions.

**Step 3: Add complete deterministic QA presets**

Required final presets:

- maintenance locate, weld, valve, soft failures, completion route;
- airlock inner lock, pressure, slit, assembly;
- exterior hull, D9 route, fracture search, fracture active;
- high, low, high contrast, reduced motion;
- ending traversal.

Every preset must use real chapter transitions and reader-safe state.

**Step 4: Run complete verification**

From `03_SCENE_PIPELINE/3d-prototype/`:

```powershell
npm test
npm run build
```

From the worktree root:

```powershell
git diff --check
git status --short -- novel
```

Validate every changed Traditional Chinese text file with strict UTF-8 decoding and reject a UTF-8 BOM.

**Step 5: Run browser QA with real metrics**

Use `@browser:control-in-app-browser` and collect, for each key preset:

- screenshot at 1280×720;
- compact layout at 390×844;
- console and shader errors;
- `renderer.info.render.calls` and active analytic lights;
- frame-time p95 after warmup;
- high/low/reduced-motion comparison.

Do not use a fixed sleep as proof. Wait for a concrete preset state, then sample a bounded frame window.

**Step 6: Perform the five-second readability review**

Show unlabeled hull, D9, and fracture screenshots at thumbnail size. The reviewer must identify:

- giant lower-belly mothership environment;
- human, carrier, service-car, and hull-section scale progression;
- D9 power route as a consequence of maintenance;
- fracture as a wound embedded in hull armor.

Record pass/fail and any accepted limitations in `QA.md`.

**Step 7: Request final code review**

Use `@requesting-code-review` with special attention to:

- reader safety;
- active-zone resource lifecycle;
- interaction targets excluded from instancing;
- pause and reduced-motion semantics;
- actual render budgets versus manifest declarations;
- visual tiers preserving the same composition.

Address every Critical and Important finding, then rerun complete verification.

**Step 8: Commit the QA closure**

```powershell
git add 03_SCENE_PIPELINE/3d-prototype docs/plans/2026-07-16-mothership-scene-art-direction-design.md
git commit -m "test: close mothership art direction QA"
```

## Completion criteria

Implementation is complete only when all of the following are true:

- The maintenance bay no longer reads as a large box in the center of a tunnel.
- The airlock visibly contains inner door, pressure chamber, and outer door.
- The exterior reads as a lower-hull shadow canyon with limited stars.
- Hè Tiě's team and the patched carrier provide chapter-1 identity and human scale.
- Hull, D9, and fracture QA thumbnails are immediately distinguishable.
- D9 energy visibly travels from the repaired local route to the far hull.
- The fracture has torn armor depth and occludes stars and broken structure.
- Attention gates never force the camera and cannot skip on pause or lost controls.
- Active high/low zones meet measured render budgets or document a reviewed exception.
- All tests and production build pass; browser console and shaders are clean.
- UTF-8 has no BOM and `novel/` remains unchanged.
