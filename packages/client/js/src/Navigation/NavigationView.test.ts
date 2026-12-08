import { Map as MapLibreMap } from 'maplibre-gl';
import type { API } from '@gebeta/api';
import { NAVIGATION_LAYER_IDS, NavigationView } from './NavigationView';

const route: API.Routing.Types.RouteData = {
  geometry: {
    type: 'LineString',
    coordinates: [
      [38.76, 9],
      [38.77, 9],
      [38.77, 9.01],
    ],
  },
  origin: { lng: 38.76, lat: 9 },
  destination: { lng: 38.77, lat: 9.01 },
};

describe('NavigationView', () => {
  const layers = [
    { id: 'road', type: 'line' },
    { id: 'gebeta-buildings-3d', type: 'fill-extrusion' },
    { id: 'poi-cafe', type: 'symbol' },
  ];
  let map: MapLibreMap;
  let frames: Array<() => void>;
  let now: number;
  let onFollowChange: jest.Mock;
  let view: NavigationView;
  const runFrame = (ms: number) => {
    now += ms;
    frames.splice(0).forEach(frame => frame());
  };

  beforeEach(() => {
    map = new MapLibreMap({});
    jest.spyOn(map, 'getStyle').mockReturnValue({ layers });
    jest
      .spyOn(map, 'getLayer')
      .mockImplementation(id => (layers.some(layer => layer.id === id) ? {} : undefined));
    frames = [];
    now = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    jest
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation(frame => frames.push(() => frame(now)));
    onFollowChange = jest.fn();
  });
  afterEach(() => {
    view.destroy();
    jest.restoreAllMocks();
  });
  const open = (options = {}) =>
    (view = new NavigationView(map, route, options, () => null, onFollowChange));

  it('draws the route below the buildings and a faint copy above them', () => {
    const add = jest.spyOn(map, 'addLayer');
    open();
    const before = Object.fromEntries(
      add.mock.calls.map(([spec, beforeId]) => [(spec as { id: string }).id, beforeId])
    );
    expect(before[NAVIGATION_LAYER_IDS.route]).toBe('gebeta-buildings-3d');
    expect(before[NAVIGATION_LAYER_IDS.hidden]).toBe('poi-cafe');
  });

  it('hides places while driving and brings them back', () => {
    const set = jest.spyOn(map, 'setLayoutProperty');
    open();
    expect(set).toHaveBeenCalledWith('poi-cafe', 'visibility', 'none');
    view.destroy();
    expect(set).toHaveBeenLastCalledWith('poi-cafe', 'visibility', 'visible');
  });

  it('glides the camera to the vehicle, tilted and facing the road', () => {
    const jump = jest.spyOn(map, 'jumpTo');
    open({ pitch: 55 });
    for (let i = 0; i < 40; i++) runFrame(50);
    const camera = jump.mock.calls[jump.mock.calls.length - 1][0];
    expect(camera.pitch).toBe(55);
    expect(camera.bearing).toBeCloseTo(90, 0);
    expect(camera.center![0]).toBeCloseTo(38.76, 4);
  });

  it('stops drawing frames when the vehicle stands still', () => {
    open();
    for (let i = 0; i < 400; i++) runFrame(50);
    expect(frames).toHaveLength(0);
    view.update({ lng: 38.761, lat: 9 });
    expect(frames).toHaveLength(1);
  });

  it('lets go of the camera when the user drags, until told to follow again', () => {
    open();
    const canvas = map.getCanvasContainer();
    const event = (type: string, clientX: number) => new MouseEvent(type, { clientX });
    canvas.dispatchEvent(event('pointerdown', 10));
    window.dispatchEvent(event('pointermove', 12));
    expect(view.isFollowing).toBe(true);
    window.dispatchEvent(event('pointermove', 40));
    window.dispatchEvent(event('pointerup', 40));
    expect(onFollowChange).toHaveBeenLastCalledWith(false);
    const jump = jest.spyOn(map, 'jumpTo');
    runFrame(50);
    expect(jump).not.toHaveBeenCalled();
    view.setFollowing(true);
    runFrame(50);
    expect(jump).toHaveBeenCalled();
  });
});
