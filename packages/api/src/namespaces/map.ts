import { MapStyle } from '../types/common';
import { MAP_STYLES, DEFAULT_STYLE_URL, DEFAULT_POSITIONS, BUILDINGS_3D } from '../constants';

export namespace Map {
  export namespace Types {
    export type ConstructorOptions = import('../types/options').GebetaMapsConstructorOptions;
    export type InitOptions = import('../types/options').GebetaMapsInitOptions;
    export type SatelliteToggleOptions = import('../types/options').SatelliteToggleOptions;
    export type Buildings3DOptions = import('../types/options').Buildings3DOptions;
    export type Trees3DOptions = import('../types/options').Trees3DOptions;
    export type Bridges3DOptions = import('../types/options').Bridges3DOptions;
    export type Railway3DOptions = import('../types/options').Railway3DOptions;
    export type Shadows3DOptions = import('../types/options').Shadows3DOptions;
    export type LaneArrowsOptions = import('../types/options').LaneArrowsOptions;
    export type LaneLinesOptions = import('../types/options').LaneLinesOptions;
    export type Labels3DOptions = import('../types/options').Labels3DOptions;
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
