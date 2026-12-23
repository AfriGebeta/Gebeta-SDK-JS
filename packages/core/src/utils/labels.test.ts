import { hideLabels, isLabelLayer } from './labels';

const style = () => ({
  version: 8,
  sources: {},
  layers: [
    { id: 'road', type: 'line' },
    {
      id: 'poi-cafe',
      type: 'symbol',
      layout: { 'text-field': ['get', 'name'], 'icon-image': 'c' },
    },
    { id: 'road_oneway', type: 'symbol', layout: { 'icon-image': 'oneway' } },
  ],
});

describe('isLabelLayer', () => {
  test('should pick symbols with text only', () => {
    // GIVEN a road, a named place and a one-way arrow
    // WHEN each layer is checked
    const labels = style().layers.filter(isLabelLayer);

    // THEN only the named place is a label
    expect(labels.map(layer => layer.id)).toEqual(['poi-cafe']);
  });
});

describe('hideLabels', () => {
  test('should hide labels, keep other layers and leave the input alone', () => {
    // GIVEN a style with one label layer
    const input = style();

    // WHEN its labels are hidden
    const { layers } = hideLabels(input);

    // THEN only that layer is hidden, with the rest of its layout kept
    expect(layers![1].layout).toEqual({
      'text-field': ['get', 'name'],
      'icon-image': 'c',
      visibility: 'none',
    });
    expect(layers![0]).toBe(input.layers[0]);
    expect(layers![2]).toBe(input.layers[2]);
    expect(input).toEqual(style());
  });
});
