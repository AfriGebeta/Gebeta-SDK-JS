import type { API } from '@gebeta/api';
import { BUILDINGS_3D_LAYER_IDS } from '@gebeta/core';
import { adaptResolution } from './adaptiveResolution';
import { BridgesLayer } from './BridgesLayer';
import { LaneArrowsLayer } from './LaneArrowsLayer';
import { RailwayLayer } from './RailwayLayer';
import { ShadowsLayer } from './ShadowsLayer';
import { SmoothEdgesLayer } from './SmoothEdgesLayer';
import { TreesLayer } from './TreesLayer';
import type { SceneMap } from './frame';

const ARROW_COLORS = { modern: '#ffffff', light: '#ffffff', dark: '#aeb9d0' };

/** `true` and `undefined` mean the defaults. */
function settings<T extends object>(value: boolean | T | undefined): Partial<T> | null {
  if (value === false) return null;
  return typeof value === 'object' ? value : {};
}

/**
 * Everything on the 3D map that a style can't express: 3D trees, sloped bridges, the light rail and
 * painted lane arrows. No three.js; each part is one or two draw calls fed by the map's own tiles.
 *
 * `GebetaMaps` creates it with `buildings3D`, so there is normally no need to use it directly.
 */
export class Map3DScene {
  private readonly map: SceneMap;
  private readonly trees: TreesLayer | null;
  private readonly bridges: BridgesLayer | null;
  private readonly railway: RailwayLayer | null;
  private readonly laneArrows: LaneArrowsLayer | null;
  private readonly shadows: ShadowsLayer | null;
  private readonly smoothEdges: SmoothEdgesLayer;
  private readonly stopAdapting: (() => void) | null = null;

  constructor(map: unknown, options: API.Map.Types.Buildings3DOptions = {}) {
    this.map = map as SceneMap;
    const { theme = 'modern' } = options;
    this.smoothEdges = new SmoothEdgesLayer(this.map);
    const trees = settings(options.trees);
    const bridges = settings(options.bridges);
    const railway = settings(options.railway);
    const laneArrows = settings(options.laneArrows);
    const shadows = settings(options.shadows);
    this.trees = trees && new TreesLayer(this.map, { theme, ...trees });
    this.bridges = bridges && new BridgesLayer(this.map, theme, bridges);
    this.railway = railway && new RailwayLayer(this.map, theme, railway);
    this.laneArrows =
      laneArrows && new LaneArrowsLayer(this.map, { color: ARROW_COLORS[theme], ...laneArrows });
    const casters = [this.trees, this.bridges, this.railway].filter(part => part !== null);
    this.shadows = shadows && new ShadowsLayer(this.map, theme, casters, shadows);
    if (options.adaptiveResolution !== false) this.stopAdapting = adaptResolution(this.map);
    this.map.on('style.load', this.attach);
    // Not isStyleLoaded(): that is false while tiles load, and `style.load` may already have fired.
    this.attach();
  }

  destroy(): void {
    this.stopAdapting?.();
    this.map.off('style.load', this.attach);
    this.parts().forEach(part => part.detach());
  }

  private attach = (): void => {
    const layers = this.map.getStyle()?.layers ?? [];
    const buildings = layers.findIndex(layer => layer.id === BUILDINGS_3D_LAYER_IDS.walls);
    if (buildings === -1) return;
    // setStyle() dropped the old layers; detach() also forgets what they had drawn.
    this.parts().forEach(part => part.detach());
    // Arrows are paint on the road: under the shadows. Trees and bridges share the buildings'
    // depth buffer, so only labels need to come after them.
    const ground = layers.findIndex(layer => layer.id === BUILDINGS_3D_LAYER_IDS.shadow);
    this.laneArrows?.attach(layers[ground === -1 ? buildings : ground].id);
    this.shadows?.attach(layers[buildings].id);
    const above = layers[buildings + 1]?.id;
    this.bridges?.attach(above);
    this.railway?.attach(above);
    this.trees?.attach(above);
    this.smoothEdges.attach(above);
  };

  private parts() {
    return [
      this.trees,
      this.bridges,
      this.railway,
      this.laneArrows,
      this.shadows,
      this.smoothEdges,
    ].filter(part => part !== null);
  }
}
