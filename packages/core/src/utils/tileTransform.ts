import { API } from '@gebeta/api';
import type { ResolvedAuth } from '../Auth/resolveAuth';

const { AuthTypes } = API.Auth.Enums;

export type TileTransformResult = { url: string; headers?: Record<string, string> };
export type TileTransformFn = (url: string) => TileTransformResult;

/**
 * True for https URLs on gebeta.app or one of its subdomains, the only places credentials may go.
 *
 * Reads the host with a pattern because React Native's `URL` is incomplete and tile URLs contain
 * `{z}/{x}/{y}`. Anything it is not sure about counts as not Gebeta.
 */
export function isGebetaUrl(url: string): boolean {
  const authority = /^https:\/\/([^/?#\\]+)/i.exec(url)?.[1] ?? '';
  return /^([a-z0-9-]+\.)*gebeta\.app(:\d+)?$/i.test(authority);
}

/**
 * Returns a function that transforms a tile URL for authentication.
 *
 * Only Gebeta URLs are changed. A style can also load sprites, fonts or tiles from other servers,
 * and those must not receive the customer's credentials.
 *
 * - SERVICE_ACCOUNT: injects Authorization: Bearer <accessToken> header.
 * - API_KEY: appends ?apiKey=<key> as a query param (no header).
 *
 * When clientId is provided, an X-Device-ID header is injected on every request.
 */
export function createTileTransform(auth: ResolvedAuth, clientId?: string): TileTransformFn {
  const deviceHeader: Record<string, string> = clientId ? { 'X-Device-ID': clientId } : {};

  if (auth.type === AuthTypes.API_KEY) {
    const key = encodeURIComponent(auth.key);
    return (url: string): TileTransformResult => {
      if (!isGebetaUrl(url)) return { url };
      const separator = url.includes('?') ? '&' : '?';
      return Object.keys(deviceHeader).length
        ? { url: `${url}${separator}apiKey=${key}`, headers: { ...deviceHeader } }
        : { url: `${url}${separator}apiKey=${key}` };
    };
  }

  // SERVICE_ACCOUNT — token read synchronously from manager on each tile request
  return (url: string): TileTransformResult => {
    if (!isGebetaUrl(url)) return { url };
    return {
      url,
      headers: {
        Authorization: `Bearer ${auth.manager.getAccessToken()}`,
        ...deviceHeader,
      },
    };
  };
}
