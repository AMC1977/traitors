import { describe, expect, it } from 'vitest';
import { estimateOffset, formatClock, OffsetEstimator, remainingMs } from '@/lib/client/countdown';
import type { PhaseTimer } from '@/lib/types';

const base: PhaseTimer = {
  startedAt: 1_000_000,
  endsAt: 1_040_000,
  durationMs: 40_000,
  paused: false,
  remainingMsAtPause: null,
  waitingForHost: false,
};

describe('estimateOffset', () => {
  it('uses the midpoint of send and receive', () => {
    expect(estimateOffset(10_500, 1_000, 2_000)).toBe(9_000);
  });
  it('is zero when clocks agree', () => {
    expect(estimateOffset(1_100, 1_000, 1_200)).toBe(0);
  });
  it('is negative when the client clock is ahead', () => {
    expect(estimateOffset(1_000, 5_000, 5_000)).toBe(-4_000);
  });
});

describe('OffsetEstimator', () => {
  it('keeps the smallest round trip of the last 10 samples', () => {
    const e = new OffsetEstimator(10);
    expect(e.value).toBe(0);
    e.add(10_500, 1_000, 2_000); // rtt 1000, offset 9000
    e.add(10_060, 1_000, 1_100); // rtt 100, offset 9010
    expect(e.value).toBe(9_010);
    e.add(20_000, 1_000, 1_400); // rtt 400: not better
    expect(e.value).toBe(9_010);
  });
  it('forgets samples older than the window', () => {
    const e = new OffsetEstimator(3);
    e.add(5_000, 0, 10); // best rtt 10, offset 4995
    e.add(7_000, 0, 500);
    e.add(7_000, 0, 500);
    expect(e.value).toBe(4_995);
    e.add(8_000, 0, 400); // pushes out the rtt-10 sample
    expect(e.value).toBe(7_800);
    expect(e.count).toBe(3);
  });
});

describe('remainingMs', () => {
  it('returns null without a timer or for untimed steps', () => {
    expect(remainingMs(null, 0, 0)).toBeNull();
    expect(remainingMs({ ...base, endsAt: null, durationMs: null }, 0, 0)).toBeNull();
  });
  it('counts down on the server clock', () => {
    expect(remainingMs(base, 0, 1_010_000)).toBe(30_000);
    // client clock 5 s behind the server: offset +5000
    expect(remainingMs(base, 5_000, 1_005_000)).toBe(30_000);
  });
  it('never goes below zero', () => {
    expect(remainingMs(base, 0, 2_000_000)).toBe(0);
  });
  it('freezes while paused', () => {
    const paused = { ...base, paused: true, remainingMsAtPause: 12_345 };
    expect(remainingMs(paused, 0, 1_000_000)).toBe(12_345);
    expect(remainingMs(paused, 99_999, 9_999_999)).toBe(12_345);
  });
  it('pause with missing remaining falls back to zero for timed steps', () => {
    expect(remainingMs({ ...base, paused: true, remainingMsAtPause: null }, 0, 0)).toBe(0);
  });
  it('is zero while waiting for the host', () => {
    expect(remainingMs({ ...base, waitingForHost: true }, 0, 1_000_000)).toBe(0);
  });
});

describe('formatClock', () => {
  it('formats minutes and seconds', () => {
    expect(formatClock(65_000)).toBe('1:05');
    expect(formatClock(9_000)).toBe('0:09');
    expect(formatClock(120_000)).toBe('2:00');
    expect(formatClock(600_000)).toBe('10:00');
  });
  it('rounds up partial seconds', () => {
    expect(formatClock(8_001)).toBe('0:09');
    expect(formatClock(1)).toBe('0:01');
    expect(formatClock(0)).toBe('0:00');
  });
  it('is empty for null', () => {
    expect(formatClock(null)).toBe('');
  });
  it('clamps negatives', () => {
    expect(formatClock(-500)).toBe('0:00');
  });
});
