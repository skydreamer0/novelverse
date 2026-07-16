import { SURFACE_PROFILES, createRendererPolicy } from '../world/SurfaceLibrary.js';

export const QUALITY_PRESETS = Object.freeze({
  low: Object.freeze({ pixelRatio: 1, particles: 0.35, surfaceProfile: SURFACE_PROFILES.low }),
  medium: Object.freeze({ pixelRatio: 1.35, particles: 0.65, surfaceProfile: SURFACE_PROFILES.medium }),
  high: Object.freeze({ pixelRatio: 1.75, particles: 1, surfaceProfile: SURFACE_PROFILES.high }),
});

export function chooseQualityTier({
  force,
  maxTextureSize = 8192,
  hardwareConcurrency = 8,
  devicePixelRatio = 1,
} = {}) {
  if (Object.hasOwn(QUALITY_PRESETS, force)) return force;
  if (maxTextureSize < 8192 || hardwareConcurrency <= 4 || devicePixelRatio > 2.5) return 'low';
  if (hardwareConcurrency < 8 || devicePixelRatio > 1.75) return 'medium';
  return 'high';
}

export class QualityManager {
  constructor(renderer, { force = null } = {}) {
    this.renderer = renderer;
    const gl = renderer.getContext();
    this.tier = chooseQualityTier({
      force,
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      hardwareConcurrency: navigator.hardwareConcurrency ?? 4,
      devicePixelRatio: window.devicePixelRatio ?? 1,
    });
    this.preset = QUALITY_PRESETS[this.tier];
    this.surfaceProfile = this.preset.surfaceProfile;
  }

  apply() {
    const rendererPolicy = createRendererPolicy(this.surfaceProfile);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.pixelRatio));
    this.renderer.outputColorSpace = rendererPolicy.outputColorSpace;
    this.renderer.toneMapping = rendererPolicy.toneMapping;
    this.renderer.toneMappingExposure = rendererPolicy.toneMappingExposure;
    this.renderer.shadowMap.type = rendererPolicy.shadowMapType;
    this.renderer.shadowMap.enabled = this.surfaceProfile.shadows;
    document.documentElement.dataset.quality = this.tier;
    return this.preset;
  }
}
