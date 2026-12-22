import type { Level, Metric } from '../data/types';
import {
  INCOMING_COLOR,
  OUTGOING_COLOR,
} from './scales';
import { formatMetricValue, formatNumber, metricLabel } from './format';

const TEXT_COLOR = '#17324D';
const MUTED_COLOR = '#526273';
const GRID_COLOR = '#E3DED4';
const REFERENCE_COLOR = '#526273';
const FOCUS_COLOR = '#B45309';

const BASE_CONFIG = {
  background: 'transparent',
  font: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  axis: {
    labelColor: TEXT_COLOR,
    titleColor: TEXT_COLOR,
    gridColor: GRID_COLOR,
    domainColor: '#9A958B',
    tickColor: '#9A958B',
    labelFontSize: 11,
    titleFontSize: 12,
  },
  legend: {
    labelColor: TEXT_COLOR,
    titleColor: TEXT_COLOR,
    labelFontSize: 11,
    titleFontSize: 11,
  },
  view: { stroke: null },
};

function valueFormat(metric: Metric): string {
  if (metric === 'net') return '+,.0f';
  if (metric === 'outside') return '.1f';
  return '.1f';
}

export interface TrendRow {
  year: number;
  value: number | null;
}

export function buildTrendSpec(options: {
  areaName: string;
  rows: TrendRow[];
  referenceRows: TrendRow[];
  referenceName: string;
  metric: Metric;
  currentYear: number;
  level: Level;
}): Record<string, unknown> {
  const { areaName, rows, referenceRows, referenceName, metric, currentYear, level } = options;
  const data: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    if (row.value !== null) {
      data.push({
        year: row.year,
        value: row.value,
        series: areaName,
        seriesStyle: areaName,
        isArea: true,
      });
    }
  }
  const hasReference = referenceRows.some((row) => row.value !== null);
  for (const row of referenceRows) {
    if (row.value !== null) {
      data.push({
        year: row.year,
        value: row.value,
        series: referenceName,
        seriesStyle: referenceName,
        isArea: false,
      });
    }
  }
  const format = valueFormat(metric);
  const colorDomain = hasReference ? [areaName, referenceName] : [areaName];
  const colorRange = hasReference ? [OUTGOING_COLOR, REFERENCE_COLOR] : [OUTGOING_COLOR];
  const dashDomain = hasReference ? [areaName, referenceName] : [areaName];
  const dashRange = hasReference ? [[1, 0], [5, 4]] : [[1, 0]];
  return {
    width: 'container',
    height: 230,
    autosize: { type: 'fit', contains: 'padding' },
    background: 'transparent',
    padding: { left: 4, right: 12, top: 8, bottom: 4 },
    data: { values: data },
    layer: [
      {
        mark: {
          type: 'line',
          point: { filled: true, size: 46 },
          strokeWidth: 2.4,
        },
        encoding: {
          x: {
            field: 'year',
            type: 'ordinal',
            sort: 'ascending',
            axis: { title: null, labelAngle: 0 },
          },
          y: {
            field: 'value',
            type: 'quantitative',
            scale: { zero: metric === 'net' },
            axis: {
              title: metricLabel(metric, level),
              tickCount: 4,
              format: metric === 'net' ? ',.0f' : '.1f',
            },
          },
          color: {
            field: 'series',
            type: 'nominal',
            scale: { domain: colorDomain, range: colorRange },
            legend: { orient: 'bottom', direction: 'horizontal', title: null },
          },
          strokeDash: {
            field: 'seriesStyle',
            type: 'nominal',
            scale: { domain: dashDomain, range: dashRange },
            legend: null,
          },
          tooltip: [
            { field: 'year', type: 'ordinal', title: 'Year' },
            { field: 'series', type: 'nominal', title: 'Series' },
            {
              field: 'value',
              type: 'quantitative',
              title: metricLabel(metric, level),
              format,
            },
          ],
        },
      },
      {
        transform: [{ filter: `datum.isArea === true && datum.year === ${currentYear}` }],
        mark: { type: 'point', filled: true, size: 125, color: FOCUS_COLOR },
        encoding: {
          x: { field: 'year', type: 'ordinal', sort: 'ascending' },
          y: { field: 'value', type: 'quantitative', scale: { zero: metric === 'net' } },
        },
      },
    ],
    resolve: { scale: { color: 'independent', strokeDash: 'independent' } },
    config: BASE_CONFIG,
  };
}

export function buildJobsResidentsSpec(options: {
  rows: Array<{ year: number; jobs: number | null; residents: number | null }>;
  level: Level;
}): Record<string, unknown> {
  const data: Array<Record<string, unknown>> = [];
  for (const row of options.rows) {
    if (row.jobs !== null) {
      data.push({ year: row.year, value: row.jobs, series: 'Jobs located there' });
    }
    if (row.residents !== null) {
      data.push({ year: row.year, value: row.residents, series: 'Employed residents' });
    }
  }
  return {
    width: 'container',
    height: 230,
    autosize: { type: 'fit', contains: 'padding' },
    background: 'transparent',
    padding: { left: 4, right: 12, top: 8, bottom: 4 },
    data: { values: data },
    mark: { type: 'line', point: { filled: true, size: 42 }, strokeWidth: 2.2 },
    encoding: {
      x: { field: 'year', type: 'ordinal', sort: 'ascending', axis: { title: null, labelAngle: 0 } },
      y: {
        field: 'value',
        type: 'quantitative',
        scale: { zero: false },
        axis: { title: 'People (count)', tickCount: 4, format: ',.0f' },
      },
      color: {
        field: 'series',
        type: 'nominal',
        scale: {
          domain: ['Jobs located there', 'Employed residents'],
          range: [OUTGOING_COLOR, INCOMING_COLOR],
        },
        legend: { orient: 'bottom', direction: 'horizontal', title: null },
      },
      tooltip: [
        { field: 'year', type: 'ordinal', title: 'Year' },
        { field: 'series', type: 'nominal', title: 'Series' },
        { field: 'value', type: 'quantitative', title: 'People', format: ',.0f' },
      ],
    },
    config: BASE_CONFIG,
  };
}

export interface RankingRow {
  id: string;
  name: string;
  value: number;
  employedResidents: number | null;
}

export function buildRankingSpec(options: {
  rows: RankingRow[];
  metric: Metric;
  level: Level;
  year: number;
  focusId: string | null;
  mode: 'topBottom' | 'all';
}): Record<string, unknown> {
  const { rows, metric, level, year, focusId, mode } = options;
  const sorted = [...rows].sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'sl'));
  let selected: RankingRow[];
  if (mode === 'all') {
    selected = sorted;
  } else {
    const top = sorted.slice(0, 10);
    const bottom = sorted.slice(-10);
    const ids = new Set([...top, ...bottom].map((row) => row.id));
    selected = sorted.filter((row) => ids.has(row.id));
  }
  const format = valueFormat(metric);
  const focusCondition = focusId ? `datum.id === '${focusId}'` : null;
  const colorEncoding = focusCondition
    ? {
        condition: { test: focusCondition, value: FOCUS_COLOR },
        value: OUTGOING_COLOR,
      }
    : { value: OUTGOING_COLOR };
  return {
    width: 'container',
    height: Math.max(220, selected.length * 18),
    autosize: { type: 'fit', contains: 'padding' },
    background: 'transparent',
    padding: { left: 4, right: 16, top: 8, bottom: 4 },
    data: { values: selected },
    mark: { type: 'bar', cornerRadiusEnd: 2, cursor: 'pointer' },
    encoding: {
      y: {
        field: 'name',
        type: 'nominal',
        sort: { field: 'value', op: 'max', order: 'descending' },
        axis: { title: null, labelLimit: 150, labelFontSize: 11, ticks: false, domain: false },
      },
      x: {
        field: 'value',
        type: 'quantitative',
        scale: { zero: true },
        axis: {
          title: `${metricLabel(metric, level)} · ${year}`,
          tickCount: 4,
          format: metric === 'net' ? ',.0f' : '.1f',
        },
      },
      color: colorEncoding,
      tooltip: [
        { field: 'name', type: 'nominal', title: level === 'region' ? 'Region' : 'Municipality' },
        {
          field: 'value',
          type: 'quantitative',
          title: metricLabel(metric, level),
          format,
        },
        {
          field: 'employedResidents',
          type: 'quantitative',
          title: 'Employed residents',
          format: ',.0f',
        },
      ],
    },
    config: BASE_CONFIG,
  };
}

export interface ChangeRow {
  id: string;
  name: string;
  baseline: number | null;
  comparison: number | null;
  delta: number | null;
  employedResidents: number | null;
}

export function selectChangeRows(rows: ChangeRow[], limitEach = 8): ChangeRow[] {
  const valid = rows.filter(
    (row): row is ChangeRow & { delta: number } =>
      row.delta !== null && Number.isFinite(row.delta),
  );
  const increases = [...valid]
    .filter((row) => row.delta > 0)
    .sort((a, b) => b.delta - a.delta || a.name.localeCompare(b.name, 'sl'))
    .slice(0, limitEach);
  const decreases = [...valid]
    .filter((row) => row.delta < 0)
    .sort((a, b) => a.delta - b.delta || a.name.localeCompare(b.name, 'sl'))
    .slice(0, limitEach);
  return [...increases, ...decreases].sort(
    (a, b) => b.delta - a.delta || a.name.localeCompare(b.name, 'sl'),
  );
}

export function buildChangeRankingSpec(options: {
  rows: ChangeRow[];
  from: number;
  to: number;
  metric: Metric;
  level: Level;
  focusId: string | null;
  limitEach?: number;
}): Record<string, unknown> {
  const { rows, from, to, metric, level, focusId, limitEach = 8 } = options;
  const selected = selectChangeRows(rows, limitEach);
  const format = valueFormat(metric);
  const focusCondition = focusId ? `datum.id === '${focusId}'` : null;
  const conditions = [
    ...(focusCondition ? [{ test: focusCondition, value: FOCUS_COLOR }] : []),
    { test: 'datum.delta < 0', value: INCOMING_COLOR },
  ];
  const color = { condition: conditions, value: OUTGOING_COLOR };
  return {
    width: 'container',
    height: Math.max(180, selected.length * 22),
    autosize: { type: 'fit', contains: 'padding' },
    background: 'transparent',
    padding: { left: 4, right: 16, top: 8, bottom: 4 },
    data: { values: selected },
    mark: { type: 'bar', cornerRadiusEnd: 2, cursor: 'pointer' },
    encoding: {
      y: {
        field: 'name',
        type: 'nominal',
        sort: { field: 'delta', op: 'max', order: 'descending' },
        axis: { title: null, labelLimit: 150, labelFontSize: 11, ticks: false, domain: false },
      },
      x: {
        field: 'delta',
        type: 'quantitative',
        scale: { zero: true },
        axis: {
          title: `Change ${from} → ${to} (${metricLabel(metric, level, true)})`,
          tickCount: 4,
          format: metric === 'net' ? ',.0f' : '.1f',
        },
      },
      color,
      tooltip: [
        { field: 'name', type: 'nominal', title: level === 'region' ? 'Region' : 'Municipality' },
        {
          field: 'baseline',
          type: 'quantitative',
          title: String(from),
          format,
        },
        {
          field: 'comparison',
          type: 'quantitative',
          title: String(to),
          format,
        },
        {
          field: 'delta',
          type: 'quantitative',
          title: 'Change',
          format,
        },
        {
          field: 'employedResidents',
          type: 'quantitative',
          title: 'Employed residents',
          format: ',.0f',
        },
      ],
    },
    config: BASE_CONFIG,
  };
}

export function buildFlowCompareSpec(options: {
  links: Array<{
    originName: string;
    destinationName: string;
    baselineCount: number;
    comparisonCount: number;
  }>;
  from: number;
  to: number;
}): Record<string, unknown> {
  const { links, from, to } = options;
  const data: Array<Record<string, unknown>> = [];
  for (const link of links) {
    const pair = `${link.originName} → ${link.destinationName}`;
    data.push({
      pair,
      yearLabel: String(from),
      count: link.baselineCount,
      origin: link.originName,
      destination: link.destinationName,
    });
    data.push({
      pair,
      yearLabel: String(to),
      count: link.comparisonCount,
      origin: link.originName,
      destination: link.destinationName,
    });
  }
  const pairOrder = [...new Set(links.map((link) => `${link.originName} → ${link.destinationName}`))];
  return {
    width: 'container',
    height: Math.max(150, pairOrder.length * 38 + 50),
    autosize: { type: 'fit', contains: 'padding' },
    background: 'transparent',
    padding: { left: 4, right: 16, top: 8, bottom: 4 },
    data: { values: data },
    mark: { type: 'bar' },
    encoding: {
      y: {
        field: 'pair',
        type: 'nominal',
        sort: pairOrder,
        axis: { title: null, labelLimit: 180, labelFontSize: 11 },
      },
      yOffset: { field: 'yearLabel', type: 'nominal', sort: [String(from), String(to)] },
      x: {
        field: 'count',
        type: 'quantitative',
        scale: { zero: true },
        axis: { title: 'Workers (count)', tickCount: 4, format: ',.0f' },
      },
      color: {
        field: 'yearLabel',
        type: 'nominal',
        scale: { domain: [String(from), String(to)], range: [REFERENCE_COLOR, OUTGOING_COLOR] },
        legend: { orient: 'top', direction: 'horizontal', title: null },
      },
      tooltip: [
        { field: 'origin', type: 'nominal', title: 'Origin' },
        { field: 'destination', type: 'nominal', title: 'Destination' },
        { field: 'yearLabel', type: 'nominal', title: 'Year' },
        { field: 'count', type: 'quantitative', title: 'Workers', format: ',.0f' },
      ],
    },
    config: BASE_CONFIG,
  };
}

export function formatTrendSummary(
  areaName: string,
  rows: TrendRow[],
  metric: Metric,
  level: Level,
): string {
  const valid = rows.filter((row) => row.value !== null);
  if (!valid.length) return `${areaName}: no data`;
  const first = valid[0];
  const last = valid[valid.length - 1];
  return `${areaName}: ${metricLabel(metric, level)} from ${formatMetricValue(metric, first.value)} in ${first.year} to ${formatMetricValue(metric, last.value)} in ${last.year} (${formatNumber(last.value, 1)}).`;
}
