import { quantile } from 'd3-array';
import { scaleLinear, scaleSqrt, scaleSymlog } from 'd3-scale';
import type { Indicators, Level, Metric } from '../data/types';
import { formatMetricValue, getAreaMetricValue } from './format';

export const MAP_COLORS = {
  low: '#B45309',
  mid: '#F3EFE6',
  high: '#00696C',
  seqLow: '#E6F3F1',
  seqMid: '#58B0AE',
  seqHigh: '#005A5E',
} as const;

export const INCOMING_COLOR = '#B45309';
export const OUTGOING_COLOR = '#007F82';

export const FLOW_WIDTH_MAX_COUNT = 25000;
export const FLOW_WIDTH_RANGE: [number, number] = [1.1, 10];

export const flowWidthScale = scaleSqrt()
  .domain([1, FLOW_WIDTH_MAX_COUNT])
  .range(FLOW_WIDTH_RANGE)
  .clamp(true);

export const FLOW_WIDTH_LEGEND_COUNTS = [100, 1000, 5000, 15000];

export function flowWidthForCount(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return flowWidthScale(count);
}

export interface ScaleTick {
  value: number;
  label: string;
  position: number; // 0..1 along the legend gradient
}

export interface MapScale {
  level: Level;
  metric: Metric;
  kind: 'diverging' | 'sequential';
  min: number;
  max: number;
  midpoint?: number;
  clippedLow: number;
  clippedHigh: number;
  hasClipping: boolean;
  clipNote: string | null;
  colorForValue: (value: number | null | undefined) => string;
  gradientStops: string[];
  ticks: ScaleTick[];
  legendTitle: string;
  legendLowLabel: string;
  legendHighLabel: string;
  legendMidLabel?: string;
}

const scaleCache = new WeakMap<Indicators, Map<string, MapScale>>();

function collectValues(indicators: Indicators, level: Level, metric: Metric): number[] {
  const values: number[] = [];
  const areas = level === 'municipality' ? indicators.municipalities : indicators.regions;
  for (const area of areas) {
    for (const year of indicators.years) {
      const value = getAreaMetricValue(indicators, level, area.id, year, metric);
      if (value !== null && Number.isFinite(value)) values.push(value);
    }
  }
  return values;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / magnitude;
  const steps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const chosen = steps.find((step) => step >= normalized - 1e-9) ?? 10;
  return chosen * magnitude;
}

function roundOutward(value: number, step: number): number {
  return Math.floor(value / step) * step;
}

function roundOutwardUp(value: number, step: number): number {
  return Math.ceil(value / step) * step;
}

function uniqueSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const value of sorted) {
    if (!out.length || Math.abs(out[out.length - 1] - value) > 1e-9) {
      out.push(value);
    }
  }
  return out;
}

function gradientStopsFor(
  colorScale: (position: number) => string,
  steps = 12,
): string[] {
  return Array.from({ length: steps }, (_, index) => colorScale(index / (steps - 1)));
}

export function getMapScale(
  indicators: Indicators,
  level: Level,
  metric: Metric,
): MapScale {
  let byKey = scaleCache.get(indicators);
  if (!byKey) {
    byKey = new Map();
    scaleCache.set(indicators, byKey);
  }
  const key = `${level}:${metric}`;
  const existing = byKey.get(key);
  if (existing) return existing;

  const values = collectValues(indicators, level, metric);
  const scale = buildMapScale(level, metric, values);
  byKey.set(key, scale);
  return scale;
}

function buildMapScale(level: Level, metric: Metric, values: number[]): MapScale {
  if (metric === 'outside') {
    const min = 0;
    const max = 100;
    const sequential = scaleLinear<string>()
      .domain([0, 50, 100])
      .range([MAP_COLORS.seqLow, MAP_COLORS.seqMid, MAP_COLORS.seqHigh])
      .clamp(true);
    const colorForValue = (value: number | null | undefined) => {
      if (value === null || value === undefined || !Number.isFinite(value)) return '#E4E0D8';
      return sequential(clamp(value, min, max));
    };
    const ticks = [0, 25, 50, 75, 100].map((value) => ({
      value,
      label: `${value}%`,
      position: value / 100,
    }));
    return {
      level,
      metric,
      kind: 'sequential',
      min,
      max,
      clippedLow: min,
      clippedHigh: max,
      hasClipping: values.some((v) => v < min || v > max),
      clipNote: null,
      colorForValue,
      gradientStops: gradientStopsFor((p) => sequential(p * 100)),
      ticks,
      legendTitle: level === 'region' ? 'Outside-region share' : 'Outside-municipality share',
      legendLowLabel: '0%',
      legendHighLabel: '100%',
    };
  }

  if (metric === 'index') {
    const sorted = [...values].sort((a, b) => a - b);
    const q02 = sorted.length ? quantile(sorted, 0.02) ?? sorted[0] : 20;
    const q98 = sorted.length ? quantile(sorted, 0.98) ?? sorted[sorted.length - 1] : 180;
    const lowerRaw = Math.max(0, roundOutward(Math.min(q02, 100), 5));
    const upperRaw = roundOutwardUp(Math.max(q98, 100), 5);
    const min = Math.min(lowerRaw, 100);
    const max = Math.max(upperRaw, 100);
    const colorScale = scaleLinear<string>()
      .domain([min, 100, max])
      .range([MAP_COLORS.low, MAP_COLORS.mid, MAP_COLORS.high])
      .clamp(true);
    const colorForValue = (value: number | null | undefined) => {
      if (value === null || value === undefined || !Number.isFinite(value)) return '#E4E0D8';
      return colorScale(clamp(value, min, max));
    };
    const tickValues = uniqueSorted([
      min,
      ...(scaleLinear().domain([min, max]).ticks(4).filter((v) => v > min && v < max)),
      100,
      max,
    ]).filter((v) => v >= min && v <= max);
    const ticks = tickValues.slice(0, 7).map((value) => ({
      value,
      label: formatMetricValue('index', value),
      position: (value - min) / (max - min),
    }));
    const hasClipping = values.some((v) => v < min || v > max);
    return {
      level,
      metric,
      kind: 'diverging',
      min,
      max,
      midpoint: 100,
      clippedLow: min,
      clippedHigh: max,
      hasClipping,
      clipNote: hasClipping
        ? `Fills are clipped at ${min} and ${max}; exact values remain in cards, tooltips and tables.`
        : null,
      colorForValue,
      gradientStops: gradientStopsFor((p) => colorScale(min + p * (max - min))),
      ticks,
      legendTitle: 'Migration index',
      legendLowLabel: formatMetricValue('index', min),
      legendMidLabel: '100',
      legendHighLabel: formatMetricValue('index', max),
    };
  }

  // Net job balance: symmetric robust domain on a symlog transform.
  const absValues = values.map((v) => Math.abs(v));
  const q99 = absValues.length ? quantile(absValues, 0.99) ?? Math.max(...absValues) : 1000;
  const limit = niceCeil(Math.max(q99, 1));
  const symlog = scaleSymlog()
    .domain([-limit, limit])
    .range([-1, 1])
    .clamp(true)
    .constant(1);
  const colorScale = scaleLinear<string>()
    .domain([-1, 0, 1])
    .range([MAP_COLORS.low, MAP_COLORS.mid, MAP_COLORS.high])
    .clamp(true);
  const colorForValue = (value: number | null | undefined) => {
    if (value === null || value === undefined || !Number.isFinite(value)) return '#E4E0D8';
    return colorScale(symlog(clamp(value, -limit, limit)));
  };
  const innerTick = Math.max(1, Math.round(limit / 10));
  const tickValues = uniqueSorted([-limit, -innerTick, 0, innerTick, limit]);
  const ticks = tickValues.map((value) => ({
    value,
    label: formatMetricValue('net', value),
    position: (symlog(value) + 1) / 2,
  }));
  const hasClipping = values.some((v) => v < -limit || v > limit);
  return {
    level,
    metric,
    kind: 'diverging',
    min: -limit,
    max: limit,
    midpoint: 0,
    clippedLow: -limit,
    clippedHigh: limit,
    hasClipping,
    clipNote: hasClipping
      ? `Fills are clipped at ${formatMetricValue('net', -limit)} and ${formatMetricValue('net', limit)} on a symlog scale; exact values remain in cards, tooltips and tables.`
      : 'Colour is mapped on a symmetric symlog scale around 0.',
    colorForValue,
    gradientStops: gradientStopsFor((p) => colorScale(symlog((p * 2 - 1) * limit))),
    ticks,
    legendTitle: 'Net job balance (jobs − employed residents)',
    legendLowLabel: formatMetricValue('net', -limit),
    legendMidLabel: '0',
    legendHighLabel: formatMetricValue('net', limit),
  };
}
