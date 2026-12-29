import { createSkyTable } from './sky';

const { width, height, data } = createSkyTable(65, 11);
/** `[zenith, ground]` for a direction from -1, down, to 1, up */
const at = (y: number, roughness: number) => {
  const i = (Math.round(roughness * (height - 1)) * width + ((y + 1) / 2) * (width - 1)) * 2;
  return [data[i], data[i + 1]];
};

describe('createSkyTable', () => {
  it('shows smooth surfaces the sky as it is', () => {
    expect(at(1, 0)[0]).toBeCloseTo(1, 1);
    expect(at(1, 0)[1]).toBeCloseTo(0, 2);
    expect(at(0.5, 0)[0]).toBeCloseTo(0.5 ** 0.6, 1);
    expect(at(-0.5, 0)).toEqual([expect.closeTo(0, 2), expect.closeTo(1, 2)]);
    at(0, 0).forEach(part => expect(part).toBeLessThan(0.1)); // the horizon
  });

  it('blurs it for rough ones', () => {
    expect(at(1, 1)[0]).toBeLessThan(at(1, 0)[0] - 0.1);
    expect(at(0, 1)[0]).toBeGreaterThan(at(0, 0)[0] + 0.1);
  });

  it('only gets brighter toward the zenith', () => {
    for (let row = 0; row < height; row++) {
      for (let x = 1; x < width; x++) {
        const i = (row * width + x) * 2;
        expect(data[i]).toBeGreaterThanOrEqual(data[i - 2] - 1e-3);
      }
    }
  });
});
