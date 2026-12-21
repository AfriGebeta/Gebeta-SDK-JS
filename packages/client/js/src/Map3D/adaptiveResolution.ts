/**
 * Slower than 25 frames a second over this many frames: draw fewer pixels. In one step, because
 * each change of size costs a long frame.
 */
const SLOW_MS = 40;
const FRAMES = 20;
/** The map is at rest when it hasn't moved for this long. */
const REST_MS = 900;
/** Longer gaps are pauses or tiles arriving, not the pace of drawing. */
const PAUSE_MS = 200;

interface ResolutionMap {
  getPixelRatio(): number;
  setPixelRatio(ratio: number): unknown;
  on(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
}

/**
 * Keeps the map fluid on devices that can't keep up: fewer pixels while it moves, all of them as
 * soon as it rests. Fast devices never notice.
 * @returns A function that stops it and restores the resolution.
 */
export function adaptResolution(map: ResolutionMap): () => void {
  const full = map.getPixelRatio();
  const lowest = full >= 1.5 ? 1 : full * 0.75;
  /** What this device manages while moving */
  let moving = full;
  let frames = 0;
  let total = 0;
  let last = -Infinity;
  let changing = false;
  let rest: ReturnType<typeof setTimeout> | undefined;

  const set = (ratio: number) => {
    if (map.getPixelRatio() === ratio) return;
    changing = true; // resizing fires move events of its own
    map.setPixelRatio(ratio);
    changing = false;
    frames = total = 0;
    last = -Infinity;
  };
  const onRest = () => {
    rest = undefined;
    frames = total = 0;
    last = -Infinity;
    set(full);
  };
  const onMove = () => {
    if (changing) return;
    clearTimeout(rest);
    rest = setTimeout(onRest, REST_MS);
  };
  const onRender = () => {
    if (rest === undefined) return;
    const now = performance.now();
    const elapsed = now - last;
    last = now;
    if (elapsed > PAUSE_MS) return;
    total += elapsed;
    if (++frames < FRAMES) return;
    if (total / frames > SLOW_MS) moving = lowest;
    frames = total = 0;
    // Not while the map is drawing.
    if (moving !== map.getPixelRatio()) setTimeout(() => rest !== undefined && set(moving));
  };
  const stop = () => {
    clearTimeout(rest);
    rest = undefined;
    map.off('move', onMove);
    map.off('render', onRender);
    map.off('remove', forget);
  };
  const forget = () => stop();
  map.on('move', onMove);
  map.on('render', onRender);
  map.on('remove', forget);
  return () => {
    stop();
    set(full);
  };
}
