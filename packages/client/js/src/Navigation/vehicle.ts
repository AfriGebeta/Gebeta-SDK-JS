import type { API } from '@gebeta/api';

type ViewOptions = Required<API.Navigation.Types.ViewOptions>;

const SIZE = 62;

/** The vehicle: a thick disc lying on the road. Stacked slices give it its edge. */
export function createVehicleElement({ color, outlineColor }: ViewOptions): HTMLElement {
  const element = document.createElement('div');
  element.className = 'gebeta-navigation-vehicle';
  Object.assign(element.style, {
    width: `${SIZE}px`,
    height: `${SIZE}px`,
    transformStyle: 'preserve-3d',
    pointerEvents: 'none',
    willChange: 'transform',
  });
  const slice = (z: number, style: Partial<CSSStyleDeclaration>) => {
    const part = document.createElement('div');
    Object.assign(part.style, {
      position: 'absolute',
      inset: '0',
      borderRadius: '50%',
      boxSizing: 'border-box',
      transform: `translateZ(${z}px)`,
      ...style,
    });
    element.appendChild(part);
    return part;
  };
  slice(0, { background: 'rgba(10,20,45,.35)', filter: 'blur(7px)', inset: '-5px' });
  for (let z = 1; z < 9; z++) slice(z, { background: z < 8 ? '#c3cbd8' : '#dfe4ec' });
  const top = slice(9, {
    border: '5px solid #fff',
    background: `radial-gradient(circle at 50% 30%, ${color}, ${outlineColor})`,
  });
  top.innerHTML =
    '<svg viewBox="0 0 52 52" width="100%" height="100%" style="display:block">' +
    '<path d="M26 9 40 41.500Q40.500 43.500 38.500 42.700L26 37 13.500 42.700Q11.500 43.500 12 41.500Z" fill="#fff"/></svg>';
  return element;
}

const FONT = '600 15px/1.2 -apple-system, "SF Pro Text", "Segoe UI", Roboto, sans-serif';

/** Name of the street being driven, under the vehicle. */
export function createRoadNameElement({ color }: ViewOptions): HTMLElement {
  const element = document.createElement('div');
  element.className = 'gebeta-navigation-road-name';
  Object.assign(element.style, {
    font: FONT,
    color: '#fff',
    background: color,
    border: '2px solid #fff',
    borderRadius: '999px',
    padding: '4px 13px',
    maxWidth: '260px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    boxShadow: '0 2px 8px rgba(0,0,0,.28)',
    pointerEvents: 'none',
  });
  return element;
}

/** Flag on a pole at the next turn. */
export function createTurnFlagElement({ color }: ViewOptions): HTMLElement {
  const element = document.createElement('div');
  element.className = 'gebeta-navigation-turn-flag';
  Object.assign(element.style, { pointerEvents: 'none', filter: 'drop-shadow(0 3px 5px #0005)' });
  const label = document.createElement('div');
  Object.assign(label.style, {
    font: FONT,
    color: '#fff',
    background: color,
    borderRadius: '9px',
    padding: '7px 12px',
    maxWidth: '220px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  });
  const pole = document.createElement('div');
  Object.assign(pole.style, {
    width: '0',
    margin: '-1px auto 0',
    borderLeft: '8px solid transparent',
    borderRight: '8px solid transparent',
    borderTop: `13px solid ${color}`,
  });
  element.append(label, pole);
  return element;
}
