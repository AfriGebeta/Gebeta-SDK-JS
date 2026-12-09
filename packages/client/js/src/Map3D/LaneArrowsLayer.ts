import type { API } from '@gebeta/api';
import { LocalFrame, mercatorLines, onSettled, tileOf } from './frame';
import type { LngLat, SceneFeature, SceneMap } from './frame';
import { clipLine, direction, distance, lineLength, offset, pointAlong } from './polyline';
import type { Point } from './polyline';
import type { Work } from './slices';
import { metersPerPixel, roadWidth } from './roadWidth';

const SOURCE = 'gebeta-lane-turns';
const STRAIGHT = 'gebeta-lane-arrow-straight';
/** Shorter pieces of road get no straight arrow. */
const MIN_LENGTH = 50;
const ROAD_LAYER = /^road-(motorway|trunk|primary|secondary|tertiary|minor|service)$/;
const MIN_ZOOM = 16.5;
const TURN_MIN_ZOOM = 17;
/** Metres before the junction where turn arrows are painted */
const TURN_BEFORE = 14;
/** Arrow width as a fraction of the lane */
const FILL = 0.9;
/** Width of the straight arrow's head at icon-size 1, in CSS pixels */
const ARROW_WIDTH = 22;

/** Centre of the right-most lane, and lane width, as fractions of the road width. */
const LANES: Record<string, { outer: number; width: number }> = {
  motorway: { outer: 0.36, width: 0.28 },
  trunk: { outer: 0.36, width: 0.28 },
  primary: { outer: 0.36, width: 0.28 },
  secondary: { outer: 0.25, width: 0.5 },
  tertiary: { outer: 0.25, width: 0.5 },
};

interface Road {
  line: Point[];
  roadClass: string;
  /** 1 along the line, -1 against it, 0 both ways */
  oneway: number;
  ramp: boolean;
}

/**
 * Painted lane arrows: straight arrows along one-way roads, and turn arrows before junctions
 * where a road branches off. Ported from the 3d-experiment prototype.
 */
export class LaneArrowsLayer {
  /** Meters between straight arrows; 0 without them */
  private spacing = 0;
  private tiles = '';
  private roadLayers: string[] = [];
  private view = '';
  private stop: (() => void) | null = null;

  constructor(
    private readonly map: SceneMap,
    private readonly options: API.Map.Types.LaneArrowsOptions = {}
  ) {}

  attach(beforeId?: string): void {
    if ([STRAIGHT, SOURCE].some(id => this.map.getLayer(id))) return;
    this.roadLayers = (this.map.getStyle()?.layers ?? [])
      .map(layer => layer.id)
      .filter(id => ROAD_LAYER.test(id));
    // Arrow sizes match the 3D style's road widths; in other styles they would miss the lanes.
    if (this.roadLayers.length === 0) return;

    const {
      color = '#ffffff',
      opacity = 0.95,
      straight = true,
      turns = true,
      spacing = 120,
    } = this.options;
    for (const [id, draw] of Object.entries(ARROWS)) {
      const image = this.map.hasImage(id) ? null : drawImage(draw, color);
      if (image) this.map.addImage(id, image, { pixelRatio: 2 });
    }
    const flatOnMap = {
      'icon-rotation-alignment': 'map',
      'icon-pitch-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    };
    const zooms = [16.5, 17, 17.5, 18, 18.5, 19, 20];
    const classes = Object.keys(LANES);
    if (straight) {
      // Points, not `symbol-placement: line`: MapLibre works out every symbol on a line again in
      // each frame the camera turns.
      this.map.addSource(STRAIGHT, { type: 'geojson', maxzoom: 14, data: collection([]) });
      this.map.addLayer(
        {
          id: STRAIGHT,
          type: 'symbol',
          source: STRAIGHT,
          minzoom: MIN_ZOOM,
          layout: {
            ...flatOnMap,
            'icon-image': 'gebeta-lane-arrow',
            'icon-rotate': ['get', 'bearing'],
            'icon-size': [
              'interpolate',
              ['linear'],
              ['zoom'],
              ...zooms.flatMap(z => [
                z,
                ['match', ['get', 'class'], ...classes.flatMap(c => [c, arrowSize(c, z)]), 0],
              ]),
            ],
          },
          paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 16.5, 0, 17.2, opacity] },
        },
        beforeId
      );
      this.spacing = spacing;
    }
    this.stop = onSettled(this.map, 'roads', () => this.update());
    if (!turns) return;
    this.map.addSource(SOURCE, { type: 'geojson', maxzoom: 14, data: collection([]) });
    this.map.addLayer(
      {
        id: SOURCE,
        type: 'symbol',
        source: SOURCE,
        minzoom: TURN_MIN_ZOOM,
        layout: {
          ...flatOnMap,
          'icon-image': ['get', 'image'],
          'icon-rotate': ['get', 'bearing'],
          'icon-size': ['get', 'size'],
        },
        paint: { 'icon-opacity': opacity },
      },
      beforeId
    );
  }

  detach(): void {
    this.stop?.();
    this.stop = null;
    for (const id of [STRAIGHT, SOURCE]) {
      if (this.map.getLayer(id)) this.map.removeLayer(id);
      if (this.map.getSource(id)) this.map.removeSource(id);
    }
    this.tiles = '';
    for (const id of Object.keys(ARROWS)) if (this.map.hasImage(id)) this.map.removeImage(id);
    this.view = '';
  }

  private *update(): Work {
    yield* this.updateStraight();
    yield;
    const zoom = this.map.getZoom();
    const { lng, lat } = this.map.getCenter();
    const view =
      zoom < TURN_MIN_ZOOM ? 'none' : [lng.toFixed(5), lat.toFixed(5), zoom.toFixed(2)].join();
    if (view === this.view) return;
    this.view = view;
    const source = this.map.getSource(SOURCE) as { setData(data: object): void } | undefined;
    if (!source) return;
    if (view === 'none') {
      source.setData(collection([]));
      return;
    }
    const frame = new LocalFrame([lng, lat]);
    const features = this.map.queryRenderedFeatures({
      layers: this.roadLayers.filter(id => this.map.getLayer(id)),
    });
    const turns = findTurns(toRoads(features, frame)).map(turn => {
      const width = roadWidth(turn.roadClass, zoom) * metersPerPixel(zoom, lat);
      const right = turn.image === 'gebeta-lane-turn-right' ? 1 : -1;
      const at = offset(turn.p, turn.d, 0, right * LANES[turn.roadClass].outer * width);
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: frame.toLngLat(at[0], at[1]) },
        properties: {
          image: turn.image,
          bearing: (Math.atan2(turn.d[0], -turn.d[1]) * 180) / Math.PI,
          size: arrowSize(turn.roadClass, zoom) * 1.2,
        },
      };
    });
    source.setData(collection(turns));
  }

  /** Arrows along the one-way roads of the loaded tiles. Nothing to do until there are others. */
  private *updateStraight(): Work {
    const source = this.map.getSource(STRAIGHT) as { setData(data: object): void } | undefined;
    if (!source || this.map.getZoom() < MIN_ZOOM - 0.5) return;
    const features = this.map.querySourceFeatures('roads', {
      sourceLayer: 'transportation',
      filter: [
        'all',
        ['in', ['get', 'class'], ['literal', Object.keys(LANES)]],
        ['in', ['get', 'oneway'], ['literal', [1, -1]]],
        ['!=', ['get', 'ramp'], 1],
        ['!', ['in', ['get', 'brunnel'], ['literal', ['tunnel', 'bridge']]]],
      ],
    });
    const keys = new Set(features.map(feature => Object.values(tileOf(feature) ?? {}).join('/')));
    const tiles = [...keys].sort().join();
    if (tiles === this.tiles) return;
    const arrows: object[] = [];
    for (let i = 0; i < features.length; i += 40) {
      yield;
      arrows.push(...straightArrows(features.slice(i, i + 40), this.spacing));
    }
    this.tiles = tiles;
    source.setData(collection(arrows));
  }
}

/** A point every `spacing` meters, each feature within its own tile: tiles overlap at the edges. */
export function straightArrows(features: SceneFeature[], spacing: number): object[] {
  const arrows: object[] = [];
  for (const feature of features) {
    const tile = tileOf(feature);
    const { class: roadClass, oneway } = feature.properties;
    for (const line of mercatorLines(feature)) {
      const frame = LocalFrame.fromMercator(line[0][0], line[0][1]);
      const local = line.map(([x, y]): Point => [frame.fromMercatorX(x), frame.fromMercatorY(y)]);
      const n = tile ? 2 ** tile.z : 1;
      const parts = tile
        ? clipLine(local, [
            frame.fromMercatorX(tile.x / n),
            frame.fromMercatorY(tile.y / n),
            frame.fromMercatorX((tile.x + 1) / n),
            frame.fromMercatorY((tile.y + 1) / n),
          ])
        : [local];
      for (const part of parts) {
        const length = lineLength(part);
        if (length < MIN_LENGTH) continue;
        const count = Math.max(1, Math.round(length / spacing));
        for (let i = 0; i < count; i++) {
          const s = ((i + 0.5) * length) / count;
          const p = pointAlong(part, s);
          const d = direction(pointAlong(part, s - 4), pointAlong(part, s + 4));
          const bearing = (Math.atan2(d[0], -d[1]) * 180) / Math.PI;
          arrows.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: frame.toLngLat(p[0], p[1]) },
            properties: { class: roadClass, bearing: Number(oneway) < 0 ? bearing + 180 : bearing },
          });
        }
      }
    }
  }
  return arrows;
}

export interface Turn {
  p: Point;
  /** Direction of travel */
  d: Point;
  roadClass: string;
  image: 'gebeta-lane-turn-left' | 'gebeta-lane-turn-right';
}

/** Turn arrows for one-way roads that end at a junction where another road branches off. */
export function findTurns(roads: Road[]): Turn[] {
  const cell = 10;
  const ends = new Map<string, Array<{ p: Point; road: Road; atEnd: boolean }>>();
  const cellOf = (v: number) => Math.floor(v / cell);
  for (const road of roads) {
    for (const atEnd of [false, true]) {
      const p = road.line[atEnd ? road.line.length - 1 : 0];
      const key = `${cellOf(p[0])}:${cellOf(p[1])}`;
      const list = ends.get(key);
      if (list) list.push({ p, road, atEnd });
      else ends.set(key, [{ p, road, atEnd }]);
    }
  }
  const touching = (p: Point, self: Road) => {
    const found = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const end of ends.get(`${cellOf(p[0]) + dx}:${cellOf(p[1]) + dy}`) ?? []) {
          if (end.road !== self && distance(end.p, p) < 2) found.push(end);
        }
      }
    }
    return found;
  };

  const turns: Turn[] = [];
  for (const road of roads) {
    if (!LANES[road.roadClass] || road.ramp || road.oneway === 0) continue;
    const line = road.oneway === 1 ? road.line : road.line.slice().reverse();
    const length = lineLength(line);
    if (length < TURN_BEFORE + 2) continue;
    const junction = line[line.length - 1];
    const others = touching(junction, road);
    if (others.length < 2) continue; // a tile seam or a bend, not a junction
    const heading = direction(pointAlong(line, length - 6), junction);

    let [left, right] = [false, false];
    for (const { road: other, atEnd } of others) {
      if ((other.oneway === 1 && atEnd) || (other.oneway === -1 && !atEnd)) continue; // no entry
      const away = atEnd ? other.line.slice().reverse() : other.line;
      const reach = Math.min(8, lineLength(away));
      if (reach < 4) continue;
      const out = direction(junction, pointAlong(away, reach));
      const angle =
        (Math.atan2(
          heading[0] * out[1] - heading[1] * out[0],
          heading[0] * out[0] + heading[1] * out[1]
        ) *
          180) /
        Math.PI; // clockwise (to the right) is positive because y points south
      if (angle > 35 && angle < 150) right = true;
      else if (angle < -35 && angle > -150) left = true;
    }
    const at = { p: pointAlong(line, length - TURN_BEFORE), d: heading, roadClass: road.roadClass };
    if (right) turns.push({ ...at, image: 'gebeta-lane-turn-right' });
    if (left) turns.push({ ...at, image: 'gebeta-lane-turn-left' });
  }
  return turns;
}

function toRoads(features: SceneFeature[], frame: LocalFrame): Road[] {
  const seen = new Set<string>();
  const roads: Road[] = [];
  for (const { geometry, properties } of features) {
    if (properties.brunnel === 'tunnel' || properties.brunnel === 'bridge') continue;
    const { type, coordinates } = geometry;
    const lines = (
      type === 'LineString' ? [coordinates] : type === 'MultiLineString' ? coordinates : []
    ) as LngLat[][];
    for (const line of lines) {
      if (line.length < 2) continue;
      const key = [line[0], line[line.length - 1]].flat().map(v => v.toFixed(6)).join(); // prettier-ignore
      if (seen.has(key)) continue;
      seen.add(key);
      roads.push({
        line: line.map(([lng, lat]): Point => [frame.x(lng), frame.y(lat)]),
        roadClass: String(properties.class),
        oneway: Number(properties.oneway) || 0,
        ramp: properties.ramp === 1,
      });
    }
  }
  return roads;
}

function arrowSize(roadClass: string, zoom: number): number {
  return (roadWidth(roadClass, zoom) * LANES[roadClass].width * FILL) / ARROW_WIDTH;
}

const collection = (features: object[]) => ({ type: 'FeatureCollection', features });

const IMAGE_SIZE = 128;
type Draw = (g: CanvasRenderingContext2D) => void;

const drawRightTurn: Draw = g => {
  g.lineWidth = 10;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(44, 124);
  g.lineTo(44, 78);
  g.quadraticCurveTo(44, 40, 78, 40);
  g.lineTo(84, 40);
  g.stroke();
  fillPolygon(g, [80, 22, 110, 40, 80, 58]);
};

const ARROWS: Record<string, Draw> = {
  'gebeta-lane-arrow': g =>
    fillPolygon(g, [64, 4, 86, 46, 69, 46, 69, 124, 59, 124, 59, 46, 42, 46]),
  'gebeta-lane-turn-right': drawRightTurn,
  'gebeta-lane-turn-left': g => {
    g.translate(IMAGE_SIZE, 0);
    g.scale(-1, 1);
    drawRightTurn(g);
  },
};

function fillPolygon(g: CanvasRenderingContext2D, xy: number[]): void {
  g.beginPath();
  for (let i = 0; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
  g.closePath();
  g.fill();
}

function drawImage(draw: Draw, color: string): ImageData | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = IMAGE_SIZE;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.fillStyle = g.strokeStyle = color;
  draw(g);
  return g.getImageData(0, 0, IMAGE_SIZE, IMAGE_SIZE);
}
