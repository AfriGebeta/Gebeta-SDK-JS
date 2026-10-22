// Buildings3D.tsx — Addis Ababa in 3D with real building heights.

import { useRef, useState } from 'react';
import { GebetaMap, type GebetaMapRef } from '@gebeta/react';
import { authProps, type Auth } from '../config';
import '../panel.css';

const PLACES: Record<string, { center: [number, number]; zoom: number; bearing: number }> = {
  'CBE Tower': { center: [38.755, 9.015], zoom: 16, bearing: -20 },
  'Meskel Sq.': { center: [38.7614, 9.0112], zoom: 16.4, bearing: -30 },
  Bole: { center: [38.788, 8.9965], zoom: 16.2, bearing: 40 },
  Kazanchis: { center: [38.766, 9.0185], zoom: 16.3, bearing: -60 },
  Piassa: { center: [38.752, 9.0345], zoom: 16.4, bearing: 20 },
};

export default function Buildings3D({ auth }: { auth: Auth }) {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const gebetaMapRef = useRef<GebetaMapRef>(null);

  function flyTo(name: string) {
    const { center, zoom, bearing } = PLACES[name];
    gebetaMapRef.current?.getMap()?.flyTo({ center, zoom, bearing, pitch: 62, duration: 3500 });
  }

  return (
    <>
      <GebetaMap
        ref={gebetaMapRef}
        {...authProps(auth)}
        center={PLACES['Meskel Sq.'].center}
        zoom={16.4}
        bearing={-30}
        pitch={62}
        navigationControl
        buildings3D={{ theme }}
      />
      <div className="control-panel">
        <h3>3D Buildings</h3>
        <h4>Theme</h4>
        <button type="button" onClick={() => setTheme('light')} disabled={theme === 'light'}>
          Light
        </button>
        <button type="button" onClick={() => setTheme('dark')} disabled={theme === 'dark'}>
          Dark
        </button>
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
