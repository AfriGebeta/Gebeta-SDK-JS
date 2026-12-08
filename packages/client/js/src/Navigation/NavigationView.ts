import maplibre from 'maplibre-gl';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import {
  NAVIGATION_VIEW_DEFAULTS,
  RouteFollower,
  maneuverArrow,
  maneuverStreet,
  navigationAnchors,
  navigationRouteWidth,
  navigationZoom,
  turn,
} from '@gebeta/core';
import type { RoutePose } from '@gebeta/core';
import type { API } from '@gebeta/api';
import type { BridgesLayer } from '../Map3D/BridgesLayer';
import { heightOnBridge } from '../Map3D/routeOnBridges';
import type { BridgeSpan } from '../Map3D/routeOnBridges';
import { ROUTE_LAYER_ID } from '../Directions/constants';
import { createRoadNameElement, createTurnFlagElement, createVehicleElement } from './vehicle';

type LngLat = [number, number];
type RouteData = API.Routing.Types.RouteData;
type ViewOptions = API.Navigation.Types.ViewOptions;

export const NAVIGATION_LAYER_IDS = {
  outline: 'gebeta-navigation-outline',
  route: 'gebeta-navigation-route',
  passed: 'gebeta-navigation-passed',
  arrow: 'gebeta-navigation-arrow',
  arrowHead: 'gebeta-navigation-arrow-head',
  hidden: 'gebeta-navigation-route-hidden',
} as const;
/** The route itself seldom changes; what is around the vehicle changes every few meters. */
const SOURCES = { route: 'gebeta-navigation-route', vehicle: 'gebeta-navigation-vehicle' } as const;
type Part = 'route' | 'hidden' | 'passed' | 'arrow';

/** Milliseconds to fly from wherever the camera is to the vehicle. */
const ENTER_MS = 1400;
/** Only this much of the driven route can be behind the vehicle and still on screen. */
const PASSED_METERS = 500;
const FLAG_METERS = 500;
const POI = /^(poi-|office-labels)/;
/** Details a driver doesn't need, and which cost the most time per frame. */
const DETAIL =
  /^(gebeta-lane-arrow-|highway-name-(minor|path)|boundary-|admin-|place-(?!suburb)|landcover-glacier)/;

interface Camera {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
  /** Top padding in pixels: moves the vehicle towards the bottom of the screen */
  top: number;
}

/**
 * What the driver sees: the route as a ribbon on the road, the vehicle lying on it, and a camera
 * that glides along behind. Redraws only while something moves.
 */
export class NavigationView {
  private readonly options: Required<ViewOptions>;
  private follower: RouteFollower;
  private readonly vehicle: Marker;
  private readonly roadName: Marker;
  private readonly flag: Marker;
  private spans: BridgeSpan[] = [];
  private bridges: BridgesLayer | null = null;
  private bridgesVersion: unknown = null;
  private following = true;
  private held: { x: number; y: number } | null = null;
  private frameId = 0;
  private lastFrame = 0;
  private smoothed: { bearing: number; zoom: number } | null = null;
  private entering: { from: Camera; start: number } | null = null;
  private passedAt = -Infinity;
  private shownManeuver = -1;
  private readonly padding: ReturnType<MapLibreMap['getPadding']>;
  /** Layers switched off while navigating */
  private readonly hidden = new Set<string>();
  private readonly parts: Record<Part, GeoJSON.Feature[]> = {
    route: [],
    hidden: [],
    passed: [],
    arrow: [],
  };

  constructor(
    private readonly map: MapLibreMap,
    private route: RouteData,
    options: ViewOptions,
    private readonly getBridges: () => BridgesLayer | null,
    private readonly onFollowChange: (following: boolean) => void
  ) {
    this.options = { ...NAVIGATION_VIEW_DEFAULTS, ...options };
    this.follower = new RouteFollower(route.geometry.coordinates, route.instructions);
    this.padding = map.getPadding();

    const flat = { pitchAlignment: 'map', rotationAlignment: 'map' } as const;
    this.roadName = new maplibre.Marker({
      element: createRoadNameElement(this.options),
      anchor: 'top',
      offset: [0, 34],
    });
    this.vehicle = new maplibre.Marker({ element: createVehicleElement(this.options), ...flat });
    this.flag = new maplibre.Marker({
      element: createTurnFlagElement(this.options),
      anchor: 'bottom',
    });

    map.on('style.load', this.addLayers);
    this.addLayers();
    const canvas = map.getCanvasContainer();
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);

    const [lng, lat] = route.geometry.coordinates[0];
    this.follower.update({ lng, lat, speed: 0 }, performance.now());
    this.enter();
  }

  get isFollowing(): boolean {
    return this.following;
  }

  /** A new position of the vehicle. */
  update(location: API.Platform.Types.LocationData): void {
    this.follower.update(location, performance.now());
    this.start();
  }

  setRoute(route: RouteData): void {
    if (route === this.route) return;
    const pose = this.follower.pose(performance.now());
    this.route = route;
    this.follower = new RouteFollower(route.geometry.coordinates, route.instructions);
    if (pose) {
      const [lng, lat] = pose.lngLat;
      this.follower.update({ lng, lat, speed: pose.speed }, performance.now());
    }
    this.bridgesVersion = null;
    this.passedAt = -Infinity;
    this.shownManeuver = -1;
    this.drawRoute();
    this.start();
  }

  setFollowing(following: boolean): void {
    if (following === this.following) return;
    this.following = following;
    if (following) this.enter();
    this.onFollowChange(following);
  }

  /** Show what is left of the route from above. */
  showOverview(): void {
    this.setFollowing(false);
    const along = this.follower.pose(performance.now())?.along ?? 0;
    const bounds = new maplibre.LngLatBounds();
    for (const point of this.follower.slice(along, this.follower.length)) bounds.extend(point);
    if (bounds.isEmpty()) return;
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    // Room for the panels of a navigation screen
    const top = Math.round(height * 0.2);
    this.map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    this.map.fitBounds(bounds, {
      padding: { top, bottom: top, left: width * 0.12, right: width * 0.12 },
      pitch: 0,
      bearing: 0,
      duration: 900,
    });
  }

  destroy(): void {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    const { map } = this;
    map.off('style.load', this.addLayers);
    const canvas = map.getCanvasContainer();
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    for (const marker of [this.vehicle, this.roadName, this.flag]) marker.remove();
    // The map may have been removed already, or be loading another style.
    if (!map.getStyle()) return;
    for (const id of Object.values(NAVIGATION_LAYER_IDS)) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of Object.values(SOURCES)) if (map.getSource(id)) map.removeSource(id);
    this.bridges?.showRoute(null);
    for (const id of this.hidden) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
    }
    map.easeTo({ padding: this.padding, duration: 500 });
  }

  private enter(): void {
    const { map } = this;
    const { lng, lat } = map.getCenter();
    this.entering = {
      start: performance.now(),
      from: {
        center: [lng, lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
        top: map.getPadding().top ?? 0,
      },
    };
    this.smoothed = null;
    this.start();
  }

  private start(): void {
    if (this.frameId) return;
    this.lastFrame = performance.now();
    this.frameId = requestAnimationFrame(this.frame);
  }

  private frame = (): void => {
    const now = performance.now();
    const elapsed = Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    this.frameId = 0;
    const pose = this.follower.pose(now);
    if (!pose) return;

    this.checkBridges();
    this.drawVehicle(pose);
    this.drawPassed(pose);
    this.drawManeuver(pose);
    const cameraMoves = this.following && !this.held && this.moveCamera(pose, now, elapsed);
    // At a red light nothing changes: let the map and the phone rest until the next position.
    if (cameraMoves || !this.follower.isSettled(now)) {
      this.frameId = requestAnimationFrame(this.frame);
    }
  };

  /** @returns Whether the camera is still on its way. */
  private moveCamera(pose: RoutePose, now: number, elapsed: number): boolean {
    const { options } = this;
    const next = this.follower.nextManeuver(pose.along);
    const zoom = navigationZoom(options, pose.speed, next?.distance ?? Infinity);
    const last = this.smoothed ?? { bearing: pose.bearing, zoom };
    const ease = (ms: number) => 1 - Math.exp(-elapsed / ms);
    const smoothed = {
      bearing: last.bearing + turn(last.bearing, pose.bearing) * ease(350),
      zoom: last.zoom + (zoom - last.zoom) * ease(1200),
    };
    this.smoothed = smoothed;

    const height = this.map.getContainer().clientHeight;
    const camera: Camera = {
      center: pose.lngLat,
      pitch: options.pitch,
      top: Math.max(0, height * (2 * options.vehiclePosition - 1)),
      ...smoothed,
    };
    if (this.entering) {
      const t = Math.min(1, (now - this.entering.start) / ENTER_MS);
      Object.assign(camera, blend(this.entering.from, camera, t * t * (3 - 2 * t)));
      if (t === 1) this.entering = null;
    }
    const { top, ...view } = camera;
    this.map.jumpTo({ ...view, padding: { top, bottom: 0, left: 0, right: 0 } });
    return (
      this.entering !== null ||
      Math.abs(turn(smoothed.bearing, pose.bearing)) > 0.05 ||
      Math.abs(smoothed.zoom - zoom) > 0.002
    );
  }

  private drawVehicle(pose: RoutePose): void {
    const { map } = this;
    const metersPerPixel =
      (40075016.686 * Math.cos((pose.lngLat[1] * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
    const height = pose.onRoute ? heightOnBridge(this.spans, pose.along) : 0;
    const lift = (height / metersPerPixel) * Math.sin((map.getPitch() * Math.PI) / 180);
    this.vehicle.setLngLat(pose.lngLat).setRotation(pose.bearing).setOffset([0, -lift]);
    if (!this.vehicle.getElement().isConnected) this.vehicle.addTo(map);

    const step = this.follower.currentStep(pose.along);
    const name = step && pose.onRoute ? maneuverStreet(step) : '';
    const element = this.roadName.getElement();
    if (element.textContent !== name) element.textContent = name;
    if (!name) this.roadName.remove();
    else {
      this.roadName.setLngLat(pose.lngLat).setOffset([0, 34 - lift]);
      if (!element.isConnected) this.roadName.addTo(map);
    }
  }

  /** Darken the route behind the vehicle. The seam is under the vehicle, so steps don't show. */
  private drawPassed(pose: RoutePose): void {
    if (Math.abs(pose.along - this.passedAt) < 4) return;
    this.passedAt = pose.along;
    this.setPart(
      'passed',
      lines(this.onGround(Math.max(0, pose.along - PASSED_METERS), pose.along))
    );
  }

  /** A white arrow on the road through the next turn, and a flag with the street's name. */
  private drawManeuver(pose: RoutePose): void {
    const next = this.follower.nextManeuver(pose.along);
    const near = next && next.distance < FLAG_METERS ? next : null;
    const shown = near ? near.along : -1;
    if (shown === this.shownManeuver) return;
    this.shownManeuver = shown;
    this.drawHidden();
    this.flag.remove();
    if (!near) {
      this.setPart('arrow', lines([]));
      return;
    }

    const isLast = near.along > this.follower.length - 5;
    const onBridge = this.spans.some(({ from, to }) => near.along > from - 20 && near.along < to);
    if (!isLast && !onBridge) {
      this.setPart('arrow', maneuverArrow(this.follower, near.along).features);
    } else this.setPart('arrow', lines([]));

    const name = maneuverStreet(near.instruction);
    if (!this.options.turnFlag || !name || isLast) return;
    this.flag.getElement().firstElementChild!.textContent = name;
    this.flag.setLngLat(this.follower.pointAt(near.along)).addTo(this.map);
  }

  /** Bridges load with the tiles around the vehicle: move the route onto the new ones. */
  private checkBridges(): void {
    const bridges = this.getBridges();
    if (bridges === this.bridges && bridges?.version === this.bridgesVersion) return;
    if (bridges !== this.bridges) this.raiseLayers();
    this.bridges = bridges;
    this.bridgesVersion = bridges?.version;
    const { color, outlineColor, routeWidth } = this.options;
    const before = JSON.stringify(this.spans.map(span => [span.from, span.to]));
    this.spans =
      bridges?.showRoute(this.route.geometry.coordinates, {
        color,
        outlineColor,
        width: 6 * routeWidth,
      }) ?? [];
    if (JSON.stringify(this.spans.map(span => [span.from, span.to])) !== before) {
      this.passedAt = -Infinity;
      this.drawRoute();
    }
  }

  /** The route between two distances, without the parts on bridges. */
  private onGround(from: number, to: number): LngLat[][] {
    const parts: LngLat[][] = [];
    let start = from;
    for (const span of this.spans) {
      if (span.to <= start || span.from >= to) continue;
      // A little overlap: the deck hides it, and no gap shows at its end.
      parts.push(this.follower.slice(start, Math.min(to, span.from + 1.5)));
      start = span.to - 1.5;
    }
    parts.push(this.follower.slice(start, to));
    return parts.filter(part => part.length > 1);
  }

  private drawRoute(): void {
    this.setPart('route', lines(this.onGround(0, this.follower.length)));
    this.drawHidden();
  }

  /** The copy seen through buildings, with a gap where it would tint the turn arrow. */
  private drawHidden(): void {
    const { length } = this.follower;
    const at = this.shownManeuver;
    this.setPart(
      'hidden',
      lines(
        at < 0
          ? this.onGround(0, length)
          : [...this.onGround(0, at - 28), ...this.onGround(at + 36, length)]
      )
    );
  }

  private setPart(part: Part, features: GeoJSON.Feature[]): void {
    for (const feature of features) feature.properties = { part };
    this.parts[part] = features;
    const isRoute = part === 'route' || part === 'hidden';
    const { route, hidden, passed, arrow } = this.parts;
    this.map.getSource(isRoute ? SOURCES.route : SOURCES.vehicle)?.setData({
      type: 'FeatureCollection',
      features: isRoute ? [...route, ...hidden] : [...passed, ...arrow],
    });
  }

  private addLayers = (): void => {
    const { map, options } = this;
    const layers = map.getStyle()?.layers;
    if (!layers?.length || map.getLayer(NAVIGATION_LAYER_IDS.route)) return;
    for (const id of Object.values(SOURCES)) {
      map.addSource(id, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        tolerance: 0.1,
        // Larger tiles are still exact to 0.3 m, and there are far fewer to draw every frame.
        maxzoom: 14,
      });
    }
    const { ground, labels } = navigationAnchors(layers);

    const line = (id: string, part: Part, color: string, extra: number, before?: string) =>
      map.addLayer(
        {
          id,
          type: 'line',
          source: part === 'passed' ? SOURCES.vehicle : SOURCES.route,
          filter: ['==', ['get', 'part'], part],
          // Round ends would leave an edge across the road where a bridge begins.
          layout: { 'line-join': 'round', 'line-cap': 'butt' },
          paint: {
            'line-color': color,
            'line-width': navigationRouteWidth(options.routeWidth, extra) as never,
          },
        },
        before
      );
    line(NAVIGATION_LAYER_IDS.outline, 'route', options.outlineColor, 4, ground);
    line(NAVIGATION_LAYER_IDS.route, 'route', options.color, 0, ground);
    line(NAVIGATION_LAYER_IDS.passed, 'passed', options.passedColor, 4, ground);
    map.addLayer(
      {
        id: NAVIGATION_LAYER_IDS.arrow,
        type: 'line',
        source: SOURCES.vehicle,
        filter: ['all', ['==', ['get', 'part'], 'arrow'], ['==', ['geometry-type'], 'LineString']],
        minzoom: 15,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#fff',
          // About 2.8 meters at every zoom
          'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 1.2, 20, 38],
        },
      },
      ground
    );
    map.addLayer(
      {
        id: NAVIGATION_LAYER_IDS.arrowHead,
        type: 'fill',
        source: SOURCES.vehicle,
        filter: ['==', ['geometry-type'], 'Polygon'],
        minzoom: 15,
        paint: { 'fill-color': '#fff' },
      },
      ground
    );
    // Faintly visible through whatever stands in front of it.
    line(NAVIGATION_LAYER_IDS.hidden, 'hidden', options.color, 0, labels);
    map.setPaintProperty(NAVIGATION_LAYER_IDS.hidden, 'line-opacity', 0.22);

    this.hidden.clear();
    this.hideDetails();
    this.passedAt = -Infinity;
    this.shownManeuver = -1;
    this.drawRoute();
    this.start();
  };

  /** displayRoute() has drawn the same route in its own style, and shops distract the driver. */
  private hideDetails(): void {
    const { map, options } = this;
    for (const { id } of map.getStyle()?.layers ?? []) {
      const isDetail =
        id === ROUTE_LAYER_ID || DETAIL.test(id) || (!options.pointsOfInterest && POI.test(id));
      if (!isDetail || map.getLayoutProperty(id, 'visibility') === 'none') continue;
      this.hidden.add(id);
      map.setLayoutProperty(id, 'visibility', 'none');
    }
  }

  /** The 3D scene loads later than the style and paints its lane arrows over the route. */
  private raiseLayers(): void {
    this.hideDetails();
    const { hidden: _aboveBuildings, ...flat } = NAVIGATION_LAYER_IDS;
    const { ground } = navigationAnchors(this.map.getStyle()?.layers ?? []);
    for (const id of Object.values(flat)) {
      if (this.map.getLayer(id)) this.map.moveLayer(id, ground);
    }
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.held = { x: event.clientX, y: event.clientY };
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.held) return;
    if (Math.hypot(event.clientX - this.held.x, event.clientY - this.held.y) > 4) {
      this.setFollowing(false);
    }
  };

  private onPointerUp = (): void => {
    if (!this.held) return;
    this.held = null;
    this.start();
  };

  private onWheel = (): void => this.setFollowing(false);
}

function blend(from: Camera, to: Camera, t: number): Camera {
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    center: [mix(from.center[0], to.center[0]), mix(from.center[1], to.center[1])],
    zoom: mix(from.zoom, to.zoom),
    pitch: mix(from.pitch, to.pitch),
    bearing: from.bearing + turn(from.bearing, to.bearing) * t,
    top: mix(from.top, to.top),
  };
}

const feature = (geometry: GeoJSON.Geometry): GeoJSON.Feature => ({
  type: 'Feature',
  properties: {},
  geometry,
});

const lines = (coordinates: LngLat[][]): GeoJSON.Feature[] =>
  coordinates.map(line => feature({ type: 'LineString', coordinates: line }));
