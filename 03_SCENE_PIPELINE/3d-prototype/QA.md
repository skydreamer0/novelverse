# Chapter 1 Maintenance and Mothership Reveal QA

> Date: 2026-07-14
> Browser: Codex in-app Chromium
> Runtime: Vite development server at http://127.0.0.1:4173/

## Verification commands

Run from 03_SCENE_PIPELINE/3d-prototype/:

~~~powershell
npm test
npm run build
git diff --check
git status --short -- novel
~~~

Expected results:

- Every Node test passes.
- Vite creates the production bundle.
- The whitespace check prints no errors.
- The novel status command prints nothing.
- Vite may report the accepted Three.js single-chunk size warning described below.

## Deterministic QA scenes

Maintenance scenes:

- ?qa=maintenance-locate
- ?qa=maintenance-weld
- ?qa=maintenance-valve
- ?qa=maintenance-complete
- ?qa=maintenance-wrong-cable
- ?qa=maintenance-overheat
- ?qa=maintenance-assisted

Exterior reveal scenes:

- ?qa=reveal-sealed
- ?qa=reveal-pressure
- ?qa=reveal-slit
- ?qa=reveal-hull
- ?qa=reveal-d9
- ?qa=reveal-fracture
- Add &quality=low to force the low-quality exterior.

The presets advance through normal chapter actions and the real reveal timeline. They do not add reader-facing story events.

## Interim active-stage graph metrics

Task 4 revalidated the live high-quality world with reduced motion enabled by calling `collectSceneMetrics(world.getActiveStageRoot())` after each stage activation. These are graph-potential diagnostics, not final renderer draw-call or Task 12 acceptance budgets.

| Active stage | Meshes | Instanced | Points | Analytic lights | Transparent | Unique geometry | Unique material | Triangles | Next portal proxy |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| maintenance | 66 | 11 | 0 | 0 | 7 | 8 | 37 | 5,242 | portal-terminal |
| terminal | 56 | 3 | 0 | 0 | 0 | 55 | 12 | 6,754 | portal-black-market |
| black-market | 7 | 4 | 0 | 2 | 1 | 6 | 5 | 4,408 | portal-deployment |
| deployment | 31 | 6 | 0 | 0 | 4 | 18 | 22 | 4,356 | portal-exterior |
| exterior | 138 | 11 | 2 | 3 | 12 | 72 | 113 | 13,436 | none |

After the Task 6 hero-workspace rebuild, the all-world high-tier topology is 276 meshes, 32 instanced meshes, 2 point clouds, 20 transparent objects, 141 unique geometries, 155 unique materials, and 33,744 triangles. Static service pipes, ceramic insulators, fan blades, hull repetition, and floor repetition are instanced; the three mutable cable targets remain separate. Light consolidation keeps the all-world graph at 11 lights, including one deliberately global nonanalytic hemisphere foundation. The deployment and exterior measurements each include the same single airlock threshold after its world-transform-preserving stage handoff; it is never duplicated in the all-world graph. Hidden stage roots and their analytic lights are excluded from the active-root table; the visible line-based portal proxy is also outside the mesh-triangle counter.

## Task 4 surface and light evidence

The following counts include every runtime light owned by `MothershipWorld`, including the global nonanalytic foundation. The removed `main.js` key and hemisphere lights no longer sit outside stage ownership. Each world owns exactly two shared deterministic data textures: one sRGB grime color texture and one linear ORM texture.

| Tier | Maintenance | Terminal | Black market | Deployment | Exterior | All-world triangles | Shared data textures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| low | 2 | 1 | 2 | 1 | 4 | 30,840 | 2 |
| high | 2 | 1 | 2 | 1 | 4 | 33,744 | 2 |

Automated evidence:

- [x] Every active analytic-light count is at or below the profile ceiling of four.
- [x] High and low preserve the same semantic palette and interaction topology.
- [x] Low disables shadows, transmission, AO, and bloom policy while using a smaller texture profile.
- [x] High/medium near-field keys use constrained shadow maps no larger than 1024.
- [x] The market replaces six bar points with emissive jars and one representative shadow-capable key.
- [x] The exterior preserves one continuously reveal-controlled work spotlight and two restrained fills.
- [x] Surface textures, pooled materials, and the PMREM render target have idempotent ownership tests.

Browser visual QA handoff:

- [ ] `?qa=maintenance-locate`: amber task pool leads over cold equipment spill; grime remains subtle.
- [ ] `?qa=market`: hide the bargain overlay only for inspection; Su Lan and jars remain readable without room-wide neon.
- [ ] `?qa=reveal-hull`: inspect promptly before the live reveal advances; cold hull detail must not clip flat cyan.
- [ ] `?qa=reveal-fracture&quality=low`: silhouette and brightest blue-white fracture hierarchy remain intact.
- [ ] Console: no PMREM, color-space, material, shadow, or fracture shader warnings in high or forced-low profiles.

`MothershipWorld.getActiveStageRoot()` is now the canonical root for active-stage diagnostics. The existing `?metrics=1` development sampler remains a conservative all-world graph diagnostic because its bounded cache does not yet accept a dynamic root provider; Task 12 must switch it atomically at stage handoff before treating it as an active renderer budget.

## Task 6 maintenance hero-workspace evidence

The former central opaque slot is now a layered recess: armor lip, equal cable sockets, ceramic-insulated bus bars, near-black backing, local D9-LIFE route, and separate low/high body-height work points. The public aisle seam is 3.8 metres wide, and the visible recess bounds share one source with the first-person collision blocker.

Automated evidence:

- [x] Six required hero objects are named and their front-to-back depth order is asserted.
- [x] Three cable sockets share geometry, material, scale, height, depth, and equal spacing while retaining separate interaction identity.
- [x] Camera-local locate, weld, and valve proxies are mutually exclusive, non-interactable, stage-gated, and exactly-once disposed through pooled ownership.
- [x] Hidden, modal, control-loss, and inactive-stage frames freeze spark, flare, recoil, valve, gauge, smoke, route, and cascade clocks.
- [x] Completion fills the local route amber-to-cyan over 0.9 seconds before the far power chain begins, then performs the terminal stage handoff.
- [x] Low and high maintenance use two active analytic lights including the scene-owned rig, below the profile maximum of four.
- [x] Maintenance root plus worst-case foreground graph stays below 80 meshes, 5,600 triangles, and 16 transparent objects.
- [x] Full Node suite: 167/167 passing; production build succeeds with only the accepted Three.js chunk advisory.

Browser visual QA handoff:

- [ ] Inspect `?qa=maintenance-locate`, `?qa=maintenance-weld`, and `?qa=maintenance-valve` at 1280×720 and 390×844.
- [ ] Confirm the recess reads as layered ship machinery rather than a freestanding box.
- [ ] Confirm each phase shows only its relevant forearm/wristband, welding tool, or prosthetic brace without covering the aim point or compact HUD.
- [ ] Confirm `?qa=maintenance-wrong-cable` emits one attempted-cable spark, `?qa=maintenance-overheat` keeps smoke inside the cavity, and `?qa=maintenance-complete` shows local-route-first ordering.

## Browser evidence

### Start and controls

- The 1280×720 start screen renders without overflow.
- The start control is a semantic button; Tab is no longer intercepted before gameplay or while an interactive control owns focus.
- Pointer Lock activation succeeds in the in-app browser. The guarded rejection path and drag-look fallback remain present.
- High-contrast, reduced-motion, and mute controls toggle their pressed state.
- Reduced motion updates the live fracture shader speed and flash contrast, not only CSS transitions.

### Maintenance loop

- A deterministic ideal run completes in 180–300 seconds; exploration and recoverable mistakes extend it within the intended three-to-five-minute band.
- Locate, sustained weld, braced valve, and complete states render with distinct controls and instrument meters.
- maintenance-wrong-cable trips the breaker, preserves the locate phase, changes oxygen/load, and shows recovery guidance long enough to read.
- maintenance-overheat preserves the weld phase and exposes the same recoverable guidance.
- maintenance-assisted widens the safe window and displays the assistance message after repeated mistakes.
- maintenance-complete reaches the public-terminal objective through the normal challenge completion path.
- Mistakes lower oxygen and repair quality and raise prosthetic load without blocking completion.
- Near-to-far power lights, pressure fog, weld heat, valve angle, fan speed, and camera impulse react to challenge state.

### Chapter transitions

- The terminal scene displays resident D9-4417, debt 27 + 9, survival contribution 40, and deadline 72 hours.
- The black-market scene exposes pay, intelligence, and medicine choices and states that the mission remains mandatory.
- The ending scene remains reachable only after the fracture becomes traversable.

### Mothership exterior

- Sealed, pressure, slit, hull, D9, and fracture-active checkpoints were inspected independently.
- The airlock opens over time; pressure fog clears into a low-density vacuum instead of leaving interior fog over the exterior.
- Foreground crew and umbilicals, midground service train/pods/work lights, and far-hull armor/power band remain readable.
- The D9 power band appears on the underside of the hull and lights progressively.
- Stars become visible as vacuum mix increases, establishing open space around the service gantry.
- The fracture is a tall asymmetric wound: its opaque near-black core hides stars, two emissive edge layers sit at different depths, and sparse arc particles move around it.
- A forced low-quality fracture scene retains all three scale layers and the same wound bounds while reducing geometry and particles.

### Compact layout

A temporary same-origin iframe harness gave each scene a real 390×844 layout viewport:

| Scene | Client width | Scroll width | Result |
| --- | ---: | ---: | --- |
| Start | 390 | 390 | Pass |
| Maintenance weld | 390 | 390 | Pass |
| Black market | 390 | 390 | Pass |

The black-market choices stack vertically, the maintenance tool remains inside the viewport, and the start action stays visible. The temporary harness was removed after inspection.

### Console and shader

- Fresh default, maintenance, reveal, and forced-low app tabs report no application errors or shader warnings.
- WebGL compiles the fracture material in both high and low profiles.
- The in-app browser reports only Vite connection messages on clean app tabs.

## Accepted limitations

- Characters, carrier, service train, and hull machinery remain procedural Three.js proxies; authored GLB animation is outside this vertical slice.
- The fracture uses an SDF shader, layered depth, particles, and beam geometry but does not refract a captured scene-color buffer.
- Vite reports a production chunk a little above 500 kB before gzip because Three.js is bundled with the prototype. The build succeeds; code splitting is deferred until more scenes share runtime modules.
