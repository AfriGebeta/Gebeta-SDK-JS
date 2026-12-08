---
'@gebeta/api': minor
'@gebeta/core': minor
'@gebeta/js': minor
'@gebeta/react': minor
'@gebeta/react-native': minor
---

Navigation follows the vehicle in 3D by default, configurable with `view` (`view: false` for the old behavior), and React and React Native get a ready-made `NavigationPanel`. New on the navigation manager: `recenter()`, `showOverview()`, the `followchange` event, and `nextStep` and `distanceToNextStep` in `progress`. Fixes the current step, which was wrong for real routes because step lengths in kilometers were read as meters.
