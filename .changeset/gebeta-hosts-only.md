---
'@gebeta/react-native': patch
---

Security: your API key or access token is now only sent to `gebeta.app` servers. Before, it was added to every URL in a map style, including sprites, fonts and tiles on other servers. This also affected the built-in Terrain style, whose icons are on GitHub.

The README now explains how to add landmarks and trees and how to change the 3D style.
