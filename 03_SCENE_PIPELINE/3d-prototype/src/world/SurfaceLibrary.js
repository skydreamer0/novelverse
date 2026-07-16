import * as THREE from 'three';

export const PMREM_ENVIRONMENT_SIGMA = 0.035;

function freezeProfile(profile) {
  return Object.freeze(profile);
}

export const SURFACE_PROFILES = Object.freeze({
  low: freezeProfile({
    toneMapping: 'aces',
    exposure: 0.84,
    shadows: false,
    shadowType: 'pcf-soft',
    shadowMapSize: 0,
    ao: false,
    bloom: false,
    transmission: false,
    maxAnalyticLights: 4,
    textureSize: 32,
    environmentIntensity: 0.1,
  }),
  medium: freezeProfile({
    toneMapping: 'aces',
    exposure: 0.9,
    shadows: true,
    shadowType: 'pcf-soft',
    shadowMapSize: 768,
    ao: false,
    bloom: false,
    transmission: true,
    maxAnalyticLights: 4,
    textureSize: 64,
    environmentIntensity: 0.14,
  }),
  high: freezeProfile({
    toneMapping: 'aces',
    exposure: 0.94,
    shadows: true,
    shadowType: 'pcf-soft',
    shadowMapSize: 1024,
    ao: true,
    bloom: true,
    transmission: true,
    maxAnalyticLights: 4,
    textureSize: 128,
    environmentIntensity: 0.18,
  }),
});

export const SURFACE_PALETTE = Object.freeze({
  exteriorHull: 0x3c484d,
  hullDark: 0x0c1215,
  hullRib: 0x4e595d,
  oxidizedSteel: 0x523321,
  utilityPipe: 0x665840,
  utilityPipeCold: 0x304751,
  floorGrate: 0x1b2225,
  maintenanceTask: 0xd08a47,
  terminalInstitutional: 0x2e969c,
  marketPurple: 0x653273,
  marketBlue: 0x3295ae,
  marketGlass: 0x526f73,
  exteriorCold: 0x789aa8,
  warmWork: 0xb86f3d,
  fractureCore: 0xd8f7ff,
});

const STRUCTURAL_SURFACES = new Set([
  'hull',
  'hullDark',
  'rib',
  'rust',
  'pipe',
  'pipeCold',
  'grate',
]);

function validateTextureSize(size) {
  if (!Number.isInteger(size) || size <= 0) {
    throw new RangeError('DataTexture size must be a positive integer');
  }
}

function createSeededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function configureDataTexture(texture, { colorSpace, name }) {
  texture.name = name;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 6);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createNoiseDataTexture({ size = 64, seed = 0xd9a11 } = {}) {
  validateTextureSize(size);
  const random = createSeededRandom(seed);
  const data = new Uint8Array(size * size * 4);
  for (let index = 0; index < data.length; index += 4) {
    const scratch = random() < 0.045;
    const grain = scratch ? 188 + Math.floor(random() * 35) : 232 + Math.floor(random() * 24);
    data[index] = grain;
    data[index + 1] = Math.max(0, grain - 3);
    data[index + 2] = Math.max(0, grain - 8);
    data[index + 3] = 255;
  }
  return configureDataTexture(
    new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType),
    { colorSpace: THREE.SRGBColorSpace, name: 'mothership-grime-color' },
  );
}

export function createOrmDataTexture({ size = 64, seed = 0x0a011 } = {}) {
  validateTextureSize(size);
  const random = createSeededRandom(seed);
  const data = new Uint8Array(size * size * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = 220 + Math.floor(random() * 36);
    data[index + 1] = 214 + Math.floor(random() * 42);
    data[index + 2] = 194 + Math.floor(random() * 62);
    data[index + 3] = 255;
  }
  return configureDataTexture(
    new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType),
    { colorSpace: THREE.NoColorSpace, name: 'mothership-orm-data' },
  );
}

export function getSurfaceProfile(tier = 'high') {
  return SURFACE_PROFILES[tier] ?? SURFACE_PROFILES.high;
}

export function createRendererPolicy(profile = SURFACE_PROFILES.high) {
  return {
    outputColorSpace: THREE.SRGBColorSpace,
    toneMapping: profile.toneMapping === 'aces'
      ? THREE.ACESFilmicToneMapping
      : THREE.NoToneMapping,
    toneMappingExposure: profile.exposure,
    shadowMapType: profile.shadowType === 'pcf-soft'
      ? THREE.PCFSoftShadowMap
      : THREE.BasicShadowMap,
  };
}

export function configureShadowForProfile(light, profile = SURFACE_PROFILES.high, {
  mapSize = 1024,
  near = 0.5,
  far = 60,
  left = -12,
  right = 12,
  top = 12,
  bottom = -12,
} = {}) {
  light.castShadow = profile.shadows === true;
  if (!light.castShadow || !light.shadow) return light;

  const constrainedSize = Math.min(1024, profile.shadowMapSize, mapSize);
  light.shadow.mapSize.set(constrainedSize, constrainedSize);
  light.shadow.camera.near = near;
  light.shadow.camera.far = far;
  if ('left' in light.shadow.camera) {
    light.shadow.camera.left = left;
    light.shadow.camera.right = right;
    light.shadow.camera.top = top;
    light.shadow.camera.bottom = bottom;
  }
  light.shadow.bias = -0.00025;
  light.shadow.normalBias = 0.025;
  light.shadow.camera.updateProjectionMatrix();
  return light;
}

function createAuthoredEnvironmentScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030609);
  const resources = [];
  const addPanel = ({ color, position, scale }) => {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
    const panel = new THREE.Mesh(geometry, material);
    panel.position.fromArray(position);
    panel.scale.fromArray(scale);
    panel.lookAt(0, 0, 0);
    scene.add(panel);
    resources.push(geometry, material);
  };
  addPanel({ color: 0x28434c, position: [-5, 3, -6], scale: [3.5, 0.75, 1] });
  addPanel({ color: 0x5b321f, position: [5, -2, 4], scale: [1.8, 0.35, 1] });
  return { scene, resources };
}

export class SurfaceLibrary {
  constructor(tier = 'high') {
    this.tier = Object.hasOwn(SURFACE_PROFILES, tier) ? tier : 'high';
    this.profile = SURFACE_PROFILES[this.tier];
    this.palette = SURFACE_PALETTE;
    this.disposed = false;
    this.environment = null;
    this.ownedResources = new Set();
    this.grimeTexture = createNoiseDataTexture({ size: this.profile.textureSize });
    this.ormTexture = createOrmDataTexture({ size: this.profile.textureSize });
    this.ownedResources.add(this.grimeTexture);
    this.ownedResources.add(this.ormTexture);
  }

  decorateMaterial(semantic, material) {
    if (!STRUCTURAL_SURFACES.has(semantic) || !material) return material;
    material.map = this.grimeTexture;
    if ('roughnessMap' in material) material.roughnessMap = this.ormTexture;
    if ('metalnessMap' in material) material.metalnessMap = this.ormTexture;
    this.applyEnvironmentIntensity(material);
    material.userData.surfaceSemantic = semantic;
    material.needsUpdate = true;
    return material;
  }

  applyEnvironmentIntensity(material) {
    if (material && 'envMapIntensity' in material) {
      material.envMapIntensity = this.profile.environmentIntensity;
    }
    return material;
  }

  ownEnvironmentTarget(target) {
    if (!target) return null;
    if (this.disposed) {
      target.dispose?.();
      return null;
    }
    this.ownedResources.add(target);
    this.environment = target.texture ?? null;
    if (this.environment) this.environment.name = 'mothership-reflection-environment';
    return this.environment;
  }

  createEnvironment(renderer) {
    if (this.disposed || this.environment) return this.environment;
    if (!renderer?.isWebGLRenderer || typeof renderer.getContext !== 'function') return null;

    const { scene, resources } = createAuthoredEnvironmentScene();
    const generator = new THREE.PMREMGenerator(renderer);
    let target;
    try {
      generator.compileCubemapShader();
      target = generator.fromScene(scene, PMREM_ENVIRONMENT_SIGMA, 0.1, 24);
    } finally {
      generator.dispose();
      resources.forEach((resource) => resource.dispose());
    }
    return this.ownEnvironmentTarget(target);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.ownedResources.forEach((resource) => resource.dispose?.());
    this.ownedResources.clear();
    this.environment = null;
  }
}
