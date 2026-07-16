export const MAINTENANCE_LAYOUT = Object.freeze({
  aisleWidth: 3.8,
  aisleBounds: Object.freeze({ minX: -1.9, maxX: 1.9, minZ: -5.45, maxZ: 10 }),
  consoleBounds: Object.freeze({ minX: -1.9, maxX: 1.9, minZ: -6.85, maxZ: -5.55 }),
});

export const MAINTENANCE_CONSOLE_COLLIDER = Object.freeze({
  id: 'maintenance-console-recess',
  ...MAINTENANCE_LAYOUT.consoleBounds,
});
