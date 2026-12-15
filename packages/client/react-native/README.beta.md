# @gebeta/react-native 2.0 (beta)

React Native SDK for Gebeta Maps. Version 2 includes our own build of MapLibre, with native 3D landmarks, 3D trees and sun shadows. There is no separate MapLibre package to install.

Everything works on both Android and iOS.

## Requirements

- React Native 0.80 or newer with the New Architecture, and React 19.1 or newer
- Android: `minSdkVersion` 24 or higher. 3D needs OpenGL ES 3.0. You do not need the NDK or any Gradle changes
- iOS 15.1 or newer

## Install

```bash
npm install @gebeta/react-native@beta
```

On iOS, also run:

```bash
npx setup-ios
cd ios && pod install
```

Rebuild the app afterwards. Reloading the JavaScript is not enough.

### Xcode 27: the app closes at launch

Apps built with Xcode 27 must use Apple's scene life cycle. The React Native 0.86 app template does not yet, so a new app closes at launch on iOS 27, with or without this package. If yours does:

1. In `AppDelegate.swift`, delete the `window = UIWindow(...)` line and the `factory.startReactNative(...)` call, and add this class. Use your app's own module name:

   ```swift
   class SceneDelegate: UIResponder, UIWindowSceneDelegate {
     var window: UIWindow?

     func scene(
       _ scene: UIScene,
       willConnectTo session: UISceneSession,
       options connectionOptions: UIScene.ConnectionOptions
     ) {
       guard let windowScene = scene as? UIWindowScene,
         let app = UIApplication.shared.delegate as? AppDelegate
       else { return }
       let window = UIWindow(windowScene: windowScene)
       self.window = window
       app.window = window
       app.reactNativeFactory?.startReactNative(withModuleName: "YourApp", in: window, launchOptions: nil)
     }
   }
   ```

2. In `Info.plist`, add:

   ```xml
   <key>UIApplicationSceneManifest</key>
   <dict>
     <key>UIApplicationSupportsMultipleScenes</key>
     <false/>
     <key>UISceneConfigurations</key>
     <dict>
       <key>UIWindowSceneSessionRoleApplication</key>
       <array>
         <dict>
           <key>UISceneConfigurationName</key>
           <string>Default Configuration</string>
           <key>UISceneDelegateClassName</key>
           <string>$(PRODUCT_MODULE_NAME).SceneDelegate</string>
         </dict>
       </array>
     </dict>
   </dict>
   ```

## Upgrade from 1.x

1. Uninstall MapLibre, because version 2 includes it: `npm uninstall @maplibre/maplibre-react-native`
2. If your code imports MapLibre components, change `@maplibre/maplibre-react-native` to `@gebeta/react-native/maplibre`.
3. Expo: in `app.json`, change the `@maplibre/maplibre-react-native` plugin to `@gebeta/react-native`.
4. On iOS, run `pod install`.

To go back, install `@gebeta/react-native@1` and `@maplibre/maplibre-react-native@11`, and rebuild.

## Show a map

```tsx
import { GebetaMap } from '@gebeta/react-native';

export default function App() {
  return (
    <GebetaMap apiKey="your-api-key" center={[38.7685, 9.0161]} zoom={12} style={{ flex: 1 }} />
  );
}
```

## Sun shadows

Use the 3D style and add the `gebeta-shadows` layer just below the buildings:

```tsx
import { GebetaMap, getGebetaCoreVersion } from '@gebeta/react-native';

const BUILDINGS = 'gebeta-buildings-3d';

function withShadows(style: Record<string, any>) {
  const index = style.layers.findIndex((l: any) => l.id === BUILDINGS);
  const source = style.sources[BUILDINGS];
  // Without the 3D engine, keep the style's own flat shadows.
  if (!getGebetaCoreVersion() || index === -1 || !source) return style;

  for (const layer of style.layers) {
    if (['gebeta-buildings-3d-shadow', 'gebeta-trees-shadow'].includes(layer.id)) {
      layer.layout = { ...layer.layout, visibility: 'none' };
    }
  }
  style.layers.splice(index, 0, {
    id: 'gebeta-shadows',
    type: 'gebeta-shadows',
    properties: {
      tiles: source.tiles[0],
      sourceLayer: style.layers[index]['source-layer'],
      tileMinzoom: source.minzoom ?? 14,
      tileMaxzoom: source.maxzoom ?? 16,
    },
  });
  return style;
}

export default function App() {
  return (
    <GebetaMap
      apiKey="your-api-key"
      styleUrl="https://tiles.gebeta.app/styles/standard/3d.json"
      transformStyle={withShadows}
      shadows={{ mode: 'system' }}
      center={[38.7553, 9.0135]}
      zoom={16.2}
      pitch={60}
      style={{ flex: 1 }}
    />
  );
}
```

`shadows` can change at any time:

| Setting                                 | Effect                                                            |
| --------------------------------------- | ----------------------------------------------------------------- |
| `{ enabled: false }`                    | No shadows                                                        |
| `{ mode: 'system' }`                    | Follows the device clock through the day (default). None at night |
| `{ mode: 'time', time: new Date(...) }` | Lights the map for that moment                                    |
| `{ mode: 'sun', azimuth, altitude }`    | Places the sun directly, in degrees                               |
| `opacity`, `color`                      | Shadow darkness (0 to 1) and colour (`#rrggbb`)                   |

The [3D page of the example app](https://github.com/AfriGebeta/Gebeta-SDK-JS/blob/main/apps/react-native/src/pages/ThreeD.tsx) also adds the landmark and tree layers.

## Licences

This package includes modified versions of MapLibre React Native (MIT) and MapLibre Native (BSD 2-Clause). See `NOTICE.md` and `licenses/`.
