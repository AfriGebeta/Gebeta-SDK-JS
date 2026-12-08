// Navigation3D.tsx — turn-by-turn navigation in 3D, driven by a simulated vehicle.

import { useEffect, useState } from 'react';
import { GebetaMap, NavigationPanel, useNavigation } from '@gebeta/react';
import { LandmarksLayer } from '@gebeta/react/landmarks';
import { RouteFollower } from '@gebeta/core';
import type { API } from '@gebeta/api';
import { authProps, type Auth } from '../config';
import savedRoute from './navigation3DRoute.json';
import '../panel.css';

// Set VITE_GEBETA_TILE_SERVER to try a local tile server.
const server = import.meta.env.VITE_GEBETA_TILE_SERVER as string | undefined;
const THEMES = ['modern', 'light', 'dark'] as const;
/** Saved, so the demo needs no directions request. Normally: `await sdk.getDirections(a, b)` */
const route = savedRoute as unknown as API.Routing.Types.RouteData;

/** One position a second, like a phone's GPS. Slows down for turns. */
function simulateDrive(speed: number): API.Platform.Types.ILocationProvider {
  const road = new RouteFollower(route.geometry.coordinates, route.instructions);
  let timer: ReturnType<typeof setInterval> | undefined;
  let along = 0;
  return {
    start(onLocation) {
      timer = setInterval(() => {
        const toTurn = road.nextManeuver(along)?.distance ?? Infinity;
        const v = Math.min(speed, 5 + toTurn / 6);
        along = Math.min(road.length, along + v);
        const [lng, lat] = road.pointAt(along);
        onLocation({ lng, lat, speed: v, heading: road.bearingAt(along), timestamp: Date.now() });
      }, 1000);
    },
    stop: () => clearInterval(timer),
  };
}

function DriveButton() {
  const { navigation, isNavigating, arrived } = useNavigation();
  const drive = () =>
    navigation.start(route, { userId: 'demo', tracking: false }, simulateDrive(14));
  // Start right away, so the page shows something.
  useEffect(() => {
    drive();
    return () => navigation.stop();
  }, [navigation]);
  if (isNavigating) return null;
  return (
    <button type="button" className="primary" onClick={drive}>
      {arrived ? 'Drive again' : 'Start driving'}
    </button>
  );
}

export default function Navigation3D({ auth }: { auth: Auth }) {
  const [theme, setTheme] = useState<(typeof THEMES)[number]>('modern');
  return (
    <GebetaMap
      {...authProps(auth)}
      center={route.geometry.coordinates[0]}
      zoom={15.5}
      pitch={50}
      mapStyle={server ? `${server}/styles/standard/3d.json` : undefined}
      buildings3D={{ theme }}
      onLoad={gm => {
        const modelsUrl = server
          ? `${server}/models/models.json`
          : 'https://tiles.gebeta.app/static/models/models.json';
        new LandmarksLayer(gm.getMap(), { modelsUrl });
        if (import.meta.env.DEV) Object.assign(window, { sdk: gm, map: gm.getMap() });
      }}
    >
      <NavigationPanel />
      <div className="control-panel" style={{ top: 112, width: 110 }}>
        <DriveButton />
        {THEMES.map(name => (
          <button key={name} type="button" onClick={() => setTheme(name)} disabled={theme === name}>
            {name[0].toUpperCase() + name.slice(1)}
          </button>
        ))}
      </div>
    </GebetaMap>
  );
}
