---
'@gebeta/api': patch
'@gebeta/react-native': patch
---

Fix the "Export namespace should be first transformed" error when bundling with React Native's default Babel preset. An extra Babel plugin is no longer needed.
