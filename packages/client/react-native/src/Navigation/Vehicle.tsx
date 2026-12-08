import { useEffect, useState, type ReactElement } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import type { MapHandle } from '../adapters/MapHandle';
import { ICONS } from './icons';

const SIZE = 64;
const THICKNESS = 8;

/**
 * The vehicle while the camera follows it. It stays in one place and the map moves below, so it
 * can't jitter against the map the way a marker updated once a second would.
 */
export function VehicleOverlay({ handle }: { handle: MapHandle }): ReactElement | null {
  const [vehicle, setVehicle] = useState(handle.vehicle);
  useEffect(() => {
    const update = () => setVehicle(handle.vehicle);
    handle.on('vehicle', update);
    update();
    return () => handle.off('vehicle', update);
  }, [handle]);
  if (!vehicle) return null;

  const { position, pitch, color, outlineColor, roadName } = vehicle;
  // Seen at an angle, a disc on the road is as much flatter as the camera is tilted.
  const scaleY = Math.cos((pitch * Math.PI) / 180);
  const disc = (top: number, style: object, child?: ReactElement) => (
    <View style={[styles.disc, { top, transform: [{ scaleY }] }, style]}>{child}</View>
  );
  return (
    <View pointerEvents="none" style={[styles.anchor, { top: `${position * 100}%` }]}>
      <View style={styles.vehicle}>
        {disc(THICKNESS + 3, styles.shadow)}
        {disc(THICKNESS, styles.edge)}
        {disc(THICKNESS / 2, styles.edge)}
        {disc(
          0,
          [styles.top, { backgroundColor: outlineColor }],
          <Image source={{ uri: ICONS.vehicle }} style={styles.arrow} />
        )}
      </View>
      {roadName ? (
        <Text numberOfLines={1} style={[styles.roadName, { backgroundColor: color }]}>
          {roadName}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  anchor: { position: 'absolute', left: 0, right: 0, height: 0, alignItems: 'center' },
  vehicle: { width: SIZE, height: SIZE, marginTop: -SIZE / 2 - THICKNESS / 2 },
  disc: { position: 'absolute', left: 0, width: SIZE, height: SIZE, borderRadius: SIZE / 2 },
  shadow: { backgroundColor: 'rgba(10,20,45,0.25)' },
  edge: { backgroundColor: '#c3cbd8' },
  top: { borderWidth: 5, borderColor: '#fff', overflow: 'hidden' },
  arrow: { width: '100%', height: '100%' },
  roadName: {
    marginTop: -4,
    maxWidth: 260,
    paddingVertical: 5,
    paddingHorizontal: 13,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: '#fff',
    overflow: 'hidden',
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
});
