# 3D Map

Render Addis Ababa in 3D: real building heights, trees, raised bridges, the light rail with moving
trains, lane markings, landmark models and sun shadows, in three themes.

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

Buildings rise out of the ground from zoom 14. Towers of 40 m and taller get a glass color.
Without a `style` or `styleUrl` of your own, the map uses Gebeta's 3D style
(`API.Map.Constants.BUILDINGS_3D.STYLE_URL`). Trees, bridges and lane markings need that style; with
another one you get the buildings only.

## Themes

| `theme`            | Look                                                             |
| ------------------ | ---------------------------------------------------------------- |
| `modern` (default) | Dark asphalt with lane markings, bright greens, pastel buildings |
| `light`            | Gebeta's blue-grey daytime colors                                |
| `dark`             | The city at dusk: slate ground, teal parks, strong shadows       |

Labels have a contrast of at least 4.5:1 with their outline in every theme.

## Options

Everything can be turned off with `false` or adjusted with an object. Colors default to the theme's.

```js
sdk.init({
  container: 'map',
  buildings3D: {
    theme: 'modern', // 'modern' | 'light' | 'dark'
    minZoom: 14, // zoom where buildings start rising
    heightScale: 1, // exaggerate (>1) or flatten (<1) every building
    glassFacades: false, // textured curtain walls on tall buildings
    sky: true, // sky and horizon fog when tilted
    occludeLabels: true, // glass towers cover labels behind them (low-rise never do)
    trees: { maxTrees: 12000, scale: 1, faceted: false, color: '#9ccf7c' },
    bridges: {
      height: 6, // meters
      rampLength: 50, // meters
      parapets: true,
      piers: true,
      laneLines: true,
      roadColor: '#55575e',
      structureColor: '#e9e5e3',
    },
    railway: {
      trains: true, // trains moving along both lines
      lineColors: { green: '#1f9d55', blue: '#2b6fd6' }, // trains and station roofs
    },
    laneArrows: { color: '#ffffff', straight: true, turns: true, spacing: 120 },
    laneLines: { color: '#e9e9ec', centerColor: '#e3b94a' },
    shadows: { color: '#3a3142', opacity: 0.3 },
    labels: { scale: 1, pointsOfInterest: true },
    adaptiveResolution: true, // fewer pixels while a slow device moves the map
  },
});
```

Colors of trees, bridges, shadows and arrows must be `#rrggbb`. The camera tilts up to 70° unless you
pass `maxPitch`; flatter views load many more tiles and enlarge the labels near the camera.

To hide all names at once, use [`setLabelsVisible(false)`](./map-setup.md#labels) instead of `labels`.

## Trees

Trees show where trees stand and how they accumulate, not an exact count. Their positions come
from satellite imagery; crowns close together are grouped into fewer, wider ones. A forest looks
dense and a street row stays a row, while the tiles stay small and the map stays fast.

## Light rail

Both lines of the Addis Ababa Light Rail are drawn from zoom 15: viaducts on columns, the ramps
and walls where they come down to the street, tracks with sleepers and rails, the masts and
contact wire, platforms with canopies in the line's color, and the tunnel mouth near Menelik II
Square. Below zoom 16 the style draws the green and blue lines flat.

Trains run the lines all day, stopping at every station. They follow a typical pattern of
speeds and stops and are spaced evenly; they are not live positions. The tracks come from
OpenStreetMap (`API.Map.Constants.BUILDINGS_3D.RAILWAY_URL`), checked against satellite imagery.

## Performance

The 3D scene is a separate chunk of about 16 KB (gzipped), loaded only with `buildings3D`. All
trees are drawn in two draw calls at 16 bytes each, all bridges in one, from tiles the map has
already loaded. The light rail is one mesh and two instanced draws for the trains; while a train
is in view the map redraws 30 times a second, otherwise only when it moves. Landmark models are a
separate entry of about 28 KB (gzipped).

Streets and parks load first, then the buildings, then trees and landmarks. On a device that can't
keep up, the map draws fewer pixels while it moves and is sharp again when it rests.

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

<GebetaMap auth={auth} center={[38.7614, 9.0112]} zoom={16} buildings3D={{ theme: 'dark' }} />;
```

Changing the `buildings3D` prop updates the live map.

## React Native

```jsx
import { GebetaMap } from '@gebeta/react-native';

<GebetaMap auth={auth} center={[38.7614, 9.0112]} zoom={16} buildings3D />;
```

On native, trees are flat round crowns, bridges, roads and the light rail stay flat, shadows are simple, and the sky
is not drawn. The options marked "Web only" in the types have no effect there.

## Landmark models

Notable towers can be drawn as hand-made 3D models instead of plain boxes, the way Mapbox
renders landmarks. Add a `LandmarksLayer`; there is nothing else to install:

```js
import { LandmarksLayer } from '@gebeta/js/landmarks';

const map = sdk.init({ container: 'map', buildings3D: true });

// Gebeta's landmarks: CBE HQ, National Palace, Adwa Victory Memorial and more
new LandmarksLayer(map, { modelsUrl: 'https://tiles.gebeta.app/static/models/models.json' });

// or your own
const landmarks = new LandmarksLayer(map, {
  layerId: 'my-landmarks',
  landmarks: [
    {
      id: 'head-office',
      url: '/models/head-office.glb',
      lngLat: [38.754265, 9.016549],
      bearing: 17.7,
    },
  ],
});

landmarks.remove('head-office'); // restores the extruded building
```

Models are glTF binary (`.glb`) in meters with +Y up and the origin at the ground-floor
center. The 3D building under each model is left out automatically, models and buildings
occlude each other correctly, and landmarks survive `setBuildings3D()` theme switches.
See [Landmark models](./landmark-models.md) for the full model spec.

Parts thinner than about a meter (fins, railings) flicker from afar. Give them a material named
`detail` and they are drawn only from close by.

### Hotspots

`hotspots: true` floats a round picture with the name over each landmark. A click flies to it.

```js
const landmarks = new LandmarksLayer(map, {
  modelsUrl: 'https://tiles.gebeta.app/static/models/models.json',
  hotspots: {
    size: 56, // pixels
    minZoom: 15,
    maxDistance: 1500, // meters from the center of the map
    flyTo: true,
    onClick: id => openCard(id),
  },
});

landmarks.setHotspots(false);
```

Your own landmarks need a `name` to get one. The picture is drawn from the model, seen from the side
it faces (`facing`, a bearing, south-east by default); set `image` to use a photo instead.

In React, import it from `@gebeta/react/landmarks`.

Landmarks switch to dusk lighting (their own colors, a little cooler and dimmer) when the map is dark, for example after `setBuildings3D({ theme: 'dark' })`. Force it with
`lighting: 'day' | 'night'` or `landmarks.setLighting(...)`. Landmarks are drawn over map
labels so labels behind a tower don't show through it; pass `occludeLabels: false` to keep
labels on top.
