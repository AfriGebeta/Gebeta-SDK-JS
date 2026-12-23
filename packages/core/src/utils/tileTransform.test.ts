import { createTileTransform, isGebetaUrl } from './tileTransform';
import { resolveAuth } from '../Auth/resolveAuth';

const VALID_CREDENTIALS = {
  accessToken: 'access-token-abc',
  refreshToken: 'refresh-token-xyz',
};

const apiKeyAuth = resolveAuth({ apiKey: 'my-api-key' });
const serviceAccountAuth = resolveAuth({ auth: VALID_CREDENTIALS });

describe('createTileTransform', () => {
  describe('with API_KEY auth', () => {
    test('should append apiKey query param to the URL', () => {
      const transform = createTileTransform(apiKeyAuth);
      const result = transform('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf');

      expect(result.url).toBe(
        'https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf?apiKey=my-api-key'
      );
      expect(result.headers?.['Authorization']).toBeUndefined();
    });

    test('should append apiKey with & when URL already has query params', () => {
      const transform = createTileTransform(apiKeyAuth);
      const result = transform('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf?foo=bar');

      expect(result.url).toBe(
        'https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf?foo=bar&apiKey=my-api-key'
      );
    });

    test('should encode an apiKey with characters that mean something in a URL', () => {
      const apiKey = '+a&b=c#d%25 e';
      const transform = createTileTransform(resolveAuth({ apiKey }));
      const url = new URL(transform('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf').url);

      expect(url.searchParams.get('apiKey')).toBe(apiKey);
      expect(url.hash).toBe('');
    });

    test('should include X-Device-ID header when clientId is provided', () => {
      const transform = createTileTransform(apiKeyAuth, 'device-abc');
      const result = transform('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf');

      expect(result.url).toBe(
        'https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf?apiKey=my-api-key'
      );
      expect(result.headers?.['X-Device-ID']).toBe('device-abc');
    });

    test('should omit headers entirely when no clientId is provided', () => {
      const transform = createTileTransform(apiKeyAuth);
      const result = transform('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf');

      expect(result.headers).toBeUndefined();
    });
  });

  describe('with SERVICE_ACCOUNT auth', () => {
    test('should inject Authorization: Bearer <accessToken> header', () => {
      const transform = createTileTransform(serviceAccountAuth);
      const result = transform('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf');

      expect(result.url).toBe('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf');
      expect(result.headers?.['Authorization']).toBe(`Bearer ${VALID_CREDENTIALS.accessToken}`);
    });

    test('should include X-Device-ID alongside Authorization when clientId is provided', () => {
      const transform = createTileTransform(serviceAccountAuth, 'device-abc');
      const result = transform('https://tiles.gebeta.app/tiles/l5/11/1245/972.pbf');

      expect(result.headers?.['Authorization']).toBe(`Bearer ${VALID_CREDENTIALS.accessToken}`);
      expect(result.headers?.['X-Device-ID']).toBe('device-abc');
    });
  });

  describe('with URLs on other servers', () => {
    const others = [
      'https://raw.githubusercontent.com/jpriebe/google-maps-gl-style/master/sprite',
      'https://api.example.com/{z}/{x}/{y}.pbf?token=abc',
    ];

    test.each(others)('should not add the API key or device ID to %s', url => {
      expect(createTileTransform(apiKeyAuth, 'device-abc')(url)).toEqual({ url });
    });

    test.each(others)('should not send the access token or device ID to %s', url => {
      expect(createTileTransform(serviceAccountAuth, 'device-abc')(url)).toEqual({ url });
    });
  });
});

describe('isGebetaUrl', () => {
  test.each([
    'https://tiles.gebeta.app/tiles/l6/{z}/{x}/{y}.pbf',
    'https://tiles.gebeta.app/fonts/{fontstack}/{range}.pbf',
    'https://mapapi.gebeta.app/api/v1/route?q=addis',
    'https://assets.gebeta.app',
    'https://gebeta.app/',
    'HTTPS://Tiles.Gebeta.App/x',
    'https://tiles.gebeta.app:443/x',
  ])('accepts %s', url => {
    expect(isGebetaUrl(url)).toBe(true);
  });

  test.each([
    'https://tiles.gebeta.app.evil.com/x',
    'https://evilgebeta.app/x',
    'https://evil.com/tiles.gebeta.app',
    'https://evil.com/?u=https://tiles.gebeta.app/',
    'https://evil.com#.gebeta.app',
    'https://tiles.gebeta.app@evil.com/x',
    'https://user:tiles.gebeta.app@evil.com/x',
    'https://evil.com\\.gebeta.app/x',
    'https://evil.com%2f.gebeta.app/x',
    ' https://evil.com/.gebeta.app',
    'http://tiles.gebeta.app/x',
    '//tiles.gebeta.app/x',
    '/styles/standard/3d.json',
    'data:application/json,{}',
    'blob:https://tiles.gebeta.app/1',
    '',
  ])('rejects %p', url => {
    expect(isGebetaUrl(url)).toBe(false);
  });
});
