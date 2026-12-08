/** Round pictures with a name that float over the landmarks. */

export interface HotspotOptions {
  /** Diameter of the picture in pixels (default: 56) */
  size?: number;
  /** Show hotspots from this zoom (default: 15) */
  minZoom?: number;
  /** Show hotspots up to this many meters from the center of the map (default: 1500) */
  maxDistance?: number;
  /** Move the camera to the landmark on click (default: true) */
  flyTo?: boolean;
  /** Called with the id of the landmark, for example to open a card about it */
  onClick?: (id: string) => void;
}

export const HOTSPOT_DEFAULTS = { size: 56, minZoom: 15, maxDistance: 1500, flyTo: true };

/** Where a hotspot points to on the screen. */
export interface HotspotAnchor {
  id: string;
  x: number;
  y: number;
  /** Distance from the camera, in any unit */
  depth: number;
}

interface Size {
  width: number;
  height: number;
}

const STEM = 26;
const GAP = 4;
/** A pointer that moved further than this dragged the map. */
const CLICK_TOLERANCE = 5;
const COLORS = {
  day: { text: '#26303f', halo: 'rgba(255, 255, 255, 0.95)', disc: '#dbe7f3', stem: '#5b6678' },
  night: { text: '#ffffff', halo: 'rgba(10, 20, 40, 0.95)', disc: '#33415c', stem: '#ffffff' },
} as const;

/** Hotspots that don't cover each other: the nearest first. */
export function withoutOverlaps(
  anchors: HotspotAnchor[],
  sizeOf: (id: string) => Size
): HotspotAnchor[] {
  const taken: Array<{ left: number; right: number; top: number; bottom: number }> = [];
  return [...anchors]
    .sort((a, b) => a.depth - b.depth)
    .filter(({ id, x, y }) => {
      const { width, height } = sizeOf(id);
      const box = {
        left: x - width / 2 - GAP,
        right: x + width / 2 + GAP,
        top: y - height - GAP,
        bottom: y,
      };
      const free = taken.every(
        other =>
          box.left >= other.right ||
          box.right <= other.left ||
          box.top >= other.bottom ||
          box.bottom <= other.top
      );
      if (free) taken.push(box);
      return free;
    });
}

interface Hotspot extends Size {
  element: HTMLButtonElement;
  disc: HTMLElement;
  label: HTMLElement;
  stem: HTMLElement;
}

/** The hotspot elements. They live with the map's markers, above the canvas and below the controls. */
export class Hotspots {
  private readonly root = document.createElement('div');
  private readonly items = new Map<string, Hotspot>();
  private timeOfDay: keyof typeof COLORS = 'day';

  constructor(
    container: HTMLElement,
    private readonly size: number,
    private readonly onClick: (id: string) => void
  ) {
    this.root.className = 'gebeta-landmark-hotspots';
    this.root.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0';
    container.appendChild(this.root);
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  add(id: string, name: string, picture: HTMLElement): void {
    this.delete(id);
    const element = document.createElement('button');
    element.type = 'button';
    element.className = 'gebeta-landmark-hotspot';
    element.setAttribute('aria-label', name);
    element.style.cssText =
      'position:absolute;top:0;left:0;display:flex;flex-direction:column;align-items:center;' +
      'gap:2px;margin:0;padding:0;border:0;background:none;cursor:pointer;visibility:hidden;' +
      'opacity:0;transition:opacity 0.2s,visibility 0.2s;will-change:transform';

    const disc = document.createElement('span');
    disc.style.cssText =
      `display:block;box-sizing:border-box;width:${this.size}px;height:${this.size}px;` +
      'border:2.5px solid #fff;border-radius:50%;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.35)';
    picture.style.cssText = 'display:block;width:100%;height:100%;object-fit:cover';
    disc.appendChild(picture);

    const label = document.createElement('span');
    label.textContent = name;
    label.style.cssText =
      'width:max-content;max-width:120px;font:600 10.5px/1.15 system-ui,sans-serif;' +
      'letter-spacing:0.02em;text-align:center;text-transform:uppercase';

    const stem = document.createElement('span');
    stem.style.cssText = `width:2px;height:${STEM}px`;

    element.append(disc, label, stem);
    this.listen(element, id);
    this.root.appendChild(element);
    const item = {
      element,
      disc,
      label,
      stem,
      width: element.offsetWidth,
      height: element.offsetHeight,
    };
    this.paint(item);
    this.items.set(id, item);
  }

  delete(id: string): void {
    this.items.get(id)?.element.remove();
    this.items.delete(id);
  }

  /** Drop all hotspots, for example to draw their pictures again. */
  clear(): void {
    [...this.items.keys()].forEach(id => this.delete(id));
  }

  setTimeOfDay(timeOfDay: keyof typeof COLORS): void {
    this.timeOfDay = timeOfDay;
    this.items.forEach(item => this.paint(item));
  }

  /** Show exactly these, except where they would cover each other. */
  update(anchors: HotspotAnchor[]): void {
    const known = anchors.filter(({ id }) => this.items.has(id));
    const shown = new Set<string>();
    for (const { id, x, y } of withoutOverlaps(known, id => this.items.get(id)!)) {
      const { element, width, height } = this.items.get(id)!;
      element.style.transform = `translate(${(x - width / 2).toFixed(1)}px, ${(y - height).toFixed(1)}px)`;
      shown.add(id);
    }
    this.items.forEach(({ element }, id) => {
      element.style.visibility = shown.has(id) ? 'visible' : 'hidden';
      element.style.opacity = shown.has(id) ? '1' : '0';
    });
  }

  remove(): void {
    this.clear();
    this.root.remove();
  }

  private paint({ disc, label, stem }: Hotspot): void {
    const colors = COLORS[this.timeOfDay];
    disc.style.background = colors.disc;
    label.style.color = colors.text;
    label.style.textShadow = Array(4).fill(`0 0 2px ${colors.halo}`).join();
    stem.style.background = `linear-gradient(${colors.stem}, transparent)`;
  }

  /** A drag that starts on a hotspot still moves the map, and is not a click. */
  private listen(element: HTMLElement, id: string): void {
    let start: [number, number] | null = null;
    element.addEventListener('pointerdown', event => (start = [event.clientX, event.clientY]));
    element.addEventListener('click', event => {
      event.stopPropagation();
      // The keyboard clicks without a pointer.
      const dragged =
        event.detail > 0 &&
        start !== null &&
        Math.hypot(event.clientX - start[0], event.clientY - start[1]) > CLICK_TOLERANCE;
      if (!dragged) this.onClick(id);
    });
  }
}
