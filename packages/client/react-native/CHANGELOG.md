# @gebeta/react-native

## 2.0.0-beta.0

### Major Changes

- 3fa3960: 3D landmarks, trees and sun shadows on Android and iOS

  - MapLibre is now included, as our own build. Uninstall `@maplibre/maplibre-react-native` and import its components from `@gebeta/react-native/maplibre`.
  - `GebetaMap` has new `shadows`, `pitch` and `transformStyle` props. Shadows follow the device clock, or a time you set, and can be turned off.

## 1.1.1

### Patch Changes

- Updated dependencies [353b471]
  - @gebeta/api@3.3.0
  - @gebeta/core@3.3.0

## 1.1.0

### Patch Changes

- Updated dependencies [78a8ee9]
  - @gebeta/api@3.2.0
  - @gebeta/core@3.2.0

## 1.0.4

### Patch Changes

- Updated dependencies [7830e03]
- Updated dependencies [5c4deee]
  - @gebeta/core@3.1.0
  - @gebeta/api@3.1.0

## 1.0.3

### Patch Changes

- @gebeta/api@3.0.12
- @gebeta/core@3.0.12

## 1.0.2

### Patch Changes

- 69c5bba: Add README, repository, homepage, license, keywords, and bugs URL to npm package metadata

## 1.0.1

### Patch Changes

- f0bf047: Add README, repository link, homepage, license, keywords, and bugs URL to npm package metadata

## 1.0.0

### Major Changes

- 104dc71: Add React Native SDK deployment, React 19 support, and iOS setup helper

  - `@gebeta/react-native`: Add `npx @gebeta/react-native setup-ios` helper that patches consumer Podfiles for iOS builds (use_frameworks static linkage, MLRN post_install hook, Xcode 16 C++ compiler flag overrides). Add CI workflow and npm publish integration.
  - `@gebeta/react`: Update to React 19 (peerDependencies, devDependencies, @types/react). Fix children prop type.
  - Other packages: patch bumps for CI and deployment pipeline updates.

### Patch Changes

- Updated dependencies [104dc71]
  - @gebeta/api@3.0.11
  - @gebeta/core@3.0.11

## 0.2.0

### Minor Changes

- 2907c15: Add react native sdk deployment

### Patch Changes

- Updated dependencies [2907c15]
  - @gebeta/api@3.0.10
  - @gebeta/core@3.0.10
