export function shouldTickWorld({ hidden, modalOpen, controlsAvailable, delta } = {}) {
  return hidden !== true
    && modalOpen !== true
    && controlsAvailable === true
    && Number.isFinite(delta)
    && delta > 0
    && delta <= 0.12;
}

export class WorldStage {
  constructor(orderedZones) {
    this.zones = [...orderedZones];
    this.activeIndex = -1;
    this.activeZone = null;
    this.disposed = false;
    this.zones.forEach((zone) => {
      if (zone.portal) zone.portal.visible = false;
    });
  }

  activate(id) {
    if (this.disposed) return false;
    const nextIndex = this.zones.findIndex((zone) => zone.id === id);
    if (nextIndex < 0) return false;

    this.zones.forEach((zone, index) => {
      const active = index === nextIndex;
      zone.active = active;
      zone.setActive(active);
      zone.setLightsActive(active);
      if (zone.portal) zone.portal.visible = index === nextIndex + 1;
    });
    this.activeIndex = nextIndex;
    this.activeZone = this.zones[nextIndex];
    return true;
  }

  getActiveRoot() {
    return this.activeZone?.root ?? null;
  }

  applyStory(snapshot) {
    this.activeZone?.applyStory(snapshot);
  }

  update(delta, frameContext) {
    if (!Number.isFinite(delta) || delta < 0) return;
    this.activeZone?.update(delta, frameContext);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const portals = new Set();
    this.zones.forEach((zone) => {
      zone.dispose();
      if (!zone.portal || portals.has(zone.portal)) return;
      portals.add(zone.portal);
      zone.portal.visible = false;
      zone.portal.removeFromParent?.();
    });
    this.activeIndex = -1;
    this.activeZone = null;
  }
}
