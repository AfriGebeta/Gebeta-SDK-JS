# Navigation

Turn-by-turn navigation with real-time location tracking, off-route detection, and rerouting.

## Start navigation

```js
import { BrowserLocationProvider } from '@gebeta/js';

const route = await gebetaMap.getDirections(origin, destination);

gebetaMap.navigation.start(
  route,
  {
    userId: 'driver-123',
    role: 'driver',
  },
  new BrowserLocationProvider()
);
```

While navigating, the camera follows from behind the vehicle, tilted, with the route as a wide blue
line, the part already driven darker, a flag at the next turn and the street name under the vehicle.
Between two GPS positions it moves smoothly. It looks best with
[`buildings3D`](./buildings-3d.md), where the route also runs over the bridges.

## Adjust the view

Every value below is the default:

```js
navigation.start(
  route,
  {
    userId: 'driver-123',
    view: {
      pitch: 66,
      zoom: 18.7,
      dynamicZoom: true, // further out at speed, closer before a turn
      vehiclePosition: 0.72, // 0 top of the screen, 1 bottom (web only)
      color: '#0a7cff',
      outlineColor: '#0a50c8',
      passedColor: '#0d4ea3',
      routeWidth: 1,
      turnFlag: true, // web only
      pointsOfInterest: false, // web only
    },
    tracking: false, // don't send positions to the tracking service
  },
  locationProvider
);
```

`view: false` leaves the camera alone and shows a plain dot.

When the user drags the map, the camera stops following. `navigation.recenter()` follows again,
`navigation.showOverview()` shows the whole route, and the `followchange` event tells which it is.

## React

```jsx
import { GebetaMap, NavigationPanel, useNavigation } from '@gebeta/react';

function StartButton({ route, locationProvider }) {
  const { navigation, isNavigating } = useNavigation();
  if (isNavigating) return null;
  return (
    <button onClick={() => navigation.start(route, { userId: 'driver-123' }, locationProvider)}>
      Start
    </button>
  );
}

<GebetaMap auth={auth} center={center} zoom={15} buildings3D>
  <NavigationPanel />
  <StartButton route={route} locationProvider={provider} />
</GebetaMap>;
```

`NavigationPanel` is the next turn, the arrival card and the buttons. It appears while navigating and
speaks the instructions. Turn parts off with `banner`, `summary` and `controls`, pass `onSpeak` for
your own voice, or leave it out and build your own from `useNavigation()`.

## React Native

```jsx
import { NavigationPanel, useNavigation } from '@gebeta/react-native';

// inside <GebetaMap>, with the navigation state of your screen
<NavigationPanel navigation={navigationState} onSpeak={text => Speech.speak(text)} />;
```

`navigationState` is what `useNavigation()` returns. Native maps tilt up to 60°.

## Listen to navigation events

```js
gebetaMap.navigation.on('progress', event => {
  console.log(event.currentStep); // current instruction
  console.log(event.nextStep, event.distanceToNextStep); // next turn, meters
  console.log(event.remainingDistance); // meters
  console.log(event.remainingTime); // seconds
});

gebetaMap.navigation.on('offroute', () => {
  console.log('Off route — rerouting...');
});

gebetaMap.navigation.on('arrive', () => {
  console.log('Arrived at destination');
});
```

## Stop navigation

```js
gebetaMap.navigation.stop();
```

## Standalone (tree-shaking)

```js
import { NavigationManager } from '@gebeta/js/navigation';
```
