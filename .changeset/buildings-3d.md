---
'@gebeta/api': minor
'@gebeta/core': minor
'@gebeta/js': minor
'@gebeta/react': minor
'@gebeta/react-native': minor
---

Add 3D buildings for Addis Ababa. Pass `buildings3D: true` (or `{ theme: 'dark', ... }`) to `init()` / the `GebetaMap` component, or call `sdk.setBuildings3D()` at runtime. Heights come from GlobalBuildingAtlas; tall buildings get glass facades, and the dark theme recolors the base map.

Add `@gebeta/js/landmarks` with `LandmarksLayer`, which renders glTF landmark models (Mapbox-style hand-made towers) in place of their extruded buildings. Requires the optional `three` peer dependency.
