const clamp01 = (value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

const FAILURE_EVENTS = Object.freeze({
  'wrong-cable': ['breaker-blackout', 'pressure-fog', 'directional-spark-burst'],
  'weld-overheat': ['breaker-blackout', 'weld-spark-burst', 'pressure-fog', 'weld-close-flare', 'tool-recoil', 'cavity-smoke'],
  'valve-slip': ['valve-kick', 'pressure-pulse', 'brace-compression', 'gauge-needle-impulse'],
});

const SPARK_DIRECTIONS = Object.freeze({
  'cable-a': Object.freeze([-0.72, 0.46, 0.52]),
  'cable-b': Object.freeze([0, 0.62, 0.78]),
  'cable-c': Object.freeze([0.72, 0.46, 0.52]),
});

export function deriveMaintenanceFeedback(previous = {}, next = {}, options = {}) {
  const events = [];
  const reducedMotion = options.reducedMotion === true;
  if (next.phase && next.phase !== previous.phase) events.push(`phase-${next.phase}`);
  if (next.lastSoftFailure && (
    next.lastSoftFailure !== previous.lastSoftFailure
    || next.failureCount !== previous.failureCount
  )) {
    events.push(...(FAILURE_EVENTS[next.lastSoftFailure] ?? []));
  }
  if (next.complete === true && previous.complete !== true) {
    events.push('local-route-restore', 'power-cascade');
  }

  const powerStability = clamp01((Number.isFinite(next.repairQuality) ? next.repairQuality : 0) / 100);
  const previousExcluded = new Set(Array.isArray(previous.excludedCables) ? previous.excludedCables : []);
  const newlyExcluded = Array.isArray(next.excludedCables)
    ? next.excludedCables.find((id) => !previousExcluded.has(id))
    : null;
  const attemptedCableId = SPARK_DIRECTIONS[options.attemptedCableId]
    ? options.attemptedCableId
    : newlyExcluded;
  const sparkBurst = events.includes('directional-spark-burst') && SPARK_DIRECTIONS[attemptedCableId]
    ? Object.freeze({
      cableId: attemptedCableId,
      direction: Object.freeze([...SPARK_DIRECTIONS[attemptedCableId]]),
      intensity: reducedMotion ? 0.25 : 1,
    })
    : null;
  return Object.freeze({
    events: Object.freeze(events),
    blackout: events.includes('breaker-blackout') ? 1 : 0,
    fogBurst: events.includes('pressure-fog') ? 1 : 0,
    sparkBurst,
    weldFlare: events.includes('weld-close-flare') ? (reducedMotion ? 0.25 : 1) : 0,
    toolRecoil: events.includes('tool-recoil') && !reducedMotion ? 1 : 0,
    cavitySmoke: events.includes('cavity-smoke') ? 1 : 0,
    braceCompression: events.includes('brace-compression') ? (reducedMotion ? 0.28 : 1) : 0,
    valveKick: events.includes('valve-kick') ? (reducedMotion ? 0.2 : 1) : 0,
    gaugeImpulse: events.includes('gauge-needle-impulse') ? (reducedMotion ? 0.25 : 1) : 0,
    cameraImpulse: events.includes('valve-kick') && !reducedMotion ? 0.65 : 0,
    weldHeat: clamp01(next.weldHeat),
    weldProgress: clamp01(next.weldProgress),
    valveProgress: clamp01(next.valveProgress),
    valveResistance: clamp01(next.valveResistance),
    localRouteTarget: next.complete === true ? 1 : 0,
    cascadeDelay: 0.9,
    powerSections: next.complete === true ? 6 : 0,
    powerStability,
    excludedCables: Object.freeze(Array.isArray(next.excludedCables) ? [...next.excludedCables] : []),
  });
}
