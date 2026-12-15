---
'@gebeta/react-native': major
---

3D landmarks, trees and sun shadows on Android and iOS

- MapLibre is now included, as our own build. Uninstall `@maplibre/maplibre-react-native` and import its components from `@gebeta/react-native/maplibre`.
- `GebetaMap` has new `shadows`, `pitch` and `transformStyle` props. Shadows follow the device clock, or a time you set, and can be turned off.
