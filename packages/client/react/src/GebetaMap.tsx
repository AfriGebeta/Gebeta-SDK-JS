import type {
  CSSProperties,
  ReactNode,
  Ref,
  MutableRefObject,
  ForwardRefRenderFunction,
} from 'react';
import { useRef, useState, useEffect, useMemo, forwardRef } from 'react';
import type { API } from '@gebeta/api';
import { GebetaMaps } from '@gebeta/js';
import { GebetaMapContext } from './context/MapContext';

import 'maplibre-gl/dist/maplibre-gl.css';

/**
 * Extra MapLibre map options forwarded to `new maplibregl.Map()`.
 * `container`, `style`, `center` and `zoom` are managed by the component.
 */
type ForwardedMapOptions = {
  pitch?: number;
  bearing?: number;
  minZoom?: number;
  maxZoom?: number;
  minPitch?: number;
  maxPitch?: number;
  maxBounds?: [[number, number], [number, number]];
  interactive?: boolean;
  hash?: boolean | string;
  cooperativeGestures?: boolean;
  renderWorldCopies?: boolean;
  /** Any other MapLibre `MapOptions` key. */
  [option: string]: unknown;
};

// Declared explicitly (instead of `Omit<API.Components.Types.GebetaMapProps>`) because that type
// has a `[key: string]: any` index signature, and `Omit` over it collapses every prop to `any`.
export type GebetaMapProps = API.Auth.Types.AuthOptions &
  ForwardedMapOptions & {
    /** Initial center `[lng, lat]`. Only read on mount. */
    center?: [number, number];
    /** Initial zoom. Only read on mount. */
    zoom?: number;
    /** Map style JSON URL (defaults to the Gebeta standard style). */
    styleUrl?: string;
    /** Map style URL or style object; takes precedence over `styleUrl`. */
    mapStyle?: string | object;
    /** Clustering configuration (read on mount). */
    clustering?: API.Clustering.Types.Options;
    /** Show zoom/compass controls (default: false). */
    navigationControl?: boolean;
    /** Corner for navigation controls (default: 'top-right'). */
    navigationControlPosition?: string;
    /**
     * Render 3D buildings (Addis Ababa). `true` for the `modern` theme, or an options object.
     * Tilts the camera to 60° on mount unless `pitch` is set. Changes apply live.
     */
    buildings3D?: boolean | API.Map.Types.Buildings3DOptions;
    /**
     * Show the names on the map: places, streets, water, road numbers and points of interest
     * (default: true). Changes apply live, without reloading the map.
     */
    labelsVisible?: boolean;
    /** Called once the map style has loaded, with the GebetaMaps instance. */
    onLoad?: (instance: GebetaMaps) => void;
    /** Called on map errors. */
    onError?: (error: Error) => void;
    /** CSS styles for the map wrapper element (defaults to filling the parent). */
    style?: CSSProperties;
    /** CSS class for the map wrapper element. */
    className?: string;
    /** Rendered over the map once it has loaded. */
    children?: ReactNode;
  };
export type GebetaMapRef = GebetaMaps;

/**
 * Main React component for rendering a Gebeta map.
 *
 * Constructs a `GebetaMaps` instance, mounts the map, and surfaces the instance
 * to consumers in two ways:
 *  - `ref` — read `ref.current` anywhere after `onLoad` has fired.
 *  - `onLoad(gm)` — called once the map style is loaded, with the instance.
 *
 * Children may also call `useGebetaMap()` to access the instance from context.
 *
 * @example
 * ```tsx
 * <GebetaMap auth={auth} onLoad={(gm) => gm.geocodingManager.geocode('Bole')} />
 * ```
 */
function GebetaMapImpl(
  {
    apiKey,
    auth: authProp,
    styleUrl,
    mapStyle,
    clustering,
    onLoad,
    onError,
    children,
    style,
    className,
    navigationControl = false,
    navigationControlPosition = 'top-right',
    center,
    zoom,
    buildings3D,
    labelsVisible = true,
    ...rest
  }: GebetaMapProps,
  ref: Ref<GebetaMapRef>
): ReactNode {
  const containerRef = useRef<HTMLDivElement>(null);
  const [gebetaMaps, setGebetaMaps] = useState<GebetaMaps | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  function assignRef(value: GebetaMaps | null) {
    if (typeof ref === 'function') {
      ref(value);
    } else if (ref) {
      (ref as MutableRefObject<GebetaMaps | null>).current = value;
    }
  }

  const authKey = useMemo(
    () => (authProp ? `${authProp.accessToken}|${authProp.refreshToken}` : (apiKey ?? '')),
    [apiKey, authProp?.accessToken, authProp?.refreshToken]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setLoadError(null);

    // Pass both through so GebetaMaps rejects "neither" and "both" with a ValidationError.
    const gm = new GebetaMaps({
      auth: authProp,
      apiKey,
      ...(clustering ? { clustering } : {}),
    } as ConstructorParameters<typeof GebetaMaps>[0]);

    const map = gm.init({
      container,
      center,
      zoom,
      styleUrl: typeof mapStyle === 'string' ? mapStyle : styleUrl,
      ...(mapStyle && typeof mapStyle === 'object' ? { style: mapStyle } : {}),
      navigationControl,
      navigationControlPosition,
      buildings3D,
      labelsVisible,
      ...rest,
    });

    assignRef(gm);

    const onStyleLoad = () => {
      setGebetaMaps(gm);
      onLoad?.(gm);
    };

    if (map.isStyleLoaded()) {
      onStyleLoad();
    } else {
      map.once('style.load', onStyleLoad);
    }

    map.on('error', (...args: unknown[]) => {
      const e = args[0] as { error?: Error };
      const err = e?.error ?? new Error('Map error');
      setLoadError(err.message);
      onError?.(err);
    });

    return () => {
      map.remove();
      assignRef(null);
      setGebetaMaps(null);
    };
  }, [authKey]);

  // The mount effect reads the initial value; later changes restyle the live map.
  const buildings3DKey = JSON.stringify(buildings3D ?? false);
  const appliedBuildings3DKey = useRef(buildings3DKey);
  useEffect(() => {
    if (!gebetaMaps || appliedBuildings3DKey.current === buildings3DKey) return;
    appliedBuildings3DKey.current = buildings3DKey;
    gebetaMaps.setBuildings3D(buildings3D ?? false);
  }, [gebetaMaps, buildings3DKey]);

  useEffect(() => {
    if (gebetaMaps && gebetaMaps.areLabelsVisible() !== labelsVisible) {
      gebetaMaps.setLabelsVisible(labelsVisible);
    }
  }, [gebetaMaps, labelsVisible]);

  return (
    <GebetaMapContext.Provider value={gebetaMaps}>
      <div
        className={className}
        style={{ position: 'relative', width: '100%', height: '100%', ...style }}
      >
        <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
        {!gebetaMaps ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              background: '#f0f0f0',
              pointerEvents: 'none',
              padding: 20,
            }}
          >
            {loadError ? (
              <>
                <span style={{ color: '#c00', marginBottom: 8 }}>Error: {loadError}</span>
                <span style={{ fontSize: 12, color: '#666' }}>
                  Set VITE_GEBETA_API_KEY in .env for Gebeta tiles.
                </span>
              </>
            ) : (
              'Loading map...'
            )}
          </div>
        ) : (
          children
        )}
      </div>
    </GebetaMapContext.Provider>
  );
}

// `forwardRef`'s `Omit<P, 'ref'>` distributes over discriminated unions; the
// resulting `props` type widens and stops being assignable to `GebetaMapProps`.
// Cast the impl to a non-union shape for forwardRef's sake, then cast the
// result back to a component that takes the original discriminated-union props.
export const GebetaMap = forwardRef(
  GebetaMapImpl as ForwardRefRenderFunction<GebetaMapRef, never>
) as unknown as (props: GebetaMapProps & { ref?: Ref<GebetaMapRef> }) => ReactNode;
