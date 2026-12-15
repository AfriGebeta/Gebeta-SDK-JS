---
'@gebeta/core': patch
'@gebeta/react-native': patch
---

Security: in React Native, your API key or access token is now only sent to `gebeta.app` servers. Before, it was added to every URL in a map style, including sprites, fonts and tiles on other servers. This also affected the Terrain style, whose icons are on GitHub.
