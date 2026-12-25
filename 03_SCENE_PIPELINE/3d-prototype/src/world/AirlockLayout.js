const freezeBox = (box) => Object.freeze({ ...box });

// Single coordinate seam for the authored airlock, controller bounds and tests.
// Local Z is relative to the pressure-airlock root at world Z -143.
export const AIRLOCK_LAYOUT = Object.freeze({
  rootWorldZ: -143,
  chamberDepth: 4.2,
  aperture: Object.freeze({ width: 8.1, height: 6.55 }),
  innerDoor: Object.freeze({ localZ: 0.35, worldZ: -142.65, openLift: 7.15 }),
  chamber: Object.freeze({ localZ: -1.75, depth: 4.2 }),
  outerDoor: Object.freeze({ localZ: -3.85, worldZ: -146.85, leafTravel: 4.2 }),
  control: Object.freeze({
    localPosition: Object.freeze([3.65, 1.25, -1.15]),
    worldPosition: Object.freeze([3.65, 1.25, -144.15]),
  }),
  collision: Object.freeze({
    inner: freezeBox({
      id: 'airlock-inner-door',
      minX: -4.15,
      maxX: 4.15,
      minZ: -143.05,
      maxZ: -142.25,
      enabled: false,
    }),
    outer: freezeBox({
      id: 'airlock-outer-door',
      minX: -4.15,
      maxX: 4.15,
      minZ: -147.25,
      maxZ: -146.45,
      enabled: true,
    }),
  }),
  playerLimits: Object.freeze({
    failClosedMinZ: -142,
    chamberMinZ: -146.5,
    exteriorMinZ: -205,
  }),
});

export const AIRLOCK_COLLIDERS = Object.freeze([
  AIRLOCK_LAYOUT.collision.inner,
  AIRLOCK_LAYOUT.collision.outer,
]);
