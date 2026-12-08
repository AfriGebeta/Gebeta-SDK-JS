import { useEffect, useState } from 'react';
import type { API } from '@gebeta/api';
import type { NavigationManager } from '@gebeta/js';
import { useGebetaMap } from '../context/MapContext';

export interface UseNavigationResult {
  /** Start and stop navigation, `recenter()`, `showOverview()` */
  navigation: NavigationManager;
  isNavigating: boolean;
  /** Distance and time left, the current and the next step. `null` before the first position. */
  progress: API.Navigation.Events.ProgressEvent | null;
  /** `false` while the user looks around the map */
  following: boolean;
  /** The vehicle has left the route */
  offRoute: boolean;
  /** The destination has been reached, until the next start */
  arrived: boolean;
}

const IDLE = {
  isNavigating: false,
  progress: null,
  following: true,
  offRoute: false,
  arrived: false,
} satisfies Omit<UseNavigationResult, 'navigation'>;

/** Turn-by-turn navigation as React state. Use it inside `<GebetaMap>`. */
export function useNavigation(): UseNavigationResult {
  const { navigation } = useGebetaMap();
  const [state, setState] = useState<Omit<UseNavigationResult, 'navigation'>>(() => ({
    ...IDLE,
    isNavigating: navigation.isNavigating(),
    following: !navigation.isNavigating() || navigation.isFollowing(),
  }));

  useEffect(() => {
    const onStart = () =>
      // Also fired by a reroute, which leaves the camera as it is.
      setState(s => ({ ...IDLE, isNavigating: true, following: !s.isNavigating || s.following }));
    const onStop = () => setState(s => ({ ...IDLE, arrived: s.arrived }));
    const onProgress = (progress: API.Navigation.Events.ProgressEvent) =>
      setState(s => ({ ...s, progress, offRoute: false }));
    const onOffRoute = () => setState(s => ({ ...s, offRoute: true }));
    const onArrive = () => setState(s => ({ ...s, arrived: true }));
    const onFollow = (following: boolean) => setState(s => ({ ...s, following }));
    navigation.on('start', onStart);
    navigation.on('stop', onStop);
    navigation.on('progress', onProgress);
    navigation.on('offroute', onOffRoute);
    navigation.on('arrive', onArrive);
    navigation.on('followchange', onFollow);
    return () => {
      navigation.off('start', onStart);
      navigation.off('stop', onStop);
      navigation.off('progress', onProgress);
      navigation.off('offroute', onOffRoute);
      navigation.off('arrive', onArrive);
      navigation.off('followchange', onFollow);
    };
  }, [navigation]);

  return { navigation, ...state };
}
