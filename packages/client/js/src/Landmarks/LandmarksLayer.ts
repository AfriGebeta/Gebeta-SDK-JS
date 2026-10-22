import {
  BackSide,
  BufferAttribute,
  Camera,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { MeshStandardMaterial, Object3D, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { API } from '@gebeta/api';
import {
  BUILDINGS_3D_LAYER_IDS,
  BUILDINGS_3D_SOURCE_ID,
  LANDMARK_FEATURE_STATE,
} from '@gebeta/core';

/**
 * A hand-made 3D model placed on the map, the way Mapbox renders landmark towers.
 *
 * Models are glTF binary (`.glb`) in meters, +Y up, with the origin at the center of the
 * building's ground floor. Glass reads best with a low-roughness, high-metalness material:
 * the layer lights models with a sky environment so those surfaces pick up reflections.
 */
export interface Landmark {
  /** Unique id, used by `remove()` */
  id: string;
  /** URL of the `.glb` model */
  url: string;
  /** Where the model's origin goes, `[lng, lat]` */
  lngLat: [number, number];
  /** Rotation in degrees clockwise from north (default: 0) */
  bearing?: number;
  /** Uniform scale applied to the model (default: 1) */
  scale?: number;
  /** Meters above ground (default: 0) */
  altitude?: number;
  /** Flatten the 3D buildings the model stands in for (default: true) */
  replaceBuilding?: boolean;
  /**
   * Buildings whose footprint contains `lngLat`, or whose center lies within this many meters
   * of it, are flattened (default: 25). Satellite-derived footprints rarely line up exactly with
   * the model, and large towers are often split into several pieces.
   */
  replaceRadius?: number;
}

export interface LandmarksLayerOptions {
  /** Landmarks to load immediately */
  landmarks?: Landmark[];
  /** Custom layer id (default: 'gebeta-landmarks') */
  layerId?: string;
  /**
   * Day or night lighting. `auto` (default) follows the map: a dark background, as with
   * `buildings3D: { theme: 'dark' }`, switches to night.
   */
  lighting?: LandmarkLighting;
  /**
   * Draw landmarks over map labels, so labels on the ground behind a tower don't show through
   * it (default: true). Labels in front of a tower sit lower on screen and stay visible.
   */
  occludeLabels?: boolean;
}

export type LandmarkLighting = 'auto' | 'day' | 'night';

/** Light rig and reflections for one time of day. */
const LIGHTING = {
  day: {
    sun: { color: 0xfff6ea, intensity: 1.5 },
    hemisphere: { sky: 0xdfeeff, ground: 0xd6cdbf, intensity: 0.8 },
    sky: { zenith: 0x6fa8e6, horizon: 0xe4eef8, ground: 0xcfc5b6 },
    reflections: 0.9,
    // Glass glow: none by day.
    glow: { color: 0x000000, intensity: 0 },
  },
  night: {
    sun: { color: 0x9fb4e0, intensity: 0.35 },
    hemisphere: { sky: 0x34466a, ground: 0x151d2c, intensity: 0.35 },
    sky: { zenith: 0x0b1222, horizon: 0x2c3d60, ground: 0x151d2c },
    reflections: 0.7,
    // Lit interiors behind the curtain wall, like towers at night.
    glow: { color: 0x9cc2ff, intensity: 0.45 },
  },
} as const;

/** The maplibre-gl `Map` surface this layer needs. */
interface LandmarkMap {
  addLayer(layer: object, beforeId?: string): unknown;
  getLayer(id: string): unknown;
  removeLayer(id: string): unknown;
  getStyle():
    | { layers?: { id: string; type?: string; paint?: Record<string, unknown> }[] }
    | undefined;
  getSource(id: string): unknown;
  getCanvas(): HTMLCanvasElement;
  isStyleLoaded(): boolean | void;
  on(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
  triggerRepaint(): void;
  querySourceFeatures(
    sourceId: string,
    options: { sourceLayer: string }
  ): Array<{ id?: string | number; geometry: { type: string; coordinates: unknown } }>;
  setFeatureState(
    feature: { source: string; sourceLayer: string; id: string | number },
    state: Record<string, unknown>
  ): void;
}

interface Placed {
  landmark: Landmark;
  group: Group;
  /** Extruded buildings hidden for this landmark */
  buildingIds: Set<string | number>;
}

const EARTH_CIRCUMFERENCE = 40075016.686;
const METERS_PER_DEGREE_LAT = 110574;
const DEFAULT_REPLACE_RADIUS = 25;

function toMercator([lng, lat]: [number, number]): { x: number; y: number } {
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: (lng + 180) / 360,
    y: 0.5 - (0.25 * Math.log((1 + sin) / (1 - sin))) / Math.PI,
  };
}

function metersToMercator(lat: number): number {
  return 1 / (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180));
}

/**
 * Renders glTF landmark models in the same depth buffer as the 3D buildings, so models and
 * extrusions occlude each other correctly, and hides the generic extrusion under each model.
 *
 * Requires `three` (optional peer dependency) and works best with `buildings3D` enabled.
 *
 * @example
 * ```ts
 * import { LandmarksLayer } from '@gebeta/js/landmarks';
 *
 * const map = sdk.init({ container: 'map', buildings3D: true });
 * const landmarks = new LandmarksLayer(map, {
 *   landmarks: [{ id: 'cbe-hq', url: '/models/cbe-hq.glb', lngLat: [38.75426, 9.01655] }],
 * });
 * ```
 */
export class LandmarksLayer {
  readonly id: string;
  private readonly map: LandmarkMap;
  private readonly loader = new GLTFLoader();
  private readonly placed = new Map<string, Placed>();
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private renderer: WebGLRenderer | null = null;
  private origin: { x: number; y: number; scale: number } | null = null;
  private destroyed = false;
  private readonly sun = new DirectionalLight();
  private readonly hemisphere = new HemisphereLight();
  private readonly environments: Partial<Record<'day' | 'night', Texture>> = {};
  private readonly occludeLabels: boolean;
  private lighting: LandmarkLighting;
  private timeOfDay: 'day' | 'night' = 'day';

  constructor(map: unknown, options: LandmarksLayerOptions = {}) {
    this.map = map as LandmarkMap;
    this.id = options.layerId ?? 'gebeta-landmarks';
    this.lighting = options.lighting ?? 'auto';
    this.occludeLabels = options.occludeLabels ?? true;

    this.sun.position.set(-0.6, 1, 0.4);
    this.scene.add(this.sun, this.hemisphere);

    this.map.on('style.load', this.onStyleLoad);
    this.map.on('idle', this.hideReplacedBuildings);
    if (this.map.isStyleLoaded()) this.attach();

    options.landmarks?.forEach(landmark => void this.add(landmark));
  }

  /** Load a landmark model and place it. Resolves once the model is on the map. */
  async add(landmark: Landmark): Promise<void> {
    this.remove(landmark.id);
    this.origin ??= this.createOrigin(landmark.lngLat);

    const gltf = await this.loader.loadAsync(landmark.url);
    if (this.destroyed) return;

    const group = new Group();
    group.add(gltf.scene);
    this.position(group, landmark);
    this.scene.add(group);
    this.placed.set(landmark.id, { landmark, group, buildingIds: new Set() });
    this.applyGlow(group);
    this.hideReplacedBuildings();
    this.map.triggerRepaint();
  }

  /** Remove a landmark and restore the building it replaced. */
  remove(id: string): void {
    const placed = this.placed.get(id);
    if (!placed) return;
    this.scene.remove(placed.group);
    disposeObject(placed.group);
    placed.buildingIds.forEach(id => this.setBuildingHidden(id, false));
    this.placed.delete(id);
    this.map.triggerRepaint();
  }

  /** Switch lighting; `auto` follows the map's light or dark theme. */
  setLighting(lighting: LandmarkLighting): void {
    this.lighting = lighting;
    this.updateTimeOfDay();
  }

  /** Remove every landmark, the custom layer and its listeners. */
  destroy(): void {
    this.destroyed = true;
    [...this.placed.keys()].forEach(id => this.remove(id));
    this.map.off('style.load', this.onStyleLoad);
    this.map.off('idle', this.hideReplacedBuildings);
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    Object.values(this.environments).forEach(texture => texture?.dispose());
    this.renderer?.dispose();
    this.renderer = null;
  }

  private createOrigin(lngLat: [number, number]) {
    const { x, y } = toMercator(lngLat);
    return { x, y, scale: metersToMercator(lngLat[1]) };
  }

  /** Place a model in the layer's local frame: meters, +X east, +Y up, -Z north. */
  private position(group: Group, landmark: Landmark): void {
    const origin = this.origin!;
    const { x, y } = toMercator(landmark.lngLat);
    const east = (x - origin.x) / origin.scale;
    const south = (y - origin.y) / origin.scale;
    group.position.set(east, landmark.altitude ?? 0, south);
    group.rotation.y = (-(landmark.bearing ?? 0) * Math.PI) / 180;
    group.scale.setScalar(landmark.scale ?? 1);
  }

  /** setStyle() drops custom layers and feature state; put both back. */
  private onStyleLoad = (): void => {
    this.placed.forEach(placed => placed.buildingIds.clear());
    this.attach();
    this.hideReplacedBuildings();
  };

  private attach(): void {
    if (this.map.getLayer(this.id)) return;
    // Appended last, the models are drawn over labels; depth testing against the extrusions
    // still hides them behind nearer buildings.
    this.map.addLayer(
      this.customLayer(),
      this.occludeLabels ? undefined : this.labelsAboveBuildings()
    );
    this.updateTimeOfDay();
  }

  /** Resolve `auto` from the style's background brightness and restyle if it changed. */
  private updateTimeOfDay(): void {
    const next = this.lighting === 'auto' ? this.styleTimeOfDay() : this.lighting;
    const changed = next !== this.timeOfDay;
    this.timeOfDay = next;

    const rig = LIGHTING[next];
    this.sun.color.setHex(rig.sun.color);
    this.sun.intensity = rig.sun.intensity;
    this.hemisphere.color.setHex(rig.hemisphere.sky);
    this.hemisphere.groundColor.setHex(rig.hemisphere.ground);
    this.hemisphere.intensity = rig.hemisphere.intensity;
    this.scene.environment = this.environments[next] ?? null;
    this.scene.environmentIntensity = rig.reflections;
    if (changed) this.placed.forEach(placed => this.applyGlow(placed.group));
    this.map.triggerRepaint();
  }

  private styleTimeOfDay(): 'day' | 'night' {
    const background = this.map.getStyle()?.layers?.find(layer => layer.type === 'background');
    const color = background?.paint?.['background-color'];
    if (typeof color !== 'string') return 'day';
    try {
      const { r, g, b } = new Color().setStyle(color);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.15 ? 'night' : 'day';
    } catch {
      return 'day';
    }
  }

  /** Glass (metallic) surfaces glow at night like lit floors behind a curtain wall. */
  private applyGlow(root: Object3D): void {
    const { color, intensity } = LIGHTING[this.timeOfDay].glow;
    root.traverse(node => {
      const materials = (node as Mesh).material;
      for (const material of Array.isArray(materials) ? materials : [materials]) {
        const standard = material as MeshStandardMaterial | undefined;
        if (!standard?.isMeshStandardMaterial || standard.metalness < 0.3) continue;
        standard.emissive.setHex(color);
        standard.emissiveIntensity = intensity;
      }
    });
  }

  /** First layer after the 3D buildings, so labels stay on top of the models. */
  private labelsAboveBuildings(): string | undefined {
    const layers = this.map.getStyle()?.layers ?? [];
    const extrusionIds: string[] = Object.values(BUILDINGS_3D_LAYER_IDS);
    let last = -1;
    layers.forEach((layer, i) => {
      if (extrusionIds.includes(layer.id)) last = i;
    });
    if (last !== -1) return layers[last + 1]?.id;
    return layers.find(layer => (layer as { type?: string }).type === 'symbol')?.id;
  }

  private customLayer() {
    return {
      id: this.id,
      type: 'custom',
      renderingMode: '3d',
      onAdd: (_map: unknown, gl: WebGLRenderingContext) => {
        if (this.renderer) return;
        this.renderer = new WebGLRenderer({
          canvas: this.map.getCanvas(),
          context: gl,
          antialias: true,
        });
        this.renderer.autoClear = false;
        const pmrem = new PMREMGenerator(this.renderer);
        this.environments.day = pmrem.fromScene(
          createSkyEnvironment(LIGHTING.day.sky),
          0.02
        ).texture;
        this.environments.night = pmrem.fromScene(
          createSkyEnvironment(LIGHTING.night.sky),
          0.02
        ).texture;
        pmrem.dispose();
        this.updateTimeOfDay();
      },
      render: (_gl: WebGLRenderingContext, matrix: number[]) => {
        if (!this.renderer || !this.origin || this.placed.size === 0) return;
        const { x, y, scale } = this.origin;
        const local = new Matrix4()
          .makeTranslation(x, y, 0)
          .scale(new Vector3(scale, -scale, scale))
          .multiply(new Matrix4().makeRotationX(Math.PI / 2));
        this.camera.projectionMatrix = new Matrix4().fromArray(matrix).multiply(local);
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);
      },
    };
  }

  /**
   * Flatten the extruded buildings under each landmark. Runs on every `idle` because tiles,
   * and with them more pieces of a footprint, keep arriving as the camera moves.
   */
  private hideReplacedBuildings = (): void => {
    const active = [...this.placed.values()].filter(p => p.landmark.replaceBuilding !== false);
    if (active.length === 0 || !this.map.getSource(BUILDINGS_3D_SOURCE_ID)) return;

    const features = this.map.querySourceFeatures(BUILDINGS_3D_SOURCE_ID, {
      sourceLayer: API.Map.Constants.BUILDINGS_3D.SOURCE_LAYER,
    });
    for (const placed of active) {
      const { lngLat, replaceRadius = DEFAULT_REPLACE_RADIUS } = placed.landmark;
      for (const feature of features) {
        if (feature.id == null || placed.buildingIds.has(feature.id)) continue;
        if (
          containsPoint(feature.geometry, lngLat) ||
          distanceToCenter(feature.geometry, lngLat) <= replaceRadius
        ) {
          placed.buildingIds.add(feature.id);
          this.setBuildingHidden(feature.id, true);
        }
      }
    }
  };

  private setBuildingHidden(id: string | number, hidden: boolean): void {
    if (!this.map.getSource(BUILDINGS_3D_SOURCE_ID)) return;
    this.map.setFeatureState(
      {
        source: BUILDINGS_3D_SOURCE_ID,
        sourceLayer: API.Map.Constants.BUILDINGS_3D.SOURCE_LAYER,
        id,
      },
      { [LANDMARK_FEATURE_STATE]: hidden }
    );
  }
}

/**
 * Reflection environment: blue sky overhead, pale horizon, warm ground. Glass reflects mostly
 * sky at the steep angles a map camera sees towers from, which is what makes it read blue.
 */
function createSkyEnvironment(colors: { zenith: number; horizon: number; ground: number }): Scene {
  const geometry = new SphereGeometry(1, 48, 24);
  const position = geometry.getAttribute('position');
  const vertexColors = new Float32Array(position.count * 3);
  const zenith = new Color(colors.zenith);
  const horizon = new Color(colors.horizon);
  const ground = new Color(colors.ground);
  const color = new Color();
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y >= 0) color.copy(horizon).lerp(zenith, Math.pow(y, 0.6));
    else color.copy(horizon).lerp(ground, Math.min(1, -y * 4));
    color.toArray(vertexColors, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(vertexColors, 3));
  const sky = new Scene();
  sky.add(new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true, side: BackSide })));
  return sky;
}

function outerRings(geometry: { type: string; coordinates: unknown }): number[][][] {
  if (geometry.type === 'Polygon') return [(geometry.coordinates as number[][][])[0]];
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates as number[][][][]).map(polygon => polygon[0]);
  }
  return [];
}

/** Meters from `point` to the bounding-box center of a footprint's outer rings. */
function distanceToCenter(
  geometry: { type: string; coordinates: unknown },
  [px, py]: [number, number]
): number {
  const coords = outerRings(geometry).flat();
  if (coords.length === 0) return Infinity;
  const xs = coords.map(c => c[0]);
  const ys = coords.map(c => c[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const metersPerDegreeLng = METERS_PER_DEGREE_LAT * Math.cos((py * Math.PI) / 180);
  return Math.hypot((cx - px) * metersPerDegreeLng, (cy - py) * METERS_PER_DEGREE_LAT);
}

function containsPoint(
  geometry: { type: string; coordinates: unknown },
  [px, py]: [number, number]
): boolean {
  const polygons =
    geometry.type === 'Polygon'
      ? [geometry.coordinates as number[][][]]
      : geometry.type === 'MultiPolygon'
        ? (geometry.coordinates as number[][][][])
        : [];
  return polygons.some(rings => {
    // Even-odd rule across outer ring and holes.
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  });
}

function disposeObject(root: Object3D): void {
  root.traverse(node => {
    const mesh = node as Object3D & {
      geometry?: { dispose(): void };
      material?: { dispose(): void } | { dispose(): void }[];
    };
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach(material => material?.dispose());
  });
}
