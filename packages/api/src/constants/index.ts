import type { MapStyle } from '../types/common';
import type { ClusteringOptions } from '../types/options';
import type { LocationProviderOptions } from '../types/platform';
import { Colors } from './colors';

export * from './colors';

/**
 * Map style definitions with URLs and preview images.
 * Used by style selector control.
 */
export const MAP_STYLES: Record<MapStyle, { url: string; imageUrl: string; label: string }> = {
  standard: {
    url: 'https://tiles.gebeta.app/styles/standard/style.json',
    imageUrl: 'https://tiles.gebeta.app/static/standard.jpg',
    label: 'Standard',
  },
  satellite: {
    url: 'https://tiles.gebeta.app/styles/raster/raster.json',
    imageUrl: 'https://tiles.gebeta.app/static/satellite.jpg',
    label: 'Satellite',
  },
  terrain: {
    url: 'https://tiles.gebeta.app/styles/standard/terrain/terrain.json',
    imageUrl: 'https://tiles.gebeta.app/static/terrain.jpg',
    label: 'Terrain',
  },
};

/**
 * Default style URL for map initialization.
 */
export const DEFAULT_STYLE_URL = 'https://tiles.gebeta.app/styles/standard/style.json';

/**
 * 3D buildings tileset of Addis Ababa. Heights come from GlobalBuildingAtlas (TUM, CC BY 4.0).
 */
export const BUILDINGS_3D = {
  /** The 3D map style: buildings, lawns and trees included. Used when no other style is set. */
  STYLE_URL: 'https://tiles.gebeta.app/styles/standard/3d.json',
  /** Landmark models and where they stand (see `LandmarksLayer.load`) */
  MODELS_URL: 'https://tiles.gebeta.app/static/models/models.json',
  /** The light rail: tracks with heights, platforms, stations and routes (`lrt.py` in GebetaTiles) */
  RAILWAY_URL: 'https://tiles.gebeta.app/static/models/lrt.json',
  /** Vector tile URL template (signed like every other tiles.gebeta.app request) */
  TILES_URL: 'https://tiles.gebeta.app/tiles/l6/{z}/{x}/{y}.pbf',
  /** Layer name inside the vector tiles */
  SOURCE_LAYER: 'buildings',
  /** Tileset coverage `[west, south, east, north]` — Addis Ababa */
  BOUNDS: [38.63, 8.82, 38.95, 9.12] as [number, number, number, number],
  /** Zoom range baked into the tiles; MapLibre overzooms past MAX_ZOOM */
  MIN_ZOOM: 14,
  MAX_ZOOM: 16,
  /** Camera pitch applied when 3D buildings are enabled and no pitch is given */
  DEFAULT_PITCH: 60,
  ATTRIBUTION:
    '<a href="https://github.com/zhu-xlab/GlobalBuildingAtlas" target="_blank">GlobalBuildingAtlas</a>',
} as const;

/**
 * Auth type discriminator — resolved once at construction, used everywhere downstream.
 */
export const AuthTypes = {
  SERVICE_ACCOUNT: 'SERVICE_ACCOUNT',
  API_KEY: 'API_KEY',
} as const;
export type AuthType = (typeof AuthTypes)[keyof typeof AuthTypes];

/**
 * Event names emitted by AuthManager.
 */
export const AuthEvents = {
  tokenRefreshed: 'token:refreshed',
  tokenRefreshFailed: 'token:refresh_failed',
} as const;

/**
 * Proactive token refresh interval: 10% before the 7-minute token expiry (6m 18s).
 */
export const TOKEN_EXPIRY_MS = 7 * 60 * 1000;
export const TOKEN_REFRESH_INTERVAL_MS = TOKEN_EXPIRY_MS * 0.9;

/**
 * URLs for service account authentication endpoints.
 */
export const AUTH_URLS = {
  /** Exchange client_token + server_token for access/refresh token pair */
  auth: 'https://mapapi.gebeta.app/api/v1/external/auth',
  /** Refresh an expired access token using a refresh token */
  refresh: 'https://mapapi.gebeta.app/api/v1/external/auth/refresh',
} as const;

/**
 * Base URLs for Gebeta Maps API endpoints.
 */
export const API_BASE_URLS = {
  /** Directions API endpoint */
  directions: 'https://mapapi.gebeta.app/api/route/direction/',
  /** Geocoding API endpoint */
  geocoding: 'https://mapapi.gebeta.app/api/v1/route',
  /** Forward geocoding search endpoint (v2, API-key auth only) */
  geocodingSearch: 'https://mapapi.gebeta.app/v2/search/geocode',
  /** WebSocket tracking endpoint */
  tracking: 'wss://track.gebeta.app/v1/track',
  /** HTTP tracking endpoint */
  trackingHttp: 'https://track.gebeta.app/v1/driver/location',
} as const;

/**
 * Base URL for static assets (icons, images).
 */
export const ASSETS_BASE_URL = 'https://assets.gebeta.app' as const;

/**
 * Default position values for controls.
 */
export const DEFAULT_POSITIONS = {
  topLeft: 'top-left',
  topRight: 'top-right',
  bottomLeft: 'bottom-left',
  bottomRight: 'bottom-right',
} as const;

/**
 * Default tracking interval in milliseconds (15 seconds).
 */
export const TRACKING_INTERVAL_MS = 15000;

/**
 * Default average speed in km/h for route duration estimation (30 km/h).
 */
export const DEFAULT_AVG_SPEED_KMH = 30;

/**
 * Default navigation controller options.
 */
export const DEFAULT_NAVIGATION_OPTIONS = {
  /** Off-route detection threshold in meters */
  offRouteThresholdMeters: 40,
  /** Arrival detection threshold in meters */
  arriveThresholdMeters: 25,
  /** Automatically reroute when off-route */
  autoReroute: false,
} as const;

/**
 * Default clustering options.
 */
export const DEFAULT_CLUSTERING_OPTIONS: Partial<ClusteringOptions> = {
  radius: 50,
  maxZoom: 16,
  showClusterCount: false,
};

/**
 * localStorage key used to persist the stable client identifier (X-Device-ID).
 */
export const CLIENT_ID_STORAGE_KEY = 'gebeta_client_id' as const;

/**
 * Default location provider options for geolocation.
 */
export const DEFAULT_LOCATION_PROVIDER_OPTIONS: Required<LocationProviderOptions> = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 0,
};

/**
 * Default fence style options.
 */
export const DEFAULT_FENCE_STYLE = {
  fillColor: Colors.FENCE_DEFAULT_COLOR,
  fillOpacity: 0.3,
  lineColor: Colors.FENCE_DEFAULT_COLOR,
  lineWidth: 2,
  lineOpacity: 1,
  lineDashArray: [2, 2],
  lineCap: 'butt' as const,
  lineJoin: 'miter' as const,
  borderColor: Colors.FENCE_DEFAULT_BORDER_COLOR,
  borderWidth: 1,
  borderOpacity: 1,
} as const;
