---
'@gebeta/react-native': minor
---

Buses drive their route on the 3D map on Android and iOS

- `gebeta-model` models with a `path` drive along it, in the same place as on the web map. Before, they stayed parked.
- The `addThreeD` helper in the README now passes on each model's direction and route. Update your copy, or the buses face north and do not move.
- Models with the same `url` share one copy in memory.
- Moving buses redraw the map at most 15 times a second, or 30 on `high`. On `low` they stay parked.
