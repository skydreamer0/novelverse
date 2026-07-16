import * as THREE from 'three';
import { MothershipWorld } from './world/MothershipWorld.js';
import {
  applyAirlockCollisionState,
  applyMaintenanceCollisionState,
  FirstPersonController,
  shouldEnableMovement,
} from './core/FirstPersonController.js';
import { InteractionSystem } from './core/InteractionSystem.js';
import { PrologueState } from './core/PrologueState.js';
import { PrologueDirector } from './core/PrologueDirector.js';
import { syncReducedMotion, UIManager } from './UIManager.js';
import { AudioDirector, shouldPauseAudio } from './core/AudioDirector.js';
import { QualityManager } from './core/QualityManager.js';
import { createPageHideHandler } from './core/PageLifecycle.js';
import { applyQaScene } from './dev/QaScene.js';
import { MaintenanceChallenge } from './core/MaintenanceChallenge.js';
import { MaintenanceInput } from './core/MaintenanceInput.js';
import { MaintenanceRuntime } from './core/MaintenanceRuntime.js';
import { ScaleRevealDirector, shouldTickReveal } from './core/ScaleRevealDirector.js';
import {
  createSceneMetricsSampler,
  sampleRendererInfo,
} from './dev/SceneMetrics.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070a0d);
scene.fog = new THREE.FogExp2(0x10151a, 0.018);

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.08, 800);
scene.add(camera);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const forcedQuality = new URLSearchParams(location.search).get('quality');
const metricsEnabled = import.meta.env.DEV
  && new URLSearchParams(location.search).get('metrics') === '1';
const quality = new QualityManager(renderer, { force: forcedQuality });
quality.apply();

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const world = new MothershipWorld(scene, { qualityTier: quality.tier, reducedMotion });
world.createEnvironment(renderer);
world.attachPlayerCamera(camera);
world.setPlayerViewAspect(camera.aspect);
const sampleSceneMetrics = metricsEnabled ? createSceneMetricsSampler(world.scene) : null;
const controller = new FirstPersonController(camera, renderer.domElement, { reducedMotion });
const audio = new AudioDirector();
let fallbackActive = false;
let hasStarted = false;
let previousRevealPhase = null;
let spotlightBendSignaled = false;

function enableFallbackControl() {
  fallbackActive = true;
  controller.enableFallbackLook(true);
  document.getElementById('instructions').style.display = 'none';
  ui?.showSubtitle('滑鼠鎖定不可用：按住畫面拖曳視角，WASD 移動。');
  syncAudioPause();
}

function requestControl() {
  audio.activate();
  try {
    const request = renderer.domElement.requestPointerLock();
    request?.catch?.(enableFallbackControl);
  } catch {
    enableFallbackControl();
  }
}

const ui = new UIManager({
  onResume: requestControl,
  onMute: (muted) => audio.setMuted(muted),
  onMotion: (enabled) => syncReducedMotion(enabled, { controller, world, ui }),
});
syncReducedMotion(reducedMotion, { controller, world, ui });
const state = new PrologueState();
const revealDirector = new ScaleRevealDirector();
const director = new PrologueDirector({ state, world, ui, controller, audio, revealDirector });
const maintenanceChallenge = new MaintenanceChallenge({ targetCable: 'cable-c' });
const maintenanceInput = new MaintenanceInput();
const maintenanceRuntime = new MaintenanceRuntime({
  challenge: maintenanceChallenge,
  input: maintenanceInput,
  ui,
  world,
  director,
  audio,
  posture: controller,
});
const interaction = new InteractionSystem(camera, {
  onPrompt: (target) => {
    maintenanceRuntime.setProbeTarget(target?.action === 'probe-cable' ? target : null);
    if (target) ui.showInteraction(`[E] ${target.label}`);
    else ui.hideInteraction();
  },
  onAction: (action, target) => {
    const result = maintenanceRuntime.handleAction(action, target);
    if (!result.handled) director.handleAction(action, target);
    syncAudioPause();
  },
});
interaction.setTargets(world.getInteractables());

const instructions = document.getElementById('instructions');
function getPauseContext() {
  return {
    hidden: document.hidden,
    modalOpen: ui.isModalOpen() || ui.isEnding(),
    controlsAvailable: document.pointerLockElement === renderer.domElement || fallbackActive,
  };
}

function syncAudioPause() {
  const pauseContext = getPauseContext();
  maintenanceRuntime.syncPauseState(pauseContext);
  void audio.setPaused(shouldPauseAudio({
    hasStarted,
    ...pauseContext,
  }));
}

document.getElementById('start-button').addEventListener('click', () => {
  hasStarted = true;
  document.body.classList.add('is-game-active');
  maintenanceRuntime.start();
  requestControl();
});
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  if (locked) {
    fallbackActive = false;
    controller.enableFallbackLook(false);
  }
  instructions.style.display = locked || fallbackActive || ui.isModalOpen() || ui.isEnding() ? 'none' : 'grid';
  if (!locked && hasStarted && !ui.isModalOpen() && !ui.isEnding()) {
    instructions.querySelector('.premise').textContent = '遊戲已暫停。點擊下方按鈕返回第九段。';
    document.getElementById('start-button').querySelector('span').textContent = '返回艙底';
  }
  syncAudioPause();
});

if (import.meta.env.DEV) {
  const qaScene = new URLSearchParams(location.search).get('qa');
  if (qaScene && applyQaScene(qaScene, { director, controller, ui, maintenanceRuntime, revealDirector })) {
    hasStarted = true;
    document.body.classList.add('is-game-active');
    fallbackActive = !ui.isModalOpen() && !ui.isEnding();
  }
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  world.setPlayerViewAspect(camera.aspect);
});
document.addEventListener('visibilitychange', syncAudioPause);

const clock = new THREE.Clock();
let animationFrame = 0;
let tornDown = false;
function animate() {
  if (tornDown) return;
  animationFrame = requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  const pauseContext = getPauseContext();
  const { controlsAvailable, modalOpen } = pauseContext;
  maintenanceRuntime.update(delta, pauseContext);
  if (revealDirector.active) {
    const revealAdvancing = shouldTickReveal({
      active: revealDirector.active,
      hidden: document.hidden,
      modalOpen,
      controlsAvailable,
      delta,
    });
    const revealSnapshot = revealAdvancing ? revealDirector.update(delta) : revealDirector.snapshot();
    world.applyReveal(revealSnapshot);
    audio.setRevealState(revealAdvancing ? revealSnapshot : {});
    if (revealAdvancing && revealSnapshot.phase !== previousRevealPhase) {
      const phaseSignal = {
        depressurizing: 'airlock-depressurize',
        'power-echo': 'd9-power-echo',
        'fracture-active': 'fracture-activate',
      }[revealSnapshot.phase];
      if (phaseSignal) audio.signal(phaseSignal);
      previousRevealPhase = revealSnapshot.phase;
    }
    if (revealAdvancing && !spotlightBendSignaled && revealSnapshot.spotlightBend > 0.05) {
      spotlightBendSignaled = true;
      audio.signal('spotlight-bend');
    }
    applyAirlockCollisionState(controller, revealSnapshot.doorOpen);
  }
  const canMove = shouldEnableMovement({
    locked: document.pointerLockElement === renderer.domElement,
    fallbackActive,
    modalOpen: ui.isModalOpen(),
    ending: ui.isEnding(),
    maintenanceActive: maintenanceRuntime.suspendsMovement(),
  });
  controller.update(delta, canMove);
  if (maintenanceRuntime.suspendsMovement()) ui.hideInteraction();
  else interaction.update();
  world.update(delta, {
    hidden: document.hidden,
    modalOpen,
    controlsAvailable,
  });
  applyMaintenanceCollisionState(controller, world.getActiveStageId());
  renderer.render(scene, camera);
  if (metricsEnabled) {
    const sceneMetrics = sampleSceneMetrics(performance.now(), camera);
    window.__NOVELVERSE_METRICS__ = {
      scene: sceneMetrics.graph,
      renderer: sampleRendererInfo(renderer, sceneMetrics.activeLights),
      controller: controller.snapshot(),
    };
  }
}
animate();

function teardown() {
  if (tornDown) return;
  tornDown = true;
  cancelAnimationFrame(animationFrame);
  document.removeEventListener('visibilitychange', syncAudioPause);
  interaction.dispose();
  controller.dispose();
  maintenanceInput.dispose();
  world.dispose();
  renderer.dispose();
}

addEventListener('pagehide', createPageHideHandler(teardown));
if (import.meta.hot) import.meta.hot.dispose(teardown);
