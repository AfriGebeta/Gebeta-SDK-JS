export { AuthManager } from './Auth/AuthManager';
export { resolveAuth, normalizeAuth } from './Auth/resolveAuth';
export type { ResolvedAuth, AuthInput } from './Auth/resolveAuth';
export { ClientIdManager } from './ClientId/ClientIdManager';
export { GeocodingManager } from './Geocoding/GeocodingManager';
export { DirectionsManager } from './Directions/DirectionsManager';
export { ClusteringManager } from './Clustering/ClusteringManager';
export { FenceManager } from './Fencing/FenceManager';
export { TrackingManager } from './Tracking/TrackingManager';
export { HttpTrackingManager } from './Tracking/HttpTrackingManager';
export { NavigationManager } from './Navigation/NavigationManager';
export type { NavigationEventMap } from './Navigation/NavigationManager';
export { EventEmitter } from './utils/EventEmitter';
export { createTileTransform } from './utils/tileTransform';
export type { TileTransformFn, TileTransformResult } from './utils/tileTransform';

export {
  closePolygon,
  calculateCentroid,
  normalizeLngLat,
  isPolygonClosed,
  calculateDistance,
  isPointNear,
} from './Fencing/utils';

export {
  applyBuildings3D,
  resolveBuildings3DOptions,
  createGlassFacadeImage,
  glassFacadeImageId,
  glassFilter,
  BUILDINGS_3D_SOURCE_ID,
  BUILDINGS_3D_LAYER_IDS,
  NATURE_3D_SOURCE_ID,
  NATURE_3D_LAYER_IDS,
} from './Buildings3D';
export type { StyleSpec, ResolvedBuildings3DOptions, RgbaImage } from './Buildings3D';

export {
  RouteFollower,
  NAVIGATION_VIEW_DEFAULTS,
  navigationZoom,
  navigationRouteWidth,
  navigationAnchors,
  maneuverArrow,
  turn,
} from './Navigation/RouteFollower';
export type { RoutePose, NextManeuver } from './Navigation/RouteFollower';
export {
  maneuverIcon,
  maneuverStreet,
  MANEUVER_PATHS,
  formatManeuverDistance,
  maneuverAnnouncement,
  navigationSummary,
} from './Navigation/maneuver';
export type { ManeuverIcon } from './Navigation/maneuver';
