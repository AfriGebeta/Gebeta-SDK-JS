# @gebeta/core

## 3.4.0-beta.1

### Patch Changes

- 0df544d: Encode the API key in request and tile URLs, so keys with characters such as `+`, `&` or `#` work
  - @gebeta/api@3.4.0-beta.1

## 3.4.0-beta.0

### Minor Changes

- 475c94c: Add 3D buildings for Addis Ababa. Pass `buildings3D: true` (or `{ theme: 'dark', ... }`) to `init()` / the `GebetaMap` component, or call `sdk.setBuildings3D()` at runtime. Heights come from GlobalBuildingAtlas; three themes: `modern` (default), `light` and `dark`.

  `buildings3D` uses Gebeta's 3D style by default, with trees grouped into canopy, raised bridges with ramps and piers, lane markings and sun shadows. These are loaded on demand and need no extra dependency; turn them off or adjust them with `trees`, `bridges`, `laneArrows`, `laneLines`, `shadows` and `labels`. React Native gets the same style with flat tree crowns.

  Add `@gebeta/js/landmarks` with `LandmarksLayer`, which renders glTF landmark models (Mapbox-style hand-made towers) in place of their extruded buildings. Pass `modelsUrl` to load Gebeta's hosted landmarks, each when the camera comes near it, and `hotspots: true` for round pictures with names over them that fly to the landmark on click. Requires the optional `three` peer dependency.

- 6b34bd9: Show or hide the names on the map

  - `@gebeta/js`: `sdk.setLabelsVisible(false)` and `init({ labelsVisible: false })`. Works without reloading the style and stays in force when the style changes.
  - `@gebeta/react` and `@gebeta/react-native`: the `labelsVisible` prop on `GebetaMap`.

  It covers places, streets, water, road numbers and points of interest, on flat and 3D maps. Markers and layers you added yourself stay.

### Patch Changes

- 6b34bd9: Security: `createTileTransform` only adds your API key or access token to requests to `gebeta.app` servers.
- Updated dependencies [475c94c]
- Updated dependencies [6b34bd9]
  - @gebeta/api@3.4.0-beta.0

## 3.3.0

### Minor Changes

- 353b471: Forward geocoding with an API key now uses the v2 search endpoint (`/v2/search/geocode`, with `proximity=ip`). Results keep the `{ name, lngLat }` shape and now also include `id`, `display_name`, `category`, `address` and `neighborhood`. Service-account auth and reverse geocoding stay on v1. Adds `API.Geocoding.Constants.SEARCH_URL`.

### Patch Changes

- Updated dependencies [353b471]
  - @gebeta/api@3.3.0

## 3.2.0

### Patch Changes

- Load in plain Node.js ESM: relative imports in the published `dist` now carry explicit `.js` / `/index.js` extensions and the package declares `"type": "module"` (previously `import '@gebeta/core'` failed outside a bundler with `ERR_MODULE_NOT_FOUND` / `ERR_UNSUPPORTED_DIR_IMPORT`).
- Updated dependencies [78a8ee9]
  - @gebeta/api@3.2.0

## 3.1.0

### Minor Changes

- 5c4deee: Add Gebeta-branded map building blocks so apps never import the map engine directly:

  - `gebeta` namespace (also named exports, and `window.gebeta` on CDN): `Marker`, `Popup`, `LngLat`, `LngLatBounds`, `MercatorCoordinate`, `NavigationControl`, `GeolocateControl`, `FullscreenControl`, `ScaleControl`, `AttributionControl`, `TerrainControl`, `addProtocol`, `removeProtocol`; types `GebetaMapInstance`, `GeoJSONSource`, `MapMouseEvent`.
  - `sdk.addMarker({ lngLat, color | imageUrl | element, anchor, popup, draggable, onClick, onDragEnd })` and `sdk.addPopup({ lngLat, text | html | element })`.
  - `import '@gebeta/js/style.css'` replaces the engine stylesheet import.
  - `@gebeta/react` re-exports all of the above.

### Patch Changes

- 7830e03: Fix standalone managers and React typings:

  - Geocoding: accept the API's `"Ok"` success message case-insensitively (forward and reverse geocoding failed with "Geocoding failed: Ok").
  - `GeocodingManager`, `DirectionsManager` and `NavigationManager` now accept an `AuthManager` instance or a legacy API key string (previously only an internal resolved-auth object worked, so `new GeocodingManager(new AuthManager(...))` crashed).
  - `GebetaMaps` (React): `style` and `className` now apply to the map wrapper instead of being passed to MapLibre as the map style; new `mapStyle` prop sets the map style; passing both `apiKey` and `auth` now throws a `ValidationError`.
  - `GebetaMaps` props are fully typed (previously collapsed to `any`), so `onLoad` infers the `GebetaMaps` instance.
  - `sdk.navigation.on()` / `off()` infer the event payload type from the event name.
  - Container docs: `container` is an element id (`'map'`), not a CSS selector.

- Updated dependencies [7830e03]
- Updated dependencies [5c4deee]
  - @gebeta/api@3.1.0

## 3.0.12

### Patch Changes

- @gebeta/api@3.0.12

## 3.0.11

### Patch Changes

- 104dc71: Add React Native SDK deployment, React 19 support, and iOS setup helper

  - `@gebeta/react-native`: Add `npx @gebeta/react-native setup-ios` helper that patches consumer Podfiles for iOS builds (use_frameworks static linkage, MLRN post_install hook, Xcode 16 C++ compiler flag overrides). Add CI workflow and npm publish integration.
  - `@gebeta/react`: Update to React 19 (peerDependencies, devDependencies, @types/react). Fix children prop type.
  - Other packages: patch bumps for CI and deployment pipeline updates.

- Updated dependencies [104dc71]
  - @gebeta/api@3.0.11

## 3.0.10

### Patch Changes

- 2907c15: Add react native sdk deployment
- Updated dependencies [2907c15]
  - @gebeta/api@3.0.10

## 3.0.9

### Patch Changes

- 28524fb: version bump
- Updated dependencies [28524fb]
  - @gebeta/api@3.0.9

## 3.0.8

### Patch Changes

- ef1b6f6: Expose map ref
- Updated dependencies [ef1b6f6]
  - @gebeta/api@3.0.8

## 3.0.7

### Patch Changes

- 2c07534: Fix api key auth, homogenize auth type decision
- Updated dependencies [2c07534]
  - @gebeta/api@3.0.7

## 3.0.6

### Patch Changes

- a1ea578: Add Branding
- Updated dependencies [a1ea578]
  - @gebeta/api@3.0.6

## 3.0.5

### Patch Changes

- fe7d6b0: Build before publish
- Updated dependencies [fe7d6b0]
  - @gebeta/api@3.0.5

## 3.0.4

### Patch Changes

- 8ab28f6: fix: include dist files in npm
- Updated dependencies [8ab28f6]
  - @gebeta/api@3.0.4

## 3.0.3

### Patch Changes

- 26ad048: fix deployment path
- Updated dependencies [26ad048]
  - @gebeta/api@3.0.3

## 3.0.2

### Patch Changes

- 983fd1e: Fix unimportability issue with js package
- Updated dependencies [983fd1e]
  - @gebeta/api@3.0.2

## 3.0.1

### Patch Changes

- de1cd01: New SDK with improved consistency, validation and authentication flows
- Updated dependencies [de1cd01]
  - @gebeta/api@3.0.1
