import type { Direction, Level, Metric } from '../data/types';

export const YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025] as const;
export const DEFAULT_YEAR = 2025;
export const DEFAULT_FROM = 2019;
export const DEFAULT_TO = 2025;
export const DEFAULT_LINKS = 12;
export const MAX_LINKS = 50;
export const DEFAULT_MIN_COUNT = 0;
export const DEFAULT_DIRECTION: Direction = 'both';
export const DEFAULT_METRIC: Metric = 'index';
export const DEFAULT_LEVEL: Level = 'municipality';

export interface ExploreState {
  view: 'explore';
  level: Level;
  year: number;
  metric: Metric;
  focus: string | null;
  dir: Direction;
  links: number;
  min: number;
}

export interface CompareState {
  view: 'compare';
  level: Level;
  from: number;
  to: number;
  metric: Metric;
  focus: string | null;
  dir: Direction;
  links: number;
  min: number;
}

export interface MethodsState {
  view: 'methods';
  level: Level;
  year: number;
  metric: Metric;
}

export type ViewState = ExploreState | CompareState | MethodsState;

export interface ParsedLocation {
  state: ViewState;
  notices: string[];
}

export interface ValidAreaIds {
  municipality: Set<string>;
  region: Set<string>;
}

const LEVELS: Level[] = ['municipality', 'region'];
const METRICS: Metric[] = ['index', 'net', 'outside'];
const DIRECTIONS: Direction[] = ['out', 'in', 'both'];

export const DEFAULT_EXPLORE_STATE: ExploreState = {
  view: 'explore',
  level: DEFAULT_LEVEL,
  year: DEFAULT_YEAR,
  metric: DEFAULT_METRIC,
  focus: null,
  dir: DEFAULT_DIRECTION,
  links: DEFAULT_LINKS,
  min: DEFAULT_MIN_COUNT,
};

export const DEFAULT_COMPARE_STATE: CompareState = {
  view: 'compare',
  level: DEFAULT_LEVEL,
  from: DEFAULT_FROM,
  to: DEFAULT_TO,
  metric: DEFAULT_METRIC,
  focus: null,
  dir: DEFAULT_DIRECTION,
  links: DEFAULT_LINKS,
  min: DEFAULT_MIN_COUNT,
};

export const DEFAULT_METHODS_STATE: MethodsState = {
  view: 'methods',
  level: DEFAULT_LEVEL,
  year: DEFAULT_YEAR,
  metric: DEFAULT_METRIC,
};

function parseEnum<T extends string>(
  params: URLSearchParams,
  name: string,
  allowed: readonly T[],
  fallback: T,
  notices: string[],
): T {
  const raw = params.get(name);
  if (raw === null) return fallback;
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  notices.push(`Invalid ${name} "${raw}" in the URL; using ${fallback}.`);
  return fallback;
}

function parseInteger(
  params: URLSearchParams,
  name: string,
  min: number,
  max: number,
  fallback: number,
  notices: string[],
): number {
  const raw = params.get(name);
  if (raw === null) return fallback;
  if (!/^-?\d+$/.test(raw)) {
    notices.push(`Invalid ${name} "${raw}" in the URL; using ${fallback}.`);
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    notices.push(`Invalid ${name} "${raw}" in the URL; using ${fallback}.`);
    return fallback;
  }
  return value;
}

function parseFocus(
  params: URLSearchParams,
  level: Level,
  validIds: ValidAreaIds | undefined,
  notices: string[],
): string | null {
  const raw = params.get('focus');
  if (raw === null || raw === '') return null;
  if (!validIds) return raw;
  const validSet = validIds[level];
  if (!validSet.has(raw)) {
    const label = level === 'region' ? 'region' : 'municipality';
    notices.push(`Focus ${label} "${raw}" was not found; showing the national overview.`);
    return null;
  }
  return raw;
}

export function parseLocation(
  pathname: string,
  search: string,
  validIds?: ValidAreaIds,
): ParsedLocation {
  const notices: string[] = [];
  const params = new URLSearchParams(search);
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  let view: ViewState['view'] = 'explore';
  if (cleanPath === '/compare') view = 'compare';
  else if (cleanPath === '/methods') view = 'methods';
  else if (cleanPath === '/' || cleanPath === '/index.html') view = 'explore';
  else {
    notices.push(`Unknown page "${pathname}"; showing Explore.`);
  }

  if (view === 'compare') {
    const level = parseEnum(params, 'level', LEVELS, DEFAULT_LEVEL, notices);
    const from = parseInteger(params, 'from', 2019, 2025, DEFAULT_FROM, notices);
    const to = parseInteger(params, 'to', 2019, 2025, DEFAULT_TO, notices);
    const metric = parseEnum(params, 'metric', METRICS, DEFAULT_METRIC, notices);
    const focus = parseFocus(params, level, validIds, notices);
    const dir = parseEnum(params, 'dir', DIRECTIONS, DEFAULT_DIRECTION, notices);
    const links = parseInteger(params, 'links', 1, MAX_LINKS, DEFAULT_LINKS, notices);
    const min = parseInteger(params, 'min', 0, 1000000, DEFAULT_MIN_COUNT, notices);
    return {
      state: { view: 'compare', level, from, to, metric, focus, dir, links, min },
      notices,
    };
  }

  if (view === 'methods') {
    const level = parseEnum(params, 'level', LEVELS, DEFAULT_LEVEL, notices);
    const year = parseInteger(params, 'year', 2019, 2025, DEFAULT_YEAR, notices);
    const metric = parseEnum(params, 'metric', METRICS, DEFAULT_METRIC, notices);
    return { state: { view: 'methods', level, year, metric }, notices };
  }

  const level = parseEnum(params, 'level', LEVELS, DEFAULT_LEVEL, notices);
  const year = parseInteger(params, 'year', 2019, 2025, DEFAULT_YEAR, notices);
  const metric = parseEnum(params, 'metric', METRICS, DEFAULT_METRIC, notices);
  const focus = parseFocus(params, level, validIds, notices);
  const dir = parseEnum(params, 'dir', DIRECTIONS, DEFAULT_DIRECTION, notices);
  const links = parseInteger(params, 'links', 1, MAX_LINKS, DEFAULT_LINKS, notices);
  const min = parseInteger(params, 'min', 0, 1000000, DEFAULT_MIN_COUNT, notices);
  return {
    state: { view: 'explore', level, year, metric, focus, dir, links, min },
    notices,
  };
}

function appendIf(params: URLSearchParams, name: string, value: string | number, isDefault: boolean) {
  if (!isDefault) params.set(name, String(value));
}

export function serializeState(state: ViewState): string {
  const params = new URLSearchParams();
  if (state.view === 'explore') {
    appendIf(params, 'level', state.level, state.level === DEFAULT_LEVEL);
    appendIf(params, 'year', state.year, state.year === DEFAULT_YEAR);
    appendIf(params, 'metric', state.metric, state.metric === DEFAULT_METRIC);
    if (state.focus) params.set('focus', state.focus);
    appendIf(params, 'dir', state.dir, state.dir === DEFAULT_DIRECTION);
    appendIf(params, 'links', state.links, state.links === DEFAULT_LINKS);
    appendIf(params, 'min', state.min, state.min === DEFAULT_MIN_COUNT);
    const query = params.toString();
    return query ? `/?${query}` : '/';
  }
  if (state.view === 'compare') {
    appendIf(params, 'level', state.level, state.level === DEFAULT_LEVEL);
    appendIf(params, 'from', state.from, state.from === DEFAULT_FROM);
    appendIf(params, 'to', state.to, state.to === DEFAULT_TO);
    appendIf(params, 'metric', state.metric, state.metric === DEFAULT_METRIC);
    if (state.focus) params.set('focus', state.focus);
    appendIf(params, 'dir', state.dir, state.dir === DEFAULT_DIRECTION);
    appendIf(params, 'links', state.links, state.links === DEFAULT_LINKS);
    appendIf(params, 'min', state.min, state.min === DEFAULT_MIN_COUNT);
    const query = params.toString();
    return query ? `/compare?${query}` : '/compare';
  }
  appendIf(params, 'level', state.level, state.level === DEFAULT_LEVEL);
  appendIf(params, 'year', state.year, state.year === DEFAULT_YEAR);
  appendIf(params, 'metric', state.metric, state.metric === DEFAULT_METRIC);
  const query = params.toString();
  return query ? `/methods?${query}` : '/methods';
}
