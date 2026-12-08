import type { CornerPosition, LngLat, Position, Precision, Role } from './common';
import type { RouteData, ClusterData } from './data';
import type { AuthOptions, AuthParam } from './auth';

/**
 * Options for constructing a GebetaMaps instance (imperative JS API).
 * Used with: `new GebetaMaps({ apiKey, clustering })` or `new GebetaMaps({ auth, clustering })`.
 *
 * Auth is enforced as a compile-time discriminated union via `AuthOptions`:
 * exactly one of `apiKey` (deprecated) or `auth` (service account) must be passed.
 *
 * Note: For React/React Native/Vue components, use `GebetaMapProps` instead,
 * which combines constructor and init options into a single props interface.
 */
export type GebetaMapsConstructorOptions = AuthOptions & {
  /** Clustering configuration options */
  clustering?: ClusteringOptions;
  /** Enable stable client identification via X-Device-ID header on all outgoing requests. Default: false. */
  enableClientId?: boolean;
};

/**
 * Options for initializing the map (imperative JS API).
 * Used with: `map.init({ container, styleUrl, ... })`
 *
 * This is called AFTER constructing the instance. For component-based APIs
 * (React/RN/Vue), these options are combined with constructor options into
 * `GebetaMapProps` and passed as props when rendering the component.
 */
export interface GebetaMapsInitOptions {
  /**
   * Container for the map. Platform-specific:
   * - JS: element id (e.g., 'map', without '#') or HTMLElement
   * - React: ref to container element
   * - React Native: view ref
   */
  container?: any;
  /** Custom style URL (map style JSON URL) */
  styleUrl?: string;
  /** Custom style object (map style JSON object) */
  style?: object;
  /** Whether to show fullscreen popup control (default: true) */
  fullscreenControl?: boolean;
  /** Whether to show navigation controls (zoom +/-) (default: false) */
  navigationControl?: boolean;
  /** Position of navigation controls (default: 'top-right') */
  navigationControlPosition?: string;
  /** Whether to show style selector toggle (satellite/standard/terrain) (default: false) */
  satelliteToggle?: boolean;
  /** Custom style URLs and images for style selector */
  satelliteToggleOptions?: SatelliteToggleOptions;
  /**
   * Render 3D buildings with real heights (Addis Ababa coverage).
   * `true` uses the `modern` theme; pass an object to customize.
   * Also tilts the camera to `pitch: 60` unless `pitch` is set.
   */
  buildings3D?: boolean | Buildings3DOptions;
  /** Additional map options (platform-specific) */
  [key: string]: any;
}

/**
 * Options for marker clustering.
 */
export interface ClusteringOptions {
  /** Enable clustering (default: false) */
  enabled?: boolean;
  /** Cluster radius in pixels (default: 50) */
  radius?: number;
  /** Maximum zoom level for clustering (default: 16) */
  maxZoom?: number;
  /** Custom image URL for cluster markers */
  clusterImage?: string | null;
  /** Custom click handler for clusters. If not provided, defaults to zooming into cluster. */
  clusterOnClick?: ((cluster: ClusterData, event: MouseEvent) => void) | null;
  /** Show count badge on cluster markers (default: false) */
  showClusterCount?: boolean;
}

/**
 * Options for styling fences (geofences/polygons).
 */
export interface FenceStyleOptions {
  /** Fill color (CSS color string, e.g., '#ff0000' or 'rgba(255,0,0,0.5)') */
  fillColor?: string;
  /** Fill opacity (0.0 to 1.0) */
  fillOpacity?: number;
  /** Line/border color (CSS color string) */
  lineColor?: string;
  /** Line width in pixels */
  lineWidth?: number;
  /** Line opacity (0.0 to 1.0) */
  lineOpacity?: number;
  /** Dash array for dashed lines (e.g., [2, 2] for 2px dash, 2px gap) */
  lineDashArray?: number[];
  /** Line cap style: 'butt' (flat), 'round' (rounded), 'square' (square cap) */
  lineCap?: 'butt' | 'round' | 'square';
  /** Line join style: 'bevel' (beveled), 'round' (rounded), 'miter' (sharp) */
  lineJoin?: 'bevel' | 'round' | 'miter';
  /** Border color (CSS color string) */
  borderColor?: string;
  /** Border width in pixels */
  borderWidth?: number;
  /** Border opacity (0.0 to 1.0) */
  borderOpacity?: number;
}

/**
 * Options for adding a point to a fence.
 */
export interface FencePointOptions {
  /**
   * Overlay content to display at the fence centroid. Platform-specific:
   * - JS: string (HTML) or HTMLElement
   * - React: ReactNode
   * - React Native: View component
   */
  overlayContent?: any;
  /** Options for positioning the overlay */
  overlayOptions?: OverlayOptions;
  /** Name/label for the fence */
  name?: string;
  /** Custom marker ID for the first point */
  markerId?: string;
}

/**
 * Options for overlays (HTML/content displayed at coordinates).
 */
export interface OverlayOptions {
  /**
   * Anchor point for the overlay relative to the coordinate.
   * Valid values: 'center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'
   * Default: 'center'
   */
  anchor?: Position;
  /** Pixel offset [x, y] from the anchor point */
  offset?: [number, number];
  /** Whether the overlay can be closed (shows close button) */
  closeable?: boolean;
  /**
   * Close button content. Platform-specific:
   * - JS: HTML string (e.g., '&times;')
   * - React: ReactNode
   * - React Native: View component
   */
  closeButtonContent?: any;
  /** Callback when overlay is closed */
  onClose?: () => void;
  /** CSS class name (JS only) */
  className?: string;
  /** Z-index for layering */
  zIndex?: number;
}

/**
 * Options for getting directions between points.
 */
export interface DirectionsOptions {
  /** Intermediate waypoints along the route */
  waypoints?: LngLat[];
  /** Average speed in km/h for duration estimation */
  avgSpeedKmh?: number;
}

/**
 * Options for displaying a route on the map.
 */
export interface DisplayRouteOptions {
  /** Whether to show origin/destination markers (default: true) */
  showMarkers?: boolean;
  /** Custom icon URL for origin marker */
  originIcon?: string;
  /** Custom icon URL for destination marker */
  destinationIcon?: string;
  /** Custom icon URL for waypoint markers */
  waypointIcon?: string;
}

/**
 * Style options for route line display.
 */
export interface RouteStyleOptions {
  /** Route line color (CSS color string, default: '#007cbf') */
  'line-color'?: string;
  /** Route line width in pixels (default: 4) */
  'line-width'?: number;
  /** Route line opacity (0.0 to 1.0, default: 0.8) */
  'line-opacity'?: number;
  /** Dash array for dashed route line (e.g., [5, 5]) */
  'line-dasharray'?: number[];
}

/**
 * Options for starting navigation.
 */
export interface NavigationStartOptions {
  /** Pre-calculated route to use. If not provided, will calculate from origin/destination. */
  route?: RouteData;
  /** Starting point (required if route not provided) */
  origin?: LngLat;
  /** Destination point (required if route not provided) */
  destination?: LngLat;
  /** Waypoints for route calculation (if route not provided) */
  waypoints?: LngLat[];
  /** User ID for tracking (required) */
  userId: string;
  /** User role (default: 'driver') */
  role?: Role;
  /**
   * Tracking precision (default: 'high')
   * - 'low': HTTP tracking (~15s updates)
   * - 'high': WebSocket tracking (~5s updates)
   */
  precision?: Precision;
  /** Use remote tracking feed instead of device GPS */
  useRemoteFeed?: boolean;
  /** Custom location provider (overrides default browser/device GPS) */
  locationProvider?: ILocationProvider;
  /**
   * Report the position to Gebeta's tracking service (default: true). `false` only follows the
   * route on this device, for simulations and private trips.
   */
  tracking?: boolean;
  /**
   * How navigation looks (default: a tilted 3D view that glides along the route). `false` shows a
   * plain dot and draws no route.
   */
  view?: NavigationViewOptions | false;
}

/** Look of turn-by-turn navigation. Every value is optional. */
export interface NavigationViewOptions {
  /** Camera tilt in degrees (default: 66) */
  pitch?: number;
  /**
   * Camera zoom (default: 18.7). It moves out a little at speed and in before a turn; see
   * `dynamicZoom`.
   */
  zoom?: number;
  /** Adapt the zoom to speed and turns (default: true) */
  dynamicZoom?: boolean;
  /**
   * Where the vehicle is on the screen, from 0 (top) to 1 (bottom) (default: 0.72). Lower on the
   * screen shows more of the road ahead. Web only.
   */
  vehiclePosition?: number;
  /** Route and vehicle color (default: '#0a7cff') */
  color?: string;
  /** Edge of the route (default: '#0a50c8') */
  outlineColor?: string;
  /** The part already driven (default: '#0d4ea3') */
  passedColor?: string;
  /** Route width multiplier (default: 1) */
  routeWidth?: number;
  /** Flag with the street name at the next turn (default: true). Web only. */
  turnFlag?: boolean;
  /** Keep showing shops, restaurants and other places while driving (default: false). Web only. */
  pointsOfInterest?: boolean;
}

/**
 * Options for navigation manager behavior.
 */
export interface NavigationManagerOptions {
  /** Distance threshold in meters for detecting off-route (default: 40) */
  offRouteThresholdMeters?: number;
  /** Distance threshold in meters for arrival detection (default: 25) */
  arriveThresholdMeters?: number;
  /** Automatically reroute when off-route (default: false) */
  autoReroute?: boolean;
  /** Custom reroute function. If not provided, uses default directions API.
   *
   * @param origin - The origin point
   * @param destination - The destination point
   * @returns A promise that resolves to the route data
   */
  rerouteFn?: ((origin: LngLat, destination: LngLat) => Promise<RouteData>) | null;
}

/**
 * Options for WebSocket tracking manager.
 */
export interface TrackingManagerOptions {
  /** @deprecated Use `auth` instead. */
  bearerToken?: string;
  /** Auth manager or legacy API key string */
  auth?: AuthParam;
  /** User ID for tracking */
  userId?: string;
  /** User role (default: 'driver') */
  role?: Role;
  /** Interval in milliseconds for sending location updates (default: 15000) */
  sendIntervalMs?: number;
  /** Custom location provider (overrides default browser GPS) */
  locationProvider?: ILocationProvider;
  /** Automatically reconnect on disconnect (default: true) */
  autoReconnect?: boolean;
  /** Maximum delay in milliseconds before reconnection attempt (default: 15000) */
  maxReconnectDelayMs?: number;
  /** Stable client identifier sent as X-Device-ID header */
  clientId?: string;
}

/**
 * Options for HTTP tracking manager.
 */
export interface HttpTrackingManagerOptions {
  /** @deprecated Use `auth` instead. */
  bearerToken?: string;
  /** Auth manager or legacy API key string */
  auth?: AuthParam;
  /** User ID for tracking */
  userId?: string;
  /** User role (default: 'driver') */
  role?: Role;
  /** Custom location provider (overrides default browser GPS) */
  locationProvider?: ILocationProvider;
  /** Stable client identifier sent as X-Device-ID header */
  clientId?: string;
}

/**
 * Look of the 3D map.
 * - `modern`: dark asphalt with lane markings, bright greens, warm pastel buildings
 * - `light`: Gebeta's blue-grey daytime colors
 * - `dark`: the city at dusk, slate ground and teal parks
 */
export type Buildings3DTheme = 'modern' | 'light' | 'dark';

/**
 * Rule for which buildings render as glass. Each building has `height` (meters) and, when the
 * source data knows it, `material` (OpenStreetMap `building:material` values such as `glass`,
 * `concrete`, `brick`).
 *
 * @example
 * ```ts
 * glass: { minHeight: 60 }                 // only very tall towers
 * glass: { minHeight: null }               // only buildings tagged as glass
 * glass: { filter: ['>=', ['get', 'height'], 25] } // any MapLibre filter expression
 * ```
 */
export interface GlassRule {
  /** Buildings at least this many meters tall are glass (default: 40). `null` turns the height rule off. */
  minHeight?: number | null;
  /**
   * Let material data override the height rule (default: true): buildings tagged `glass` are
   * always glass, and buildings tagged with another material never are.
   */
  useMaterial?: boolean;
  /** Custom MapLibre filter expression selecting glass buildings; replaces the rules above. */
  filter?: unknown[];
}

/**
 * Options for 3D buildings.
 */
export interface Buildings3DOptions {
  /** Look of the map (default: 'modern') */
  theme?: Buildings3DTheme;
  /** Vector tile URL template for the 3D buildings tileset (default: Gebeta-hosted Addis Ababa tiles) */
  tilesUrl?: string;
  /** Zoom at which buildings start rising out of the ground (default and minimum: 14) */
  minZoom?: number;
  /** Height multiplier applied to every building (default: 1) */
  heightScale?: number;
  /**
   * Which buildings render as glass towers (default: 40 m and taller, refined by material data).
   * `false` renders every building as plain walls.
   */
  glass?: GlassRule | false;
  /**
   * Textured curtain-wall facades on glass buildings (default: false, a plain glass color). The
   * texture shimmers on distant towers.
   */
  glassFacades?: boolean;
  /** Add a sky and horizon fog when the camera is tilted (default: true) */
  sky?: boolean;
  /**
   * Draw glass towers over map labels so labels behind a tower don't show through it
   * (default: true). Low-rise buildings always stay under labels.
   */
  occludeLabels?: boolean;
  /**
   * 3D trees (default: true). They show where trees stand and how dense they are, not every
   * single one. Lower `maxTrees` for low-end phones. Web only: native maps show flat crowns.
   */
  trees?: boolean | Trees3DOptions;
  /** Bridges and flyovers as raised decks with ramps and piers (default: true). Web only. */
  bridges?: boolean | Bridges3DOptions;
  /** Soft sun shadows of buildings, trees and bridges (default: true). Web only: native maps show simple ones. */
  shadows?: boolean | Shadows3DOptions;
  /** Arrows painted on the lanes of one-way roads and before turns (default: true). Web only. */
  laneArrows?: boolean | LaneArrowsOptions;
  /** Lane and centre lines painted on the roads (default: true; the `light` theme has none). */
  laneLines?: boolean | LaneLinesOptions;
  /**
   * On devices that can't keep up, draw fewer pixels while the map moves and all of them when it
   * rests (default: true). Web only.
   */
  adaptiveResolution?: boolean;
  /** Names and icons of places and streets. */
  labels?: Labels3DOptions;
}

/** 3D trees. Colors are `#rrggbb` and default to the theme's. */
export interface Trees3DOptions {
  /** Most trees drawn at once (default: 12000) */
  maxTrees?: number;
  /** Size multiplier (default: 1) */
  scale?: number;
  /** Clumps of flat facets instead of round crowns (default: only with the `dark` theme) */
  faceted?: boolean;
  /** Sunlit side of the crown */
  color?: string;
  /** Shaded side of the crown */
  shadeColor?: string;
  trunkColor?: string;
}

/** 3D bridges. Colors are `#rrggbb` and default to the theme's. */
export interface Bridges3DOptions {
  /** Height of raised decks in meters (default: 6) */
  height?: number;
  /** Meters a ramp takes to reach that height (default: 50) */
  rampLength?: number;
  /** Walls along the edges of the deck (default: true) */
  parapets?: boolean;
  /** Columns under the deck (default: true) */
  piers?: boolean;
  /** Lane lines on the deck (default: true) */
  laneLines?: boolean;
  /** Road surface */
  roadColor?: string;
  /** Deck edges, parapets and columns */
  structureColor?: string;
}

/** Sun shadows on the ground. */
export interface Shadows3DOptions {
  /** `#rrggbb` (default: the theme's) */
  color?: string;
  /** 0 to 1 (default: the theme's) */
  opacity?: number;
}

/** Arrows painted on the lanes. */
export interface LaneArrowsOptions {
  /** `#rrggbb` (default: white, dimmer with the `dark` theme) */
  color?: string;
  /** 0 to 1 (default: 0.95) */
  opacity?: number;
  /** Straight arrows along one-way roads (default: true) */
  straight?: boolean;
  /** Turn arrows before junctions (default: true) */
  turns?: boolean;
  /** Meters between straight arrows (default: 120) */
  spacing?: number;
}

/** Lines painted on the roads. Colors are any CSS color and default to the theme's. */
export interface LaneLinesOptions {
  color?: string;
  centerColor?: string;
}

export interface Labels3DOptions {
  /** Size multiplier for places and their icons (default: 1) */
  scale?: number;
  /** Show shops, hotels and other places (default: true) */
  pointsOfInterest?: boolean;
}

/**
 * Options for customizing style selector (satellite/standard/terrain toggle).
 */
export interface SatelliteToggleOptions {
  /** Custom URL for standard style JSON */
  standardStyleUrl?: string;
  /** Custom URL for satellite style JSON */
  satelliteStyleUrl?: string;
  /** Custom URL for terrain style JSON */
  terrainStyleUrl?: string;
  /** Custom image URL for standard style preview */
  standardImageUrl?: string;
  /** Custom image URL for satellite style preview */
  satelliteImageUrl?: string;
  /** Custom image URL for terrain style preview */
  terrainImageUrl?: string;
}

/**
 * Options for rendering multiple fences from an array.
 */
export interface RenderFencesOptions {
  /** Clear existing fences before rendering (default: true) */
  clearExisting?: boolean;
  /** Automatically assign colors using HSL color wheel (default: true) */
  autoColor?: boolean;
  /** Starting hue for auto-coloring (0-360, default: 0) */
  startHue?: number;
  /** Hue step between fences for auto-coloring (0-360, default: 180) */
  hueStep?: number;
  /** Anchor position for fence overlays (default: 'bottom') */
  overlayAnchor?: Omit<Position, CornerPosition>;
  /** Make fences persistent (survive clear operations) (default: false) */
  persistent?: boolean;
}

/**
 * Interface for location providers (GPS/geolocation).
 *
 * **Naming Convention:** Uses `I` prefix because this is a contract/abstraction
 * that platform packages must implement. Adapter interfaces (contracts) use `I` prefix;
 * data structures and options do not.
 *
 * Implementations provide device location updates.
 */
export interface ILocationProvider {
  /**
   * Start providing location updates.
   * @param onLocation - Callback function called with location data
   * @returns Optional cleanup function to stop location updates
   */
  start(onLocation: (location: LocationData) => void): (() => void) | void;
  /** Stop providing location updates */
  stop?(): void;
  /** Last known location (if available) */
  lastKnownLocation?: LocationData;
}

/**
 * Location data from GPS/geolocation.
 */
export interface LocationData {
  /** Latitude in degrees */
  lat: number;
  /** Longitude in degrees */
  lng: number;
  /** Speed in m/s (if available) */
  speed?: number | null;
  /** Bearing/heading in degrees (0-360, if available) */
  bearing?: number | null;
  /** Timestamp in milliseconds (if available) */
  timestamp?: number;
}
