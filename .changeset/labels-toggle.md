---
'@gebeta/api': minor
'@gebeta/core': minor
'@gebeta/js': minor
'@gebeta/react': minor
'@gebeta/react-native': minor
---

Show or hide the names on the map

- `@gebeta/js`: `sdk.setLabelsVisible(false)` and `init({ labelsVisible: false })`. Takes effect without reloading the style and stays in force when the style changes.
- `@gebeta/react` and `@gebeta/react-native`: the `labelsVisible` prop on `GebetaMap`.

It covers places, streets, water, road numbers and points of interest, on flat and 3D maps. Markers and layers you added yourself stay.
