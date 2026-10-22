import type { API } from '@gebeta/api';
import { BUILDINGS_3D_PALETTES } from './themes';

/** Raw RGBA image accepted by maplibre-gl `map.addImage(id, image, { pixelRatio })`. */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

const SIZE = 64;
const FLOOR = 8; // px per floor band
const BAY = 8; // px per window bay

/**
 * Generate a tileable curtain-wall texture: glass panes separated by mullions, with
 * slight per-pane shading so facades don't look flat.
 * Pure and deterministic — no canvas or DOM needed.
 */
export function createGlassFacadeImage(theme: API.Map.Types.Buildings3DTheme): RgbaImage {
  const { base, pane, mullion, floor = mullion } = BUILDINGS_3D_PALETTES[theme].facade;
  const [baseRgb, paneRgb] = [hexToRgb(base), hexToRgb(pane)];
  const [mullionRgb, floorRgb] = [hexToRgb(mullion), hexToRgb(floor)];
  const data = new Uint8Array(SIZE * SIZE * 4);

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const floorIndex = Math.floor(y / FLOOR);
      const bay = Math.floor(x / BAY);
      const fy = y % FLOOR;
      const fx = x % BAY;
      let rgb: [number, number, number];

      if (fx === BAY - 1) {
        rgb = mullionRgb;
      } else if (fy === FLOOR - 1) {
        rgb = floorRgb;
      } else {
        // Vertical sheen inside each pane plus per-pane variation.
        const seed = hash(floorIndex * 31 + bay);
        const t = (fy / (FLOOR - 2)) * 0.5 + seed * 0.5;
        rgb = mix(paneRgb, baseRgb, t);
      }

      const i = (y * SIZE + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  }
  return { width: SIZE, height: SIZE, data };
}

function hash(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

function mix(a: [number, number, number], b: [number, number, number], t: number) {
  return [0, 1, 2].map(k => Math.round(a[k] + (b[k] - a[k]) * t)) as [number, number, number];
}

function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
