import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  Linking,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  Map as MapLibreMap,
  Camera,
  type MapRef,
  type CameraRef,
  type ViewStateChangeEvent,
  type PressEvent,
} from '@maplibre/maplibre-react-native';
import { API } from '@gebeta/api';
import {
  resolveAuth,
  createTileTransform,
  applyBuildings3D,
  hideLabels,
  type StyleSpec,
} from '@gebeta/core';
import { GebetaMapContext } from './context/MapContext';
import { createPlatform, type PlatformContext } from './adapters/createPlatform';
import { MapSpecRenderer } from './adapters/MapSpecRenderer';
import { MarkerRenderer } from './adapters/MarkerRenderer';
import { fetchSignedStyle } from './utils/signStyle';
import {
  applyQuality,
  dropUnsupportedLayers,
  getGebetaCoreVersion,
  warnStockCore,
  type GebetaMapQuality,
} from './utils/nativeCore';

const DEFAULT_STYLE_URL = 'https://tiles.gebeta.app/styles/standard/style.json';
const STYLE_3D_URL = API.Map.Constants.BUILDINGS_3D.STYLE_URL;
const BUILDINGS_3D_PITCH = 60;
const LOGO_URI = 'https://tiles.gebeta.app/static/glogo.svg';
const LOGO_LINK = 'https://gebetamaps.com';

/** Extra map methods of our MapLibre fork; absent from the stock package. */
type GebetaCoreMapRef = MapRef & { setGebetaShadows?: (json: string) => Promise<void> };

/**
 * Sun shadows of the Gebeta native core's `gebeta-shadows` style layer (2.x).
 * Fields left out keep the values from the style.
 */
export interface GebetaShadowOptions {
  /** Turn shadows on or off. */
  enabled?: boolean;
  /**
   * Where the sun comes from: `system` (device clock and map centre, the default), `time` (the
   * `time` below at the map centre) or `sun` (`azimuth` / `altitude` directly).
   */
  mode?: 'system' | 'time' | 'sun';
  /** Mode `time`: the moment to light the map for. */
  time?: Date | number;
  /** Mode `sun`: degrees clockwise from north. */
  azimuth?: number;
  /** Mode `sun`: degrees above the horizon (shadows fade out near 0 and are off below). */
  altitude?: number;
  /** Darkness of a shadow, 0–1 (default 0.3). */
  opacity?: number;
  /** Shadow colour, `#rrggbb`. */
  color?: string;
}

export interface GebetaMapProps {
  /** @deprecated Use `auth` instead. */
  apiKey?: string;
  auth?: API.Auth.Types.ServiceAccountAuth;
  center?: [number, number];
  zoom?: number;
  /** Initial camera pitch in degrees (default: 0, or 60 with `buildings3D`). */
  pitch?: number;
  styleUrl?: string;
  /**
   * Render 3D buildings (Addis Ababa). `true` for the `modern` theme, or an options object.
   * Glass facades render as a flat glass color and sky is skipped on native.
   */
  buildings3D?: boolean | API.Map.Types.Buildings3DOptions;
  /**
   * Show the names on the map: places, streets, water, road numbers and points of interest
   * (default: true). Can change at any time; the style reloads, and the camera stays.
   */
  labelsVisible?: boolean;
  /**
   * Optional hook to edit the signed style JSON before it is handed to the native map, e.g. to
   * insert Gebeta-native layer types (`gebeta-model`) or adjust filters. Called once per load.
   * Gebeta-native layers are dropped when the app runs on stock MapLibre.
   */
  transformStyle?: (style: Record<string, any>) => Record<string, any>;
  /** Sun shadows (needs a `gebeta-shadows` layer in the style, e.g. via `transformStyle`). No effect on stock MapLibre. */
  shadows?: GebetaShadowOptions;
  /**
   * How much memory and power the 3D landmarks, trees and shadows may use (default `medium`).
   * `low` suits older phones: fewer landmarks and trees, smaller textures, softer shadows. Can
   * change at any time. No effect on stock MapLibre.
   */
  quality?: GebetaMapQuality;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  onLoad?: () => void;
  onError?: (error: Error) => void;
}

/**
 * Main React Native component for rendering a Gebeta map.
 *
 * Wraps `@maplibre/maplibre-react-native`'s `<MapView>`, signs the configured style URL
 * with the consumer-provided auth, and exposes a `PlatformContext` to descendants via
 * `GebetaMapContext`. Hooks like `useGeocoding`, `useDirections`, etc. consume the
 * context to drive map features.
 */
export function GebetaMap({
  apiKey,
  auth: authProp,
  center = [38.74, 9.02],
  zoom = 12,
  pitch,
  styleUrl,
  buildings3D,
  labelsVisible = true,
  transformStyle,
  shadows,
  quality = 'medium',
  style,
  children,
  onLoad,
  onError,
}: GebetaMapProps): ReactNode {
  const [contextValue, setContextValue] = useState<{ platform: PlatformContext } | null>(null);
  const [signedStyleJson, setSignedStyleJson] = useState<string | null>(null);
  const mapStyleJson = useMemo(
    () =>
      signedStyleJson &&
      applyQuality(
        labelsVisible ? signedStyleJson : JSON.stringify(hideLabels(JSON.parse(signedStyleJson))),
        quality
      ),
    [signedStyleJson, quality, labelsVisible]
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const mapRef = useRef<MapRef | null>(null);
  const cameraRef = useRef<CameraRef | null>(null);
  const [styleReady, setStyleReady] = useState(false);

  // Sun shadows: send the settings once the style is up and whenever they change. With the live
  // clock, re-send once a minute so the native layer repaints and moves the sun.
  const shadowsJson = useMemo(() => {
    if (!shadows) return null;
    const { time, ...rest } = shadows;
    return JSON.stringify({
      ...rest,
      ...(time !== undefined ? { time: time instanceof Date ? time.getTime() : time } : {}),
    });
  }, [shadows]);
  const liveSun = !!shadows && shadows.enabled !== false && (shadows.mode ?? 'system') === 'system';
  useEffect(() => {
    if (!styleReady || !shadowsJson) return;
    if (!getGebetaCoreVersion()) {
      warnStockCore('The `shadows` prop');
      return;
    }
    const send = () => {
      const map = mapRef.current as GebetaCoreMapRef | null;
      map?.setGebetaShadows?.(shadowsJson).catch(() => {});
    };
    send();
    if (!liveSun) return;
    const timer = setInterval(send, 60_000);
    return () => clearInterval(timer);
  }, [styleReady, shadowsJson, liveSun]);

  const auth = useMemo(
    () => resolveAuth({ apiKey, auth: authProp }),
    [apiKey, authProp?.accessToken, authProp?.refreshToken]
  );

  const buildings3DKey = JSON.stringify(buildings3D ?? false);

  useEffect(() => {
    const controller = new AbortController();
    const transform = createTileTransform(auth);
    const resolvedStyleUrl = styleUrl ?? (buildings3D ? STYLE_3D_URL : DEFAULT_STYLE_URL);
    // Native styles can't take runtime images, and native MapLibre has no sky.
    const addBuildings = buildings3D
      ? (styleJson: StyleSpec) =>
          applyBuildings3D(styleJson, {
            ...(buildings3D === true ? {} : buildings3D),
            glassFacades: false,
            sky: false,
          })
      : undefined;

    setLoadError(null);
    setSignedStyleJson(null);
    setStyleReady(false);

    fetchSignedStyle(resolvedStyleUrl, transform, controller.signal, addBuildings)
      .then(json => {
        if (controller.signal.aborted) return;
        const platform = createPlatform({
          center: { lng: center[0], lat: center[1] },
          zoom,
        });
        setContextValue({ platform });
        setSignedStyleJson(
          dropUnsupportedLayers(
            transformStyle ? JSON.stringify(transformStyle(JSON.parse(json))) : json
          )
        );
        onLoad?.();
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        const err = error instanceof Error ? error : new Error(String(error));
        setLoadError(err.message);
        onError?.(err);
      });

    return () => {
      controller.abort();
      setContextValue(null);
      setSignedStyleJson(null);
    };
  }, [auth, styleUrl, buildings3DKey]);

  // Attach the live Map/Camera refs to the platform's MapHandle once both exist, so the
  // MapAdapter can drive the camera and read cached region state.
  const attachRefs = useCallback(() => {
    const handle = contextValue?.platform.mapHandle;
    if (!handle) return;
    handle.mapRef = mapRef.current;
    handle.cameraRef = cameraRef.current;
  }, [contextValue]);

  const handleStyleLoaded = useCallback(() => {
    setStyleReady(true);
    const handle = contextValue?.platform.mapHandle;
    if (!handle) return;
    handle.styleLoaded = true;
    handle.emit('style.load');
    handle.emit('load');
  }, [contextValue]);

  // Keep the MapHandle's cached region fresh so IMapAdapter's synchronous getters
  // (getZoom/getCenter/getBounds) return real values. Re-emits web-style map events.
  const handleRegionDidChange = useCallback(
    (event: { nativeEvent: ViewStateChangeEvent }) => {
      const handle = contextValue?.platform.mapHandle;
      if (!handle) return;
      // v11 ViewState: center is [lng, lat], bounds is [west, south, east, north].
      const { center, zoom, bounds } = event.nativeEvent;
      const [lng, lat] = center;
      const [west, south, east, north] = bounds;
      handle.region = {
        center: { lng, lat },
        zoom,
        bounds: { west, south, east, north },
      };
      handle.emit('moveend');
      handle.emit('zoomend');
    },
    [contextValue]
  );

  return (
    <GebetaMapContext.Provider value={contextValue}>
      <View style={[styles.container, style]}>
        {mapStyleJson && contextValue ? (
          <MapLibreMap
            ref={ref => {
              mapRef.current = ref;
              attachRefs();
            }}
            style={styles.map}
            mapStyle={mapStyleJson}
            logo={false}
            attribution={false}
            compass
            onDidFinishLoadingStyle={handleStyleLoaded}
            onRegionDidChange={handleRegionDidChange}
            onPress={event => {
              const pressed = event.nativeEvent as PressEvent;
              const lngLat = pressed?.lngLat;
              if (!lngLat) return;
              contextValue.platform.mapHandle.emit('click', {
                lngLat: { lng: lngLat[0], lat: lngLat[1] },
              });
            }}
          >
            <Camera
              ref={ref => {
                cameraRef.current = ref;
                attachRefs();
              }}
              initialViewState={{
                center,
                zoom,
                pitch: pitch ?? (buildings3D ? BUILDINGS_3D_PITCH : 0),
              }}
            />
            <MapSpecRenderer store={contextValue.platform.mapHandle.store} />
            <MarkerRenderer store={contextValue.platform.markerStore} />
          </MapLibreMap>
        ) : (
          <View style={styles.placeholder}>
            {loadError ? (
              <>
                <Text style={styles.errorText}>Error: {loadError}</Text>
                <Text style={styles.hintText}>
                  Pass a valid apiKey or auth prop to load Gebeta tiles.
                </Text>
              </>
            ) : (
              <Text style={styles.hintText}>Loading map…</Text>
            )}
          </View>
        )}
        <View pointerEvents="box-none" style={styles.overlay}>
          {/*
            `box-none` on the wrapper too so it never captures map taps itself — only the
            actual interactive children (e.g. a control panel) capture touches; taps on empty
            space fall through to the map's onPress.
          */}
          <View pointerEvents="box-none" style={styles.overlay}>
            {children}
          </View>
        </View>
        <TouchableOpacity
          accessibilityLabel="Gebeta Maps"
          activeOpacity={0.8}
          onPress={() => {
            Linking.openURL(LOGO_LINK).catch(() => {});
          }}
          style={styles.logoButton}
        >
          <Image source={{ uri: LOGO_URI }} style={styles.logo} resizeMode="contain" />
        </TouchableOpacity>
      </View>
    </GebetaMapContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#f0f0f0',
  },
  map: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  placeholder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  errorText: {
    color: '#c00',
    marginBottom: 8,
    textAlign: 'center',
  },
  hintText: {
    color: '#666',
    fontSize: 12,
    textAlign: 'center',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  logoButton: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    zIndex: 999,
  },
  logo: {
    width: 80,
    height: 28,
  },
});
