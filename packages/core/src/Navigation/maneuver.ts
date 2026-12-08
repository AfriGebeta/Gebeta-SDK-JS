import type { API } from '@gebeta/api';

type RouteInstruction = API.Routing.Types.RouteInstruction;

export type ManeuverIcon =
  | 'straight'
  | 'slight-right'
  | 'right'
  | 'sharp-right'
  | 'slight-left'
  | 'left'
  | 'sharp-left'
  | 'uturn'
  | 'roundabout'
  | 'arrive';

/** Valhalla maneuver types */
const BY_TYPE: Record<number, ManeuverIcon> = {
  4: 'arrive', 5: 'arrive', 6: 'arrive', 9: 'slight-right', 10: 'right', 11: 'sharp-right',
  12: 'uturn', 13: 'uturn', 14: 'sharp-left', 15: 'left', 16: 'slight-left', 18: 'slight-right',
  19: 'slight-left', 20: 'slight-right', 21: 'slight-left', 23: 'slight-right', 24: 'slight-left',
  26: 'roundabout', 27: 'roundabout',
}; // prettier-ignore

const BY_TEXT: Array<[RegExp, ManeuverIcon]> = [
  [/arriv|destination/i, 'arrive'],
  [/roundabout/i, 'roundabout'],
  [/u-?turn/i, 'uturn'],
  [/sharp right/i, 'sharp-right'],
  [/sharp left/i, 'sharp-left'],
  [/(slight|bear|keep|stay|merge).*right/i, 'slight-right'],
  [/(slight|bear|keep|stay|merge).*left/i, 'slight-left'],
  [/right/i, 'right'],
  [/left/i, 'left'],
];

export function maneuverIcon(step: RouteInstruction): ManeuverIcon {
  if (step.type !== undefined && BY_TYPE[step.type]) return BY_TYPE[step.type];
  const text = `${step.turn ?? ''} ${step.instruction ?? ''}`;
  return BY_TEXT.find(([pattern]) => pattern.test(text))?.[1] ?? 'straight';
}

/** The street a maneuver leads onto, or an empty string. */
export function maneuverStreet(step: RouteInstruction): string {
  if (step.street_names?.[0]) return step.street_names[0];
  return /\b(?:onto|on|toward)\s+(.+?)\.?$/i.exec(step.instruction ?? '')?.[1] ?? '';
}

/** SVG path of each maneuver arrow, drawn as a line in a 24 by 24 box. */
export const MANEUVER_PATHS: Record<ManeuverIcon, string> = {
  straight: 'M12 21V4M6 10l6-6 6 6',
  'slight-right': 'M8 21v-7l8-8M9.5 5H17v7.5',
  right: 'M7 21v-8a4 4 0 0 1 4-4h8M14 4l5 5-5 5',
  'sharp-right': 'M7 21V7l9 9M16.500 9v7.5H9',
  'slight-left': 'M16 21v-7L8 6M14.5 5H7v7.5',
  left: 'M17 21v-8a4 4 0 0 0-4-4H5M10 4L5 9l5 5',
  'sharp-left': 'M17 21V7l-9 9M7.500 9v7.5H15',
  uturn: 'M17 21V9a5 5 0 0 0-10 0v8M3 13l4 4 4-4',
  roundabout: 'M12 21v-4M12 17a5 5 0 1 1 5-5M13.500 9.500L17 12l2.500-3.500',
  arrive: 'M12 21s-6-5.500-6-11a6 6 0 0 1 12 0c0 5.500-6 11-6 11zM12 8.500v3',
};

export function formatManeuverDistance(meters: number): string {
  if (meters < 15) return 'Now';
  if (meters < 975)
    return `${meters < 100 ? Math.round(meters / 10) * 10 : Math.round(meters / 50) * 50} m`;
  return `${(meters / 1000).toFixed(meters < 9750 ? 1 : 0)} km`;
}

const ANNOUNCE_AT = [400, 60];

/**
 * What to say out loud when the distance to a maneuver goes from `before` to `now` meters, or
 * `null` when there is nothing to say.
 */
export function maneuverAnnouncement(
  step: RouteInstruction,
  before: number,
  now: number
): string | null {
  const at = ANNOUNCE_AT.find(distance => before > distance && now <= distance);
  const text = step.verbal_pre_transition_instruction ?? step.instruction;
  if (at === undefined || !text) return null;
  return at === ANNOUNCE_AT[0] ? `In ${formatManeuverDistance(now)}, ${text}` : text;
}

/** Arrival time, time left and distance left, each as a value and its unit. */
export function navigationSummary(
  progress: API.Navigation.Events.ProgressEvent
): Array<[string, string]> {
  const { remainingDistance, remainingDuration } = progress;
  const km = remainingDistance / 1000;
  const parts: Array<[string, string]> = [];
  if (typeof remainingDuration === 'number') {
    const minutes = Math.max(1, Math.round(remainingDuration / 60));
    const arrival = new Date(Date.now() + remainingDuration * 1000);
    parts.push([
      arrival
        .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        .replace(/\s?[AP]M/i, ''),
      'arrival',
    ]);
    parts.push(
      minutes < 60
        ? [String(minutes), 'min']
        : [`${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`, 'hrs']
    );
  } else parts.push([remainingDuration, 'left']);
  parts.push([km < 10 ? km.toFixed(1) : String(Math.round(km)), 'km']);
  return parts;
}
