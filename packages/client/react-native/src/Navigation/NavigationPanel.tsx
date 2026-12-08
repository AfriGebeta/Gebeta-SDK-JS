import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import {
  formatManeuverDistance,
  maneuverAnnouncement,
  maneuverIcon,
  maneuverStreet,
  navigationSummary,
} from '@gebeta/core';
import type { UseNavigationResult } from '../hooks/useNavigation';
import { ICONS } from './icons';

export interface NavigationPanelProps {
  /** What `useNavigation()` returned */
  navigation: UseNavigationResult;
  /** Next turn at the top (default: true) */
  banner?: boolean;
  /** Arrival time, time and distance left, and the End button (default: true) */
  summary?: boolean;
  /** Overview and sound buttons (default: true) */
  controls?: boolean;
  /**
   * Says the instructions out loud, for example `text => Speech.speak(text)` with expo-speech.
   * Without it there is no sound button: React Native has no voice of its own.
   */
  onSpeak?: (text: string) => void;
  /** Called by the End button after navigation has stopped */
  onEnd?: () => void;
  /** Speed limit of the current road; shown as a sign */
  speedLimit?: number;
  /** For example the safe area as padding */
  style?: StyleProp<ViewStyle>;
}

/**
 * The navigation screen around the map: next turn, arrival time and buttons. Shows itself while
 * navigating. Put it inside `<GebetaMap>`; every part can be turned off.
 */
export function NavigationPanel({
  navigation: state,
  banner = true,
  summary = true,
  controls = true,
  onSpeak,
  onEnd,
  speedLimit,
  style,
}: NavigationPanelProps): ReactElement | null {
  const { navigation, isNavigating, progress, following, offRoute } = state;
  const [muted, setMuted] = useState(false);
  const step = progress?.nextStep;
  const distance = progress?.distanceToNextStep ?? 0;

  const last = useRef({ step, distance: Infinity });
  useEffect(() => {
    if (!step) return;
    const before = last.current.step === step ? last.current.distance : Infinity;
    last.current = { step, distance };
    const text = maneuverAnnouncement(step, before, distance);
    if (text && !muted) onSpeak?.(text);
  }, [step, distance]);

  if (!navigation || !isNavigating) return null;
  return (
    <View pointerEvents="box-none" style={[styles.screen, style]}>
      {banner && step && (
        <View style={[styles.card, styles.banner]}>
          <Image source={{ uri: ICONS[maneuverIcon(step)] }} style={styles.maneuver} />
          <View style={styles.texts}>
            <Text style={styles.distance}>{formatManeuverDistance(distance)}</Text>
            <Text numberOfLines={1} style={styles.street}>
              {offRoute
                ? 'Return to the route'
                : maneuverStreet(step) || step.instruction?.replace(/\.$/, '') || 'Continue'}
            </Text>
          </View>
        </View>
      )}
      <View pointerEvents="box-none" style={styles.middle}>
        <View>
          {speedLimit !== undefined && (
            <View style={styles.speedLimit}>
              <Text style={styles.speedText}>{speedLimit}</Text>
            </View>
          )}
        </View>
        {controls && (
          <View style={styles.controls}>
            {following && (
              <RoundButton
                label="Route overview"
                icon="overview"
                onPress={() => navigation.showOverview()}
              />
            )}
            {onSpeak && (
              <RoundButton
                label={muted ? 'Turn sound on' : 'Turn sound off'}
                icon={muted ? 'sound-off' : 'sound-on'}
                onPress={() => setMuted(!muted)}
              />
            )}
          </View>
        )}
      </View>
      {!following && (
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.card, styles.resume]}
          onPress={() => navigation.recenter()}
        >
          <Text style={styles.buttonText}>Resume</Text>
        </TouchableOpacity>
      )}
      {summary && progress && (
        <View style={[styles.card, styles.summary]}>
          {navigationSummary(progress).map(([value, label]) => (
            <View key={label}>
              <Text style={styles.value}>{value}</Text>
              <Text style={styles.label}>{label}</Text>
            </View>
          ))}
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.end}
            onPress={() => {
              navigation.stop();
              onEnd?.();
            }}
          >
            <Text style={styles.buttonText}>End</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function RoundButton(props: { label: string; icon: keyof typeof ICONS; onPress: () => void }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={props.label}
      style={[styles.card, styles.round]}
      onPress={props.onPress}
    >
      <Image source={{ uri: ICONS[props.icon] }} style={styles.icon} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    padding: 10,
    // Room for the Gebeta logo
    paddingBottom: 46,
    gap: 10,
    alignItems: 'center',
  },
  card: {
    borderRadius: 22,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    width: '100%',
    maxWidth: 440,
    paddingVertical: 14,
    paddingHorizontal: 18,
    backgroundColor: '#1c1e24',
  },
  maneuver: { width: 54, height: 54 },
  texts: { flex: 1 },
  distance: { color: '#fff', fontSize: 32, fontWeight: '700' },
  street: { color: '#d5d8df', fontSize: 21, fontWeight: '600' },
  middle: { flex: 1, flexDirection: 'row', justifyContent: 'space-between', width: '100%' },
  controls: { gap: 10 },
  round: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  icon: { width: 24, height: 24, tintColor: '#1c1e24' },
  speedLimit: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 5,
    borderColor: '#d8232a',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedText: { color: '#111', fontSize: 19, fontWeight: '700' },
  resume: { paddingVertical: 12, paddingHorizontal: 26, backgroundColor: '#0a6cf0' },
  buttonText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    maxWidth: 440,
    paddingVertical: 12,
    paddingLeft: 22,
    paddingRight: 14,
    backgroundColor: '#fff',
  },
  value: { color: '#111', fontSize: 26, fontWeight: '700' },
  label: { color: '#5c6068', fontSize: 15 },
  end: { paddingVertical: 13, paddingHorizontal: 24, borderRadius: 25, backgroundColor: '#d92f26' },
});
