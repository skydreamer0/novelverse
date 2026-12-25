import * as THREE from 'three';
import { MAINTENANCE_CONSOLE_COLLIDER } from '../world/MaintenanceLayout.js';
import { AIRLOCK_COLLIDERS, AIRLOCK_LAYOUT } from '../world/AirlockLayout.js';

const UP = new THREE.Vector3(0, 1, 0);
const MAX_FRAME_DELTA = 0.05;
const FOV_OFFSETS = Object.freeze({ standing: 0, maintenance: -2, braced: -4 });
const POSTURES = Object.freeze({
  standing: Object.freeze({ height: 1.65, roll: 0, bob: 0.018, sway: 1 }),
  maintenance: Object.freeze({ height: 1.05, roll: -0.035, bob: 0.006, sway: 0.68 }),
  braced: Object.freeze({ height: 0.92, roll: -0.012, bob: 0.002, sway: 0.2 }),
});

// World-space X/Z projections of the few solid authored objects. Y is deliberately
// omitted: the player stays on one walkable deck and the vertical capsule segment
// does not change horizontal separation from these full-height blockers.
export const DEFAULT_COLLISION_BLOCKERS = Object.freeze([
  MAINTENANCE_CONSOLE_COLLIDER,
  Object.freeze({ id: 'terminal-console', minX: 1.55, maxX: 3.35, minZ: -48.65, maxZ: -47.25 }),
  ...AIRLOCK_COLLIDERS,
  Object.freeze({ id: 'exterior-rail-port', minX: -4.41, maxX: -4.29, minZ: -205, maxZ: -145 }),
  Object.freeze({ id: 'exterior-rail-starboard', minX: 4.29, maxX: 4.41, minZ: -205, maxZ: -145 }),
  Object.freeze({ id: 'exterior-platform-end', minX: -4.41, maxX: 4.41, minZ: -205.35, maxZ: -204.9 }),
]);

const CLOSED_AIRLOCK_COLLISION = Object.freeze({
  fullyOpen: false,
  minZ: AIRLOCK_LAYOUT.playerLimits.failClosedMinZ,
  doorBlockersEnabled: true,
  innerBlockerEnabled: true,
  outerBlockerEnabled: true,
});

export function isAirlockDoorFullyOpen(doorOpen, threshold = 1) {
  return Number.isFinite(doorOpen)
    && Number.isFinite(threshold)
    && threshold > 0
    && doorOpen >= threshold;
}

export function getAirlockCollisionState(snapshot) {
  // Numeric input preserves the previous literal seam for external callers.
  if (Number.isFinite(snapshot)) {
    const fullyOpen = isAirlockDoorFullyOpen(snapshot);
    return Object.freeze({
      fullyOpen,
      minZ: fullyOpen
        ? AIRLOCK_LAYOUT.playerLimits.exteriorMinZ
        : AIRLOCK_LAYOUT.playerLimits.failClosedMinZ,
      doorBlockersEnabled: !fullyOpen,
      innerBlockerEnabled: !fullyOpen,
      outerBlockerEnabled: !fullyOpen,
    });
  }
  if (
    !snapshot
    || !Number.isFinite(snapshot.innerSeal)
    || !Number.isFinite(snapshot.outerDoorOpen)
  ) return CLOSED_AIRLOCK_COLLISION;

  const innerBlockerEnabled = snapshot.innerSeal > 0.001;
  const fullyOpen = isAirlockDoorFullyOpen(snapshot.outerDoorOpen);
  const outerBlockerEnabled = !fullyOpen;
  return Object.freeze({
    fullyOpen,
    minZ: fullyOpen
      ? AIRLOCK_LAYOUT.playerLimits.exteriorMinZ
      : AIRLOCK_LAYOUT.playerLimits.chamberMinZ,
    doorBlockersEnabled: innerBlockerEnabled || outerBlockerEnabled,
    innerBlockerEnabled,
    outerBlockerEnabled,
  });
}

export function applyAirlockCollisionState(controller, snapshot) {
  const state = getAirlockCollisionState(snapshot);
  controller?.setBounds?.({ minZ: state.minZ });
  controller?.setCollisionBlockerEnabled?.('airlock-inner-door', state.innerBlockerEnabled);
  controller?.setCollisionBlockerEnabled?.('airlock-outer-door', state.outerBlockerEnabled);
  return state;
}

export function applyMaintenanceCollisionState(controller, activeStageId) {
  const enabled = activeStageId === 'maintenance';
  controller?.setCollisionBlockerEnabled?.('maintenance-console-recess', enabled);
  return enabled;
}

const finiteOr = (value, fallback = 0) => (Number.isFinite(value) ? value : fallback);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function safeDelta(delta) {
  return Number.isFinite(delta) && delta > 0 ? Math.min(delta, MAX_FRAME_DELTA) : 0;
}

export function damp(current, target, lambda, delta) {
  const safeCurrent = finiteOr(current);
  if (!Number.isFinite(target) || !Number.isFinite(lambda) || lambda <= 0) return safeCurrent;
  const dt = Number.isFinite(delta) && delta > 0 ? delta : 0;
  if (dt === 0) return safeCurrent;
  return safeCurrent + (target - safeCurrent) * (1 - Math.exp(-lambda * dt));
}

function dampedDisplacement(current, target, lambda, delta) {
  if (delta <= 0 || lambda <= 0) return 0;
  const decay = Math.exp(-lambda * delta);
  return target * delta + (current - target) * (1 - decay) / lambda;
}

export function resolvePosture({ mode = 'standing', reducedMotion = false } = {}) {
  const posture = POSTURES[mode] ?? POSTURES.standing;
  return {
    height: posture.height,
    roll: reducedMotion === true ? 0 : posture.roll,
    bob: reducedMotion === true ? 0 : posture.bob,
  };
}

function normalizeBox(box) {
  if (!box) return null;
  const minX = finiteOr(box.minX, Number.NaN);
  const maxX = finiteOr(box.maxX, Number.NaN);
  const minZ = finiteOr(box.minZ, Number.NaN);
  const maxZ = finiteOr(box.maxZ, Number.NaN);
  if (![minX, maxX, minZ, maxZ].every(Number.isFinite)) return null;
  return {
    minX: Math.min(minX, maxX),
    maxX: Math.max(minX, maxX),
    minZ: Math.min(minZ, maxZ),
    maxZ: Math.max(minZ, maxZ),
  };
}

function circleOverlapsBox(position, radius, box) {
  const nearestX = clamp(position.x, box.minX, box.maxX);
  const nearestZ = clamp(position.z, box.minZ, box.maxZ);
  const dx = position.x - nearestX;
  const dz = position.z - nearestZ;
  if (dx !== 0 || dz !== 0) return dx * dx + dz * dz < radius * radius;
  return true;
}

export function resolveCapsuleAabbHorizontal(position, radius, blocker, previousPosition = null) {
  const point = { x: finiteOr(position?.x), z: finiteOr(position?.z) };
  const box = normalizeBox(blocker);
  const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 0;
  if (!box || safeRadius === 0 || !circleOverlapsBox(point, safeRadius, box)) return point;

  if (previousPosition) {
    const previous = { x: finiteOr(previousPosition.x), z: finiteOr(previousPosition.z) };
    // An authored blocker added around a QA/player spawn must never eject or trap
    // the player. While already overlapping, motion is allowed until it exits.
    if (circleOverlapsBox(previous, safeRadius, box)) return point;
  }

  const nearestX = clamp(point.x, box.minX, box.maxX);
  const nearestZ = clamp(point.z, box.minZ, box.maxZ);
  const dx = point.x - nearestX;
  const dz = point.z - nearestZ;
  const distance = Math.hypot(dx, dz);
  if (distance > 0) {
    const push = safeRadius - distance;
    return {
      x: point.x + (dx / distance) * push,
      z: point.z + (dz / distance) * push,
    };
  }

  const exits = [
    { distance: point.x - box.minX, x: box.minX - safeRadius, z: point.z },
    { distance: box.maxX - point.x, x: box.maxX + safeRadius, z: point.z },
    { distance: point.z - box.minZ, x: point.x, z: box.minZ - safeRadius },
    { distance: box.maxZ - point.z, x: point.x, z: box.maxZ + safeRadius },
  ];
  exits.sort((first, second) => first.distance - second.distance);
  return { x: exits[0].x, z: exits[0].z };
}

export function shouldEnableMovement({ locked, fallbackActive, modalOpen, ending, maintenanceActive = false }) {
  return (locked || fallbackActive) && !modalOpen && !ending && !maintenanceActive;
}

export class FirstPersonController {
  constructor(camera, domElement, {
    start = new THREE.Vector3(0, 1.65, 8),
    reducedMotion = false,
    blockers = DEFAULT_COLLISION_BLOCKERS,
    capsuleRadius = 0.3,
  } = {}) {
    this.camera = camera;
    this.domElement = domElement;
    this.eventTarget = globalThis.document;
    this.position = start.clone();
    this.velocity = new THREE.Vector3();
    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.speed = 4.2;
    this.legLoad = 0;
    this.elapsed = 0;
    this.fallbackLook = false;
    this.dragging = false;
    this.bounds = { minX: -5, maxX: 5, minZ: -220, maxZ: 12 };
    this.capsuleRadius = Number.isFinite(capsuleRadius) && capsuleRadius > 0 ? capsuleRadius : 0.3;
    this.blockers = [];
    this.setCollisionBlockers(blockers);

    this.postureMode = 'standing';
    this.floorY = finiteOr(start.y) - POSTURES.standing.height;
    this.postureHeight = finiteOr(start.y, POSTURES.standing.height);
    this.postureRoll = 0;
    this.cameraRoll = 0;
    this.cameraImpulse = 0;
    this.lastBob = 0;
    this.lastCollision = null;
    this.reducedMotion = reducedMotion === true;
    this.standingFov = Number.isFinite(camera.fov) ? camera.fov : 68;

    this.onKeyDown = (event) => this.keys.add(event.code);
    this.onKeyUp = (event) => this.keys.delete(event.code);
    this.onMouseMove = (event) => {
      if (this.eventTarget?.pointerLockElement !== this.domElement && !(this.fallbackLook && this.dragging)) return;
      this.yaw -= finiteOr(event.movementX) * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch - finiteOr(event.movementY) * 0.0018, -1.25, 1.25);
    };
    this.onPointerDown = (event) => {
      if (this.fallbackLook && event.button === 0) this.dragging = true;
    };
    this.onPointerUp = () => { this.dragging = false; };
    this.eventTarget?.addEventListener?.('keydown', this.onKeyDown);
    this.eventTarget?.addEventListener?.('keyup', this.onKeyUp);
    this.eventTarget?.addEventListener?.('mousemove', this.onMouseMove);
    this.domElement?.addEventListener?.('pointerdown', this.onPointerDown);
    this.eventTarget?.addEventListener?.('pointerup', this.onPointerUp);
    this.camera.position.copy(this.position);
    if (this.reducedMotion) this.#snapFraming();
  }

  setLegLoad(value) {
    this.legLoad = THREE.MathUtils.clamp(finiteOr(value), 0, 100);
  }

  setBounds(bounds) {
    const next = { ...this.bounds };
    for (const key of ['minX', 'maxX', 'minZ', 'maxZ']) {
      if (Number.isFinite(bounds?.[key])) next[key] = bounds[key];
    }
    this.bounds = next;
  }

  setCollisionBlockers(blockers = []) {
    this.blockers = Array.isArray(blockers)
      ? blockers.flatMap((blocker) => {
        const box = normalizeBox(blocker);
        if (!box) return [];
        return [{ ...box, id: String(blocker.id ?? ''), enabled: blocker.enabled !== false }];
      })
      : [];
  }

  setCollisionBlockerEnabled(id, enabled) {
    const blocker = this.blockers.find((item) => item.id === id);
    if (!blocker) return false;
    blocker.enabled = enabled === true;
    return true;
  }

  setPosture(mode) {
    const nextMode = Object.hasOwn(POSTURES, mode) ? mode : 'standing';
    this.postureMode = nextMode;
    if (this.reducedMotion) this.#snapFraming();
    return nextMode === mode;
  }

  setReducedMotion(reducedMotion) {
    this.reducedMotion = reducedMotion === true;
    if (this.reducedMotion) {
      this.cameraImpulse = 0;
      this.#snapFraming();
    }
  }

  addCameraImpulse(value) {
    if (this.reducedMotion || !Number.isFinite(value) || value <= 0) return false;
    this.cameraImpulse = Math.max(this.cameraImpulse, Math.min(value, 1));
    return true;
  }

  enableFallbackLook(enabled = true) {
    this.fallbackLook = enabled;
    if (this.domElement?.style) this.domElement.style.cursor = enabled ? 'grab' : '';
  }

  update(delta, canMove = true) {
    if (!Number.isFinite(delta) || delta <= 0) return this.snapshot();
    const dt = safeDelta(delta);
    const input = new THREE.Vector3();
    if (canMove && (this.keys.has('KeyW') || this.keys.has('ArrowUp'))) input.z -= 1;
    if (canMove && (this.keys.has('KeyS') || this.keys.has('ArrowDown'))) input.z += 1;
    if (canMove && (this.keys.has('KeyA') || this.keys.has('ArrowLeft'))) input.x -= 1;
    if (canMove && (this.keys.has('KeyD') || this.keys.has('ArrowRight'))) input.x += 1;

    const moving = input.lengthSq() > 0;
    const desired = new THREE.Vector3();
    if (moving) {
      input.normalize().applyAxisAngle(UP, this.yaw);
      const limp = 1 - this.legLoad * 0.0035;
      desired.copy(input).multiplyScalar(this.speed * limp);
      this.elapsed += dt * this.speed;
    }
    const velocityLambda = moving ? 11 : 14;
    const displacementX = dampedDisplacement(this.velocity.x, desired.x, velocityLambda, dt);
    const displacementZ = dampedDisplacement(this.velocity.z, desired.z, velocityLambda, dt);
    this.velocity.x = damp(this.velocity.x, desired.x, velocityLambda, dt);
    this.velocity.z = damp(this.velocity.z, desired.z, velocityLambda, dt);
    this.velocity.y = 0;
    this.#moveHorizontal(displacementX, displacementZ);

    const posture = resolvePosture({ mode: this.postureMode, reducedMotion: this.reducedMotion });
    const targetHeight = this.floorY + posture.height;
    this.postureHeight = this.reducedMotion
      ? targetHeight
      : damp(this.postureHeight, targetHeight, 12, dt);
    this.position.y = this.postureHeight;

    const targetFov = this.standingFov + FOV_OFFSETS[this.postureMode];
    const nextFov = this.reducedMotion ? targetFov : damp(this.camera.fov, targetFov, 10, dt);
    this.#setFov(nextFov);

    const bob = moving ? Math.sin(this.elapsed * 7) * posture.bob : 0;
    this.lastBob = bob;
    const lateralSway = moving
      ? Math.max(0, this.legLoad - 20)
        * 0.0007
        * POSTURES[this.postureMode].sway
        * Math.sin(this.elapsed * 3.5)
      : 0;
    this.cameraImpulse = this.reducedMotion ? 0 : damp(this.cameraImpulse, 0, 9, dt);
    this.postureRoll = this.reducedMotion ? 0 : damp(this.postureRoll, posture.roll, 14, dt);
    const impulseRoll = this.reducedMotion ? 0 : Math.sin(this.elapsed * 31) * this.cameraImpulse * 0.025;
    // Each component is evaluated from its frame-rate-independent state at the
    // end of the step. This keeps the final 30/60 fps framing equivalent while
    // pointer look remains immediate.
    this.cameraRoll = this.reducedMotion ? 0 : this.postureRoll + lateralSway + impulseRoll;

    this.camera.position.set(this.position.x, this.position.y + bob, this.position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, this.cameraRoll);
    return this.snapshot();
  }

  snapshot() {
    return Object.freeze({
      posture: this.postureMode,
      height: this.postureHeight - this.floorY,
      fov: this.camera.fov,
      position: Object.freeze([this.position.x, this.position.y, this.position.z]),
      bob: this.lastBob,
      roll: this.cameraRoll,
      reducedMotion: this.reducedMotion,
      lastCollision: this.lastCollision,
    });
  }

  dispose() {
    this.eventTarget?.removeEventListener?.('keydown', this.onKeyDown);
    this.eventTarget?.removeEventListener?.('keyup', this.onKeyUp);
    this.eventTarget?.removeEventListener?.('mousemove', this.onMouseMove);
    this.domElement?.removeEventListener?.('pointerdown', this.onPointerDown);
    this.eventTarget?.removeEventListener?.('pointerup', this.onPointerUp);
    this.keys.clear();
    this.dragging = false;
    this.fallbackLook = false;
    if (this.domElement?.style) this.domElement.style.cursor = '';
  }

  #snapFraming() {
    const posture = resolvePosture({ mode: this.postureMode, reducedMotion: true });
    this.postureHeight = this.floorY + posture.height;
    this.position.y = this.postureHeight;
    this.postureRoll = 0;
    this.cameraRoll = 0;
    this.lastBob = 0;
    this.camera.position.y = this.position.y;
    this.camera.rotation.z = 0;
    this.#setFov(this.standingFov + FOV_OFFSETS[this.postureMode]);
  }

  #setFov(value) {
    if (!Number.isFinite(value) || Math.abs(this.camera.fov - value) <= 1e-6) return;
    this.camera.fov = value;
    this.camera.updateProjectionMatrix?.();
  }

  #moveHorizontal(deltaX, deltaZ) {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaZ)) return;
    this.lastCollision = null;
    const distance = Math.hypot(deltaX, deltaZ);
    const maxStep = Math.max(0.05, this.capsuleRadius * 0.45);
    const steps = Math.max(1, Math.ceil(distance / maxStep));
    const stepX = deltaX / steps;
    const stepZ = deltaZ / steps;
    let current = { x: finiteOr(this.position.x), z: finiteOr(this.position.z) };

    for (let step = 0; step < steps; step += 1) {
      let candidate = {
        x: clamp(current.x + stepX, this.bounds.minX, this.bounds.maxX),
        z: clamp(current.z + stepZ, this.bounds.minZ, this.bounds.maxZ),
      };
      for (const blocker of this.blockers) {
        if (!blocker.enabled) continue;
        const unresolved = candidate;
        candidate = resolveCapsuleAabbHorizontal(unresolved, this.capsuleRadius, blocker, current);
        const correctionX = candidate.x - unresolved.x;
        const correctionZ = candidate.z - unresolved.z;
        const correctionLength = Math.hypot(correctionX, correctionZ);
        if (correctionLength > 1e-8) {
          this.lastCollision = blocker.id || null;
          const normalX = correctionX / correctionLength;
          const normalZ = correctionZ / correctionLength;
          const inwardSpeed = this.velocity.x * normalX + this.velocity.z * normalZ;
          if (inwardSpeed < 0) {
            this.velocity.x -= normalX * inwardSpeed;
            this.velocity.z -= normalZ * inwardSpeed;
          }
        }
      }
      current = {
        x: clamp(candidate.x, this.bounds.minX, this.bounds.maxX),
        z: clamp(candidate.z, this.bounds.minZ, this.bounds.maxZ),
      };
    }

    this.position.x = current.x;
    this.position.z = current.z;
  }
}
