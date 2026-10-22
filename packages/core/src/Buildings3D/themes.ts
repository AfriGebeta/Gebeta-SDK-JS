import type { API } from '@gebeta/api';

type Theme = API.Map.Types.Buildings3DTheme;

/** Colors used by the 3D building layers and, for `dark`, the base map. */
export interface Buildings3DPalette {
  /** Wall color stops by building height in meters: `[height, color][]` */
  walls: Array<[number, string]>;
  /** Plain glass color for tall buildings when facade textures are off */
  glass: string;
  /** Roof cap drawn over textured towers */
  roof: string;
  /** Flat footprint color under the extrusions (reads as ambient occlusion) */
  footprint: string;
  /** Facade texture colors */
  /**
   * Facade texture colors. `mullion` is the vertical line between bays; `floor` (defaults to
   * `mullion`) the horizontal line between floors.
   */
  facade: { base: string; pane: string; mullion: string; floor?: string };
  light: { color: string; intensity: number; position: [number, number, number] };
  sky: Record<string, unknown>;
}

export const BUILDINGS_3D_PALETTES: Record<Theme, Buildings3DPalette> = {
  light: {
    walls: [
      [0, '#efe9df'],
      [15, '#ebe4d9'],
      [40, '#e6dfd3'],
    ],
    glass: '#a9c8ea',
    roof: '#f2eee7',
    footprint: '#e4ddd1',
    facade: { base: '#86b3e3', pane: '#b3d3f2', mullion: '#eef4fb' },
    light: { color: '#fffaf2', intensity: 0.3, position: [1.5, 200, 35] },
    sky: {
      'sky-color': '#b9dcf5',
      'horizon-color': '#eef5fa',
      'fog-color': '#f4f3f2',
      'sky-horizon-blend': 0.7,
      'horizon-fog-blend': 0.8,
      'fog-ground-blend': 0.15,
      'atmosphere-blend': 0,
    },
  },
  dark: {
    // Near-black charcoal massing; vertical gradient darkens it toward the street.
    walls: [
      [0, '#2a2c35'],
      [15, '#2e303a'],
      [40, '#33353f'],
    ],
    glass: '#2c3445',
    roof: '#3a3c47',
    footprint: '#151a25',
    // Dark glass with thin lit mullions running up the tower, as towers read at night.
    facade: { base: '#161b26', pane: '#1d2331', mullion: '#c3cee0', floor: '#262d3c' },
    light: { color: '#c6d0e4', intensity: 0.35, position: [1.5, 210, 35] },
    sky: {
      'sky-color': '#16213a',
      'horizon-color': '#2a3a5c',
      'fog-color': '#1b2436',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.2,
      'atmosphere-blend': 0,
    },
  },
};

/** Base-map colors keyed to Gebeta standard-style layer ids. Omitted keys keep the style's color. */
export interface BasemapPalette {
  background?: string;
  water?: string;
  waterway?: string;
  green?: string;
  greenOutline?: string;
  landuse?: string;
  aeroway?: string;
  roadMajor?: string;
  roadMedium?: string;
  roadMinor?: string;
  roadCasing?: string;
  rail?: string;
  boundary?: string;
  text?: string;
  textMuted?: string;
  textWater?: string;
  halo?: string;
}

export const BASEMAP_PALETTES: Record<Theme, BasemapPalette> = {
  // Warm beige ground, blue-grey arterials, white side streets, saturated parks and water.
  light: {
    background: '#f3efe8',
    water: '#8fd0f7',
    waterway: '#8fd0f7',
    green: '#c8eab4',
    greenOutline: '#b0dc98',
    aeroway: '#e7e3dc',
    roadMajor: '#c3cbe0',
    roadMedium: '#d3d9e8',
    roadMinor: '#ffffff',
    roadCasing: '#c9c4bc',
    rail: '#bdb8b0',
  },
  dark: {
    background: '#1b2436',
    water: '#22385a',
    waterway: '#2b4a74',
    green: '#1e3631',
    greenOutline: '#284a40',
    landuse: 'rgba(255, 255, 255, 0.03)',
    aeroway: '#2a3346',
    roadMajor: '#5b6f94',
    roadMedium: '#475a7b',
    roadMinor: '#35425c',
    roadCasing: '#151d2c',
    rail: '#4a5570',
    boundary: '#56607a',
    text: '#c6d0e3',
    textMuted: '#93a0b8',
    textWater: '#7ea6d8',
    halo: '#1b2436',
  },
};
