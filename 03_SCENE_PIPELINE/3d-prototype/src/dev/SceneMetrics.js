function geometryTriangleCount(geometry) {
  const elementCount = geometry?.index?.count ?? geometry?.attributes?.position?.count ?? 0;
  return elementCount / 3;
}

function materialsOf(object) {
  if (Array.isArray(object?.material)) return object.material.filter(Boolean);
  return object?.material ? [object.material] : [];
}

export function collectSceneMetrics(root) {
  const metrics = {
    meshes: 0,
    instancedMeshes: 0,
    points: 0,
    lights: 0,
    transparentObjects: 0,
    uniqueGeometries: 0,
    uniqueMaterials: 0,
    triangles: 0,
  };
  const geometries = new Set();
  const materials = new Set();

  root?.traverse?.((object) => {
    if (object.isLight) metrics.lights += 1;
    if (object.isPoints) metrics.points += 1;

    const isRenderable = object.isMesh || object.isPoints;
    if (!isRenderable) return;

    if (object.geometry) geometries.add(object.geometry);
    const objectMaterials = materialsOf(object);
    objectMaterials.forEach((material) => materials.add(material));
    if (objectMaterials.some((material) => material.transparent === true)) {
      metrics.transparentObjects += 1;
    }

    if (!object.isMesh) return;
    metrics.meshes += 1;
    const instanceCount = object.isInstancedMesh ? Math.max(0, object.count ?? 0) : 1;
    if (object.isInstancedMesh) metrics.instancedMeshes += 1;
    metrics.triangles += geometryTriangleCount(object.geometry) * instanceCount;
  });

  metrics.uniqueGeometries = geometries.size;
  metrics.uniqueMaterials = materials.size;
  metrics.triangles = Math.round(metrics.triangles);
  return metrics;
}

export function sampleRendererInfo(renderer, activeLights = 0) {
  const info = renderer?.info ?? {};
  const render = info.render ?? {};
  return {
    calls: render.calls ?? 0,
    triangles: render.triangles ?? 0,
    points: render.points ?? 0,
    lines: render.lines ?? 0,
    programs: info.programs?.length ?? 0,
    memory: { ...(info.memory ?? {}) },
    activeLights,
  };
}

function isAnalyticLight(object) {
  return object.isDirectionalLight
    || object.isPointLight
    || object.isSpotLight
    || object.isRectAreaLight;
}

export function countActiveAnalyticLights(root, camera = null) {
  let count = 0;
  root?.traverse?.((object) => {
    if (!isAnalyticLight(object)) return;
    if (camera?.layers && !object.layers?.test?.(camera.layers)) return;
    let current = object;
    while (current) {
      if (!current.visible) return;
      if (current === root) break;
      current = current.parent;
    }
    count += 1;
  });
  return count;
}

export function createSceneMetricsSampler(root, { refreshIntervalMs = 1000 } = {}) {
  const interval = Number.isFinite(refreshIntervalMs) && refreshIntervalMs > 0
    ? refreshIntervalMs
    : 1000;
  let cached = null;
  let lastRefresh = 0;

  return (nowMs = 0, camera = null) => {
    const timestamp = Number.isFinite(nowMs) ? nowMs : 0;
    const elapsed = timestamp - lastRefresh;
    if (cached === null || elapsed < 0 || elapsed >= interval) {
      cached = {
        graph: collectSceneMetrics(root),
        activeLights: countActiveAnalyticLights(root, camera),
      };
      lastRefresh = timestamp;
    }
    return cached;
  };
}
