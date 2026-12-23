# Map Setup

## Basic map

```js
import { GebetaMaps } from '@gebeta/js';

const gebetaMap = new GebetaMaps({
  auth: { accessToken, refreshToken },
});

const map = gebetaMap.init({
  container: 'map', // DOM element ID or HTMLElement
  center: [38.7685, 9.0161], // [lng, lat] — defaults to Addis Ababa
  zoom: 12,
  navigationControl: true, // adds zoom/compass controls
});
```

## Map styles

```js
import { API } from '@gebeta/api';

gebetaMap.init({
  container: 'map',
  style: API.Map.Constants.MAP_STYLES.STANDARD, // default
  // style: API.Map.Constants.MAP_STYLES.SATELLITE,
  // style: API.Map.Constants.MAP_STYLES.TERRAIN,
});
```

## Labels

Hide the names on the map (places, streets, water, road numbers and points of interest), for example for a quiz or a clean screenshot:

```js
gebetaMap.init({ container: 'map', labelsVisible: false }); // start without labels
gebetaMap.setLabelsVisible(true); // show them; no reload
gebetaMap.areLabelsVisible(); // true
```

This works with every style, flat or 3D. Markers, layers you added yourself and the names on [landmark hotspots](./buildings-3d.md#hotspots) stay. In React and React Native, use the `labelsVisible` prop:

```jsx
<GebetaMap auth={auth} buildings3D labelsVisible={showNames} />
```

## Accessing the underlying MapLibre instance

```js
const map = gebetaMap.getMap();

// Now you can use any MapLibre GL JS API directly
map.on('click', e => {
  console.log(e.lngLat);
});
```

## React

```jsx
import { GebetaMap } from '@gebeta/react';

const auth = { accessToken, refreshToken };
const mapStyle = { width: '100%', height: '400px' };

function App() {
  return <GebetaMap auth={auth} style={mapStyle} />;
}
```

::: tip
The `GebetaMap` React component manages the map lifecycle automatically. Use the `onLoad` callback or child components with `useClustering()` to interact with the map.
:::
