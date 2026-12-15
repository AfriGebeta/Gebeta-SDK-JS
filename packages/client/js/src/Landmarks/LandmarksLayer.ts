import {
  BackSide,
  Box3,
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
  RepeatWrapping,
  Scene,
  SphereGeometry,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import type { MeshStandardMaterial, Object3D, Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { API } from '@gebeta/api';
import { BUILDINGS_3D_LAYER_IDS, BUILDINGS_3D_SOURCE_ID } from '@gebeta/core';
import { HOTSPOT_DEFAULTS, Hotspots } from './hotspots';
import { makeDrive, poseAt } from './drive';
import type { Drive } from './drive';
import type { HotspotOptions } from './hotspots';
import { drawPicture } from './picture';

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
  /** Shown on its hotspot. Landmarks without a name have none. */
  name?: string;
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
  /**
   * Outlines `[lng, lat][]` of what the model covers. When given, the buildings touching them are
   * flattened instead of those within `replaceRadius`.
   */
  footprints?: [number, number][][];
  /**
   * Ids of exactly the buildings the model replaces. Best: they are known before any tile loads, so
   * the model never overlaps them. Gebeta's own list has them.
   */
  buildings?: Array<string | number>;
  /** Bearing its front faces, for the picture on its hotspot (default: 135, south-east) */
  facing?: number;
  /** URL of a picture for its hotspot, instead of one drawn from the model */
  image?: string;
  /**
   * A route `[lng, lat][]` the model drives along, front first, such as a bus in its lane. It starts
   * over at the beginning when it reaches the end. Where it is depends only on the clock, so every map
   * shows it in the same place. `lngLat` and `bearing` still say where it is before it starts moving
   * (and where SDKs without driving show it). Use with `replaceBuilding: false`.
   */
  path?: [number, number][];
  /** Meters per second along `path` (default 8, about 30 km/h) */
  speed?: number;
  /** Meters along `path` at 00:00 UTC on 1 January 1970: spreads several models over one route (default 0) */
  start?: number;
  /** Meters between its front and rear axles, the points that follow `path` (default 6) */
  wheelbase?: number;
}

export interface LandmarksLayerOptions {
  /** Landmarks to load immediately */
  landmarks?: Landmark[];
  /**
   * URL of a JSON list of landmarks, such as Gebeta's own (`API.Map.Constants.BUILDINGS_3D.MODELS_URL`).
   * Model URLs in it are relative to the list. Each model is downloaded the first time the camera
   * comes near it.
   */
  modelsUrl?: string;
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
  /**
   * Float a round picture with the name over each landmark; a click flies to it (default: false).
   * Pass an object to adjust it.
   */
  hotspots?: boolean | HotspotOptions;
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
    // Dusk, not midnight: the models keep their own colors, a little cooler and dimmer than by day.
    sun: { color: 0xffe9cf, intensity: 1.25 },
    hemisphere: { sky: 0xc3d3f5, ground: 0x4a5878, intensity: 0.75 },
    sky: { zenith: 0x4f6fae, horizon: 0xa9bbdc, ground: 0x566483 },
    reflections: 0.6,
    // Lit interiors behind the curtain wall.
    glow: { color: 0x9cc2ff, intensity: 0.08 },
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
  getCanvasContainer(): HTMLElement;
  getPitch(): number;
  flyTo(options: object): unknown;
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  isSourceLoaded(id: string): boolean;
  areTilesLoaded(): boolean;
  on(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
  triggerRepaint(): void;
  querySourceFeatures(
    sourceId: string,
    options: { sourceLayer: string }
  ): Array<{ id?: string | number; geometry: { type: string; coordinates: unknown } }>;
  getFilter(layerId: string): unknown;
  setFilter(layerId: string, filter: unknown): unknown;
}

interface Placed {
  landmark: Landmark;
  group: Group;
  /** Fine parts, hidden from afar */
  details: Object3D[];
  /** Extruded buildings it replaces */
  buildingIds: Set<string | number>;
  /** Meters above ground of its highest point */
  top: number;
  /** Half of its largest extent, in meters */
  radius: number;
  /** On the map, not just loaded */
  revealed: boolean;
  /** Textures of its scrolling signs (material `marquee`) */
  marquees: Texture[];
  /** Its route, when it drives */
  drive: Drive | null;
}

const EARTH_CIRCUMFERENCE = 40075016.686;
const METERS_PER_DEGREE_LAT = 110574;
const DEFAULT_REPLACE_RADIUS = 25;
/** Landmarks from a list are loaded and drawn from this zoom, within this many meters. */
const MIN_ZOOM = 14.5;
const LOAD_DISTANCE = 3000;
/** Parts thinner than a pixel flicker. Those with a material named `detail` show from this zoom. */
const DETAIL_ZOOM = 17.4;
const DETAIL_MATERIAL = 'detail';
/**
 * A model's dot-matrix signs scroll: the texture of a material named `marquee` slides left one dot
 * (`MARQUEE_DOT` pixels of it) every `MARQUEE_STEP_MS` and wraps round. Only from close by, and only
 * for models within `MARQUEE_DISTANCE` meters of the center of the map, so the map otherwise stays idle.
 */
const MARQUEE_MATERIAL = 'marquee';
const MARQUEE_DOT = 7;
const MARQUEE_STEP_MS = 45;
const MARQUEE_ZOOM = 18.5;
const MARQUEE_DISTANCE = 400;
/** Driving models move from this zoom (below it they are dots), at this many frames per second. */
const DRIVE_ZOOM = 15.5;
const DRIVE_FPS = 30;
const DRIVE_SPEED = 8;
const DRIVE_WHEELBASE = 6;
const RISE_MS = 450;
/**
 * A click on a hotspot flies to where the landmark fills `share` of the map, with its foot `offset`
 * below the middle. Towers come toward the camera and need more room above.
 */
const FLY_TO = {
  flat: { share: 0.5, offset: 0.04 },
  tall: { share: 0.34, offset: 0.3 },
  maxZoom: 19.5,
  pitch: 60,
};
/** Meters between the top of a landmark and the stem of its hotspot */
const HOTSPOT_GAP = 3;
/** Show a model after this long even if tiles are still loading. */
const REVEAL_TIMEOUT_MS = 4000;
const EXTRUSIONS = [
  BUILDINGS_3D_LAYER_IDS.walls,
  BUILDINGS_3D_LAYER_IDS.glass,
  BUILDINGS_3D_LAYER_IDS.roof,
];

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
 * // Gebeta's landmarks
 * new LandmarksLayer(map, { modelsUrl: API.Map.Constants.BUILDINGS_3D.MODELS_URL });
 * // your own
 * new LandmarksLayer(map, {
 *   landmarks: [{ id: 'cbe-hq', url: '/models/cbe-hq.glb', lngLat: [38.75426, 9.01655] }],
 * });
 * ```
 */
export class LandmarksLayer {
  readonly id: string;
  private readonly map: LandmarkMap;
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  /** Listed landmarks that have not been near the camera yet */
  private waiting: Landmark[] = [];
  private readonly placed = new Map<string, Placed>();
  private readonly scene = new Scene();
  private readonly camera = new Camera();
  private renderer: WebGLRenderer | null = null;
  private origin: { x: number; y: number; scale: number } | null = null;
  private destroyed = false;
  /** The building layers' own filters */
  private readonly filters = new Map<string, unknown>();
  private applied = '';
  private readonly sun = new DirectionalLight();
  private readonly hemisphere = new HemisphereLight();
  private environments: Partial<Record<'day' | 'night', Texture>> = {};
  private readonly occludeLabels: boolean;
  private lighting: LandmarkLighting;
  private timeOfDay: 'day' | 'night' = 'day';
  private hotspots: Hotspots | null = null;
  private hotspotOptions: HotspotOptions & typeof HOTSPOT_DEFAULTS = HOTSPOT_DEFAULTS;

  constructor(map: unknown, options: LandmarksLayerOptions = {}) {
    this.map = map as LandmarkMap;
    this.id = options.layerId ?? 'gebeta-landmarks';
    this.lighting = options.lighting ?? 'auto';
    this.occludeLabels = options.occludeLabels ?? true;

    this.sun.position.set(-0.6, 1, 0.4);
    this.scene.add(this.sun, this.hemisphere);

    this.setHotspots(options.hotspots ?? false);

    this.map.on('style.load', this.onStyleLoad);
    this.map.on('idle', this.findReplacedBuildings);
    this.map.on('moveend', this.loadNearby);
    this.map.on('webglcontextrestored', this.dropRenderer);
    // Not isStyleLoaded(): that is false while tiles load, and `style.load` may already have fired.
    if (this.map.getStyle()?.layers) this.attach();

    options.landmarks?.forEach(landmark => void this.add(landmark));
    if (options.modelsUrl) {
      this.load(options.modelsUrl).catch(error => console.warn('[Gebeta] landmarks:', error));
    }
  }

  /** Add the landmarks of a JSON list. Their models are downloaded when the camera comes near. */
  async load(modelsUrl: string): Promise<void> {
    const base = new URL(modelsUrl, window.location.href);
    // Ask every time whether the list changed: the server lets browsers keep files for years.
    const response = await fetch(base.href, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${base.href} returned ${response.status}`);
    const list: Landmark[] = await response.json();
    if (this.destroyed) return;
    this.waiting.push(
      ...list.map(item => ({
        ...item,
        url: new URL(item.url, base).href,
        ...(item.image && { image: new URL(item.image, base).href }),
      }))
    );
    this.loadNearby();
  }

  private loadNearby = (): void => {
    if (this.waiting.length === 0 || this.map.getZoom() < MIN_ZOOM) return;
    const { lng, lat } = this.map.getCenter();
    // a driving model may come from afar: near when its route is
    const isNear = (landmark: Landmark) =>
      (landmark.path ?? [landmark.lngLat]).some(
        point => metersBetween(point, [lng, lat]) < LOAD_DISTANCE
      );
    const near = this.waiting.filter(isNear);
    this.waiting = this.waiting.filter(landmark => !near.includes(landmark));
    if (near.length === 0) return;
    // Together, so the building tiles are filtered once.
    void Promise.all(
      near.map(landmark =>
        this.create(landmark).catch(error => {
          console.warn(`[Gebeta] landmark ${landmark.id}:`, error);
          return null;
        })
      )
    ).then(placed => this.reveal(placed.filter(item => item !== null)));
  };

  /** Load a landmark model and place it. Resolves once the model is on the map. */
  async add(landmark: Landmark): Promise<void> {
    const placed = await this.create(landmark);
    if (placed) await this.reveal([placed]);
  }

  /** Load a model, still invisible. */
  private async create(landmark: Landmark): Promise<Placed | null> {
    this.remove(landmark.id);
    this.origin ??= this.createOrigin(landmark.lngLat);

    const gltf = await this.loader.loadAsync(landmark.url);
    if (this.destroyed) return null;

    const group = new Group();
    group.visible = false;
    group.add(gltf.scene);
    this.position(group, landmark);
    this.scene.add(group);
    const details: Object3D[] = [];
    const marquees: Texture[] = [];
    group.traverse(node => {
      const { material } = node as Mesh;
      if (material && !Array.isArray(material) && material.name === DETAIL_MATERIAL) {
        details.push(node);
      }
      const map = (material as MeshStandardMaterial | undefined)?.map;
      if (material && !Array.isArray(material) && material.name === MARQUEE_MATERIAL && map) {
        map.wrapS = RepeatWrapping;
        map.needsUpdate = true;
        marquees.push(map);
      }
    });
    const box = new Box3().setFromObject(group);
    const size = box.getSize(new Vector3());
    const placed = {
      landmark,
      group,
      details,
      buildingIds: new Set(landmark.buildings),
      top: box.max.y,
      radius: Math.max(size.x, size.y, size.z) / 2,
      revealed: false,
      marquees,
      drive: landmark.path
        ? makeDrive(
            landmark.path,
            landmark.speed ?? DRIVE_SPEED,
            landmark.start ?? 0,
            landmark.wheelbase ?? DRIVE_WHEELBASE
          )
        : null,
    };
    this.drive(placed, Date.now() / 1000);
    this.placed.set(landmark.id, placed);
    this.applyGlow(group);
    return placed;
  }

  /** Swap buildings for models: the models rise once the map under them is there. */
  private async reveal(placed: Placed[]): Promise<void> {
    if (this.destroyed || placed.length === 0) return;
    this.findReplacedBuildings();
    this.applyFilters();
    await this.tilesLoaded();
    if (this.destroyed) return;
    placed.forEach(item => (item.revealed = true));
    this.rise(placed.map(({ group, landmark }) => ({ group, scale: landmark.scale ?? 1 })));
  }

  private rise(models: Array<{ group: Group; scale: number }>): void {
    const start = performance.now();
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / RISE_MS);
      for (const { group, scale } of models) {
        group.visible = true;
        group.scale.y = scale * Math.max(0.01, 1 - (1 - t) ** 3);
      }
      if (t === 1 || this.destroyed) this.map.off('render', step);
      this.map.triggerRepaint();
    };
    this.map.on('render', step);
    step();
  }

  private tilesLoaded(): Promise<void> {
    return new Promise(resolve => {
      const done = () => {
        clearTimeout(timer);
        this.map.off('render', check);
        resolve();
      };
      const check = () => {
        if (this.map.areTilesLoaded()) done();
      };
      const timer = setTimeout(done, REVEAL_TIMEOUT_MS);
      this.map.on('render', check);
      this.map.triggerRepaint();
    });
  }

  /** Remove a landmark and restore the building it replaced. */
  remove(id: string): void {
    this.waiting = this.waiting.filter(landmark => landmark.id !== id);
    const placed = this.placed.get(id);
    if (!placed) return;
    this.scene.remove(placed.group);
    disposeObject(placed.group);
    this.placed.delete(id);
    this.hotspots?.delete(id);
    this.applyFilters();
    this.map.triggerRepaint();
  }

  /** Switch lighting; `auto` follows the map's light or dark theme. */
  setLighting(lighting: LandmarkLighting): void {
    this.lighting = lighting;
    this.updateTimeOfDay();
  }

  /** Show, adjust or hide the hotspots. */
  setHotspots(hotspots: boolean | HotspotOptions): void {
    this.hotspots?.remove();
    this.hotspots = null;
    if (hotspots) {
      this.hotspotOptions = { ...HOTSPOT_DEFAULTS, ...(hotspots === true ? {} : hotspots) };
      this.hotspots = new Hotspots(
        this.map.getCanvasContainer(),
        this.hotspotOptions.size,
        this.onHotspotClick
      );
      this.hotspots.setTimeOfDay(this.timeOfDay);
    }
    this.map.triggerRepaint();
  }

  private onHotspotClick = (id: string): void => {
    const placed = this.placed.get(id);
    if (!placed) return;
    if (this.hotspotOptions.flyTo) {
      const { clientWidth, clientHeight } = this.map.getCanvas();
      const { flat, tall } = FLY_TO;
      const tallness = Math.min(1, placed.top / (2 * placed.radius));
      const share = flat.share + (tall.share - flat.share) * tallness;
      const offset = flat.offset + (tall.offset - flat.offset) * tallness;
      const pixels = Math.min(clientWidth, clientHeight) * share;
      // At zoom 0 the world is 512 pixels wide.
      const metersAtZoom0 = 1 / metersToMercator(placed.landmark.lngLat[1]) / 512;
      const zoom = Math.log2((metersAtZoom0 * pixels) / (2 * placed.radius));
      this.map.flyTo({
        center: placed.landmark.lngLat,
        zoom: Math.min(FLY_TO.maxZoom, zoom),
        pitch: Math.max(FLY_TO.pitch, this.map.getPitch()),
        offset: [0, clientHeight * offset],
      });
    }
    this.hotspotOptions.onClick?.(id);
  };

  /** Draw the picture of one new hotspot per frame: reading it back makes the GPU wait. */
  private addNextHotspot(renderer: WebGLRenderer): void {
    const next = [...this.placed.values()].find(
      ({ landmark, revealed }) => revealed && landmark.name && !this.hotspots!.has(landmark.id)
    );
    if (!next) return;
    const { landmark, group } = next;
    let picture: HTMLElement;
    if (landmark.image) {
      picture = Object.assign(new Image(), { src: landmark.image, alt: '', draggable: false });
    } else {
      const { y } = group.scale;
      group.scale.y = landmark.scale ?? 1; // it may still be rising
      this.showDetails(true);
      renderer.resetState();
      picture = drawPicture(
        renderer,
        this.scene,
        group,
        landmark.facing ?? 135,
        this.hotspotOptions.size * 2
      );
      group.scale.y = y;
    }
    this.hotspots!.add(landmark.id, landmark.name!, picture);
    this.map.triggerRepaint();
  }

  private updateHotspots(): void {
    if (!this.hotspots) return;
    const { minZoom, maxDistance } = this.hotspotOptions;
    if (this.map.getZoom() < Math.max(minZoom, MIN_ZOOM)) {
      this.hotspots.update([]);
      return;
    }
    const { clientWidth, clientHeight } = this.map.getCanvas();
    const { lng, lat } = this.map.getCenter();
    const anchors = [];
    for (const { landmark, group, top, revealed } of this.placed.values()) {
      if (!revealed || metersBetween(landmark.lngLat, [lng, lat]) > maxDistance) continue;
      const point = new Vector4(group.position.x, top + HOTSPOT_GAP, group.position.z, 1);
      point.applyMatrix4(this.camera.projectionMatrix);
      if (point.w <= 0) continue; // behind the camera
      anchors.push({
        id: landmark.id,
        x: ((point.x / point.w + 1) / 2) * clientWidth,
        y: ((1 - point.y / point.w) / 2) * clientHeight,
        depth: point.w,
      });
    }
    this.hotspots.update(anchors);
  }

  private marqueeTimer: ReturnType<typeof setTimeout> | null = null;
  private driveTimer: ReturnType<typeof setTimeout> | null = null;

  private drive({ drive, group }: Placed, seconds: number): void {
    if (!drive) return;
    const pose = poseAt(drive, seconds, point => this.toLocal(point));
    group.position.x = pose.x;
    group.position.z = pose.z;
    group.rotation.y = pose.rotation;
  }

  /**
   * Move the driving models to where the clock says they are. While some are on the map near its
   * center and big enough to see move, ask for the next frame.
   */
  private driveModels(): void {
    const driving = [...this.placed.values()].filter(({ drive }) => drive);
    if (driving.length === 0) return;
    const seconds = Date.now() / 1000;
    driving.forEach(placed => this.drive(placed, seconds));
    if (this.driveTimer || this.map.getZoom() < DRIVE_ZOOM) return;
    const { lng, lat } = this.map.getCenter();
    const [cx, cz] = this.toLocal([lng, lat]);
    const near = driving.some(
      ({ group }) =>
        group.visible && Math.hypot(group.position.x - cx, group.position.z - cz) < LOAD_DISTANCE
    );
    if (!near) return;
    this.driveTimer = setTimeout(() => {
      this.driveTimer = null;
      if (!this.destroyed) this.map.triggerRepaint();
    }, 1000 / DRIVE_FPS);
  }

  /** Move the scrolling signs near the center of the map on to the current dot, and ask for the next frame. */
  private scrollMarquees(): void {
    if (this.marqueeTimer || this.map.getZoom() < MARQUEE_ZOOM) return;
    const center = this.map.getCenter();
    const kx = METERS_PER_DEGREE_LAT * Math.cos((center.lat * Math.PI) / 180);
    const near = [...this.placed.values()].filter(({ marquees, group, landmark }) => {
      if (marquees.length === 0 || !group.visible) return false;
      const dx = (landmark.lngLat[0] - center.lng) * kx;
      const dy = (landmark.lngLat[1] - center.lat) * METERS_PER_DEGREE_LAT;
      return Math.hypot(dx, dy) < MARQUEE_DISTANCE;
    });
    if (near.length === 0) return;
    const now = performance.now();
    const step = Math.floor(now / MARQUEE_STEP_MS);
    near.forEach(({ marquees }) =>
      marquees.forEach(texture => {
        const width = (texture.image as { width?: number } | undefined)?.width ?? 0;
        const steps = Math.max(1, Math.round(width / MARQUEE_DOT));
        texture.offset.x = (step % steps) / steps;
      })
    );
    this.marqueeTimer = setTimeout(
      () => {
        this.marqueeTimer = null;
        if (!this.destroyed) this.map.triggerRepaint();
      },
      MARQUEE_STEP_MS - (now % MARQUEE_STEP_MS)
    );
  }

  /** Remove every landmark, the custom layer and its listeners. */
  destroy(): void {
    this.destroyed = true;
    if (this.marqueeTimer) clearTimeout(this.marqueeTimer);
    this.marqueeTimer = null;
    if (this.driveTimer) clearTimeout(this.driveTimer);
    this.driveTimer = null;
    [...this.placed.keys()].forEach(id => this.remove(id));
    this.map.off('style.load', this.onStyleLoad);
    this.map.off('idle', this.findReplacedBuildings);
    this.map.off('moveend', this.loadNearby);
    this.map.off('webglcontextrestored', this.dropRenderer);
    this.waiting = [];
    this.hotspots?.remove();
    this.hotspots = null;
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    Object.values(this.environments).forEach(texture => texture?.dispose());
    this.renderer?.dispose();
    this.renderer = null;
  }

  /** Everything on the GPU is gone; the next `style.load` creates a new renderer. */
  private dropRenderer = (): void => {
    this.renderer?.dispose();
    this.renderer = null;
    this.environments = {};
  };

  private createOrigin(lngLat: [number, number]) {
    const { x, y } = toMercator(lngLat);
    return { x, y, scale: metersToMercator(lngLat[1]) };
  }

  /** `[east, south]` meters from the layer's origin */
  private toLocal(lngLat: [number, number]): [number, number] {
    const origin = this.origin!;
    const { x, y } = toMercator(lngLat);
    return [(x - origin.x) / origin.scale, (y - origin.y) / origin.scale];
  }

  /** Place a model in the layer's local frame: meters, +X east, +Y up, -Z north. */
  private position(group: Group, landmark: Landmark): void {
    const [east, south] = this.toLocal(landmark.lngLat);
    group.position.set(east, landmark.altitude ?? 0, south);
    group.rotation.y = (-(landmark.bearing ?? 0) * Math.PI) / 180;
    group.scale.setScalar(landmark.scale ?? 1);
  }

  /** setStyle() drops custom layers and filters; put both back before any tile is drawn. */
  private onStyleLoad = (): void => {
    this.filters.clear();
    this.applied = '';
    this.attach();
    this.applyFilters();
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
    if (changed) {
      this.placed.forEach(placed => this.applyGlow(placed.group));
      this.hotspots?.clear(); // drawn again in the new light
      this.hotspots?.setTimeOfDay(next);
    }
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

  private showDetails(visible: boolean): void {
    this.placed.forEach(({ details }) => details.forEach(mesh => (mesh.visible = visible)));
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
        if (this.map.getZoom() < MIN_ZOOM) {
          this.updateHotspots();
          return;
        }
        if (this.hotspots) this.addNextHotspot(this.renderer);
        this.showDetails(this.map.getZoom() >= DETAIL_ZOOM);
        this.scrollMarquees();
        this.driveModels();
        const { x, y, scale } = this.origin;
        const local = new Matrix4()
          .makeTranslation(x, y, 0)
          .scale(new Vector3(scale, -scale, scale))
          .multiply(new Matrix4().makeRotationX(Math.PI / 2));
        this.camera.projectionMatrix = new Matrix4().fromArray(matrix).multiply(local);
        this.renderer.resetState();
        this.renderer.render(this.scene, this.camera);
        this.updateHotspots();
      },
    };
  }

  /**
   * For landmarks that don't list their buildings, look for them in the loaded tiles. Runs on every
   * `idle` because more pieces of a footprint keep arriving as the camera moves.
   */
  private findReplacedBuildings = (): void => {
    const active = [...this.placed.values()].filter(
      ({ landmark }) => landmark.replaceBuilding !== false && !landmark.buildings
    );
    if (active.length === 0 || !this.map.getSource(BUILDINGS_3D_SOURCE_ID)) return;

    const features = this.map.querySourceFeatures(BUILDINGS_3D_SOURCE_ID, {
      sourceLayer: API.Map.Constants.BUILDINGS_3D.SOURCE_LAYER,
    });
    for (const { landmark, buildingIds } of active) {
      const { lngLat, footprints, replaceRadius = DEFAULT_REPLACE_RADIUS } = landmark;
      for (const { id, geometry } of features) {
        if (id == null || buildingIds.has(id)) continue;
        const replaced = footprints
          ? footprints.some(ring => touches(geometry, ring))
          : containsPoint(geometry, lngLat) || distanceToCenter(geometry, lngLat) <= replaceRadius;
        if (replaced) buildingIds.add(id);
      }
    }
    this.applyFilters();
  };

  /**
   * Leave the replaced buildings out of the 3D layers.
   * @returns Whether anything changed, and with it the tiles have to be laid out again.
   */
  private applyFilters(): boolean {
    const ids = [...this.placed.values()].flatMap(({ landmark, buildingIds }) =>
      landmark.replaceBuilding === false ? [] : [...buildingIds]
    );
    const key = ids.join();
    if (key === this.applied) return false;
    this.applied = key;
    for (const layerId of EXTRUSIONS) {
      if (!this.map.getLayer(layerId)) continue;
      if (!this.filters.has(layerId)) this.filters.set(layerId, this.map.getFilter(layerId));
      const own = this.filters.get(layerId);
      const keep = ['!', ['in', ['id'], ['literal', ids]]];
      this.map.setFilter(layerId, ids.length === 0 ? own : own ? ['all', own, keep] : keep);
    }
    return true;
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

function metersBetween(a: [number, number], b: [number, number]): number {
  const metersPerDegreeLng = METERS_PER_DEGREE_LAT * Math.cos((b[1] * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * metersPerDegreeLng, (a[1] - b[1]) * METERS_PER_DEGREE_LAT);
}

/** Does a building reach into an outline, or the outline into the building? */
function touches(
  geometry: { type: string; coordinates: unknown },
  ring: [number, number][]
): boolean {
  const outline = { type: 'Polygon', coordinates: [ring] };
  return (
    outerRings(geometry).some(outer => outer.some(p => containsPoint(outline, [p[0], p[1]]))) ||
    ring.some(p => containsPoint(geometry, p))
  );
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
  return metersBetween([cx, cy], [px, py]);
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
