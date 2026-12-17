/**
 * 3D demo (native 3D milestones).
 *
 * Loads the web 3D demo's style (styles/standard/3d.json) on the forked MapLibre native core,
 * at the same camera as the web demo: Addis center, zoom 16.2, pitch 60.
 *
 * Landmarks: the web demo's models.json is fetched, and every landmark is drawn by one layer of
 * the fork's native `gebeta-model` type (C++ glTF renderer). The layer is inserted right after
 * the fill-extrusion buildings so they depth-sort together, and the OSM buildings each model
 * replaces are filtered out of the extrusions.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  GebetaMap,
  getGebetaCoreVersion,
  useGebetaMapContextOrNull,
  type GebetaShadowOptions,
} from '@gebeta/react-native';
import { authProps, type Auth } from '../config';

export const STYLE_3D_URL = 'https://tiles.gebeta.app/styles/standard/3d.json';
const MODELS_BASE_URL = 'https://tiles.gebeta.app/static/models/';
const BUILDINGS_LAYER = 'gebeta-buildings-3d';

type Landmark = {
  id: string;
  name?: string;
  url: string;
  lngLat: [number, number];
  buildings?: number[];
  facing?: number;
  bearing?: number;
  /** A route it drives along, such as a bus */
  path?: [number, number][];
  speed?: number;
  start?: number;
  wheelbase?: number;
};

/** Resolves a manifest url against the models folder (RN's URL support is partial). */
function modelUrl(url: string): string {
  return /^https?:\/\//.test(url)
    ? url
    : MODELS_BASE_URL + url.replace(/^\.?\//, '');
}

const BUILDINGS_SOURCE = 'gebeta-buildings-3d';
const FLAT_SHADOW_LAYERS = [
  'gebeta-buildings-3d-shadow',
  'gebeta-trees-shadow',
];
const NATURE_SOURCE = 'gebeta-nature-3d';
const TREES_FLAT_LAYER = 'gebeta-trees-flat';
const TREES_MINZOOM = 15.3; // as the web SDK's tree layer

/**
 * Native instanced 3D trees (the fork's `gebeta-trees` layer), right after the buildings like on
 * the web. The layer fetches the nature tiles itself, so it gets the source's (already signed) url.
 * The flat tree circles fade out where the 3D trees take over.
 */
function addTrees(
  style: Record<string, any>,
  layers: any[],
  buildingsIndex: number,
) {
  const source = style.sources?.[NATURE_SOURCE];
  const tiles: string | undefined = source?.tiles?.[0];
  if (!tiles) return;
  layers.splice(buildingsIndex + 1, 0, {
    id: 'gebeta-trees-3d',
    type: 'gebeta-trees',
    properties: {
      tiles,
      sourceLayer: 'tree',
      tileMinzoom: source.minzoom ?? 14,
      tileMaxzoom: source.maxzoom ?? 16,
      minzoom: TREES_MINZOOM,
      fullzoom: 15.9,
      maxTrees: 12000,
    },
  });
  const flat = layers.find(l => l.id === TREES_FLAT_LAYER);
  if (flat) flat.maxzoom = TREES_MINZOOM + 0.2;
}

/**
 * Native sun shadows (the fork's `gebeta-shadows` layer) right below the buildings, so buildings,
 * trees and landmarks draw over them. It replaces the style's flat, fixed shadow layers.
 */
function addShadows(
  style: Record<string, any>,
  layers: any[],
  buildingsIndex: number,
  hidden: number[],
) {
  const source = style.sources?.[BUILDINGS_SOURCE];
  const tiles: string | undefined = source?.tiles?.[0];
  if (!tiles) return;
  const buildings = layers[buildingsIndex];
  layers.splice(buildingsIndex, 0, {
    id: 'gebeta-shadows',
    type: 'gebeta-shadows',
    properties: {
      tiles,
      sourceLayer: buildings['source-layer'] ?? 'buildings',
      tileMinzoom: source.minzoom ?? 14,
      tileMaxzoom: source.maxzoom ?? 16,
      exclude: hidden,
      mode: 'system',
      opacity: 0.3,
      color: '#3a3142',
    },
  });
  for (const layer of layers) {
    if (FLAT_SHADOW_LAYERS.includes(layer.id)) {
      layer.layout = { ...layer.layout, visibility: 'none' };
    }
  }
}

/**
 * Hides the OSM buildings the landmarks replace and inserts one native `gebeta-model` layer
 * for all landmarks right after the fill-extrusion buildings.
 */
function landmarksTransform(landmarks: Landmark[]) {
  return (style: Record<string, any>): Record<string, any> => {
    // On stock MapLibre keep the style's own flat shadows, flat trees and plain buildings.
    if (!getGebetaCoreVersion()) return style;
    const layers: any[] = style.layers ?? [];
    const index = layers.findIndex(l => l.id === BUILDINGS_LAYER);
    if (index === -1 || landmarks.length === 0) return style;

    const hidden = landmarks.flatMap(l => l.buildings ?? []);
    if (hidden.length > 0) {
      const hide = ['!', ['in', ['id'], ['literal', hidden]]];
      const buildings = layers[index];
      buildings.filter = buildings.filter
        ? ['all', buildings.filter, hide]
        : hide;
    }

    addTrees(style, layers, index);

    layers.splice(index + 1, 0, {
      id: 'gebeta-landmarks',
      type: 'gebeta-model',
      properties: {
        minzoom: 14,
        models: landmarks.map(l => ({
          id: l.id,
          url: modelUrl(l.url),
          lngLat: l.lngLat,
          bearing: l.bearing,
          path: l.path,
          speed: l.speed,
          start: l.start,
          wheelbase: l.wheelbase,
        })),
      },
    });
    addShadows(style, layers, index, hidden);
    return style;
  };
}

/**
 * Landmark tour: "Next" flies the camera to the following landmark (fixed position, so it is
 * easy to drive from tests too); the chips fly straight to one landmark.
 */
function LandmarkBar({ landmarks }: { landmarks: Landmark[] }) {
  const ctx = useGebetaMapContextOrNull();
  const adapter = ctx?.platform?.mapAdapter;
  const [current, setCurrent] = useState(-1);
  if (!adapter || landmarks.length === 0) return null;

  const flyTo = (index: number) => {
    const l = landmarks[index];
    setCurrent(index);
    console.log('[landmark] fly', l.id);
    adapter.easeTo({
      center: l.lngLat,
      zoom: 16.8,
      pitch: 60,
      bearing: typeof l.facing === 'number' ? l.facing : 0,
      duration: 0,
    });
  };

  return (
    <View style={styles.bar} pointerEvents="box-none">
      <TouchableOpacity
        accessibilityLabel="landmark-next"
        style={[styles.chip, styles.next]}
        onPress={() => flyTo((current + 1) % landmarks.length)}
      >
        <Text style={[styles.chipText, styles.nextText]}>
          {current < 0 ? 'Landmarks ▶' : `${current + 1}/${landmarks.length} ▶`}
        </Text>
      </TouchableOpacity>
      <ScrollView
        horizontal
        style={styles.chips}
        contentContainerStyle={styles.barContent}
        showsHorizontalScrollIndicator={false}
      >
        {landmarks.map((l, i) => (
          <TouchableOpacity
            key={l.id}
            accessibilityLabel={`landmark-${l.id}`}
            style={[styles.chip, i === current && styles.chipActive]}
            onPress={() => flyTo(i)}
          >
            <Text style={styles.chipText}>{l.name ?? l.id}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

/** Today at a local time of day, given in hours (e.g. 16.5 = 16:30). */
function todayAt(hours: number): Date {
  const d = new Date();
  d.setHours(Math.floor(hours), Math.round((hours % 1) * 60), 0, 0);
  return d;
}

function formatHours(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours % 1) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const PRESET_HOURS = [7.5, 12, 16.5];

/** Shadow test controls: on/off, live clock, or a time of day to scrub through. */
function ShadowControls({
  value,
  onChange,
}: {
  value: { on: boolean; live: boolean; hours: number };
  onChange: (next: { on: boolean; live: boolean; hours: number }) => void;
}) {
  const step = (delta: number) =>
    onChange({
      ...value,
      live: false,
      hours: Math.min(19, Math.max(5, value.hours + delta)),
    });
  return (
    <View style={styles.shadowPanel}>
      <TouchableOpacity
        accessibilityLabel="shadow-toggle"
        style={[styles.chip, value.on && styles.chipActive]}
        onPress={() => onChange({ ...value, on: !value.on })}
      >
        <Text style={styles.chipText}>
          {value.on ? 'Shadows on' : 'Shadows off'}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityLabel="shadow-live"
        style={[styles.chip, value.live && styles.chipActive]}
        onPress={() => onChange({ ...value, on: true, live: true })}
      >
        <Text style={styles.chipText}>Live</Text>
      </TouchableOpacity>
      <TouchableOpacity
        accessibilityLabel="shadow-earlier"
        style={styles.chip}
        onPress={() => step(-0.5)}
      >
        <Text style={styles.chipText}>◀</Text>
      </TouchableOpacity>
      <Text style={styles.time}>
        {value.live
          ? formatHours(new Date().getHours() + new Date().getMinutes() / 60)
          : formatHours(value.hours)}
      </Text>
      <TouchableOpacity
        accessibilityLabel="shadow-later"
        style={styles.chip}
        onPress={() => step(0.5)}
      >
        <Text style={styles.chipText}>▶</Text>
      </TouchableOpacity>
      {PRESET_HOURS.map(h => (
        <TouchableOpacity
          key={h}
          accessibilityLabel={`shadow-at-${formatHours(h).replace(':', '')}`}
          style={[
            styles.chip,
            !value.live && value.hours === h && styles.chipActive,
          ]}
          onPress={() => onChange({ on: true, live: false, hours: h })}
        >
          <Text style={styles.chipText}>{formatHours(h)}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function ThreeD({ auth }: { auth: Auth }) {
  // null = still loading; [] = manifest unavailable (map still shows, without landmarks)
  const [landmarks, setLandmarks] = useState<Landmark[] | null>(null);
  const [sun, setSun] = useState({ on: true, live: true, hours: 12 });
  const shadows = useMemo<GebetaShadowOptions>(
    () =>
      !sun.on
        ? { enabled: false }
        : sun.live
          ? { enabled: true, mode: 'system' }
          : { enabled: true, mode: 'time', time: todayAt(sun.hours) },
    [sun],
  );
  const transform = useMemo(
    () => (landmarks ? landmarksTransform(landmarks) : undefined),
    [landmarks],
  );

  useEffect(() => {
    let cancelled = false;
    fetch(`${MODELS_BASE_URL}models.json`)
      .then(r => (r.ok ? r.json() : []))
      .catch(() => [])
      .then(list => {
        if (!cancelled) setLandmarks(Array.isArray(list) ? list : []);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (landmarks === null) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <GebetaMap
      {...authProps(auth)}
      styleUrl={STYLE_3D_URL}
      transformStyle={transform}
      shadows={shadows}
      center={[38.7553, 9.0135]}
      zoom={16.2}
      pitch={60}
      style={styles.map}
    >
      <LandmarkBar landmarks={landmarks.filter(l => !l.path)} />
      <ShadowControls value={sun} onChange={setSun} />
    </GebetaMap>
  );
}

const styles = StyleSheet.create({
  map: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bar: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
  },
  chips: { flexGrow: 0 },
  barContent: { paddingHorizontal: 6, gap: 6 },
  next: { backgroundColor: '#0b74c4' },
  nextText: { color: '#ffffff', fontWeight: '600' },
  chipActive: { backgroundColor: '#dbeafe' },
  shadowPanel: {
    position: 'absolute',
    bottom: 64,
    left: 8,
    right: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  time: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1f2937',
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  chip: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chipText: { fontSize: 12, color: '#1f2937' },
});
