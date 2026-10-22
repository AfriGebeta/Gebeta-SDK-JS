import { MapStyle } from '../types/common';
import { MAP_STYLES, DEFAULT_STYLE_URL, DEFAULT_POSITIONS, BUILDINGS_3D } from '../constants';

export namespace Map {
  export namespace Types {
    export type ConstructorOptions = import('../types/options').GebetaMapsConstructorOptions;
    export type InitOptions = import('../types/options').GebetaMapsInitOptions;
    export type SatelliteToggleOptions = import('../types/options').SatelliteToggleOptions;
    export type Buildings3DOptions = import('../types/options').Buildings3DOptions;
    export type Buildings3DTheme = import('../types/options').Buildings3DTheme;
    export type GlassRule = import('../types/options').GlassRule;
  }

  export const Enums = {
    Style: MapStyle,
  } as const;

  export const Constants = {
    STYLES: MAP_STYLES,
    DEFAULT_STYLE_URL,
    DEFAULT_POSITIONS,
    BUILDINGS_3D,
  } as const;
}
