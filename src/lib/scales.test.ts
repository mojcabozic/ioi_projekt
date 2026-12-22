import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Indicators } from '../data/types';
import {
  FLOW_WIDTH_MAX_COUNT,
  flowWidthForCount,
  flowWidthScale,
  getMapScale,
} from './scales';

const indicators = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public', 'data', 'indicators.json'), 'utf8'),
) as Indicators;

describe('map scales', () => {
  it('keeps the same fixed scale across years and repeated lookups', () => {
    const first = getMapScale(indicators, 'municipality', 'index');
    const second = getMapScale(indicators, 'municipality', 'index');
    expect(first).toBe(second);
    expect(first.min).toBe(20);
    expect(first.max).toBe(190);
    expect(first.midpoint).toBe(100);
    expect(first.hasClipping).toBe(true);
    // Value lookup is independent of a selected year because the scale takes all years.
    expect(first.colorForValue(348.7)).toBe(first.colorForValue(first.clippedHigh));
    expect(first.colorForValue(13.4)).toBe(first.colorForValue(first.clippedLow));
  });

  it('handles null and undefined safely and supports all metrics and levels', () => {
    for (const level of ['municipality', 'region'] as const) {
      for (const metric of ['index', 'net', 'outside'] as const) {
        const scale = getMapScale(indicators, level, metric);
        expect(Number.isFinite(scale.min)).toBe(true);
        expect(Number.isFinite(scale.max)).toBe(true);
        expect(scale.colorForValue(null)).toMatch(/^(#|rgb)/);
        expect(scale.colorForValue(undefined)).toMatch(/^(#|rgb)/);
        expect(scale.colorForValue(0)).toMatch(/^(#|rgb)/);
        expect(scale.colorForValue(-999999)).toBe(scale.colorForValue(scale.clippedLow));
        expect(scale.colorForValue(999999)).toBe(scale.colorForValue(scale.clippedHigh));
        expect(scale.gradientStops.length).toBeGreaterThan(4);
        expect(scale.ticks.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('shares identical flow-width scale across years, panels and levels', () => {
    expect(flowWidthScale.domain()).toEqual([1, FLOW_WIDTH_MAX_COUNT]);
    expect(flowWidthForCount(0)).toBe(0);
    expect(flowWidthForCount(1)).toBeCloseTo(1.1);
    expect(flowWidthForCount(1000)).toBeGreaterThan(flowWidthForCount(100));
    expect(flowWidthForCount(25000)).toBeCloseTo(10);
    expect(flowWidthForCount(999999)).toBeCloseTo(flowWidthForCount(25000));
  });
});
