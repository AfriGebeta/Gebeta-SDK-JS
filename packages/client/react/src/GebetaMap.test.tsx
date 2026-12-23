import React from 'react';
import { render } from '@testing-library/react';
import { GebetaMap, type GebetaMapRef } from './GebetaMap';
import { ValidationError } from '@gebeta/api';
import maplibre from 'maplibre-gl';

const VALID_AUTH = {
  accessToken: 'access-token-abc',
  refreshToken: 'refresh-token-xyz',
};

const VALID_API_KEY = 'my-legacy-api-key';

type TransformRequestFn = (
  url: string,
  resourceType: string
) => { url: string; headers?: Record<string, string> };

/** Spy on new maplibre.Map() and capture the transformRequest option passed to it. */
function spyOnMapConstructor(): { getTransformRequest: () => TransformRequestFn | undefined } {
  let captured: TransformRequestFn | undefined;
  const MockMap = maplibre.Map;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  jest.spyOn(maplibre, 'Map' as any).mockImplementation(function (options: any) {
    captured = options?.transformRequest;
    // Delegate to the full maplibre mock (src/__mocks__/maplibre-gl.ts) so the SDK can initialize.
    return new MockMap(options);
  });
  return { getTransformRequest: () => captured };
}

describe('GebetaMap', () => {
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    errorSpy.mockRestore();
    jest.restoreAllMocks();
  });

  describe('auth validation', () => {
    test('should render without error when only auth credentials are provided', () => {
      // GIVEN only auth credentials (accessToken 'access-token-abc', no apiKey)
      // WHEN GebetaMap is rendered with auth prop
      render(<GebetaMap auth={VALID_AUTH} />);

      // THEN no deprecation warning is logged
      expect(warnSpy).not.toHaveBeenCalled();
    });

    test('should log a deprecation warning when only a legacy apiKey is provided', () => {
      // GIVEN only legacy apiKey 'my-legacy-api-key' (no auth)
      // WHEN GebetaMap is rendered with apiKey prop
      render(<GebetaMap apiKey={VALID_API_KEY} />);

      // THEN console.warn is called once with a deprecation message
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toMatch(/deprecated/i);
    });

    test('should throw ValidationError when neither apiKey nor auth is provided', () => {
      // GIVEN no apiKey and no auth
      // WHEN GebetaMap is rendered with no auth props
      // THEN ValidationError is thrown during render
      expect(() =>
        // intentionally omitting auth props to verify the runtime guard
        // @ts-expect-error -- auth props are required at compile time
        render(<GebetaMap />)
      ).toThrow(ValidationError);
    });

    test('should throw ValidationError when both apiKey and auth are provided', () => {
      // GIVEN both apiKey 'my-legacy-api-key' and auth credentials
      // WHEN GebetaMap is rendered with both props
      // THEN ValidationError is thrown during render
      expect(() =>
        // intentionally passing both apiKey and auth to verify the runtime guard
        // @ts-expect-error -- apiKey and auth are mutually exclusive at compile time
        render(<GebetaMap apiKey={VALID_API_KEY} auth={VALID_AUTH} />)
      ).toThrow(ValidationError);
    });
  });

  describe('transformRequest — tile URL authorization', () => {
    test('should inject Authorization: Bearer <accessToken> for tile URLs when using auth', () => {
      // GIVEN a GebetaMap rendered with auth credentials (accessToken 'access-token-abc')
      const { getTransformRequest } = spyOnMapConstructor();
      render(<GebetaMap auth={VALID_AUTH} />);

      // WHEN a tile URL is transformed
      const result = getTransformRequest()?.(
        'https://tiles.gebeta.app/styles/standard/style.json',
        'Style'
      );

      // THEN the Authorization header contains Bearer access-token-abc
      expect(result?.headers?.['Authorization']).toBe(`Bearer ${VALID_AUTH.accessToken}`);
    });

    test('should append api_key query param for tile URLs when using legacy apiKey', () => {
      // GIVEN a GebetaMap rendered with legacy apiKey 'my-legacy-api-key'
      const { getTransformRequest } = spyOnMapConstructor();
      render(<GebetaMap apiKey={VALID_API_KEY} />);

      // WHEN a tile URL is transformed
      const result = getTransformRequest()?.(
        'https://tiles.gebeta.app/styles/standard/style.json',
        'Style'
      );

      // THEN the URL contains the api_key query param and no Authorization header
      expect(result?.url).toBe(
        `https://tiles.gebeta.app/styles/standard/style.json?apiKey=${VALID_API_KEY}`
      );
      expect(result?.headers?.['Authorization']).toBeUndefined();
    });

    test('should not inject Authorization header for non-tile URLs', () => {
      // GIVEN a GebetaMap rendered with auth credentials
      const { getTransformRequest } = spyOnMapConstructor();
      render(<GebetaMap auth={VALID_AUTH} />);

      // WHEN a non-tile URL is transformed
      const result = getTransformRequest()?.(
        'https://mapapi.gebeta.app/api/route/direction/',
        'Other'
      );

      // THEN no Authorization header is injected
      expect(result?.headers).toBeUndefined();
    });
  });

  describe('container props', () => {
    /** Capture the options passed to new maplibre.Map(). */
    function captureMapOptions(): () => Record<string, unknown> | undefined {
      let captured: Record<string, unknown> | undefined;
      const MockMap = maplibre.Map;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      jest.spyOn(maplibre, 'Map' as any).mockImplementation(function (options: any) {
        captured = options;
        return new MockMap(options);
      });
      return () => captured;
    }

    test('should apply style and className to the wrapper instead of the MapLibre style', () => {
      // GIVEN a GebetaMap with CSS styles and a class name
      const getOptions = captureMapOptions();
      const { container } = render(
        <GebetaMap auth={VALID_AUTH} style={{ height: '500px' }} className="my-map" />
      );

      // THEN the wrapper gets the CSS and the map keeps the default Gebeta style URL
      const wrapper = container.firstChild as HTMLElement;
      expect(wrapper.className).toBe('my-map');
      expect(wrapper.style.height).toBe('500px');
      expect(getOptions()?.style).toBe('https://tiles.gebeta.app/styles/standard/style.json');
    });

    test('should use mapStyle as the MapLibre style', () => {
      // GIVEN a GebetaMap with a mapStyle URL
      const getOptions = captureMapOptions();
      render(<GebetaMap auth={VALID_AUTH} mapStyle="https://example.com/style.json" />);

      // THEN MapLibre receives that style
      expect(getOptions()?.style).toBe('https://example.com/style.json');
    });

    test('should infer the GebetaMaps instance type in onLoad', () => {
      // GIVEN an onLoad callback without a parameter annotation (compile-time check)
      const onLoad = jest.fn();
      render(<GebetaMap auth={VALID_AUTH} onLoad={gm => onLoad(gm.getMap())} />);

      // THEN it is called with the instance once the style is loaded
      expect(onLoad).toHaveBeenCalled();
    });
  });

  describe('labelsVisible', () => {
    test('should follow the prop without creating a new map', () => {
      // GIVEN a mounted map with labels
      const ref = React.createRef<GebetaMapRef>();
      const { rerender } = render(<GebetaMap ref={ref} auth={VALID_AUTH} />);
      const first = ref.current;
      expect(first?.areLabelsVisible()).toBe(true);

      // WHEN the prop is turned off
      rerender(<GebetaMap ref={ref} auth={VALID_AUTH} labelsVisible={false} />);

      // THEN the same map hides its labels
      expect(ref.current).toBe(first);
      expect(first?.areLabelsVisible()).toBe(false);
    });
  });
});
