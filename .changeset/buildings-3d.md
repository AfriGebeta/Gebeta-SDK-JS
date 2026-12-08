---
'@gebeta/api': minor
'@gebeta/core': minor
'@gebeta/js': minor
'@gebeta/react': minor
'@gebeta/react-native': minor
---

Add 3D buildings for Addis Ababa. Pass `buildings3D: true` (or `{ theme: 'dark', ... }`) to `init()` / the `GebetaMap` component, or call `sdk.setBuildings3D()` at runtime. Heights come from GlobalBuildingAtlas; three themes: `modern` (default), `light` and `dark`.

`buildings3D` uses Gebeta's 3D style by default, with trees grouped into canopy, raised bridges with ramps and piers, lane markings and sun shadows. These are loaded on demand and need no extra dependency; turn them off or adjust them with `trees`, `bridges`, `laneArrows`, `laneLines`, `shadows` and `labels`. React Native gets the same style with flat tree crowns.

Add `@gebeta/js/landmarks` with `LandmarksLayer`, which renders glTF landmark models (Mapbox-style hand-made towers) in place of their extruded buildings. Pass `modelsUrl` to load Gebeta's hosted landmarks, each when the camera comes near it, and `hotspots: true` for round pictures with names over them that fly to the landmark on click. Requires the optional `three` peer dependency.

Navigation follows the vehicle in 3D by default, configurable with `view` (`view: false` for the old behavior), and React and React Native get a ready-made `NavigationPanel`. New on the navigation manager: `recenter()`, `showOverview()`, the `followchange` event, and `nextStep` and `distanceToNextStep` in `progress`. Fixes the current step, which was wrong for real routes because step lengths in kilometers were read as meters.
