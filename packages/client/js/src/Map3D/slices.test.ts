import { inSlices } from './slices';
import type { Work } from './slices';

describe('inSlices', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('finishes one job after the other without blocking', () => {
    const log: string[] = [];
    let time = 0;
    const clock = jest.spyOn(performance, 'now').mockImplementation(() => time);
    const job = function* (name: string): Work {
      for (let i = 0; i < 3; i++) {
        time += 3;
        log.push(name + i);
        yield;
      }
    };
    inSlices(job('a'));
    const drop = inSlices(job('b'));
    inSlices(job('c'));
    expect(log).toEqual([]);
    jest.advanceTimersByTime(13);
    expect(log.length).toBeGreaterThan(0);
    expect(log.length).toBeLessThan(9);
    drop();
    jest.advanceTimersByTime(500);
    expect(log.filter(entry => entry[0] !== 'b')).toEqual(['a0', 'a1', 'a2', 'c0', 'c1', 'c2']);
    clock.mockRestore();
  });
});
