---
'@gebeta/react-native': minor
---

3D maps use less power and memory

- The map no longer redraws all the time when nothing moves, which made phones warm.
- Landmarks load when they come into view and are freed when they are far away.
- `GebetaMap` has a new `quality` prop: `low`, `medium` (default) or `high`.

The package no longer includes test files.
