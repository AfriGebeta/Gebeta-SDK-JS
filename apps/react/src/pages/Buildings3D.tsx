// Buildings3D.tsx — Addis Ababa in 3D with real building heights.

import { useRef, useState } from 'react';
import { GebetaMap, type GebetaMapRef } from '@gebeta/react';
import { LandmarksLayer } from '@gebeta/react/landmarks';
import { authProps, type Auth } from '../config';
import '../panel.css';

/** Parts that can be turned off. Each also takes an object with colors and sizes. */
const PARTS = {
  bridges: 'Bridges',
  laneArrows: 'Lane arrows',
  laneLines: 'Lane lines',
  trees: 'Trees',
  shadows: 'Shadows',
} as const;
type Part = keyof typeof PARTS;

// Set VITE_GEBETA_TILE_SERVER to try a local tile server.
const server = import.meta.env.VITE_GEBETA_TILE_SERVER as string | undefined;

const THEMES = ['modern', 'light', 'dark'] as const;

const PLACES: Record<string, { center: [number, number]; zoom: number; bearing: number }> = {
  'CBE Tower': { center: [38.755, 9.015], zoom: 16, bearing: -20 },
  'Meskel Sq.': { center: [38.7614, 9.0112], zoom: 16.4, bearing: -30 },
  Bole: { center: [38.788, 8.9965], zoom: 16.2, bearing: 40 },
  Kazanchis: { center: [38.766, 9.0185], zoom: 16.3, bearing: -60 },
  Piassa: { center: [38.752, 9.0345], zoom: 16.4, bearing: 20 },
};

export default function Buildings3D({ auth }: { auth: Auth }) {
  const [theme, setTheme] = useState<(typeof THEMES)[number]>('modern');
  const [hidden, setHidden] = useState<Part[]>([]);
  const [hotspots, setHotspots] = useState(true);
  const [labels, setLabels] = useState(true);
  const gebetaMapRef = useRef<GebetaMapRef>(null);
  const landmarksRef = useRef<LandmarksLayer | null>(null);

  function flyTo(name: string) {
    const { center, zoom, bearing } = PLACES[name];
    gebetaMapRef.current?.getMap()?.flyTo({ center, zoom, bearing, pitch: 62, duration: 3500 });
  }

  return (
    <>
      <GebetaMap
        ref={gebetaMapRef}
        {...authProps(auth)}
        labelsVisible={labels}
        center={PLACES['Meskel Sq.'].center}
        zoom={16.4}
        bearing={-30}
        pitch={62}
        navigationControl
        onLoad={gm => {
          const modelsUrl = server
            ? `${server}/models/models.json`
            : 'https://tiles.gebeta.app/static/models/models.json';
          landmarksRef.current = new LandmarksLayer(gm.getMap(), { modelsUrl, hotspots });
          if (import.meta.env.DEV) Object.assign(window, { sdk: gm, map: gm.getMap() });
        }}
        mapStyle={server ? `${server}/styles/standard/3d.json` : undefined}
        buildings3D={{ theme, ...Object.fromEntries(hidden.map(part => [part, false])) }}
      />
      <div className="control-panel">
        <h3>3D Buildings</h3>
        <h4>Theme</h4>
        {THEMES.map(name => (
          <button key={name} type="button" onClick={() => setTheme(name)} disabled={theme === name}>
            {name[0].toUpperCase() + name.slice(1)}
          </button>
        ))}
        <h4>Show</h4>
        {(Object.keys(PARTS) as Part[]).map(part => (
          <label key={part} style={{ display: 'block', fontSize: 13, lineHeight: 1.7 }}>
            <input
              type="checkbox"
              checked={!hidden.includes(part)}
              onChange={() =>
                setHidden(
                  hidden.includes(part) ? hidden.filter(other => other !== part) : [...hidden, part]
                )
              }
            />{' '}
            {PARTS[part]}
          </label>
        ))}
        <label style={{ display: 'block', fontSize: 13, lineHeight: 1.7 }}>
          <input
            type="checkbox"
            checked={hotspots}
            onChange={() => {
              landmarksRef.current?.setHotspots(!hotspots);
              setHotspots(!hotspots);
            }}
          />{' '}
          Hotspots
        </label>
        <label style={{ display: 'block', fontSize: 13, lineHeight: 1.7 }}>
          <input type="checkbox" checked={labels} onChange={() => setLabels(!labels)} /> Labels
        </label>
        <h4>Fly to</h4>
        {Object.keys(PLACES).map(name => (
          <button key={name} type="button" className="secondary" onClick={() => flyTo(name)}>
            {name}
          </button>
        ))}
      </div>
    </>
  );
}
