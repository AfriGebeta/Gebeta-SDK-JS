export { API } from './namespaces';

// Re-export individual namespaces for convenience
// Not `export * as X`: React Native's default Babel preset cannot parse it.
import * as Common from './namespaces/common';
import * as Map from './namespaces/map';
import * as Clustering from './namespaces/clustering';
import * as Routing from './namespaces/routing';
import * as Navigation from './namespaces/navigation';
import * as Tracking from './namespaces/tracking';
import * as Geocoding from './namespaces/geocoding';
import * as Fencing from './namespaces/fencing';
import * as Overlay from './namespaces/overlay';
import * as Components from './namespaces/components';
import * as Events from './namespaces/events';
import * as Platform from './namespaces/platform';

export {
  Common,
  Map,
  Clustering,
  Routing,
  Navigation,
  Tracking,
  Geocoding,
  Fencing,
  Overlay,
  Components,
  Events,
  Platform,
};

// Re-export errors directly for convenience
export * from './errors';
