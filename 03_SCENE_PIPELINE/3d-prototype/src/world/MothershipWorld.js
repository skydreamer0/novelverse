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
import { setFractureReducedMotion, updateFractureWound } from './FractureMaterial.js';
import { shouldTickWorld, WorldStage } from './WorldStage.js';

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
  maintenanceClearance: 4,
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
    this.powerRestoreTarget = 0;
    this.revealSnapshot = null;
    this.reducedMotion = reducedMotion === true;
    this.interiorFogDensity = this.scene.fog?.density ?? 0.018;

    this.maintenance = this.#add(buildMaintenanceBay(this.materials, this.resourcePool));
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

  activateStage(beat) {
    const stageId = STAGE_BY_BEAT[beat];
    if (!stageId || this.disposed) return false;
    this.#handoffAirlock(stageId);
    return this.worldStage.activate(stageId);
  }

  #handoffAirlock(stageId) {
    const airlock = this.deployment.handles.airlock;
    const nextParent = stageId === 'exterior' ? this.exterior.root : this.deployment.root;
    if (airlock.parent !== nextParent) nextParent.attach(airlock);
  }

  getActiveStageRoot() {
    return this.worldStage.getActiveRoot();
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
    this.revealSnapshot = snapshot;
    if (this.scene.fog && 'density' in this.scene.fog) {
      this.scene.fog.density = THREE.MathUtils.lerp(this.interiorFogDensity, 0.0018, snapshot.vacuumMix);
    }
    const handles = this.deployment.handles;
    handles.door.position.y = snapshot.doorOpen * 8.6;
    handles.pressureFog.forEach((fog, index) => {
      fog.material.opacity = snapshot.pressureFog * (0.1 + index * 0.035);
      fog.scale.x = 0.85 + snapshot.vacuumMix * (1.8 + index * 0.25);
      fog.position.z = -0.65 - snapshot.vacuumMix * (1.5 + index * 0.55);
    });
    handles.warningLights.forEach((light, index) => {
      const warningPulse = this.reducedMotion
        ? 1.1
        : 0.35 + Math.max(0, Math.sin(snapshot.elapsed * 8 - index * 0.55)) * 2.8;
      light.material.emissiveIntensity = snapshot.doorOpen < 1 ? warningPulse : 0.18;
    });

    const litCount = Math.floor(snapshot.d9PowerProgress * handles.d9PowerBand.length);
    handles.d9PowerBand.forEach((light, index) => {
      const unstable = snapshot.powerStability < 0.8 && !this.reducedMotion
        ? Math.max(0.08, Math.sin(snapshot.elapsed * (9 + index * 0.17) - index) * 0.5 + 0.5)
        : 1;
      light.material.emissiveIntensity = index < litCount ? (1.4 + snapshot.powerStability * 2.1) * unstable : 0.025;
    });
    handles.workLights.forEach((light, index) => {
      light.intensity = snapshot.hullExposure * (240 + index * 55);
    });

    updateFractureWound(handles.fractureWound, {
      time: snapshot.elapsed,
      intensity: snapshot.fractureIntensity,
      spotlightBend: snapshot.spotlightBend,
    });
    handles.fracture.scale.setScalar(0.72 + snapshot.fractureIntensity * 0.28);
    const fractureTarget = this.interactables.find((item) => item.id === 'fracture');
    if (fractureTarget) fractureTarget.enabled = snapshot.traversalOpen;
  }

  setReducedMotion(reducedMotion) {
    this.reducedMotion = reducedMotion === true;
    setFractureReducedMotion(this.deployment.handles.fractureWound, this.reducedMotion);
  }

  applyMaintenance(snapshot) {
    const feedback = deriveMaintenanceFeedback(this.maintenanceSnapshot ?? {}, snapshot);
    this.maintenanceSnapshot = snapshot;
    if (feedback.blackout) this.maintenanceBlackout = 1;
    if (feedback.fogBurst) this.maintenanceFog = 1;
    if (feedback.cameraImpulse) this.shake = Math.max(this.shake, feedback.cameraImpulse);
    if (feedback.events.includes('power-cascade')) {
      this.powerRestoreTarget = feedback.powerSections;
      this.maintenanceCascadeElapsed = 0;
    }

    const byId = Object.fromEntries(this.interactables.map((item) => [item.id, item]));
    for (const id of ['cable-a', 'cable-b', 'cable-c']) {
      if (byId[id]) byId[id].enabled = snapshot.phase === 'locate' && !feedback.excludedCables.includes(id);
    }
    if (byId.joint) byId.joint.enabled = snapshot.phase === 'weld';
    if (byId.valve) byId.valve.enabled = snapshot.phase === 'valve';

    this.maintenance.handles.weldSeam.material.emissiveIntensity = 0.25 + feedback.weldHeat * 4;
    this.maintenance.handles.weldSeam.scale.x = 0.25 + feedback.weldProgress * 0.75;
    this.maintenance.handles.valvePivot.rotation.z = -feedback.valveProgress * Math.PI * 0.72;
    this.maintenance.handles.gaugeNeedle.rotation.z = -1.15 + feedback.valveResistance * 2.3;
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
    this.maintenanceCascadeElapsed += delta;
    const powered = Math.min(this.powerRestoreTarget, Math.floor(this.maintenanceCascadeElapsed * 2.4) + 1);
    this.maintenance.handles.powerChain.forEach((light, index) => {
      light.material.emissiveIntensity = index < powered ? 2.4 : 0.08;
    });
    this.maintenance.handles.fogPlanes.forEach((fog, index) => {
      fog.material.opacity = this.maintenanceFog * (0.08 + index * 0.012);
      if (!this.reducedMotion) fog.position.y += delta * (0.18 + index * 0.01);
      if (fog.position.y > 4.2) fog.position.y = 0.45;
    });
    this.maintenance.handles.fanBlades.forEach((fan, index) => {
      const running = this.powerRestoreTarget > index % 3 ? 1 : 0.08;
      if (!this.reducedMotion) fan.rotation.z += delta * running * (1.2 + index * 0.15);
    });
    this.maintenance.root.position.x = this.reducedMotion
      ? 0
      : Math.sin(elapsed * 0.7) * 0.003 + Math.sin(elapsed * 31) * this.shake * 0.012;
    this.maintenance.handles.sparkAnchors.forEach((spark, index) => {
      spark.material.emissiveIntensity = this.reducedMotion
        ? 0.8
        : 0.5 + Math.max(0, Math.sin(elapsed * (7 + index))) * 1.2;
    });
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
