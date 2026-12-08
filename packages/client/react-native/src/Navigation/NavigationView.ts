import {
  NAVIGATION_VIEW_DEFAULTS,
  RouteFollower,
  maneuverArrow,
  maneuverStreet,
  navigationAnchors,
  navigationRouteWidth,
  navigationZoom,
} from '@gebeta/core';
import type { API } from '@gebeta/api';
import type { MapAdapter } from '../adapters/MapAdapter';
import { ROUTE_LAYER_ID } from '../Directions/constants';

type LngLat = [number, number];
type RouteData = API.Routing.Types.RouteData;
type ViewOptions = API.Navigation.Types.ViewOptions;

const ENTER_MS = 1200;
const PASSED_METERS = 500;
const ARROW_METERS = 500;
const PASSED_EVERY_MS = 250;
/** MapLibre Native doesn't tilt further. */
const MAX_PITCH = 60;

const ROUTE = 'gebeta-navigation-route';
const PASSED = 'gebeta-navigation-passed';
const ARROW = 'gebeta-navigation-arrow';
const HIDDEN = 'gebeta-navigation-route-hidden';

/**
 * The driver's view on native: the route on the road, and a camera that glides from each position
 * to the next. The native camera does the animation, so JavaScript has nothing to do per frame.
 */
export class NavigationView {
  private readonly options: Required<ViewOptions>;
  private follower: RouteFollower;
  private following = true;
  private ready = false;
  private enterTimer: ReturnType<typeof setTimeout> | undefined;
  private passedTimer: ReturnType<typeof setInterval> | undefined;
  private passedAt = -1;
  private shownManeuver = -1;
  private lastFix = 0;

  constructor(
    private readonly map: MapAdapter,
    private route: RouteData,
    options: ViewOptions,
    private readonly onFollowChange: (following: boolean) => void
  ) {
    this.options = { ...NAVIGATION_VIEW_DEFAULTS, ...options };
    this.options.pitch = Math.min(MAX_PITCH, this.options.pitch);
    this.follower = new RouteFollower(route.geometry.coordinates, route.instructions);
    const [lng, lat] = route.geometry.coordinates[0];
    this.follower.update({ lng, lat, speed: 0 }, Date.now());
    this.addLayers();
    map.on('usermove', this.onUserMove);
    this.passedTimer = setInterval(this.drawPassed, PASSED_EVERY_MS);
    this.enter();
  }

  get isFollowing(): boolean {
    return this.following;
  }

  /** The vehicle is drawn over the map: no marker needed. */
  get showsVehicle(): boolean {
    return this.following && this.ready;
  }

  update(location: API.Platform.Types.LocationData): void {
    const now = Date.now();
    const interval = Math.min(1600, Math.max(80, (now - this.lastFix) * 1.1));
    this.lastFix = now;
    this.follower.update(location, now);
    this.drawManeuver();
    if (this.following && this.ready) this.moveCamera(interval, 'linear');
  }

  /** Where to draw a marker while the camera isn't following. */
  get position(): LngLat {
    return this.follower.target?.lngLat ?? this.route.geometry.coordinates[0];
  }

  setRoute(route: RouteData): void {
    if (route === this.route) return;
    const [lng, lat] = this.position;
    this.route = route;
    this.follower = new RouteFollower(route.geometry.coordinates, route.instructions);
    this.follower.update({ lng, lat }, Date.now());
    this.passedAt = this.shownManeuver = -1;
    this.setData(ROUTE, line(route.geometry.coordinates));
    this.setData(HIDDEN, line(route.geometry.coordinates));
  }

  setFollowing(following: boolean): void {
    if (following === this.following) return;
    this.following = following;
    if (following) this.enter();
    else {
      clearTimeout(this.enterTimer);
      this.ready = false;
      this.map.getHandle().setVehicle(null);
    }
    this.onFollowChange(following);
  }

  showOverview(): void {
    this.setFollowing(false);
    const along = this.follower.target?.along ?? 0;
    const points = this.follower.slice(along, this.follower.length);
    if (points.length < 2) return;
    const lngs = points.map(p => p[0]);
    const lats = points.map(p => p[1]);
    const { height, cameraRef } = this.map.getHandle();
    cameraRef?.fitBounds(
      [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      {
        padding: { top: height * 0.22, bottom: height * 0.2, left: 50, right: 50 },
        pitch: 0,
        bearing: 0,
        duration: 900,
      }
    );
  }

  destroy(): void {
    clearTimeout(this.enterTimer);
    clearInterval(this.passedTimer);
    this.map.off('usermove', this.onUserMove);
    this.map.getHandle().setVehicle(null);
    for (const id of [`${ROUTE}-outline`, ROUTE, PASSED, ARROW, `${ARROW}-head`, HIDDEN]) {
      this.map.removeLayer(id);
    }
    for (const id of [ROUTE, PASSED, ARROW, HIDDEN]) this.map.removeSource(id);
    this.map.setLayoutProperty(ROUTE_LAYER_ID, 'visibility', 'visible');
  }

  private onUserMove = (): void => this.setFollowing(false);

  /** Fly to the vehicle, then hold it still and move the map below it. */
  private enter(): void {
    this.ready = false;
    this.moveCamera(ENTER_MS, 'ease');
    clearTimeout(this.enterTimer);
    this.enterTimer = setTimeout(() => {
      this.ready = true;
      this.moveCamera(400, 'ease');
    }, ENTER_MS);
  }

  private moveCamera(duration: number, easing: 'linear' | 'ease'): void {
    const pose = this.follower.target;
    if (!pose) return;
    const { options } = this;
    const handle = this.map.getHandle();
    const next = this.follower.nextManeuver(pose.along);
    this.map.easeTo({
      center: pose.lngLat,
      zoom: navigationZoom(options, pose.speed, next?.distance ?? Infinity),
      pitch: options.pitch,
      bearing: pose.bearing,
      padding: {
        top: Math.max(0, handle.height * (2 * options.vehiclePosition - 1)),
        bottom: 0,
        left: 0,
        right: 0,
      },
      duration,
      easing,
    });
    if (!this.ready) return;
    const step = this.follower.currentStep(pose.along);
    const roadName = step && pose.onRoute ? maneuverStreet(step) : '';
    if (handle.vehicle?.roadName === roadName) return;
    handle.setVehicle({
      position: options.vehiclePosition,
      pitch: options.pitch,
      color: options.color,
      outlineColor: options.outlineColor,
      roadName,
    });
  }

  private drawPassed = (): void => {
    const along = this.follower.pose(Date.now())?.along ?? 0;
    if (Math.abs(along - this.passedAt) < 2) return;
    this.passedAt = along;
    this.setData(PASSED, line(this.follower.slice(along - PASSED_METERS, along)));
  };

  private drawManeuver(): void {
    const next = this.follower.nextManeuver(this.follower.target?.along ?? 0);
    const isLast = next && next.along > this.follower.length - 5;
    const shown = next && !isLast && next.distance < ARROW_METERS ? next.along : -1;
    if (shown === this.shownManeuver) return;
    this.shownManeuver = shown;
    this.setData(ARROW, shown < 0 ? line([]) : maneuverArrow(this.follower, shown));
  }

  private setData(source: string, data: GeoJSON.FeatureCollection): void {
    (this.map.getSource(source) as { setData(data: unknown): void } | undefined)?.setData(data);
  }

  private addLayers(): void {
    const { map, options } = this;
    const { coordinates } = this.route.geometry;
    for (const id of [ROUTE, PASSED, ARROW, HIDDEN]) {
      const data = id === ROUTE || id === HIDDEN ? line(coordinates) : line([]);
      map.addSource(id, { type: 'geojson', data });
    }
    const { ground, labels } = navigationAnchors(map.getHandle().styleLayers);
    const add = (id: string, source: string, color: string, extra: number, before?: string) =>
      map.addLayer(
        {
          id,
          type: 'line',
          source,
          layout: { 'line-join': 'round', 'line-cap': 'butt' },
          paint: {
            'line-color': color,
            'line-width': navigationRouteWidth(options.routeWidth, extra),
            'line-opacity': id === HIDDEN ? 0.22 : 1,
          },
        },
        before
      );
    add(`${ROUTE}-outline`, ROUTE, options.outlineColor, 4, ground);
    add(ROUTE, ROUTE, options.color, 0, ground);
    add(PASSED, PASSED, options.passedColor, 4, ground);
    map.addLayer(
      {
        id: ARROW,
        type: 'line',
        source: ARROW,
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 1.2, 20, 38],
        },
      },
      ground
    );
    map.addLayer(
      {
        id: `${ARROW}-head`,
        type: 'fill',
        source: ARROW,
        filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': '#ffffff' },
      },
      ground
    );
    add(HIDDEN, HIDDEN, options.color, 0, labels);
    // displayRoute() has drawn the same route in its own style.
    map.setLayoutProperty(ROUTE_LAYER_ID, 'visibility', 'none');
  }
}

const line = (coordinates: LngLat[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features:
    coordinates.length < 2
      ? []
      : [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } }],
});
