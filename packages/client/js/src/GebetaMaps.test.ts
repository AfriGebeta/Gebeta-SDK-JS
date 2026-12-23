import { GebetaMaps } from './GebetaMaps';
import { ValidationError } from '@gebeta/api';
import { Map as MapLibreMap } from 'maplibre-gl';

const VALID_AUTH = {
  accessToken: 'access-token-abc',
  refreshToken: 'refresh-token-xyz',
};

const VALID_API_KEY = 'my-legacy-api-key';

describe('GebetaMaps', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  describe('constructor', () => {
    test('should construct successfully with only auth credentials', () => {
      // GIVEN only auth credentials (no apiKey)
      // WHEN GebetaMaps is constructed with { auth: VALID_AUTH }
      const map = new GebetaMaps({ auth: VALID_AUTH });

      // THEN no error is thrown and no deprecation warning is logged
      expect(map).toBeInstanceOf(GebetaMaps);
      expect(warnSpy).not.toHaveBeenCalled();
    });

    test('should construct successfully with only a legacy apiKey and log a deprecation warning', () => {
      // GIVEN only a legacy apiKey string 'my-legacy-api-key' (no auth)
      // WHEN GebetaMaps is constructed with { apiKey: 'my-legacy-api-key' }
      const map = new GebetaMaps({ apiKey: VALID_API_KEY });

      // THEN no error is thrown and console.warn is called once with a deprecation message
      expect(map).toBeInstanceOf(GebetaMaps);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toMatch(/deprecated/i);
    });

    test('should throw ValidationError when neither apiKey nor auth is provided', () => {
      // GIVEN no auth credentials and no apiKey
      // WHEN GebetaMaps is constructed with an empty options object
      // THEN ValidationError is thrown
      // @ts-expect-error - intentionally passing invalid options to verify the runtime guard;
      // the discriminated union in @gebeta/api forbids this at compile time.
      expect(() => new GebetaMaps({})).toThrow(ValidationError);
    });

    test('should throw ValidationError when both apiKey and auth are provided', () => {
      // GIVEN both apiKey 'my-legacy-api-key' and auth credentials
      // WHEN GebetaMaps is constructed with both options
      // THEN ValidationError is thrown
      expect(
        () =>
          // @ts-expect-error - intentionally passing both apiKey and auth to verify the runtime guard;
          // the discriminated union in @gebeta/api forbids this at compile time.
          new GebetaMaps({ apiKey: VALID_API_KEY, auth: VALID_AUTH })
      ).toThrow(ValidationError);
    });
  });

  describe('init() — transformRequest', () => {
    test('should include Authorization: Bearer <accessToken> in tile requests when using auth', () => {
      // GIVEN a GebetaMaps instance constructed with auth credentials (accessToken 'access-token-abc')
      const gebeta = new GebetaMaps({ auth: VALID_AUTH });
      const container = document.createElement('div');

      // WHEN init() is called and a tile URL is transformed
      gebeta.init({ container });
      const map = gebeta.getMap()!;
      // Access the transformRequest passed to the MapLibre Map constructor
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const transformRequest = (map as any).options?.transformRequest as
        | ((url: string, resourceType: string) => { url: string; headers?: Record<string, string> })
        | undefined;
      const result = transformRequest?.(
        'https://tiles.gebeta.app/styles/standard/style.json',
        'Style'
      );

      // THEN the Authorization header contains Bearer access-token-abc
      expect(result?.headers?.['Authorization']).toBe(`Bearer ${VALID_AUTH.accessToken}`);
    });

    test('should append api_key query param in tile requests when using legacy apiKey', () => {
      // GIVEN a GebetaMaps instance constructed with legacy apiKey 'my-legacy-api-key'
      const gebeta = new GebetaMaps({ apiKey: VALID_API_KEY });
      const container = document.createElement('div');

      // WHEN init() is called and a tile URL is transformed
      gebeta.init({ container });
      const map = gebeta.getMap()!;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const transformRequest = (map as any).options?.transformRequest as
        | ((url: string, resourceType: string) => { url: string; headers?: Record<string, string> })
        | undefined;
      const result = transformRequest?.(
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
      // GIVEN a GebetaMaps instance constructed with auth credentials
      const gebeta = new GebetaMaps({ auth: VALID_AUTH });
      const container = document.createElement('div');
      gebeta.init({ container });
      const map = gebeta.getMap()!;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const transformRequest = (map as any).options?.transformRequest as
        | ((url: string, resourceType: string) => { url: string; headers?: Record<string, string> })
        | undefined;

      // WHEN a non-tile URL (Gebeta API) is transformed
      const result = transformRequest?.('https://mapapi.gebeta.app/api/route/direction/', 'Other');

      // THEN no Authorization header is injected
      expect(result?.headers).toBeUndefined();
    });
  });

  describe('init() — buildings3D', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type MockMap = { options: any; setStyle: jest.Mock };

    function initWith(options: Record<string, unknown>): MockMap {
      const setStyle = jest.spyOn(MapLibreMap.prototype, 'setStyle');
      const gebeta = new GebetaMaps({ auth: VALID_AUTH });
      gebeta.init({ container: document.createElement('div'), ...options });
      const map = gebeta.getMap() as unknown as MockMap;
      map.setStyle = setStyle as unknown as jest.Mock;
      return map;
    }

    afterEach(() => jest.restoreAllMocks());

    test('should load the style through a 3D transform and tilt the camera', () => {
      // GIVEN buildings3D enabled with no pitch
      // WHEN init() is called
      const map = initWith({ buildings3D: true });

      // THEN the constructor gets no style, the style is set with transformStyle, pitch is 60
      expect(map.options.style).toBeUndefined();
      expect(map.options.pitch).toBe(60);
      const [style, swap] = map.setStyle.mock.calls[0];
      expect(style).toBe('https://tiles.gebeta.app/styles/standard/3d.json');
      const next = swap.transformStyle(undefined, { version: 8, sources: {}, layers: [] });
      expect(next.sources['gebeta-buildings-3d']).toBeDefined();
    });

    test('should keep an explicit pitch', () => {
      const map = initWith({ buildings3D: { theme: 'dark' }, pitch: 45 });
      expect(map.options.pitch).toBe(45);
    });

    test('should pass the style straight to MapLibre when disabled', () => {
      const map = initWith({});
      expect(map.options.style).toBe('https://tiles.gebeta.app/styles/standard/style.json');
      expect(map.setStyle).not.toHaveBeenCalled();
    });
  });

  describe('labels', () => {
    const STYLE_LAYERS = [
      { id: 'road', type: 'line' },
      { id: 'poi-cafe', type: 'symbol', layout: { 'text-field': 'x' } },
      { id: 'poi-hidden', type: 'symbol', layout: { 'text-field': 'x', visibility: 'none' } },
      { id: 'road_oneway', type: 'symbol', layout: { 'icon-image': 'oneway' } },
    ];

    function initWithStyle(options: Record<string, unknown> = {}) {
      const layers = [...STYLE_LAYERS];
      const proto = MapLibreMap.prototype;
      jest.spyOn(proto, 'getStyle').mockImplementation(() => ({ layers }) as never);
      jest
        .spyOn(proto, 'getLayer')
        .mockImplementation(id => layers.find(l => l.id === id) as never);
      const setLayout = jest.spyOn(proto, 'setLayoutProperty');
      const gebeta = new GebetaMaps({ auth: VALID_AUTH });
      gebeta.init({ container: document.createElement('div'), ...options });
      const { handlers } = gebeta.getMap() as unknown as {
        handlers: Record<string, Array<() => void>>;
      };
      const loadStyle = () => handlers['style.load'].forEach(handler => handler());
      return { gebeta, layers, setLayout, loadStyle };
    }

    afterEach(() => jest.restoreAllMocks());

    test('should leave the style alone by default', () => {
      // GIVEN a map with default options
      const { gebeta, setLayout, loadStyle } = initWithStyle();

      // WHEN its style loads
      loadStyle();

      // THEN no layer is changed
      expect(gebeta.areLabelsVisible()).toBe(true);
      expect(setLayout).not.toHaveBeenCalled();
    });

    test('should hide and show only the labels the style shows', () => {
      // GIVEN a loaded map, and a text layer the app added afterwards
      const { gebeta, layers, setLayout, loadStyle } = initWithStyle();
      loadStyle();
      layers.push({ id: 'my-text', type: 'symbol', layout: { 'text-field': 'x' } });

      // WHEN labels are turned off and on again
      gebeta.setLabelsVisible(false);
      gebeta.setLabelsVisible(true);

      // THEN arrows, the app's layer and labels hidden by the style itself are not touched
      expect(setLayout.mock.calls).toEqual([
        ['poi-cafe', 'visibility', 'none'],
        ['poi-cafe', 'visibility', 'visible'],
      ]);
    });

    test('should keep labels hidden when the style loads again', () => {
      // GIVEN a map created without labels
      const { gebeta, setLayout, loadStyle } = initWithStyle({ labelsVisible: false });

      // WHEN the style loads twice, as after setBuildings3D()
      loadStyle();
      loadStyle();

      // THEN labels are hidden both times
      expect(gebeta.areLabelsVisible()).toBe(false);
      expect(setLayout.mock.calls).toEqual([
        ['poi-cafe', 'visibility', 'none'],
        ['poi-cafe', 'visibility', 'none'],
      ]);
    });

    test('should throw before init()', () => {
      const gebeta = new GebetaMaps({ auth: VALID_AUTH });
      expect(() => gebeta.setLabelsVisible(false)).toThrow('Call init() first');
    });
  });
});
