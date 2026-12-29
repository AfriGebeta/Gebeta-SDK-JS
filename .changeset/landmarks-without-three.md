---
'@gebeta/js': minor
'@gebeta/react': minor
---

Landmark models no longer need `three`

`LandmarksLayer` draws the models itself, with the map's own WebGL context, and looks the same. You can uninstall `three` if nothing else in your app uses it. With it, landmarks came to about 160 KB gzipped; now they are about 28 KB.

- Nothing changes in your code: the options and the models stay as they are.
- Landmarks with the same `url`, such as buses, share one download and one copy in memory.
- Needs WebGL 2. Without it the map keeps the extruded buildings.
- Coats, sheen, transmission, animations and bones in your own models are ignored. The landmark models guide lists what is supported.
