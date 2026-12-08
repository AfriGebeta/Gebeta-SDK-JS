export { GebetaMap } from './GebetaMap';
export type { GebetaMapProps, GebetaMapRef } from './GebetaMap';

export { useClustering } from './hooks/useClustering';
export type { UseClusteringResult, MarkerData } from './hooks/useClustering';

export { useNavigation } from './hooks/useNavigation';
export type { UseNavigationResult } from './hooks/useNavigation';
export { NavigationPanel } from './Navigation/NavigationPanel';
export type { NavigationPanelProps } from './Navigation/NavigationPanel';

export { useGebetaMap } from './context/MapContext';

export {
  GebetaMaps,
  GeocodingManager,
  DirectionsManager,
  FenceManager,
  NavigationManager,
  ClusteringManager,
  BrowserLocationProvider,
} from '@gebeta/js';

export {
  gebeta,
  Marker,
  Popup,
  LngLat,
  LngLatBounds,
  MercatorCoordinate,
  NavigationControl,
  GeolocateControl,
  FullscreenControl,
  ScaleControl,
  AttributionControl,
  TerrainControl,
  addProtocol,
  removeProtocol,
} from '@gebeta/js';
export type {
  GebetaMapInstance,
  GebetaMarkerOptions,
  GebetaPopupOptions,
  GeoJSONSource,
  MapMouseEvent,
} from '@gebeta/js';
