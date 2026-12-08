import type { API } from '@gebeta/api';

type Theme = API.Map.Types.Buildings3DTheme;

/** Colors used by the 3D building layers and, for `dark`, the base map. */
export interface Buildings3DPalette {
  /** Wall color stops by building height in meters: `[height, color][]` */
  walls: Array<[number, string]>;
  /** Other colors for low buildings, spread over them by feature id */
  tints?: string[];
  /** Plain glass color for tall buildings when facade textures are off */
  glass: string;
  /** Roof cap drawn over textured towers */
  roof: string;
  /** Flat footprint color under the extrusions (reads as ambient occlusion) */
  footprint: string;
  /**
   * Facade texture colors. `mullion` is the vertical line between bays; `floor` (defaults to
   * `mullion`) the horizontal line between floors.
   */
  facade: { base: string; pane: string; mullion: string; floor?: string };
  light: { color: string; intensity: number; position: [number, number, number] };
  sky: Record<string, unknown>;
}

export const BUILDINGS_3D_PALETTES: Record<Theme, Buildings3DPalette> = {
  modern: {
    walls: [
      [0, '#ece5e0'],
      [18, '#e2dcdc'],
      [40, '#cfcbd3'],
      [90, '#bfbdc9'],
    ],
    tints: ['#e6dfdf', '#e0dde6', '#eedfd4', '#e3e5ec', '#f0e9df'],
    glass: '#c3c8d6',
    roof: '#efeae7',
    footprint: '#ddd4cd',
    facade: { base: '#b4bccd', pane: '#c8cfdd', mullion: '#dfe3ec' },
    light: { color: '#ffffff', intensity: 0.16, position: [1.3, 300, 35] },
    sky: {
      'sky-color': '#9fd4f5',
      'horizon-color': '#e3eff6',
      'fog-color': '#f1ebe7',
      'sky-horizon-blend': 0.7,
      'horizon-fog-blend': 0.8,
      'fog-ground-blend': 0.35,
      'atmosphere-blend': 0,
    },
  },
  light: {
    walls: [
      [0, '#efe9df'],
      [15, '#ebe4d9'],
      [40, '#e6dfd3'],
    ],
    glass: '#b5c7da',
    roof: '#f2eee7',
    footprint: '#e4ddd1',
    facade: { base: '#a9bdd3', pane: '#c3d3e3', mullion: '#dde5ed' },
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
    walls: [
      [0, '#818ba8'],
      [25, '#858fad'],
      [60, '#8a95b4'],
    ],
    tints: ['#7d87a4', '#848eac'],
    glass: '#7f8fb4',
    roof: '#737f9b',
    footprint: '#3d465a',
    facade: { base: '#6f82a8', pane: '#8fa3c8', mullion: '#b4c3df', floor: '#7d90b6' },
    light: { color: '#ffffff', intensity: 0.4, position: [1.3, 300, 35] },
    sky: {
      'sky-color': '#33415e',
      'horizon-color': '#5b6b8e',
      'fog-color': '#4a5878',
      'sky-horizon-blend': 0.6,
      'horizon-fog-blend': 0.7,
      'fog-ground-blend': 0.3,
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
  /** Flat tree crowns */
  tree?: string;
  /** Ground shadows of buildings and trees */
  shadow?: string;
  landuse?: string;
  /** Flat buildings outside the 3D coverage */
  footprint?: string;
  path?: string;
  /** Road colors when zoomed out, where dark asphalt would be a web of black lines */
  roadFar?: string;
  roadMajorFar?: string;
  roadCasingFar?: string;
  aeroway?: string;
  roadMajor?: string;
  roadMedium?: string;
  roadMinor?: string;
  roadCasing?: string;
  rail?: string;
  boundary?: string;
}

export const BASEMAP_PALETTES: Record<Theme, BasemapPalette> = {
  modern: {
    background: '#f5eee9',
    water: '#86d3f8',
    waterway: '#86d3f8',
    green: '#b9e08a',
    greenOutline: '#a5d274',
    tree: '#86bd68',
    shadow: '#5b5560',
    landuse: '#f1e8e4',
    footprint: '#e4dcd7',
    aeroway: '#dcd8dc',
    roadMajor: '#55575e',
    roadMedium: '#5b5d64',
    roadMinor: '#65676e',
    roadCasing: '#fbf9f7',
    path: '#ffffff',
    roadFar: '#ffffff',
    roadMajorFar: '#c9c6cc',
    roadCasingFar: '#ddd6d1',
    rail: '#a9a3a8',
    boundary: '#a49aa0',
  },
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
    background: '#50576f',
    water: '#2f6fd0',
    waterway: '#2f6fd0',
    green: '#218b6d',
    greenOutline: '#17725a',
    tree: '#2b9a80',
    shadow: '#0f1624',
    landuse: '#555c75',
    footprint: '#5f6881',
    aeroway: '#3d465a',
    roadMajor: '#303748',
    roadMedium: '#333a4b',
    roadMinor: '#394154',
    roadCasing: '#667390',
    path: '#68758f',
    roadFar: '#394258',
    roadMajorFar: '#2c3343',
    roadCasingFar: '#262c3a',
    rail: '#7c88a3',
    boundary: '#8793ad',
  },
};
