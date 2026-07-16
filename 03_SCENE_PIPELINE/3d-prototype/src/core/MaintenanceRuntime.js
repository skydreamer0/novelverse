import { MAINTENANCE_PHASES } from './MaintenanceChallenge.js';

const MAINTENANCE_ACTIONS = new Set(['probe-cable', 'start-weld', 'start-valve']);

function isFocusPause({ hidden, modalOpen, controlsAvailable } = {}) {
  return hidden === true || modalOpen === true || controlsAvailable !== true;
}

function hasFreshToolGesture(phase, controls = {}) {
  if (phase === MAINTENANCE_PHASES.WELD) return controls.engaged === true;
  if (phase === MAINTENANCE_PHASES.VALVE) {
    return controls.pulling === true || controls.braced === true;
  }
  return true;
}

export function shouldTickMaintenance({
  active,
  hidden,
  modalOpen,
  controlsAvailable,
  delta,
}) {
  return active === true
    && hidden !== true
    && modalOpen !== true
    && controlsAvailable === true
    && Number.isFinite(delta)
    && delta > 0
    && delta <= 0.12;
}

export class MaintenanceRuntime {
  constructor({ challenge, input, ui, world, director, audio = null, posture = null }) {
    this.challenge = challenge;
    this.input = input;
    this.ui = ui;
    this.world = world;
    this.director = director;
    this.audio = audio;
    // Narrow render-side port: the maintenance state machine never imports or
    // reaches into the first-person controller.
    this.posture = posture;
    this.active = false;
    this.completionSent = false;
    this.focusPaused = false;
    this.awaitingFreshToolInput = false;
  }

  start() {
    if (this.challenge.complete) return false;
    this.active = true;
    this.focusPaused = false;
    this.awaitingFreshToolInput = false;
    this.#setPosture('standing');
    this.ui.setMaintenanceActive?.(true);
    this.#sync();
    return true;
  }

  handleAction(action, payload = {}) {
    if (!MAINTENANCE_ACTIONS.has(action)) return { handled: false, ok: false };
    if (!this.active || this.focusPaused) {
      return { handled: true, ok: false, reason: 'paused' };
    }

    if (action === 'probe-cable') {
      const cableId = payload.cableId ?? payload.id;
      const result = this.challenge.probeCable(cableId);
      if (result.ok) {
        this.input.setActive(true);
        this.audio?.signal?.('probe-pulse');
      } else if (result.softFailure) {
        this.audio?.signal?.(result.softFailure);
        if (result.softFailure === 'wrong-cable') this.audio?.signal?.('breaker-trip');
      }
      this.#sync(null, { attemptedCableId: cableId });
      return { ...result, handled: true };
    }

    const expected = action === 'start-weld' ? MAINTENANCE_PHASES.WELD : MAINTENANCE_PHASES.VALVE;
    if (this.challenge.phase !== expected) return { handled: true, ok: false, reason: 'wrong-phase' };
    this.input.setActive(true);
    this.ui.setMaintenanceActive?.(true);
    if (action === 'start-valve') this.audio?.signal?.('valve-strain');
    this.#setPosture('maintenance');
    return { handled: true, ok: true };
  }

  setProbeTarget(target) {
    if (!this.active || this.focusPaused) return 0;
    const signal = this.challenge.updateProbeSignal(target?.cableId ?? target?.id, target?.distance);
    if (this.active && this.challenge.phase === MAINTENANCE_PHASES.LOCATE) this.#sync();
    return signal;
  }

  syncPauseState(context = {}) {
    const focusPaused = this.active && isFocusPause(context);
    if (focusPaused) {
      if (!this.focusPaused) {
        this.focusPaused = true;
        this.awaitingFreshToolInput = this.suspendsMovement();
        this.challenge.updateProbeSignal(null, null);
        this.input.releaseTransient?.();
        this.#setPosture('standing');
      }
      return true;
    }
    this.focusPaused = false;
    return false;
  }

  update(delta, context) {
    if (!Number.isFinite(delta) || delta <= 0 || delta > 0.12) {
      return this.challenge.snapshot();
    }
    const frameContext = context ?? {};
    if (this.syncPauseState(frameContext)) {
      return this.challenge.snapshot();
    }
    if (!shouldTickMaintenance({ active: this.active, delta, ...frameContext })) {
      return this.challenge.snapshot();
    }

    const controls = this.input.update(delta);
    if (
      this.awaitingFreshToolInput
      && !hasFreshToolGesture(this.challenge.phase, controls)
    ) {
      this.#setPosture('standing');
      return this.challenge.snapshot();
    }
    this.awaitingFreshToolInput = false;
    const result = this.challenge.update(delta, controls);
    if (result.softFailure) this.audio?.signal?.(result.softFailure);
    if (result.phaseChanged && this.challenge.phase === MAINTENANCE_PHASES.VALVE) this.audio?.signal?.('stable-weld');
    this.#sync(controls);
    this.#finishIfComplete();
    return this.challenge.snapshot();
  }

  suspendsMovement() {
    return this.active
      && this.input.active === true
      && (this.challenge.phase === MAINTENANCE_PHASES.WELD || this.challenge.phase === MAINTENANCE_PHASES.VALVE);
  }

  prepareQaPhase(phase) {
    if (!Object.values(MAINTENANCE_PHASES).includes(phase)) return false;
    if (!this.active) this.start();
    if (phase === MAINTENANCE_PHASES.LOCATE) return true;

    if (this.challenge.phase === MAINTENANCE_PHASES.LOCATE) {
      this.handleAction('probe-cable', { cableId: this.challenge.targetCable });
    }
    if (phase === MAINTENANCE_PHASES.WELD) return true;

    for (let frame = 0; frame < 1400 && this.challenge.phase === MAINTENANCE_PHASES.WELD; frame += 1) {
      this.challenge.update(0.1, { engaged: true, alignment: this.challenge.weldTarget });
    }
    this.#sync({ braced: true });
    if (phase === MAINTENANCE_PHASES.VALVE) return this.challenge.phase === MAINTENANCE_PHASES.VALVE;

    for (let frame = 0; frame < 2200 && !this.challenge.complete; frame += 1) {
      this.challenge.update(0.1, {
        pulling: this.challenge.valveResistance <= this.challenge.valveSafeThreshold,
        braced: true,
      });
    }
    this.#sync({ braced: true });
    this.#finishIfComplete();
    return this.challenge.complete;
  }

  prepareQaCondition(condition) {
    if (!['wrong-cable', 'weld-overheat', 'assisted'].includes(condition)) return false;
    if (!this.active) this.start();
    const wrongCables = ['cable-a', 'cable-b', 'cable-c'].filter((id) => id !== this.challenge.targetCable);

    if (condition === 'wrong-cable') {
      const result = this.handleAction('probe-cable', { cableId: wrongCables[0] });
      return result.softFailure === 'wrong-cable';
    }

    if (condition === 'assisted') {
      for (const cableId of wrongCables.slice(0, 2)) this.handleAction('probe-cable', { cableId });
      return this.challenge.assistLevel >= 1;
    }

    this.prepareQaPhase(MAINTENANCE_PHASES.WELD);
    let result = null;
    for (let frame = 0; frame < 180 && result?.softFailure !== 'weld-overheat'; frame += 1) {
      result = this.challenge.update(0.1, { engaged: true, alignment: 1 });
    }
    this.#sync();
    return result?.softFailure === 'weld-overheat';
  }

  #sync(controls = null, renderContext = undefined) {
    const snapshot = this.challenge.snapshot();
    this.ui.renderMaintenance?.(snapshot);
    const feedback = this.world.applyMaintenance?.(snapshot, renderContext);
    this.audio?.setMaintenanceState?.(snapshot);
    if (feedback?.cameraImpulse) this.posture?.addCameraImpulse?.(feedback.cameraImpulse);
    this.#syncPosture(controls);
  }

  #finishIfComplete() {
    if (!this.challenge.complete || this.completionSent) return;
    this.completionSent = true;
    this.input.setActive(false);
    this.active = false;
    this.focusPaused = false;
    this.awaitingFreshToolInput = false;
    this.challenge.updateProbeSignal(null, null);
    this.ui.setMaintenanceActive?.(false);
    this.director.completeMaintenance(this.challenge.snapshot());
    this.#setPosture('standing');
  }

  #syncPosture(controls = null) {
    if (!this.active || this.challenge.complete || this.input.active !== true) {
      this.#setPosture('standing');
      return;
    }
    if (this.challenge.phase === MAINTENANCE_PHASES.WELD) {
      this.#setPosture('maintenance');
      return;
    }
    if (this.challenge.phase === MAINTENANCE_PHASES.VALVE) {
      this.#setPosture(controls?.braced === true ? 'braced' : 'maintenance');
      return;
    }
    this.#setPosture('standing');
  }

  #setPosture(mode) {
    this.posture?.setPosture?.(mode);
  }
}
