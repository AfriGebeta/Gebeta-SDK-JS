# 3D Buildings

Render Addis Ababa in 3D with real building heights, glass towers, light and dark themes.

Heights come from [GlobalBuildingAtlas](https://github.com/zhu-xlab/GlobalBuildingAtlas)
(TUM, CC BY 4.0), which estimates a height for every footprint from satellite imagery.
Coverage is Addis Ababa (`API.Map.Constants.BUILDINGS_3D.BOUNDS`); elsewhere the map keeps its
flat buildings.

## Enable

```js
const sdk = new GebetaMaps({ auth: { accessToken, refreshToken } });
sdk.init({
  container: 'map',
  center: [38.7614, 9.0112], // Meskel Square
  zoom: 16,
  buildings3D: true, // tilts the camera to 60° unless you pass `pitch`
});
```

Buildings rise out of the ground from zoom 14. Towers of 40 m and taller get glass facades.

## Options

```js
sdk.init({
  container: 'map',
  buildings3D: {
    theme: 'dark', // 'light' (default) | 'dark' — dark also recolors the base map
    minZoom: 14, // zoom where buildings start rising
    heightScale: 1, // exaggerate (>1) or flatten (<1) every building
    glassFacades: true, // textured curtain walls on tall buildings
    sky: true, // sky and horizon fog when tilted
    occludeLabels: true, // glass towers cover labels behind them (low-rise never do)
  },
});
```

## Choosing glass towers

`glass` decides which buildings render as glass towers. Every building carries `height`
(meters) and, where OpenStreetMap knows it, `material` (`glass`, `concrete`, `brick`, ...).

```js
sdk.setBuildings3D({ glass: { minHeight: 40 } }); // default: 40 m and taller
sdk.setBuildings3D({ glass: { minHeight: 60 } }); // only very tall towers
sdk.setBuildings3D({ glass: { minHeight: null } }); // only buildings tagged as glass
sdk.setBuildings3D({ glass: { useMaterial: false } }); // height only, ignore material
sdk.setBuildings3D({ glass: { filter: ['>=', ['get', 'height'], 25] } }); // any filter
sdk.setBuildings3D({ glass: false }); // no glass towers
```

The same `glass` object works in `init({ buildings3D: { glass } })` and the React and React
Native `buildings3D` prop.

By default material data wins over height: a building tagged `glass` is glass at any height,
and one tagged with another material is never glass. Glass is a styling choice unless material
data says otherwise, so tagging `building:material` in OpenStreetMap makes it accurate.

## Change at runtime

```js
sdk.setBuildings3D({ theme: 'dark' }); // switch theme
sdk.setBuildings3D(false); // back to flat
sdk.getMap().easeTo({ pitch: 60, bearing: -30, zoom: 16.5 });
```

`setBuildings3D()` reloads the style. Markers and popups stay, but layers you added yourself
with `map.addLayer()` need to be re-added on the next `style.load` event.

## React

```jsx
import { GebetaMap } from '@gebeta/react';

<GebetaMap auth={auth} center={[38.7614, 9.0112]} zoom={16} buildings3D={{ theme: 'light' }} />;
```

Changing the `buildings3D` prop updates the live map.

## React Native

```jsx
import { GebetaMap } from '@gebeta/react-native';

<GebetaMap auth={auth} center={[38.7614, 9.0112]} zoom={16} buildings3D />;
```

On native, tall buildings use a flat glass color instead of the facade texture, and the sky is
not drawn.

## Data

The tileset is built by `scripts/buildings3d/build_tiles.py`, which downloads only the Addis
Ababa part of GlobalBuildingAtlas and tiles it with tippecanoe. See
`scripts/buildings3d/README.md` to rebuild it or extend the coverage.

## Landmark models

Notable towers can be drawn as hand-made 3D models instead of plain boxes, the way Mapbox
renders landmarks. Install `three` (an optional peer dependency) and add a `LandmarksLayer`:

```js
import { LandmarksLayer } from '@gebeta/js/landmarks';

const map = sdk.init({ container: 'map', buildings3D: true });
const landmarks = new LandmarksLayer(map, {
  landmarks: [
    {
      id: 'cbe-hq',
      url: 'https://assets.gebeta.app/models/landmarks/cbe-hq.glb',
      lngLat: [38.754265, 9.016549],
      bearing: 17.7,
    },
  ],
});

landmarks.remove('cbe-hq'); // restores the extruded building
```

Models are glTF binary (`.glb`) in meters with +Y up and the origin at the ground-floor
center. The 3D building under each model is flattened automatically, models and buildings
occlude each other correctly, and landmarks survive `setBuildings3D()` theme switches.
See `packages/assets/models/landmarks/README.md` for the full model spec.

Landmarks switch to night lighting (moonlight, night-sky reflections, glowing glass) when the
map is dark, for example after `setBuildings3D({ theme: 'dark' })`. Force it with
`lighting: 'day' | 'night'` or `landmarks.setLighting(...)`. Landmarks are drawn over map
labels so labels behind a tower don't show through it; pass `occludeLabels: false` to keep
labels on top.
