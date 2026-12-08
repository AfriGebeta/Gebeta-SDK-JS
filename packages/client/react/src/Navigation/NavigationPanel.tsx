import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  MANEUVER_PATHS,
  formatManeuverDistance,
  maneuverAnnouncement,
  maneuverIcon,
  maneuverStreet,
  navigationSummary,
} from '@gebeta/core';
import type { API } from '@gebeta/api';
import { useNavigation } from '../hooks/useNavigation';

type RouteInstruction = API.Routing.Types.RouteInstruction;

export interface NavigationPanelProps {
  /** Next turn at the top (default: true) */
  banner?: boolean;
  /** Arrival time, time and distance left, and the End button (default: true) */
  summary?: boolean;
  /** Overview and sound buttons (default: true) */
  controls?: boolean;
  /**
   * Says the instructions out loud (default: the browser's own voice). `false` turns voice and its
   * button off.
   */
  onSpeak?: ((text: string) => void) | false;
  /** Called by the End button after navigation has stopped */
  onEnd?: () => void;
  /** Speed limit of the current road; shown as a sign */
  speedLimit?: number;
  style?: CSSProperties;
  className?: string;
}

const FONT = '-apple-system, "SF Pro Display", "Segoe UI", Roboto, sans-serif';

/**
 * The navigation screen around the map: next turn, arrival time and buttons. Shows itself while
 * navigating. Every part can be turned off; build your own with `useNavigation()`.
 *
 * @example
 * ```tsx
 * <GebetaMap apiKey={key} buildings3D>
 *   <NavigationPanel />
 * </GebetaMap>
 * ```
 */
export function NavigationPanel({
  banner = true,
  summary = true,
  controls = true,
  onSpeak = speak,
  onEnd,
  speedLimit,
  style,
  className,
}: NavigationPanelProps): ReactNode {
  const { navigation, isNavigating, progress, following, offRoute } = useNavigation();
  const [muted, setMuted] = useState(false);
  const step = progress?.nextStep;
  const distance = progress?.distanceToNextStep ?? 0;
  useAnnouncements(step, distance, muted || !isNavigating ? null : onSpeak || null);

  if (!isNavigating) return null;
  return (
    <div className={className} style={{ ...styles.screen, ...style }}>
      {banner && step && (
        <div style={styles.banner} role="status">
          <svg viewBox="0 0 24 24" width="54" height="54" style={{ flex: 'none' }} aria-hidden>
            <path d={MANEUVER_PATHS[maneuverIcon(step)]} {...STROKE} strokeWidth="2.6" />
          </svg>
          <div style={{ minWidth: 0 }}>
            <div style={styles.distance}>{formatManeuverDistance(distance)}</div>
            <div style={styles.street}>
              {offRoute
                ? 'Return to the route'
                : maneuverStreet(step) || step.instruction?.replace(/\.$/, '') || 'Continue'}
            </div>
          </div>
        </div>
      )}
      <div style={styles.middle}>
        {speedLimit !== undefined && (
          <div style={styles.speedLimit} aria-label={`Speed limit ${speedLimit}`}>
            {speedLimit}
          </div>
        )}
        {controls && (
          <div style={styles.controls}>
            {following && (
              <RoundButton label="Route overview" onClick={() => navigation.showOverview()}>
                <path
                  d="M6 19a2 2 0 1 0 0-.01M18 5a2 2 0 1 0 0-.01M8 19h7a3.500 3.500 0 0 0 0-7H9a3.500 3.500 0 0 1 0-7h7"
                  {...STROKE}
                />
              </RoundButton>
            )}
            {onSpeak && (
              <RoundButton
                label={muted ? 'Turn sound on' : 'Turn sound off'}
                onClick={() => setMuted(!muted)}
              >
                <path
                  d={`M4 9.500v5h3.500L12 18.500v-13L7.500 9.500z${muted ? 'M16 9.500l5 5M21 9.500l-5 5' : 'M15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11'}`}
                  {...STROKE}
                />
              </RoundButton>
            )}
          </div>
        )}
      </div>
      {!following && (
        <button type="button" style={styles.resume} onClick={() => navigation.recenter()}>
          Resume
        </button>
      )}
      {summary && progress && (
        <div style={styles.summary}>
          {navigationSummary(progress).map(([value, label]) => (
            <div key={label}>
              <div style={styles.value}>{value}</div>
              <div style={styles.label}>{label}</div>
            </div>
          ))}
          <button
            type="button"
            style={styles.end}
            onClick={() => {
              navigation.stop();
              onEnd?.();
            }}
          >
            End
          </button>
        </div>
      )}
    </div>
  );
}

const STROKE = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function RoundButton(props: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      style={styles.round}
      onClick={props.onClick}
    >
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden>
        {props.children}
      </svg>
    </button>
  );
}

function useAnnouncements(
  step: RouteInstruction | undefined,
  distance: number,
  say: ((text: string) => void) | null
): void {
  const last = useRef<{ step?: RouteInstruction; distance: number }>({ distance: Infinity });
  useEffect(() => {
    if (!step) return;
    const before = last.current.step === step ? last.current.distance : Infinity;
    last.current = { step, distance };
    const text = say && maneuverAnnouncement(step, before, distance);
    if (text) say(text);
  }, [step, distance, say]);
}

function speak(text: string): void {
  if (typeof speechSynthesis === 'undefined') return;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}

const card: CSSProperties = {
  pointerEvents: 'auto',
  borderRadius: 22,
  boxShadow: '0 6px 24px rgba(0,0,0,.22)',
};

const styles = {
  screen: {
    position: 'absolute',
    inset: 0,
    zIndex: 10,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    padding: 'max(10px, env(safe-area-inset-top)) 10px max(38px, env(safe-area-inset-bottom))',
    boxSizing: 'border-box',
    pointerEvents: 'none',
    fontFamily: FONT,
  },
  banner: {
    ...card,
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    width: '100%',
    maxWidth: 440,
    padding: '14px 18px',
    boxSizing: 'border-box',
    color: '#fff',
    background: 'rgba(28,30,36,.94)',
  },
  distance: { fontSize: 32, fontWeight: 700, lineHeight: 1.1 },
  street: {
    fontSize: 21,
    fontWeight: 600,
    lineHeight: 1.25,
    color: '#d5d8df',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  middle: {
    flex: 1,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    width: '100%',
  },
  speedLimit: {
    display: 'grid',
    placeItems: 'center',
    width: 52,
    height: 52,
    boxSizing: 'border-box',
    borderRadius: '50%',
    border: '5px solid #d8232a',
    background: '#fff',
    color: '#111',
    fontSize: 20,
    fontWeight: 700,
  },
  controls: { display: 'flex', flexDirection: 'column', gap: 10, marginLeft: 'auto' },
  round: {
    ...card,
    display: 'grid',
    placeItems: 'center',
    width: 50,
    height: 50,
    padding: 0,
    margin: 0,
    border: 0,
    borderRadius: '50%',
    background: '#fff',
    color: '#1c1e24',
    cursor: 'pointer',
  },
  resume: {
    ...card,
    width: 'auto',
    margin: 0,
    padding: '12px 26px',
    border: 0,
    borderRadius: 999,
    background: '#0a6cf0',
    color: '#fff',
    font: `600 17px ${FONT}`,
    cursor: 'pointer',
  },
  summary: {
    ...card,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 440,
    padding: '12px 14px 12px 22px',
    boxSizing: 'border-box',
    background: 'rgba(255,255,255,.97)',
    color: '#111',
  },
  value: { fontSize: 26, fontWeight: 700, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' },
  label: { fontSize: 15, color: '#5c6068' },
  end: {
    width: 'auto',
    margin: 0,
    padding: '13px 24px',
    border: 0,
    borderRadius: 999,
    background: '#d92f26',
    color: '#fff',
    font: `700 17px ${FONT}`,
    cursor: 'pointer',
  },
} satisfies Record<string, CSSProperties>;
