// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { aggregateBars } from '../src/aggregate.js';
import { practiceChartTimeframes } from '../src/forming.js';
import type { Bar } from '../src/types.js';

const at = (s: string) => Date.parse(`${s}:00Z`) / 1000;
const bar = (s: string, close: number): Bar => ({
  time: at(s),
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 1,
});

describe('6h chart timeframe', () => {
  it('is offered for 1m data', () => {
    expect(practiceChartTimeframes(60, 60)).toContain(21600);
  });

  it('starts a bar at the 18:00 session open and never spans the daily halt', () => {
    const bars = aggregateBars(
      [
        bar('2026-01-05T12:00', 1),
        bar('2026-01-05T16:59', 2),
        bar('2026-01-05T18:00', 3),
        bar('2026-01-05T23:59', 4),
        bar('2026-01-06T00:00', 5),
        bar('2026-01-06T06:00', 6),
      ],
      21600,
    );
    expect(bars.map((b) => [b.time, b.open, b.close, b.volume])).toEqual([
      [at('2026-01-05T12:00'), 1, 2, 2],
      [at('2026-01-05T18:00'), 3, 4, 2],
      [at('2026-01-06T00:00'), 5, 5, 1],
      [at('2026-01-06T06:00'), 6, 6, 1],
    ]);
  });
});
