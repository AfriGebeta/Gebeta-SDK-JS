/**
 * What the models' surfaces reflect: blue sky overhead, pale horizon, warm ground. Glass reflects
 * mostly sky at the steep angles a map camera sees towers from, which is what makes it read blue.
 *
 * The color of this sky depends only on how high you look. So what a surface reflects needs no cube
 * map, just a small table: how much zenith and how much ground mixes into the horizon, by the height
 * of the reflected direction and by roughness, which blurs the sky. Day and night share it.
 */
export interface SkyTable {
  /** From straight down to straight up */
  width: number;
  /** Roughness from 0 to 1 */
  height: number;
  /** Zenith and ground, each 0 to 1, per entry */
  data: Float32Array;
}

/** The sky has this many rings of color from top to bottom, and is even between them. */
const RINGS = 24;
/** How blurred each roughness sees the sky, in radians: about the width of a GGX highlight */
const BLUR: Array<[roughness: number, radians: number]> = [
  [0, 0.02],
  [0.054, 0.02],
  [0.076, 0.022],
  [0.108, 0.026],
  [0.152, 0.037],
  [0.21, 0.066],
  [0.305, 0.127],
  [0.4, 0.216],
  [0.533, 0.35],
  [0.667, 0.446],
  [0.8, 0.526],
  [1, 0.582],
];
/** Enough waves for the sharpest blur */
const WAVES = 200;
const SAMPLES = 600;

/** `[zenith, ground]` mixed into the horizon at an angle from straight up */
function skyAt(angle: number): [number, number] {
  const at = (angle / Math.PI) * RINGS;
  const ring = Math.min(RINGS - 1, Math.floor(at));
  const mix = (of: (y: number) => number) => {
    const [above, below] = [ring, ring + 1].map(i => of(Math.cos((i / RINGS) * Math.PI)));
    return above + (below - above) * (at - ring);
  };
  return [mix(y => Math.max(0, y) ** 0.6), mix(y => Math.min(1, Math.max(0, -y * 4)))];
}

/** Legendre polynomials of `y`: the waves that only depend on height. */
function waves(y: number): Float64Array {
  const p = new Float64Array(WAVES);
  p[0] = 1;
  p[1] = y;
  for (let n = 2; n < WAVES; n++) p[n] = ((2 * n - 1) * y * p[n - 1] - (n - 1) * p[n - 2]) / n;
  return p;
}

/**
 * Take the sky apart into waves over the sphere: blurring it then only means making each wave
 * weaker, the shorter ones more. A few milliseconds for the whole table.
 */
export function createSkyTable(width = 128, height = 64): SkyTable {
  const sky = [new Float64Array(WAVES), new Float64Array(WAVES)];
  for (let i = 0; i < SAMPLES; i++) {
    const angle = ((i + 0.5) / SAMPLES) * Math.PI;
    const area = (Math.sin(angle) * Math.PI) / SAMPLES;
    const p = waves(Math.cos(angle));
    skyAt(angle).forEach((value, part) => {
      for (let n = 0; n < WAVES; n++) sky[part][n] += value * p[n] * area * (n + 0.5);
    });
  }

  const columns = Array.from({ length: width }, (_, x) => waves((2 * x) / (width - 1) - 1));
  const blurred = BLUR.map(([, radians]) => {
    const kept = sky.map(wave =>
      wave.map((w, n) => w * Math.exp((-n * (n + 1) * radians ** 2) / 2))
    );
    const count = Math.min(WAVES, Math.ceil(4 / radians)); // what is left of the others is nothing
    return columns.map(p =>
      kept.map(wave => {
        let sum = 0;
        for (let n = 0; n < count; n++) sum += wave[n] * p[n];
        return sum;
      })
    );
  });

  const data = new Float32Array(width * height * 2);
  for (let row = 0; row < height; row++) {
    const roughness = row / (height - 1);
    const next = Math.max(
      1,
      BLUR.findIndex(([r]) => r >= roughness)
    );
    const [from, to] = [BLUR[next - 1][0], BLUR[next][0]];
    const t = (roughness - from) / (to - from);
    for (let x = 0; x < width; x++) {
      for (const part of [0, 1]) {
        const [a, b] = [blurred[next - 1][x][part], blurred[next][x][part]];
        data[(row * width + x) * 2 + part] = Math.min(1, Math.max(0, a + (b - a) * t));
      }
    }
  }
  return { width, height, data };
}
