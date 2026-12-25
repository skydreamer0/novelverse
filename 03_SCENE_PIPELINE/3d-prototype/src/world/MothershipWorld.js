import * as THREE from 'three';
import { createMaterials } from './materials.js';
import { SceneResourcePool } from './SceneResourcePool.js';
import { SurfaceLibrary, configureShadowForProfile } from './SurfaceLibrary.js';
import { buildMaintenanceBay } from './buildMaintenanceBay.js';
import { buildTerminalCorridor } from './buildTerminalCorridor.js';
import { buildBlackMarket } from './buildBlackMarket.js';
import { buildDeploymentBelt } from './buildDeploymentBelt.js';
import { EXTERIOR_QUALITY } from './buildExteriorScaleLayers.js';
import { deriveMaintenanceFeedback } from './MaintenanceFeedback.js';
import { MAINTENANCE_LAYOUT } from './MaintenanceLayout.js';
import { setFractureReducedMotion, updateFractureWound } from './FractureMaterial.js';
import { shouldTickWorld, WorldStage } from './WorldStage.js';

const ROUTE_AMBER_COLOR = new THREE.Color(0x6b451d);
const ROUTE_AMBER_EMISSIVE = new THREE.Color(0xe0a143);
const ROUTE_CYAN_COLOR = new THREE.Color(0x245a5d);
const ROUTE_CYAN_EMISSIVE = new THREE.Color(0x5de8e4);

const STAGE_BY_BEAT = Object.freeze({
  maintenance: 'maintenance',
  terminal: 'terminal',
  'black-market': 'black-market',
  deployment: 'deployment',
  reveal: 'exterior',
  complete: 'exterior',
});

const PORTAL_Z = Object.freeze({
  maintenance: 11,
  terminal: -15,
  'black-market': -59,
  deployment: -99,
  exterior: -145,
});

function isAnalyticLight(object) {
  return object.isDirectionalLight
    || object.isPointLight
    || object.isSpotLight
    || object.isRectAreaLight;
}

function createPortalProxy(id, z, pool) {
  const root = new THREE.Group();
  root.name = `portal-${id}`;
  root.position.z = z;
  const geometry = pool.geometry('stage-portal-frame', () => new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-4.2, 0.05, 0), new THREE.Vector3(-4.2, 5.6, 0),
    new THREE.Vector3(-4.2, 5.6, 0), new THREE.Vector3(4.2, 5.6, 0),
    new THREE.Vector3(4.2, 5.6, 0), new THREE.Vector3(4.2, 0.05, 0),
    new THREE.Vector3(-4.2, 0.05, 0), new THREE.Vector3(4.2, 0.05, 0),
  ]));
  const material = pool.material('stage-portal-line', () => new THREE.LineBasicMaterial({
    color: 0xb47b45,
    transparent: true,
    opacity: 0.45,
  }));
  root.add(new THREE.LineSegments(geometry, material));
  root.visible = false;
  return root;
}

function createZoneAdapter({
  id,
  root,
  portal,
  applyStory,
  update,
  originalLightVisibility,
  stageGatedLights,
  additionalLights = [],
}) {
  const rememberLightVisibility = (object) => {
    if (
      !isAnalyticLight(object)
      || originalLightVisibility.has(object)
      || stageGatedLights.has(object)
    ) return;
    originalLightVisibility.set(object, object.visible);
  };
  const forEachOwnedLight = (callback) => {
    const ownedLights = new Set(additionalLights.filter(isAnalyticLight));
    root.traverse((object) => {
      if (isAnalyticLight(object)) ownedLights.add(object);
    });
    ownedLights.forEach(callback);
  };
  forEachOwnedLight(rememberLightVisibility);
  let disposed = false;
  const adapter = {
    id,
    root,
    portal,
    active: false,
    setActive(active) {
      adapter.active = active === true;
      root.visible = adapter.active;
    },
    setLightsActive(active) {
      forEachOwnedLight((object) => {
        if (active === true) {
          if (!stageGatedLights.has(object)) {
            originalLightVisibility.set(object, object.visible);
          }
          object.visible = originalLightVisibility.get(object);
          stageGatedLights.delete(object);
          return;
        }
        if (!stageGatedLights.has(object)) {
          originalLightVisibility.set(object, object.visible);
        }
        object.visible = false;
        stageGatedLights.add(object);
      });
    },
    applyStory,
    update,
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
    },
  };
  return adapter;
}

export const WORLD_MANIFEST = Object.freeze({
  maintenanceClearance: MAINTENANCE_LAYOUT.aisleWidth,
  ribPlane: 'xy',
  exteriorHullStrips: 9,
  exteriorHullSeams: 9,
  exteriorFillLights: 2,
  exteriorFillIntensity: 660,
  airlockPlane: 'xy',
  exterior: {
    layers: ['foreground', 'midground', 'far-hull'],
    scaleReferences: ['crew-silhouettes', 'service-train', 'd9-power-band'],
    movingReferences: 3,
    qualityTiers: EXTERIOR_QUALITY,
  },
  maintenance: {
    cableCandidates: 3,
    phases: ['locate', 'weld', 'valve'],
    powerChainSections: 6,
    softFailureCues: ['breaker-blackout', 'pressure-fog', 'weld-spark-burst', 'valve-kick'],
  },
  zones: [
    { id: 'maintenance', z: 0 },
    { id: 'terminal', z: -38 },
    { id: 'black-market', z: -82 },
    { id: 'deployment', z: -126 },
    { id: 'exterior', z: -170 },
  ],
  identityCues: ['curved-hull', 'life-support-pipes', 'maintenance-abyss', 'airlock', 'hull-exterior', 'navigation-lights', 'fracture'],
  interactions: [
    { id: 'cables', action: 'probe-cable' },
    { id: 'joint', action: 'start-weld' },
    { id: 'valve', action: 'start-valve' },
    { id: 'terminal', action: 'scan-wristband' },
    { id: 'sulan', action: 'choose-bargain' },
    { id: 'airlock', action: 'open-airlock' },
    { id: 'fracture', action: 'enter-fracture' },
  ],
});

export class MothershipWorld {
  constructor(scene, { qualityTier = 'high', reducedMotion = false } = {}) {
    this.scene = scene;
    this.resourcePool = new SceneResourcePool();
    this.surfaceLibrary = new SurfaceLibrary(qualityTier);
    this.surfaceProfile = this.surfaceLibrary.profile;
    this.materials = createMaterials(this.resourcePool, this.surfaceLibrary);
    this.interactables = [];
    this.sceneObjects = [];
    this.disposed = false;
    this.elapsed = 0;
    this.maintenanceAnimationElapsed = 0;
    this.exteriorAnimationElapsed = 0;
    this.shake = 0;
    this.maintenanceSnapshot = null;
    this.maintenanceBlackout = 0;
    this.maintenanceFog = 0;
    this.maintenanceCascadeElapsed = 0;
    this.maintenanceCascadeDelay = 0.9;
    this.maintenanceCascadePending = false;
    this.maintenanceCascadeStarted = false;
    this.maintenancePoweredSections = 0;
    this.maintenanceLocalRouteProgress = 0;
    this.maintenanceLocalRouteTarget = 0;
    this.maintenanceSparkElapsed = Number.POSITIVE_INFINITY;
    this.maintenanceSparkPeakIntensity = 0;
    this.maintenanceWeldEffectElapsed = Number.POSITIVE_INFINITY;
    this.maintenanceValveEffectElapsed = Number.POSITIVE_INFINITY;
    this.maintenanceWeldFlare = 0;
    this.maintenanceCavitySmoke = 0;
    this.maintenanceValveKick = 0;
    this.maintenanceGaugeImpulse = 0;
    this.maintenanceValveBaseRotation = 0;
    this.maintenanceGaugeBaseRotation = -1.15;
    this.powerRestoreTarget = 0;
    this.pendingStageId = null;
    this.playerCamera = null;
    this.playerCameraOwned = false;
    this.revealSnapshot = null;
    this.reducedMotion = reducedMotion === true;
    this.interiorFogDensity = this.scene.fog?.density ?? 0.018;

    this.maintenance = this.#add(buildMaintenanceBay(this.materials, this.resourcePool));
    // The foreground is camera-local rather than a zone child. Register it for
    // material policy and lifecycle traversal while keeping all resources pooled.
    this.sceneObjects.push(this.maintenance.foreground.root);
    this.terminal = this.#add(buildTerminalCorridor(this.materials, this.resourcePool));
    this.market = this.#add(buildBlackMarket(this.materials, this.resourcePool, {
      qualityTier,
      surfaceProfile: this.surfaceProfile,
      palette: this.surfaceLibrary.palette,
    }));
    this.deployment = this.#add(buildDeploymentBelt(this.materials, this.resourcePool, {
      qualityTier,
      reducedMotion,
      palette: this.surfaceLibrary.palette,
    }));
    this.exterior = this.#add({
      root: this.deployment.exteriorRoot,
      interactables: [],
      handles: this.deployment.handles,
    });
    this.#applyEnvironmentMaterialPolicy();

    const palette = this.surfaceLibrary.palette;
    const foundationLight = new THREE.HemisphereLight(palette.exteriorCold, 0x020405, 0.22);
    foundationLight.name = 'mothership-nonanalytic-foundation';
    this.scene.add(foundationLight);
    this.sceneObjects.push(foundationLight);

    this.maintenanceLight = new THREE.SpotLight(
      palette.maintenanceTask,
      105,
      34,
      Math.PI / 3.4,
      0.68,
      1.35,
    );
    this.maintenanceLight.name = 'maintenance-task-key';
    this.maintenanceLight.position.set(2.5, 5.4, 3.5);
    this.maintenanceLight.target.position.set(0, 1.1, -5.5);
    this.maintenanceLight.userData.baseIntensity = this.maintenanceLight.intensity;
    configureShadowForProfile(this.maintenanceLight, this.surfaceProfile, {
      mapSize: 1024,
      near: 0.45,
      far: 38,
    });
    const maintenanceFill = new THREE.PointLight(palette.exteriorCold, 34, 24, 1.65);
    maintenanceFill.name = 'maintenance-cold-equipment-fill';
    maintenanceFill.position.set(-3.2, 2.4, -8.5);
    this.scene.add(this.maintenanceLight, this.maintenanceLight.target, maintenanceFill);
    this.sceneObjects.push(this.maintenanceLight, this.maintenanceLight.target, maintenanceFill);

    const corridorLight = new THREE.SpotLight(
      palette.terminalInstitutional,
      92,
      46,
      Math.PI / 3.2,
      0.72,
      1.4,
    );
    corridorLight.name = 'terminal-institutional-key';
    corridorLight.position.set(1.5, 5.6, -30);
    corridorLight.target.position.set(0, 1.4, -44);
    configureShadowForProfile(corridorLight, this.surfaceProfile, {
      mapSize: 768,
      near: 0.5,
      far: 50,
    });
    this.scene.add(corridorLight, corridorLight.target);
    this.sceneObjects.push(corridorLight, corridorLight.target);

    const deploymentLight = new THREE.SpotLight(
      palette.maintenanceTask,
      118,
      34,
      Math.PI / 3.5,
      0.66,
      1.4,
    );
    deploymentLight.name = 'deployment-airlock-key';
    deploymentLight.position.set(-2.5, 7, -132);
    deploymentLight.target.position.set(0, 2.7, -143);
    configureShadowForProfile(deploymentLight, this.surfaceProfile, {
      mapSize: 1024,
      near: 0.5,
      far: 38,
    });
    this.scene.add(deploymentLight, deploymentLight.target);
    this.sceneObjects.push(deploymentLight, deploymentLight.target);

    const exteriorLight = new THREE.DirectionalLight(palette.exteriorCold, 1.35);
    exteriorLight.name = 'exterior-cold-hull-key';
    exteriorLight.position.set(28, 42, -158);
    exteriorLight.target.position.set(0, 9, -214);
    configureShadowForProfile(exteriorLight, this.surfaceProfile, {
      mapSize: 1024,
      near: 1,
      far: 150,
      left: -42,
      right: 42,
      top: 38,
      bottom: -14,
    });
    this.scene.add(exteriorLight, exteriorLight.target);
    this.sceneObjects.push(exteriorLight, exteriorLight.target);

    const rootsById = {
      maintenance: this.maintenance.root,
      terminal: this.terminal.root,
      'black-market': this.market.root,
      deployment: this.deployment.root,
      exterior: this.exterior.root,
    };
    const portals = Object.fromEntries(Object.entries(PORTAL_Z).map(([id, z]) => {
      const portal = createPortalProxy(id, z, this.resourcePool);
      this.scene.add(portal);
      this.sceneObjects.push(portal);
      return [id, portal];
    }));
    const originalLightVisibility = new WeakMap();
    const stageGatedLights = new WeakSet();
    const adapters = [
      createZoneAdapter({
        id: 'maintenance',
        root: rootsById.maintenance,
        portal: portals.maintenance,
        applyStory: (snapshot) => this.#applyMaintenanceProgress(snapshot),
        update: (delta) => this.#updateMaintenance(delta),
        originalLightVisibility,
        stageGatedLights,
        additionalLights: [this.maintenanceLight, maintenanceFill],
      }),
      createZoneAdapter({
        id: 'terminal',
        root: rootsById.terminal,
        portal: portals.terminal,
        applyStory: (snapshot) => this.#setTargetEnabled('terminal', snapshot.beat === 'terminal'),
        update: () => {},
        originalLightVisibility,
        stageGatedLights,
        additionalLights: [corridorLight],
      }),
      createZoneAdapter({
        id: 'black-market',
        root: rootsById['black-market'],
        portal: portals['black-market'],
        applyStory: (snapshot) => this.#setTargetEnabled('sulan', snapshot.beat === 'black-market'),
        update: () => {},
        originalLightVisibility,
        stageGatedLights,
      }),
      createZoneAdapter({
        id: 'deployment',
        root: rootsById.deployment,
        portal: portals.deployment,
        applyStory: (snapshot) => this.#setTargetEnabled('airlock', snapshot.beat === 'deployment'),
        update: () => {},
        originalLightVisibility,
        stageGatedLights,
        additionalLights: [deploymentLight],
      }),
      createZoneAdapter({
        id: 'exterior',
        root: rootsById.exterior,
        portal: portals.exterior,
        applyStory: (snapshot) => this.#setTargetEnabled(
          'fracture',
          snapshot.beat === 'reveal' && this.revealSnapshot?.traversalOpen === true,
        ),
        update: (delta) => this.#updateExterior(delta),
        originalLightVisibility,
        stageGatedLights,
        additionalLights: [exteriorLight],
      }),
    ];
    const adaptersById = new Map(adapters.map((adapter) => [adapter.id, adapter]));
    const targetZone = {
      'cable-a': 'maintenance',
      'cable-b': 'maintenance',
      'cable-c': 'maintenance',
      joint: 'maintenance',
      valve: 'maintenance',
      terminal: 'terminal',
      sulan: 'black-market',
      airlock: 'deployment',
      fracture: 'exterior',
    };
    this.interactables.forEach((target) => {
      target.zone = adaptersById.get(targetZone[target.id]);
    });
    this.worldStage = new WorldStage(adapters);
    this.worldStage.activate('maintenance');
    this.maintenance.foreground.setStageActive(true);
  }

  #add(zone) {
    this.scene.add(zone.root);
    this.sceneObjects.push(zone.root);
    this.interactables.push(...zone.interactables);
    return zone;
  }

  #applyEnvironmentMaterialPolicy() {
    const excluded = new Set([this.materials.auditPaper]);
    const applied = new Set();
    this.sceneObjects.forEach((root) => {
      root.traverse?.((object) => {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => {
          if (!material || excluded.has(material) || applied.has(material)) return;
          this.surfaceLibrary.applyEnvironmentIntensity(material);
          applied.add(material);
        });
      });
    });
  }

  getInteractables() {
    return this.interactables;
  }

  attachPlayerCamera(camera) {
    if (this.disposed || !camera?.isCamera) return false;
    const sameCamera = this.playerCamera === camera;
    if (this.playerCamera && !sameCamera) {
      this.maintenance.foreground.detach();
      if (this.playerCameraOwned) this.playerCamera.removeFromParent();
    }
    if (!sameCamera) this.playerCameraOwned = !camera.parent;
    this.playerCamera = camera;
    if (this.playerCameraOwned) this.scene.add(camera);
    return this.maintenance.foreground.attach(camera);
  }

  setPlayerViewAspect(aspect) {
    return this.maintenance.foreground.setViewAspect(aspect);
  }

  activateStage(beat) {
    const stageId = STAGE_BY_BEAT[beat];
    if (!stageId || this.disposed) return false;
    if (
      stageId === 'terminal'
      && this.worldStage.activeZone?.id === 'maintenance'
      && this.maintenanceCascadePending
      && this.maintenancePoweredSections < this.powerRestoreTarget
    ) {
      this.pendingStageId = stageId;
      return true;
    }
    this.pendingStageId = null;
    return this.#activateStageId(stageId);
  }

  #activateStageId(stageId) {
    this.#handoffAirlock(stageId);
    const activated = this.worldStage.activate(stageId);
    if (activated) this.maintenance.foreground.setStageActive(stageId === 'maintenance');
    return activated;
  }

  #handoffAirlock(stageId) {
    const airlock = this.deployment.handles.airlock;
    const nextParent = stageId === 'exterior' ? this.exterior.root : this.deployment.root;
    if (airlock.parent !== nextParent) nextParent.attach(airlock);
  }

  getActiveStageRoot() {
    return this.worldStage.getActiveRoot();
  }

  getActiveStageId() {
    return this.worldStage.activeZone?.id ?? null;
  }

  createEnvironment(renderer) {
    if (this.disposed) return null;
    const environment = this.surfaceLibrary.createEnvironment(renderer);
    if (!environment) return null;
    this.scene.environment = environment;
    return environment;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.scene.environment === this.surfaceLibrary.environment) {
      this.scene.environment = null;
    }
    this.maintenance.foreground.dispose();
    if (this.playerCameraOwned) this.playerCamera?.removeFromParent();
    this.playerCamera = null;
    this.playerCameraOwned = false;
    const pooled = new Set([
      ...this.resourcePool.geometries.values(),
      ...this.resourcePool.materials.values(),
    ]);
    const disposed = new Set();
    const disposeOwned = (resource) => {
      if (!resource || pooled.has(resource) || disposed.has(resource)) return;
      resource.dispose?.();
      disposed.add(resource);
    };
    for (const object of this.sceneObjects) {
      object.traverse?.((child) => {
        disposeOwned(child.geometry);
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach(disposeOwned);
      });
    }
    this.worldStage.dispose();
    this.resourcePool.dispose();
    this.surfaceLibrary.dispose();
    this.sceneObjects.forEach((object) => object.removeFromParent());
    this.interactables.length = 0;
  }

  setProgress(snapshot) {
    this.worldStage.applyStory(snapshot);
  }

  #setTargetEnabled(id, enabled) {
    const target = this.interactables.find((item) => item.id === id);
    if (target) target.enabled = enabled;
  }

  #applyMaintenanceProgress(snapshot) {
    const byId = Object.fromEntries(this.interactables.map((item) => [item.id, item]));
    for (const id of ['cable-a', 'cable-b', 'cable-c']) {
      if (byId[id]) byId[id].enabled = snapshot.beat === 'maintenance' && snapshot.repairStep === 0;
    }
    if (byId.joint) byId.joint.enabled = snapshot.beat === 'maintenance' && snapshot.repairStep === 1;
    if (byId.valve) byId.valve.enabled = snapshot.beat === 'maintenance' && snapshot.repairStep === 2;

    const [red, amber, green] = this.maintenance.handles.lights;
    red.material.emissiveIntensity = snapshot.repairStep < 1 ? 2.5 : 0.08;
    amber.material.emissiveIntensity = snapshot.repairStep === 1 || snapshot.repairStep === 2 ? 2.2 : 0.08;
    green.material.emissiveIntensity = snapshot.repairStep === 3 ? 2.5 : 0.08;
  }

  applyReveal(snapshot) {
    const finiteChannel = (primary, fallback = 0) => (
      Number.isFinite(primary) ? THREE.MathUtils.clamp(primary, 0, 1) : fallback
    );
    const outerDoorOpen = finiteChannel(snapshot?.outerDoorOpen, finiteChannel(snapshot?.doorOpen));
    const pressureMix = finiteChannel(snapshot?.pressureMix, finiteChannel(snapshot?.pressureFog));
    const assemblyExposure = finiteChannel(snapshot?.assemblyExposure, finiteChannel(snapshot?.hullExposure));
    const innerSeal = finiteChannel(
      snapshot?.innerSeal,
      outerDoorOpen > 0 || pressureMix > 0 ? 1 : 0,
    );
    const reveal = {
      ...snapshot,
      innerSeal,
      pressureMix,
      outerDoorOpen,
      assemblyExposure,
      doorOpen: outerDoorOpen,
      pressureFog: pressureMix,
    };
    this.revealSnapshot = reveal;
    if (this.scene.fog && 'density' in this.scene.fog) {
      this.scene.fog.density = THREE.MathUtils.lerp(
        this.interiorFogDensity,
        0.0018,
        finiteChannel(reveal.vacuumMix),
      );
    }
    const handles = this.deployment.handles;
    handles.airlockReveal.applyReveal(reveal);
    handles.assembly.setExposure(assemblyExposure);
    handles.warningLights.forEach((light, index) => {
      const warningPulse = this.reducedMotion
        ? 1.1
        : 0.35 + Math.max(0, Math.sin((Number.isFinite(reveal.elapsed) ? reveal.elapsed : 0) * 8 - index * 0.55)) * 2.8;
      light.material.emissiveIntensity = outerDoorOpen < 1 ? warningPulse : 0.18;
    });

    const litCount = Math.floor(finiteChannel(reveal.d9PowerProgress) * handles.d9PowerBand.length);
    handles.d9PowerBand.forEach((light, index) => {
      const powerStability = finiteChannel(reveal.powerStability, 1);
      const unstable = powerStability < 0.8 && !this.reducedMotion
        ? Math.max(0.08, Math.sin((Number.isFinite(reveal.elapsed) ? reveal.elapsed : 0) * (9 + index * 0.17) - index) * 0.5 + 0.5)
        : 1;
      light.material.emissiveIntensity = index < litCount ? (1.4 + powerStability * 2.1) * unstable : 0.025;
    });

    updateFractureWound(handles.fractureWound, {
      time: Number.isFinite(reveal.elapsed) ? reveal.elapsed : 0,
      intensity: finiteChannel(reveal.fractureIntensity),
      spotlightBend: finiteChannel(reveal.spotlightBend),
    });
    handles.fracture.scale.setScalar(0.72 + finiteChannel(reveal.fractureIntensity) * 0.28);
    const fractureTarget = this.interactables.find((item) => item.id === 'fracture');
    if (fractureTarget) fractureTarget.enabled = reveal.traversalOpen === true;
  }

  setReducedMotion(reducedMotion) {
    this.reducedMotion = reducedMotion === true;
    setFractureReducedMotion(this.deployment.handles.fractureWound, this.reducedMotion);
    this.maintenance.foreground.setReducedMotion(this.reducedMotion);
    if (this.reducedMotion) {
      this.maintenance.root.position.x = 0;
      this.maintenanceSparkPeakIntensity = Math.min(
        this.maintenanceSparkPeakIntensity,
        this.maintenance.handles.sparkMaterial.emissiveIntensity,
        0.25,
      );
      this.maintenance.handles.sparkMaterial.emissiveIntensity = this.maintenanceSparkPeakIntensity;
      this.maintenance.handles.weldFlare.material.emissiveIntensity = Math.min(
        this.maintenance.handles.weldFlare.material.emissiveIntensity,
        0.25,
      );
      this.maintenanceWeldFlare = Math.min(this.maintenanceWeldFlare, 0.25);
      this.maintenanceValveKick = Math.min(this.maintenanceValveKick, 0.2);
      this.maintenanceGaugeImpulse = Math.min(this.maintenanceGaugeImpulse, 0.25);
    }
    if (this.revealSnapshot) this.applyReveal(this.revealSnapshot);
  }

  applyMaintenance(snapshot, renderContext = {}) {
    const feedback = deriveMaintenanceFeedback(this.maintenanceSnapshot ?? {}, snapshot, {
      attemptedCableId: renderContext?.attemptedCableId,
      reducedMotion: this.reducedMotion,
    });
    this.maintenanceSnapshot = snapshot;
    if (feedback.blackout) this.maintenanceBlackout = 1;
    if (feedback.fogBurst) this.maintenanceFog = 1;
    if (feedback.cameraImpulse) this.shake = Math.max(this.shake, feedback.cameraImpulse);
    if (feedback.events.includes('power-cascade')) {
      this.powerRestoreTarget = feedback.powerSections;
      this.maintenanceLocalRouteTarget = feedback.localRouteTarget;
      this.maintenanceCascadeDelay = feedback.cascadeDelay;
      this.maintenanceCascadePending = true;
      this.maintenanceCascadeStarted = false;
      this.maintenancePoweredSections = 0;
      this.maintenanceCascadeElapsed = 0;
    }
    if (feedback.sparkBurst) {
      const cableIndex = this.maintenance.handles.cableCandidates.findIndex(
        (cable) => cable.userData.cableId === feedback.sparkBurst.cableId,
      );
      if (cableIndex >= 0) {
        const cable = this.maintenance.handles.cableCandidates[cableIndex];
        const anchor = this.maintenance.handles.sparkAnchors[cableIndex];
        this.maintenance.handles.directionalSpark.position.copy(cable.position).add(anchor.position);
        this.maintenance.handles.directionalSpark.rotation.y = Math.atan2(
          feedback.sparkBurst.direction[0],
          feedback.sparkBurst.direction[2],
        );
        this.maintenance.handles.directionalSpark.visible = true;
        this.maintenanceSparkPeakIntensity = feedback.sparkBurst.intensity
          * (this.reducedMotion ? 1 : 3.2);
        this.maintenance.handles.sparkMaterial.emissiveIntensity = this.maintenanceSparkPeakIntensity;
        this.maintenanceSparkElapsed = 0;
      }
    }
    if (feedback.weldFlare || feedback.cavitySmoke) {
      this.maintenanceWeldEffectElapsed = 0;
      this.maintenanceWeldFlare = feedback.weldFlare;
      this.maintenanceCavitySmoke = feedback.cavitySmoke;
      this.maintenance.handles.weldFlare.visible = feedback.weldFlare > 0;
    }
    if (feedback.valveKick || feedback.gaugeImpulse || feedback.braceCompression) {
      this.maintenanceValveEffectElapsed = 0;
      this.maintenanceValveKick = feedback.valveKick;
      this.maintenanceGaugeImpulse = feedback.gaugeImpulse;
    }

    const byId = Object.fromEntries(this.interactables.map((item) => [item.id, item]));
    for (const id of ['cable-a', 'cable-b', 'cable-c']) {
      if (byId[id]) byId[id].enabled = snapshot.phase === 'locate' && !feedback.excludedCables.includes(id);
    }
    if (byId.joint) byId.joint.enabled = snapshot.phase === 'weld';
    if (byId.valve) byId.valve.enabled = snapshot.phase === 'valve';

    this.maintenance.handles.weldSeam.material.emissiveIntensity = 0.25 + feedback.weldHeat * 4;
    this.maintenance.handles.weldSeam.scale.x = 0.25 + feedback.weldProgress * 0.75;
    this.maintenanceValveBaseRotation = -feedback.valveProgress * Math.PI * 0.72;
    this.maintenanceGaugeBaseRotation = -1.15 + feedback.valveResistance * 2.3;
    this.maintenance.handles.valvePivot.rotation.z = this.maintenanceValveBaseRotation;
    this.maintenance.handles.gaugeNeedle.rotation.z = this.maintenanceGaugeBaseRotation;
    this.maintenance.foreground.setPhase(snapshot.phase);
    this.maintenance.foreground.setFeedback(feedback);
    return feedback;
  }

  update(delta, frameContext = {}) {
    const activeFrameContext = {
      hidden: false,
      modalOpen: false,
      controlsAvailable: true,
      ...frameContext,
    };
    if (!shouldTickWorld({ ...activeFrameContext, delta })) return;
    this.elapsed += delta;
    this.worldStage.update(delta, { ...activeFrameContext, elapsed: this.elapsed });
  }

  #updateMaintenance(delta) {
    this.maintenanceAnimationElapsed += delta;
    const elapsed = this.maintenanceAnimationElapsed;
    this.maintenanceBlackout = Math.max(0, this.maintenanceBlackout - delta * 0.72);
    this.maintenanceFog = Math.max(0, this.maintenanceFog - delta * 0.34);
    this.shake = Math.max(0, this.shake - delta * 1.8);
    this.maintenanceLight.intensity = this.maintenanceLight.userData.baseIntensity
      * (1 - this.maintenanceBlackout * 0.92);

    this.maintenance.foreground.update(delta);
    if (Number.isFinite(this.maintenanceSparkElapsed)) {
      this.maintenanceSparkElapsed += delta;
      const sparkLife = Math.max(0, 1 - this.maintenanceSparkElapsed / 0.55);
      this.maintenance.handles.directionalSpark.visible = sparkLife > 0;
      this.maintenance.handles.directionalSpark.scale.setScalar(0.72 + sparkLife * 0.58);
      this.maintenance.handles.sparkMaterial.emissiveIntensity = sparkLife
        * this.maintenanceSparkPeakIntensity;
      if (sparkLife === 0) this.maintenanceSparkElapsed = Number.POSITIVE_INFINITY;
    }

    if (Number.isFinite(this.maintenanceWeldEffectElapsed)) {
      this.maintenanceWeldEffectElapsed += delta;
      const flareLife = Math.max(0, 1 - this.maintenanceWeldEffectElapsed / 0.42);
      const smokeLife = Math.max(0, 1 - this.maintenanceWeldEffectElapsed / 2.4);
      this.maintenance.handles.weldFlare.visible = flareLife > 0 && this.maintenanceWeldFlare > 0;
      this.maintenance.handles.weldFlare.material.emissiveIntensity = flareLife
        * this.maintenanceWeldFlare
        * (this.reducedMotion ? 1 : 5.2);
      this.maintenance.handles.weldFlare.scale.setScalar(0.12 + flareLife * (this.reducedMotion ? 0.18 : 0.65));
      for (let index = 0; index < this.maintenance.handles.cavitySmoke.length; index += 1) {
        const smoke = this.maintenance.handles.cavitySmoke[index];
        smoke.material.opacity = smokeLife * this.maintenanceCavitySmoke * (0.07 + index * 0.018);
      }
      if (smokeLife === 0) this.maintenanceWeldEffectElapsed = Number.POSITIVE_INFINITY;
    }

    if (Number.isFinite(this.maintenanceValveEffectElapsed)) {
      this.maintenanceValveEffectElapsed += delta;
      const kickLife = Math.max(0, 1 - this.maintenanceValveEffectElapsed / 0.72);
      const valveKick = this.reducedMotion
        ? 0
        : Math.sin(this.maintenanceValveEffectElapsed * 24) * this.maintenanceValveKick * kickLife * 0.22;
      const gaugeKick = this.reducedMotion
        ? 0
        : Math.sin(this.maintenanceValveEffectElapsed * 31) * this.maintenanceGaugeImpulse * kickLife * 0.38;
      this.maintenance.handles.valvePivot.rotation.z = this.maintenanceValveBaseRotation + valveKick;
      this.maintenance.handles.gaugeNeedle.rotation.z = this.maintenanceGaugeBaseRotation + gaugeKick;
      if (kickLife === 0) this.maintenanceValveEffectElapsed = Number.POSITIVE_INFINITY;
    }

    if (this.maintenanceLocalRouteProgress < this.maintenanceLocalRouteTarget) {
      this.maintenanceLocalRouteProgress = Math.min(
        this.maintenanceLocalRouteTarget,
        this.maintenanceLocalRouteProgress + delta / Math.max(0.01, this.maintenanceCascadeDelay),
      );
    }
    const routeSegments = this.maintenance.handles.routeSegments;
    for (let index = 0; index < routeSegments.length; index += 1) {
      const segment = routeSegments[index];
      const segmentProgress = THREE.MathUtils.clamp(
        this.maintenanceLocalRouteProgress * routeSegments.length - index,
        0,
        1,
      );
      segment.material.color.copy(ROUTE_AMBER_COLOR).lerp(ROUTE_CYAN_COLOR, segmentProgress);
      segment.material.emissive.copy(ROUTE_AMBER_EMISSIVE).lerp(ROUTE_CYAN_EMISSIVE, segmentProgress);
      segment.material.emissiveIntensity = 0.32 + segmentProgress * 2.15;
    }

    let cascadeStartedThisFrame = false;
    if (
      this.maintenanceCascadePending
      && !this.maintenanceCascadeStarted
      && this.maintenanceLocalRouteProgress >= this.maintenanceLocalRouteTarget
    ) {
      this.maintenanceCascadeStarted = true;
      this.maintenanceCascadeElapsed = 0;
      cascadeStartedThisFrame = true;
    }
    if (this.maintenanceCascadeStarted && !cascadeStartedThisFrame) {
      this.maintenanceCascadeElapsed += delta;
      this.maintenancePoweredSections = Math.min(
        this.powerRestoreTarget,
        Math.floor(this.maintenanceCascadeElapsed * 2.4),
      );
    }
    for (let index = 0; index < this.maintenance.handles.powerChain.length; index += 1) {
      const light = this.maintenance.handles.powerChain[index];
      const powered = index < this.maintenancePoweredSections;
      light.material.color.copy(powered ? ROUTE_CYAN_COLOR : ROUTE_AMBER_COLOR);
      light.material.emissive.copy(powered ? ROUTE_CYAN_EMISSIVE : ROUTE_AMBER_EMISSIVE);
      light.material.emissiveIntensity = powered ? 2.4 : 0.08;
    }

    for (let index = 0; index < this.maintenance.handles.fogPlanes.length; index += 1) {
      const fog = this.maintenance.handles.fogPlanes[index];
      fog.material.opacity = this.maintenanceFog * (0.08 + index * 0.012);
      if (!this.reducedMotion) fog.position.y += delta * (0.18 + index * 0.01);
      if (fog.position.y > 3.4) fog.position.y = 0.6 + index * 0.55;
    }
    for (let index = 0; index < this.maintenance.handles.fanBlades.length; index += 1) {
      const fan = this.maintenance.handles.fanBlades[index];
      const running = this.maintenancePoweredSections > index % 3 ? 1 : 0.08;
      if (!this.reducedMotion) fan.rotation.z += delta * running * (1.2 + index * 0.15);
    }
    this.maintenance.root.position.x = this.reducedMotion
      ? 0
      : Math.sin(elapsed * 0.7) * 0.003 + Math.sin(elapsed * 31) * this.shake * 0.012;
    for (let index = 0; index < this.maintenance.handles.sparkAnchors.length; index += 1) {
      const spark = this.maintenance.handles.sparkAnchors[index];
      spark.material.emissiveIntensity = this.reducedMotion
        ? 0.8
        : 0.5 + Math.max(0, Math.sin(elapsed * (7 + index))) * 1.2;
    }

    if (
      this.maintenanceCascadePending
      && this.powerRestoreTarget > 0
      && this.maintenancePoweredSections >= this.powerRestoreTarget
    ) {
      this.maintenanceCascadePending = false;
      if (this.pendingStageId) {
        const pendingStageId = this.pendingStageId;
        this.pendingStageId = null;
        this.#activateStageId(pendingStageId);
      }
    }
  }

  #updateExterior(delta) {
    this.exteriorAnimationElapsed += delta;
    const elapsed = this.exteriorAnimationElapsed;
    this.deployment.handles.fracture.rotation.z = this.reducedMotion ? 0 : Math.sin(elapsed * 2.2) * 0.025;
    this.deployment.handles.stars.position.x = this.reducedMotion ? 0 : Math.sin(elapsed * 0.025) * 0.7;
    if (!this.reducedMotion) this.deployment.handles.serviceTrain.position.z = -202 + (elapsed * 2.35) % 66;
    this.deployment.handles.maintenancePods.forEach((pod, index) => {
      if (pod.userData.baseY === undefined) pod.userData.baseY = pod.position.y;
      if (this.reducedMotion) return;
      pod.position.y = pod.userData.baseY + Math.sin(elapsed * (0.42 + index * 0.06) + index) * 0.75;
      pod.position.x += Math.sin(elapsed * 0.31 + index) * delta * 0.18;
      pod.rotation.y = Math.sin(elapsed * 0.24 + index) * 0.32;
    });
    this.deployment.handles.navigationLights.forEach((light, index) => {
      light.material.emissiveIntensity = this.reducedMotion
        ? 1.1
        : 0.72 + Math.max(0, Math.sin(elapsed * 3.2 - index * 0.7)) * 1.5;
    });
  }
}
