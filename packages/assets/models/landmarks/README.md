# Landmark models

Hand-made 3D models that replace the generic extruded building for notable towers, the way
Mapbox renders landmarks. Rendered by `LandmarksLayer` from `@gebeta/js/landmarks`.

`cbe-hq-placeholder.glb` is a generated stand-in for the Commercial Bank of Ethiopia
headquarters (`scripts/buildings3d/make_placeholder_landmark.mjs`). Replace it with the
designer's model when it is ready.

## Model spec (for designers)

- **Format:** glTF 2.0 binary, `.glb`. Draco/meshopt compression is not supported yet.
- **Units:** meters, real-world size. The CBE HQ is ~209 m to the top of the mast.
- **Axes:** +Y up. Origin at the center of the ground floor footprint.
- **Orientation:** model it facing any way; the map rotates it with `bearing` (degrees
  clockwise from north). Keeping the long axis on +X makes bearings easy to reason about.
- **Materials:** PBR metallic-roughness. Glass reads best around `metallic 0.5`,
  `roughness 0.2` with a mid-blue base color; the layer reflects a sky environment.
  Keep textures small (≤ 1024 px) and few.
- **Budget:** aim for under 50k triangles and under 2 MB per landmark.
- **Look:** symbolic, recognizable shapes rather than photo-real detail, so labels and icons
  stay readable on top.

## Placing a model

```js
import { LandmarksLayer } from '@gebeta/js/landmarks';

new LandmarksLayer(map, {
  landmarks: [
    {
      id: 'cbe-hq',
      url: 'https://assets.gebeta.app/models/landmarks/cbe-hq.glb',
      lngLat: [38.754265, 9.016549], // footprint center
      bearing: 17.7,
    },
  ],
});
```

The extruded buildings under the model (footprint containing `lngLat`, or centered within
`replaceRadius` meters, default 25) are flattened automatically.
