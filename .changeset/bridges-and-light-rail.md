---
'@gebeta/react-native': minor
---

3D bridges and the Addis Ababa light rail on Android and iOS

- The new `gebeta-bridges` layer draws road bridges with ramps, railings and columns.
- The new `gebeta-rail` layer draws the light rail with its viaducts, stations and trains. The trains follow a typical timetable, not live positions.
- Trains only redraw the map while one is moving in view. `trains: 'still'` or `quality="low"` stops that.
