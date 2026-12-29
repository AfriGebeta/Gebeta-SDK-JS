# Landmark models

Hand-made 3D models that replace the generic extruded building for notable towers, the way
Mapbox renders landmarks. Rendered by `LandmarksLayer` from `@gebeta/js/landmarks`.

Gebeta's own models are not in this repository. They are on the tile server, in the `models` folder
of the static files: `https://tiles.gebeta.app/static/models/`.

## Adding a landmark to Gebeta's map

No release is needed:

1. Copy the `.glb` into that folder. Browsers keep it for years, so a changed model needs a new file
   name, such as `stadium-v2.glb`.
2. Add it to `models.json` there, with an `id`, `name`, `url` (the file name) and `lngLat`, and the ids
   of the `buildings` it replaces. The map reads the list again on every visit.

## Model spec (for designers)

- **Format:** glTF 2.0 binary, `.glb`. Meshopt compression is supported, Draco is not.
- **Units:** meters, real-world size. The CBE HQ is ~209 m to the top of the mast.
- **Axes:** +Y up. Origin at the center of the ground floor footprint.
- **Orientation:** model it facing any way; the map rotates it with `bearing` (degrees
  clockwise from north). Keeping the long axis on +X makes bearings easy to reason about.
- **Materials:** PBR metallic-roughness. Glass reads best around `metallic 0.5`,
  `roughness 0.2` with a mid-blue base color; the layer reflects a sky environment.
  Keep textures small (≤ 1024 px) and few.
- **Extensions:** `KHR_mesh_quantization`, `KHR_texture_transform`, `KHR_materials_unlit`,
  `KHR_materials_emissive_strength` and `EXT_texture_webp`. Coats, sheen, transmission and other
  material extensions are ignored; a model that requires anything else is not shown.
- **Still:** animations, bones, lights, points and lines are not drawn.
- **Budget:** aim for under 50k triangles and under 2 MB per landmark.
- **Look:** symbolic, recognizable shapes rather than photo-real detail, so labels and icons
  stay readable on top.

## Placing a model

The layer draws the models itself, so there is nothing to install besides the SDK. It needs WebGL 2;
in a browser without it the map keeps the extruded buildings.

```js
import { LandmarksLayer } from '@gebeta/js/landmarks';

new LandmarksLayer(map, {
  landmarks: [
    {
      id: 'cbe-hq',
      url: '/models/cbe-hq.glb',
      lngLat: [38.754265, 9.016549], // footprint center
      bearing: 17.7,
    },
  ],
});
```

The extruded buildings under the model (footprint containing `lngLat`, or centered within
`replaceRadius` meters, default 25) are flattened automatically.
