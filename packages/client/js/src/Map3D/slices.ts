/** Work that can pause: every `yield` is a place to stop and let the map draw a frame. */
export type Work = Generator<void, void, void>;

/** Milliseconds of work between two frames */
const BUDGET_MS = 4;

const queue: Work[] = [];
let scheduled = false;

const now = () => performance.now();

/** Timers, not animation frames: those stop in a hidden tab. The gap leaves room for a frame. */
function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    const end = now() + BUDGET_MS;
    while (queue.length && now() < end) {
      try {
        if (queue[0].next().done) queue.shift();
      } catch (error) {
        queue.shift();
        console.warn('[Gebeta] 3D map:', error);
      }
    }
    if (queue.length) schedule();
  }, 12);
}

/** Do `work` bit by bit, after what is already waiting. @returns A function that drops it. */
export function inSlices(work: Work): () => void {
  queue.push(work);
  schedule();
  return () => {
    const at = queue.indexOf(work);
    if (at !== -1) queue.splice(at, 1);
  };
}
