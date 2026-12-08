import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { GebetaMaps } from '@gebeta/js';
import { GebetaMapContext } from '../context/MapContext';
import { NavigationPanel } from './NavigationPanel';

function setup(props = {}) {
  const listeners: Record<string, (payload?: unknown) => void> = {};
  const navigation = {
    on: (event: string, listener: () => void) => (listeners[event] = listener),
    off: jest.fn(),
    stop: jest.fn(),
    recenter: jest.fn(),
    showOverview: jest.fn(),
    isNavigating: () => false,
    isFollowing: () => true,
  };
  render(
    <GebetaMapContext.Provider value={{ navigation } as unknown as GebetaMaps}>
      <NavigationPanel {...props} />
    </GebetaMapContext.Provider>
  );
  const emit = (event: string, payload?: unknown) => act(() => listeners[event](payload));
  return { navigation, emit };
}
const progress = (distance: number) => ({
  remainingDistance: 6400,
  remainingDuration: 720,
  nextStep: step,
  distanceToNextStep: distance,
});
const step = { type: 15, instruction: 'Turn left onto Bole Road.' };

describe('NavigationPanel', () => {
  it('shows the next turn and what is left of the trip, only while navigating', () => {
    const { emit } = setup({ onSpeak: false });
    expect(screen.queryByText('End')).toBeNull();
    emit('start');
    emit('progress', progress(320));
    expect(screen.getByText('300 m')).toBeInTheDocument();
    expect(screen.getByText('Bole Road')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('6.4')).toBeInTheDocument();
    emit('stop');
    expect(screen.queryByText('End')).toBeNull();
  });

  it('offers to resume after the user moved the map', () => {
    const { emit, navigation } = setup({ onSpeak: false });
    emit('start');
    expect(screen.queryByText('Resume')).toBeNull();
    emit('followchange', false);
    fireEvent.click(screen.getByText('Resume'));
    expect(navigation.recenter).toHaveBeenCalled();
  });

  it('announces a turn once from afar and once close by', () => {
    const onSpeak = jest.fn();
    const { emit } = setup({ onSpeak });
    emit('start');
    for (const distance of [900, 390, 200, 55, 20]) emit('progress', progress(distance));
    expect(onSpeak.mock.calls.map(([text]) => text)).toEqual([
      'In 400 m, Turn left onto Bole Road.',
      'Turn left onto Bole Road.',
    ]);
    fireEvent.click(screen.getByLabelText('Turn sound off'));
    emit('progress', { ...progress(50), nextStep: { ...step } });
    expect(onSpeak).toHaveBeenCalledTimes(2);
  });

  it('ends navigation', () => {
    const onEnd = jest.fn();
    const { emit, navigation } = setup({ onSpeak: false, onEnd });
    emit('start');
    emit('progress', progress(320));
    fireEvent.click(screen.getByText('End'));
    expect(navigation.stop).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalled();
  });
});
