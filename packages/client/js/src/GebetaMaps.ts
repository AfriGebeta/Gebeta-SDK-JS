import maplibre from 'maplibre-gl';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { DirectionsManager } from './Directions/DirectionsManager';
import { ClusteringManager } from './Clustering/ClusteringManager';
import { FenceManager } from './Fencing/FenceManager';
import { NavigationManager } from './Navigation/NavigationManager';
import {
  GeocodingManager,
  ClientIdManager,
  createTileTransform,
  resolveAuth,
  applyBuildings3D,
  createGlassFacadeImage,
  glassFacadeImageId,
  isLabelLayer,
} from '@gebeta/core';
import type { ResolvedAuth, StyleLayer, StyleSpec } from '@gebeta/core';
import { API, PlatformError } from '@gebeta/api';
import { createPlatform, type PlatformContext } from './adapters';
import { LocalStorageClientIdStorage } from './adapters/LocalStorageClientIdStorage';
import { addMarker, addPopup } from './Markers/helpers';
import type { GebetaMarkerOptions, GebetaPopupOptions } from './Markers/helpers';
import type { Marker, Popup } from 'maplibre-gl';
import type { Map3DScene } from './Map3D';
import { showGroundFirst } from './Map3D/groundFirst';
import { multisamplingIsCheap } from './Map3D/multisampling';

/**
 * Main entry point for the Gebeta Maps JavaScript SDK.
 *
 * @example
 * ```ts
 * // Service account auth (recommended)
 * const sdk = new GebetaMaps({
 *   auth: { accessToken: '...', refreshToken: '...' }
 * });
 * const map = sdk.init({ container: 'map', center: [38.74, 9.02], zoom: 12 });
 *
 * // Legacy API key (deprecated)
 * const sdk = new GebetaMaps({ apiKey: 'your-api-key' });
 * ```
 */
export class GebetaMaps {
  private readonly auth: ResolvedAuth;
  private readonly enableClientId: boolean;
  private clientIdManager: ClientIdManager | null = null;
  private map: MapLibreMap | null = null;
  private platform: PlatformContext | null = null;
  private directionsManager: DirectionsManager | null = null;
  private clusteringManager: ClusteringManager | null = null;
  private fenceManager: FenceManager | null = null;
  private navigationManager: NavigationManager | null = null;
  private _geocodingManager: GeocodingManager | null = null;
  private baseStyle: string | object | null = null;
  private buildings3D: API.Map.Types.Buildings3DOptions | null = null;
  private scene: Map3DScene | null = null;
  private labelsVisible = true;
  /** The current style's label layers, without those the style itself hides */
  private labelLayerIds: string[] = [];

  /**
   * Access geocoding functionality (forward and reverse).
   * @throws {PlatformError} If called before `init()` completes map style loading.
   */
  get geocodingManager(): GeocodingManager {
    if (!this._geocodingManager) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Geocoding manager not initialized. Call init() first and wait for map to load.',
        { method: 'geocodingManager' }
      );
    }
    return this._geocodingManager;
  }

  /**
   * Creates a new GebetaMaps instance.
   *
   * Provide either `apiKey` (deprecated) or `auth` (service account) — not both.
   *
   * @param options - Constructor options
   * @param options.auth - Service account credentials `{ accessToken, refreshToken }`
   * @param options.apiKey - Deprecated legacy API key
   * @param options.clustering - Clustering configuration (must be set here; cannot be changed after init)
   * @param options.enableClientId - Attach a stable `X-Device-ID` header to all requests (default: false)
   * @throws {ValidationError} If neither `apiKey` nor `auth` is provided, or if both are provided.
   */
  constructor(options: API.Map.Types.ConstructorOptions & { platform?: PlatformContext }) {
    this.auth = resolveAuth(options);
    this.clusteringOptions = options.clustering;
    this.enableClientId = options.enableClientId ?? false;
    this.platform = options.platform ?? null;

    if (this.enableClientId) {
      this.clientIdManager = new ClientIdManager(new LocalStorageClientIdStorage());
    }
  }

  private readonly clusteringOptions?: API.Clustering.Types.Options;

  private initManagers(): void {
    if (!this.platform) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Platform must be initialized before managers can be created',
        { method: 'initManagers' }
      );
    }

    const clientId = this.clientIdManager?.getId();

    this._geocodingManager = new GeocodingManager(this.auth, clientId);
    this.directionsManager = new DirectionsManager(
      this.platform.mapAdapter,
      this.platform.markerFactory,
      this.auth,
      clientId
    );
    this.fenceManager = new FenceManager(
      this.platform.mapAdapter,
      this.platform.markerFactory,
      this.platform.popupFactory
    );
    if (this.clusteringOptions?.enabled) {
      this.clusteringManager = new ClusteringManager(
        this.platform.mapAdapter,
        this.platform.markerFactory,
        this.platform.popupFactory,
        this.clusteringOptions
      );
    }
    this.navigationManager = new NavigationManager(
      this.auth,
      this.platform.mapAdapter,
      this.platform.markerFactory,
      {},
      clientId
    );
  }

  /**
   * Initialize the map and mount it to a DOM element.
   *
   * All SDK managers (geocoding, directions, fencing, clustering, navigation) are
   * created after the map style finishes loading. Do not call manager methods until
   * the map `style.load` event fires.
   *
   * @param options - Initialization options
   * @param options.container - Element id (e.g., `'map'`, without `#`) or HTMLElement to mount into
   * @param options.center - Initial center `[lng, lat]`
   * @param options.zoom - Initial zoom level (0–22)
   * @param options.navigationControl - Show zoom +/- buttons (default: false)
   * @param options.navigationControlPosition - Corner for navigation controls (default: 'top-right')
   * @param options.styleUrl - Custom map style URL
   * @param options.buildings3D - Render 3D buildings (`true` or {@link API.Map.Types.Buildings3DOptions}).
   *   Uses Gebeta's 3D style unless a style is given, with 3D trees, bridges and lane arrows.
   *   Tilts the camera to 60° unless `pitch` is given.
   * @param options.labelsVisible - Show the names on the map (default: true). See `setLabelsVisible()`.
   * @returns The underlying MapLibre GL `Map` instance
   */
  init(options: API.Map.Types.InitOptions): MapLibreMap {
    const {
      styleUrl,
      style,
      container,
      navigationControl = false,
      navigationControlPosition = API.Common.Enums.CornerPosition.TOP_RIGHT,
      buildings3D,
      labelsVisible = true,
      ...mapOptions
    } = options;

    const transformTile = createTileTransform(this.auth, this.clientIdManager?.getId());
    this.baseStyle = style || styleUrl || null;
    this.labelsVisible = labelsVisible;
    this.buildings3D = buildings3D ? (buildings3D === true ? {} : buildings3D) : null;
    if (this.buildings3D) {
      mapOptions.pitch ??= API.Map.Constants.BUILDINGS_3D.DEFAULT_PITCH;
      // Flatter views draw tiles up to the horizon and blow up the labels near the camera.
      mapOptions.maxPitch ??= 70;
      // Without it every roof edge and kerb crawls while the map moves.
      mapOptions.antialias ??= multisamplingIsCheap();
      // Phones with 3 pixels per point would draw twice as many for no visible gain.
      mapOptions.pixelRatio ??= Math.min(2, window.devicePixelRatio || 1);
      // MapLibre prepares tiles on a single thread, where they queue behind each other. Only has an
      // effect before the page's first map.
      const threads = (navigator.hardwareConcurrency || 4) >= 6 ? 3 : 2;
      if (maplibre.getWorkerCount() < threads) maplibre.setWorkerCount(threads);
    }

    this.map = new maplibre.Map({
      ...mapOptions,
      container,
      // With 3D buildings the style is set below so it can be transformed on load.
      style: this.buildings3D ? undefined : this.currentStyle(),
      attributionControl: false,
      transformRequest: (url: string, _resourceType: string) => {
        if (url.startsWith('https://tiles.gebeta.app')) {
          return transformTile(url);
        }
        return { url };
      },
    });

    // React StrictMode and route changes remove a map while the 3D code is still loading.
    this.map.on('remove', () => {
      this.buildings3D = null;
      this.scene = null;
    });
    this.map.on('styleimagemissing', (...args: unknown[]) => this.addFacadeImage(args[0]));
    // Phones drop the WebGL context of a backgrounded page. MapLibre 4 comes back with a new
    // context but the old tiles' dead buffers, so the 3D map reloads its style.
    this.map.on('webglcontextrestored', () => {
      if (this.buildings3D) this.applyStyle();
    });
    // Before any other `style.load` listener, so layers the app adds are not taken for the style's.
    this.map.on('style.load', () => this.findLabels());
    this.map.on('style.load', () => {
      if (this.buildings3D && this.map) showGroundFirst(this.map);
    });
    if (this.buildings3D) {
      this.applyStyle();
    }

    if (!this.platform) {
      this.platform = createPlatform(this.map);
    }

    if (navigationControl && this.platform.mapAdapter.addControl) {
      this.platform.mapAdapter.addControl(
        new maplibre.NavigationControl(),
        navigationControlPosition
      );
    }

    const mapAdapter = this.platform.mapAdapter;
    if (mapAdapter.isStyleLoaded()) {
      this.initManagers();
    } else {
      mapAdapter.once('style.load', () => {
        this.initManagers();
      });
    }

    return this.map;
  }

  /**
   * Turn 3D buildings on, change their options, or turn them off (`false`).
   * Reloads the current style with the 3D layers applied; markers and DOM overlays are
   * kept, but layers you added yourself must be re-added after the next `style.load`.
   *
   * @example
   * ```ts
   * sdk.setBuildings3D({ theme: 'dark' });
   * sdk.getMap()?.easeTo({ pitch: 60, zoom: 16 });
   * ```
   */
  setBuildings3D(options: boolean | API.Map.Types.Buildings3DOptions): void {
    this.requireMap('setBuildings3D');
    this.buildings3D = options ? (options === true ? {} : options) : null;
    this.applyStyle();
  }

  /**
   * Show or hide the names on the map: places, streets, water, road numbers and points of
   * interest. They disappear on the next frame, and take a moment to come back. The style is not
   * reloaded, and the setting stays in force when the style changes. Markers, layers you added
   * yourself and the names on landmark hotspots are not affected.
   *
   * @example
   * ```ts
   * sdk.setLabelsVisible(false);
   * ```
   * @throws {PlatformError} If called before `init()`.
   */
  setLabelsVisible(visible: boolean): void {
    this.requireMap('setLabelsVisible');
    this.labelsVisible = visible;
    this.applyLabelVisibility();
  }

  /** Whether the names on the map are shown. */
  areLabelsVisible(): boolean {
    return this.labelsVisible;
  }

  private findLabels(): void {
    const layers = (this.map?.getStyle()?.layers ?? []) as StyleLayer[];
    this.labelLayerIds = layers
      .filter(layer => isLabelLayer(layer) && layer.layout?.visibility !== 'none')
      .map(layer => layer.id);
    if (!this.labelsVisible) this.applyLabelVisibility();
  }

  private applyLabelVisibility(): void {
    for (const id of this.labelLayerIds) {
      if (this.map?.getLayer(id)) {
        this.map.setLayoutProperty(id, 'visibility', this.labelsVisible ? 'visible' : 'none');
      }
    }
  }

  /** The style given to `init()`, or Gebeta's 3D or standard style. */
  private currentStyle(): string | object {
    const { BUILDINGS_3D, DEFAULT_STYLE_URL } = API.Map.Constants;
    return this.baseStyle ?? (this.buildings3D ? BUILDINGS_3D.STYLE_URL : DEFAULT_STYLE_URL);
  }

  private applyStyle(): void {
    const options = this.buildings3D;
    void this.updateScene(options);
    this.map!.setStyle(this.currentStyle(), {
      diff: false,
      transformStyle: options
        ? (_previous, next) => applyBuildings3D(next as StyleSpec, options)
        : undefined,
    });
  }

  /** Trees, bridges and lane arrows. Loaded on demand, so 2D maps don't pay for them. */
  private async updateScene(options: API.Map.Types.Buildings3DOptions | null): Promise<void> {
    this.scene?.destroy();
    this.scene = null;
    if (!options) return;
    const { Map3DScene } = await import('./Map3D');
    // Options may have changed while the code was loading.
    if (this.buildings3D === options && this.map) this.scene = new Map3DScene(this.map, options);
  }

  /** Supply the generated glass facade texture the first time a style asks for it. */
  private addFacadeImage(event: unknown): void {
    const id = (event as { id?: string } | undefined)?.id;
    const map = this.map;
    if (!map || !id) return;
    for (const theme of ['modern', 'light', 'dark'] as const) {
      if (id === glassFacadeImageId(theme) && !map.hasImage(id)) {
        map.addImage(id, createGlassFacadeImage(theme), { pixelRatio: 2 });
      }
    }
  }

  /**
   * Returns the platform context (map adapter, marker/popup factories).
   * Useful for advanced use cases that need direct access to the underlying adapters.
   * @throws {PlatformError} If called before `init()`.
   */
  getPlatform(): PlatformContext {
    if (!this.platform) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Platform not initialized. Call init() first.',
        { method: 'getPlatform' }
      );
    }
    return this.platform;
  }

  /**
   * Add zoom +/- navigation controls to the map.
   * Alternatively, pass `navigationControl: true` in `init()` options.
   * @param position - Corner position (default: 'top-right')
   */
  addNavigationControls(position: string = API.Common.Enums.CornerPosition.TOP_RIGHT): void {
    if (!this.platform) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Platform not initialized. Call init() first.',
        { method: 'addNavigationControls' }
      );
    }
    if (this.platform.mapAdapter.addControl) {
      this.platform.mapAdapter.addControl(new maplibre.NavigationControl(), position);
    }
  }

  /**
   * Calculate a route between two points.
   *
   * @param origin - Starting point `{ lng, lat }`
   * @param destination - Ending point `{ lng, lat }`
   * @param options - Optional waypoints and average speed
   * @returns RouteData with geometry, instructions, and summary
   * @throws {PlatformError} If called before `init()` completes map style loading.
   * @throws {ValidationError} If origin or destination coordinates are missing.
   * @throws {NetworkError} If the directions API request fails.
   *
   * @example
   * ```ts
   * const route = await sdk.getDirections(
   *   { lng: 38.74, lat: 9.02 },
   *   { lng: 38.78, lat: 9.05 }
   * );
   * sdk.displayRoute(route);
   * ```
   */
  getDirections(
    origin: API.Common.Types.LngLat,
    destination: API.Common.Types.LngLat,
    options?: API.Routing.Types.DirectionsOptions
  ): Promise<API.Routing.Types.RouteData> {
    if (!this.directionsManager) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Directions manager not initialized. Call init() first and wait for map to load.',
        { method: 'getDirections' }
      );
    }
    return this.directionsManager.getDirections(origin, destination, options);
  }

  /**
   * Render a route on the map as a colored line with optional origin/destination markers.
   * @param routeData - Route returned from `getDirections()`
   * @param options - Display options (showMarkers, originIcon, destinationIcon, routeStyle)
   */
  displayRoute(
    routeData: API.Routing.Types.RouteData,
    options?: API.Routing.Types.DisplayRouteOptions & {
      routeStyle?: API.Routing.Types.RouteStyleOptions;
    }
  ): void {
    if (!this.directionsManager) return;
    this.directionsManager.displayRoute(routeData, options);
  }

  /** Remove the currently displayed route line and markers from the map. */
  clearRoute(): void {
    if (!this.directionsManager) return;
    this.directionsManager.clearRoute();
  }

  /** Returns the currently active route, or `null` if no route is loaded. */
  getCurrentRoute(): API.Routing.Types.RouteData | null {
    if (!this.directionsManager) return null;
    return this.directionsManager.getCurrentRoute();
  }

  /** Returns distance, duration, origin, destination, and waypoints for the current route. */
  getRouteSummary(): {
    distance?: string | number | null;
    duration?: string | number | null;
    origin?: API.Common.Types.LngLat;
    destination?: API.Common.Types.LngLat;
    waypoints?: API.Common.Types.LngLat[];
  } | null {
    if (!this.directionsManager) return null;
    return this.directionsManager.getRouteSummary();
  }

  /**
   * Update the visual style of the displayed route line.
   * @param style - Style properties (`line-color`, `line-width`, `line-opacity`, `line-dasharray`)
   */
  updateRouteStyle(style: API.Routing.Types.RouteStyleOptions): void {
    if (!this.directionsManager) return;
    this.directionsManager.updateRouteStyle(style);
  }

  /**
   * Access clustering functionality for grouping nearby markers.
   * Returns `null` if clustering was not enabled in the constructor options.
   */
  get clustering(): ClusteringManager | null {
    return this.clusteringManager;
  }

  /**
   * Access geofencing functionality for drawing and managing polygon fences.
   * @throws {PlatformError} If called before `init()` completes map style loading.
   */
  get fencing(): FenceManager {
    if (!this.fenceManager) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Fence manager not initialized. Call init() first and wait for map to load.',
        { method: 'fencing' }
      );
    }
    return this.fenceManager;
  }

  /**
   * Add a marker to the map. Can be called right after `init()`.
   *
   * @example
   * ```ts
   * sdk.addMarker({ lngLat: [38.7578, 9.0301], color: '#e63946', popup: 'Meskel Square' });
   * sdk.addMarker({ lngLat: origin, element: pinEl, anchor: 'bottom' });
   * sdk.addMarker({ lngLat, draggable: true, onDragEnd: ({ lng, lat }) => save(lng, lat) });
   * ```
   * @returns The marker; call `.remove()` to delete it.
   * @throws {PlatformError} If called before `init()`.
   */
  addMarker(options: GebetaMarkerOptions): Marker {
    return addMarker(this.requireMap('addMarker'), options);
  }

  /**
   * Open a popup on the map. Can be called right after `init()`.
   *
   * @example
   * ```ts
   * sdk.addPopup({ lngLat: [38.7578, 9.0301], text: 'Meskel Square' });
   * ```
   * @returns The popup; call `.remove()` to close it.
   * @throws {PlatformError} If called before `init()`.
   */
  addPopup(options: GebetaPopupOptions): Popup {
    return addPopup(this.requireMap('addPopup'), options);
  }

  private requireMap(method: string): MapLibreMap {
    if (!this.map) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Map not initialized. Call init() first.',
        { method }
      );
    }
    return this.map;
  }

  /** Returns the underlying MapLibre GL `Map` instance, or `null` before `init()`. */
  getMap(): MapLibreMap | null {
    return this.map;
  }

  /**
   * Access turn-by-turn navigation with real-time tracking.
   * @throws {PlatformError} If called before `init()` completes map style loading.
   */
  get navigation(): NavigationManager {
    if (!this.navigationManager) {
      throw new PlatformError(
        API.Errors.Codes.PLATFORM_NOT_INITIALIZED,
        'Navigation manager not initialized. Call init() first and wait for map to load.',
        { method: 'navigation' }
      );
    }
    return this.navigationManager;
  }
}
