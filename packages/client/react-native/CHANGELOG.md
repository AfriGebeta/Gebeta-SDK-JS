# @gebeta/react-native

## 2.0.0-beta.4

### Patch Changes

- Updated dependencies [0df544d]
  - @gebeta/core@3.4.0-beta.1
  - @gebeta/api@3.4.0-beta.1

## 2.0.0-beta.3

### Minor Changes

- 475c94c: Add 3D buildings for Addis Ababa. Pass `buildings3D: true` (or `{ theme: 'dark', ... }`) to `init()` / the `GebetaMap` component, or call `sdk.setBuildings3D()` at runtime. Heights come from GlobalBuildingAtlas; three themes: `modern` (default), `light` and `dark`.

  `buildings3D` uses Gebeta's 3D style by default, with trees grouped into canopy, raised bridges with ramps and piers, lane markings and sun shadows. These are loaded on demand and need no extra dependency; turn them off or adjust them with `trees`, `bridges`, `laneArrows`, `laneLines`, `shadows` and `labels`. React Native gets the same style with flat tree crowns.

  Add `@gebeta/js/landmarks` with `LandmarksLayer`, which renders glTF landmark models (Mapbox-style hand-made towers) in place of their extruded buildings. Pass `modelsUrl` to load Gebeta's hosted landmarks, each when the camera comes near it, and `hotspots: true` for round pictures with names over them that fly to the landmark on click. Requires the optional `three` peer dependency.

- 6b34bd9: Show or hide the names on the map

  - `@gebeta/js`: `sdk.setLabelsVisible(false)` and `init({ labelsVisible: false })`. Works without reloading the style and stays in force when the style changes.
  - `@gebeta/react` and `@gebeta/react-native`: the `labelsVisible` prop on `GebetaMap`.

  It covers places, streets, water, road numbers and points of interest, on flat and 3D maps. Markers and layers you added yourself stay.

### Patch Changes

- Updated dependencies [475c94c]
- Updated dependencies [6b34bd9]
- Updated dependencies [6b34bd9]
  - @gebeta/api@3.4.0-beta.0
  - @gebeta/core@3.4.0-beta.0

## 2.0.0-beta.2

### Minor Changes

- 7458ca1: Buses drive their route on the 3D map on Android and iOS

  - `gebeta-model` models with a `path` drive along it, in the same place as on the web map. Before, they stayed parked.
  - The `addThreeD` helper in the README now passes on each model's direction and route. Update your copy, or the buses face north and do not move.
  - Models with the same `url` share one copy in memory.
  - Moving buses redraw the map at most 15 times a second, or 30 on `high`. On `low` they stay parked.

## 2.0.0-beta.1

### Minor Changes

- 8f2894e: 3D bridges and the Addis Ababa light rail on Android and iOS

  - The new `gebeta-bridges` layer draws road bridges with ramps, railings and columns.
  - The new `gebeta-rail` layer draws the light rail with its viaducts, stations and trains. The trains follow a typical timetable, not live positions.
  - Trains only redraw the map while one is moving in view. `trains: 'still'` or `quality="low"` stops that.

- cef9f08: 3D maps use less power and memory

  - The map no longer redraws all the time when nothing moves, which made phones warm.
  - Moving around the map no longer fills memory with map tiles that are off the screen.
  - Landmarks load when they come into view and are freed when they are far away.
  - `GebetaMap` has a new `quality` prop: `low`, `medium` (default) or `high`.

  The package no longer includes test files.

### Patch Changes

- d1092f6: Security: your API key or access token is now only sent to `gebeta.app` servers. Before, it was added to every URL in a map style, including sprites, fonts and tiles on other servers. This also affected the built-in Terrain style, whose icons are on GitHub.

  The README now explains how to add landmarks and trees and how to change the 3D style.

## 2.0.0-beta.0

### Major Changes

- 3fa3960: 3D landmarks, trees and sun shadows on Android and iOS

  - MapLibre is now included, as our own build. Uninstall `@maplibre/maplibre-react-native` and import its components from `@gebeta/react-native/maplibre`.
  - `GebetaMap` has new `shadows`, `pitch` and `transformStyle` props. Shadows follow the device clock, or a time you set, and can be turned off.

## 1.1.1

### Patch Changes

- Updated dependencies [353b471]
  - @gebeta/api@3.3.0
  - @gebeta/core@3.3.0

## 1.1.0

### Patch Changes

- Updated dependencies [78a8ee9]
  - @gebeta/api@3.2.0
  - @gebeta/core@3.2.0

## 1.0.4

### Patch Changes

- Updated dependencies [7830e03]
- Updated dependencies [5c4deee]
  - @gebeta/core@3.1.0
  - @gebeta/api@3.1.0

## 1.0.3

### Patch Changes

- @gebeta/api@3.0.12
- @gebeta/core@3.0.12

## 1.0.2

### Patch Changes

- 69c5bba: Add README, repository, homepage, license, keywords, and bugs URL to npm package metadata

## 1.0.1

### Patch Changes

- f0bf047: Add README, repository link, homepage, license, keywords, and bugs URL to npm package metadata

## 1.0.0

### Major Changes

- 104dc71: Add React Native SDK deployment, React 19 support, and iOS setup helper

  - `@gebeta/react-native`: Add `npx @gebeta/react-native setup-ios` helper that patches consumer Podfiles for iOS builds (use_frameworks static linkage, MLRN post_install hook, Xcode 16 C++ compiler flag overrides). Add CI workflow and npm publish integration.
  - `@gebeta/react`: Update to React 19 (peerDependencies, devDependencies, @types/react). Fix children prop type.
  - Other packages: patch bumps for CI and deployment pipeline updates.

### Patch Changes

- Updated dependencies [104dc71]
  - @gebeta/api@3.0.11
  - @gebeta/core@3.0.11

## 0.2.0

### Minor Changes

- 2907c15: Add react native sdk deployment

### Patch Changes

- Updated dependencies [2907c15]
  - @gebeta/api@3.0.10
  - @gebeta/core@3.0.10
