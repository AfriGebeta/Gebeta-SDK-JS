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

## 3D landmarks, trees, shadows, bridges and light rail

Start from a Gebeta 3D style. It already has the 3D buildings. Then use `transformStyle` to add the Gebeta layers. Put this helper in `threeD.ts`:

```ts
import { getGebetaCoreVersion } from '@gebeta/react-native';

const MODELS_URL = 'https://tiles.gebeta.app/static/models/';
const BUILDINGS = 'gebeta-buildings-3d';
const NATURE = 'gebeta-nature-3d';
/** The style's flat bridges. The 3D ones take over from zoom 15. */
const FLAT_BRIDGE = /^(road|lane|edge-line)-.*-bridge$|^bridge-railing-/;

export type Landmark = {
  id: string;
  url: string;
  lngLat: [number, number];
  /** Ids of the plain buildings that this model replaces. */
  buildings?: number[];
  /** Degrees clockwise from north. */
  bearing?: number;
  /** A route it drives along, such as a bus, at `speed` m/s from `start` metres. */
  path?: [number, number][];
  speed?: number;
  start?: number;
  wheelbase?: number;
};

export async function loadLandmarks(): Promise<Landmark[]> {
  const response = await fetch(`${MODELS_URL}models.json`);
  return response.ok ? response.json() : [];
}

/** `theme` colours the bridges and the rail: 'light' for Standard, 'modern' or 'dark'. */
export function addThreeD(landmarks: Landmark[], theme = 'light') {
  return (style: Record<string, any>) => {
    // The Modern and Dark styles draw glass towers in a second buildings layer.
    const buildings = style.layers.filter(
      (l: any) => l.type === 'fill-extrusion' && l.source === BUILDINGS
    );
    if (!getGebetaCoreVersion() || buildings.length === 0) return style;

    // Hide the plain buildings under the landmarks, and the style's flat shadows and trees.
    const replaced = landmarks.flatMap(l => l.buildings ?? []);
    const hide = ['!', ['in', ['id'], ['literal', replaced]]];
    for (const layer of buildings) {
      layer.filter = layer.filter ? ['all', layer.filter, hide] : hide;
    }
    for (const layer of style.layers) {
      if (['gebeta-buildings-3d-shadow', 'gebeta-trees-shadow'].includes(layer.id)) {
        layer.layout = { ...layer.layout, visibility: 'none' };
      }
      if (layer.id === 'gebeta-trees-flat') layer.maxzoom = 15.5;
      if (FLAT_BRIDGE.test(layer.id)) layer.maxzoom = 15;
    }

    const tiles = (source: string) => ({
      tiles: style.sources[source].tiles[0],
      tileMinzoom: style.sources[source].minzoom ?? 14,
      tileMaxzoom: style.sources[source].maxzoom ?? 16,
    });
    const models = landmarks.map(({ id, url, lngLat, bearing, path, speed, start, wheelbase }) => ({
      id,
      lngLat,
      bearing,
      path, // moving models, such as buses
      speed,
      start,
      wheelbase,
      url: /^https?:/.test(url) ? url : MODELS_URL + url.replace(/^\.?\//, ''),
    }));

    // Shadows go below the buildings, everything else above them.
    const last = style.layers.indexOf(buildings[buildings.length - 1]);
    style.layers.splice(
      last + 1,
      0,
      {
        id: 'bridges',
        type: 'gebeta-bridges',
        properties: { ...tiles('roads'), sourceLayer: 'transportation', theme },
      },
      {
        id: 'light-rail',
        type: 'gebeta-rail',
        properties: { url: `${MODELS_URL}lrt.json`, theme },
      },
      { id: 'landmarks', type: 'gebeta-model', properties: { minzoom: 14, models } },
      {
        id: 'trees',
        type: 'gebeta-trees',
        properties: { ...tiles(NATURE), sourceLayer: 'tree', minzoom: 15.3, fullzoom: 15.9 },
      }
    );
    style.layers.splice(style.layers.indexOf(buildings[0]), 0, {
      id: 'shadows',
      type: 'gebeta-shadows',
      properties: {
        ...tiles(BUILDINGS),
        sourceLayer: buildings[0]['source-layer'],
        exclude: replaced,
      },
    });
    return style;
  };
}
```

Load the landmarks before you show the map, because `transformStyle` runs once each time the style loads:

```tsx
import { useEffect, useMemo, useState } from 'react';
import { GebetaMap } from '@gebeta/react-native';
import { addThreeD, loadLandmarks, type Landmark } from './threeD';

export default function App() {
  const [landmarks, setLandmarks] = useState<Landmark[]>();
  const transformStyle = useMemo(() => addThreeD(landmarks ?? []), [landmarks]);

  useEffect(() => {
    loadLandmarks()
      .catch(() => [])
      .then(setLandmarks);
  }, []);

  if (!landmarks) return null;
  return (
    <GebetaMap
      apiKey="your-api-key"
      styleUrl="https://tiles.gebeta.app/styles/standard/3d.json"
      transformStyle={transformStyle}
      shadows={{ mode: 'system' }}
      center={[38.7553, 9.0135]}
      zoom={16.2}
      pitch={60}
      style={{ flex: 1 }}
    />
  );
}
```

To leave a layer out, remove it from the helper.

### Styles

| Style    | `styleUrl`                                                |
| -------- | --------------------------------------------------------- |
| Standard | `https://tiles.gebeta.app/styles/standard/3d.json`        |
| Modern   | `https://tiles.gebeta.app/styles/standard/3d-modern.json` |
| Dark     | `https://tiles.gebeta.app/styles/standard/3d-dark.json`   |

Change `styleUrl` at any time. The map reloads and goes back to its `center` and `zoom`, so update those too if you want to stay in place.

To match the colours to a style, add these to the layers' `properties`:

- Trees: `top`, `bottom` and `trunk`. For Dark, use `#34a68a`, `#125c4e` and `#7a4636`.
- Shadows: `color` and `opacity`. For Dark, use `#0b1a3a` and `0.5`.
- Bridges and light rail: `theme`. Use `light` for Standard, `modern` or `dark`.

You can use your own style too. The helper needs its `gebeta-buildings-3d` source with a `fill-extrusion` layer, and its `gebeta-nature-3d` source. Your API key is only sent to `gebeta.app` addresses.

### Shadow settings

`shadows` can change at any time:

| Setting                                 | Effect                                                            |
| --------------------------------------- | ----------------------------------------------------------------- |
| `{ enabled: false }`                    | No shadows                                                        |
| `{ mode: 'system' }`                    | Follows the device clock through the day (default). None at night |
| `{ mode: 'time', time: new Date(...) }` | Lights the map for that moment                                    |
| `{ mode: 'sun', azimuth, altitude }`    | Places the sun directly, in degrees                               |
| `opacity`, `color`                      | Shadow darkness (0 to 1) and colour (`#rrggbb`)                   |

### Buses

Some entries in `models.json` have a `path`: they are buses that drive their route on the device's clock. They are not live positions, but every map, web included, shows them in the same place. They move from zoom 15.5, and stay parked on `low`. Leave out the entries with a `path` to hide them, and skip those in a landmark tour.

### Light rail

The trains follow a typical timetable on the device's clock. They are not live positions. Set `trains` in the `light-rail` layer's `properties`:

| `trains`             | Effect                                                          |
| -------------------- | --------------------------------------------------------------- |
| `'moving'` (default) | Trains run. The map redraws while a moving train is in view     |
| `'still'`            | Trains only change place when the map redraws. Default on `low` |
| `'off'`              | Only the line and its stations                                  |

Moving trains and buses use the most power of all the 3D features, because each step redraws the map. Use `still` or `quality="low"` where battery matters more.

### Labels

`labelsVisible={false}` hides the names of places, streets, water and points of interest, on flat and 3D maps. It can change at any time. The style reloads when it does, so the map redraws, but the camera stays.

```tsx
<GebetaMap labelsVisible={false} ... />
```

### Quality

3D uses memory and battery. `quality` sets how much, and can change at any time:

```tsx
<GebetaMap quality="low" ... />
```

| `quality`            | Landmarks loaded at once | Largest texture | Trees | Shadows | Trains and buses      |
| -------------------- | ------------------------ | --------------- | ----- | ------- | --------------------- |
| `'low'`              | 12                       | 512 px          | Few   | Softer  | Still                 |
| `'medium'` (default) | 24                       | 1024 px         | More  | Medium  | Up to 15 fps          |
| `'high'`             | 64                       | 2048 px         | All   | Sharp   | Up to 30 fps, shadows |

Landmarks load as they come into view, and are freed when they are far away. The map only redraws when something changes, so a still map with no moving train or bus in view uses almost no power.

The [3D page of the example app](https://github.com/AfriGebeta/Gebeta-SDK-JS/blob/beta/2.0/apps/react-native/src/pages/ThreeD.tsx) also has a landmark tour and time controls.

## Licences

This package includes modified versions of MapLibre React Native (MIT) and MapLibre Native (BSD 2-Clause). See `NOTICE.md` and `licenses/`.
