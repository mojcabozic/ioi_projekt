import type {
  Indicators,
  Level,
  Metric,
  MunicipalityYear,
  RegionOdYear,
  RegionYear,
} from '../data/types';

export const METRIC_VALUES: Metric[] = ['index', 'net', 'outside'];
export const LEVEL_VALUES: Level[] = ['municipality', 'region'];

export const UNKNOWN_ORIGIN_ID = '999';
export const UNKNOWN_ORIGIN_NAME = 'Unknown municipality of residence';

export const METRIC_INFO: Record<
  Metric,
  { label: string; shortLabel: string; description: (level: Level) => string }
> = {
  index: {
    label: 'Migration index',
    shortLabel: 'Migration index',
    description: () =>
      'Jobs located in the area per 100 employed residents: workplace employed (W) ÷ employed residents (R) × 100. 100 means the area has as many jobs as employed residents.',
  },
  net: {
    label: 'Net job balance',
    shortLabel: 'Net job balance',
    description: () =>
      'Jobs located in the area minus employed residents: W − R = I − O. Positive values mean more jobs than employed residents; negative values mean more employed residents than jobs.',
  },
  outside: {
    label: 'Outside share',
    shortLabel: 'Outside share',
    description: (level) =>
      level === 'region'
        ? 'Share of employed residents working outside their statistical region of residence: out-migrants ÷ employed residents × 100.'
        : 'Share of employed residents working outside their municipality of residence: out-migrants ÷ employed residents × 100.',
  },
};

export function metricLabel(metric: Metric, level: Level, short = false): string {
  if (metric === 'outside' && !short) {
    return level === 'region' ? 'Outside-region share' : 'Outside-municipality share';
  }
  return short ? METRIC_INFO[metric].shortLabel : METRIC_INFO[metric].label;
}

export function levelLabel(level: Level, plural = true): string {
  if (level === 'municipality') return plural ? 'Municipalities' : 'Municipality';
  return plural ? 'Statistical regions' : 'Statistical region';
}

export function areaTypeLabel(level: Level): string {
  return level === 'municipality' ? 'Municipality' : 'Statistical region';
}

export function formatNumber(value: number | null | undefined, maxFractionDigits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxFractionDigits,
    minimumFractionDigits: maxFractionDigits,
  }).format(value);
}

export function formatUnsigned(value: number | null | undefined, maxFractionDigits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: maxFractionDigits,
  }).format(value);
}

export function formatMetricValue(metric: Metric, value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (metric === 'net') {
    if (value === 0) return '0';
    const abs = formatNumber(Math.abs(value), 0);
    return value > 0 ? `+${abs}` : `−${abs}`;
  }
  if (metric === 'outside') return `${formatNumber(value, 1)}%`;
  return formatNumber(value, 1);
}

export function formatDelta(metric: Metric, delta: number | null | undefined): string {
  if (delta === null || delta === undefined || !Number.isFinite(delta)) return '—';
  if (Math.abs(delta) < 1e-9) return metric === 'net' ? '0' : '0.0';
  const sign = delta > 0 ? '+' : '−';
  const abs = Math.abs(delta);
  if (metric === 'net') return `${sign}${formatNumber(abs, 0)}`;
  if (metric === 'outside') return `${sign}${formatNumber(abs, 1)} pp`;
  return `${sign}${formatNumber(abs, 1)} pts`;
}

export function formatSignedCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value === 0) return '0';
  const abs = formatNumber(Math.abs(value), 0);
  return value > 0 ? `+${abs}` : `−${abs}`;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatNumber(value, 1)}%`;
}

export function formatShare(count: number | null | undefined, total: number | null | undefined): string {
  if (
    count === null ||
    count === undefined ||
    total === null ||
    total === undefined ||
    total <= 0 ||
    !Number.isFinite(count)
  ) {
    return '—';
  }
  return `${formatNumber((count / total) * 100, 1)}%`;
}

export function getAreaName(indicators: Indicators, level: Level, id: string | null): string {
  if (!id) return indicators.meta.displayNames?.national ?? 'SLOVENIJA';
  if (id === UNKNOWN_ORIGIN_ID) return UNKNOWN_ORIGIN_NAME;
  if (level === 'region') {
    return indicators.regions.find((r) => r.id === id)?.name ?? id;
  }
  return indicators.municipalities.find((m) => m.id === id)?.name ?? id;
}

export function getRegionNameForMunicipality(indicators: Indicators, municipalityId: string): string {
  const muni = indicators.municipalities.find((m) => m.id === municipalityId);
  if (!muni) return '—';
  return indicators.regions.find((r) => r.id === muni.regionId)?.name ?? muni.regionId;
}

export function getMunicipalityYear(
  indicators: Indicators,
  id: string,
  year: number,
): MunicipalityYear | undefined {
  return indicators.municipalitySeries[id]?.[String(year)];
}

export function getRegionYear(
  indicators: Indicators,
  id: string,
  year: number,
): RegionYear | undefined {
  return indicators.regionSeries[id]?.[String(year)];
}

export function getRegionOdYear(
  indicators: Indicators,
  id: string,
  year: number,
): RegionOdYear | undefined {
  return indicators.regionOdSeries[id]?.[String(year)];
}

export function getAreaMetricValue(
  indicators: Indicators,
  level: Level,
  id: string,
  year: number,
  metric: Metric,
): number | null {
  if (level === 'municipality') {
    const row = getMunicipalityYear(indicators, id, year);
    if (!row) return null;
    if (metric === 'index') return row.migrationIndex;
    if (metric === 'net') return row.netJobBalance;
    return row.outsideSharePct;
  }
  if (metric === 'net') {
    return getRegionOdYear(indicators, id, year)?.netJobBalance ?? null;
  }
  const row = getRegionYear(indicators, id, year);
  if (!row) return null;
  return metric === 'index' ? row.migrationIndex : row.outsideRegionSharePct;
}

export function getNationalMetricValue(
  indicators: Indicators,
  level: Level,
  year: number,
  metric: Metric,
): number | null {
  if (level === 'municipality') {
    const row = indicators.nationalByMunicipalityScope[String(year)];
    if (!row) return null;
    if (metric === 'index') return row.migrationIndex;
    if (metric === 'net') return row.netJobBalance;
    return row.outsideSharePct;
  }
  if (metric === 'net') {
    let total = 0;
    for (const region of indicators.regions) {
      const row = indicators.regionOdSeries[region.id]?.[String(year)];
      if (!row) return null;
      total += row.netJobBalance;
    }
    return total;
  }
  const row = indicators.nationalByRegionScope[String(year)];
  if (!row) return null;
  return metric === 'index' ? row.migrationIndex : row.outsideRegionSharePct;
}

export function getAreaSeries(
  indicators: Indicators,
  level: Level,
  id: string | null,
  metric: Metric,
): Array<{ year: number; value: number | null }> {
  return indicators.years.map((year) => ({
    year,
    value: id
      ? getAreaMetricValue(indicators, level, id, year, metric)
      : getNationalMetricValue(indicators, level, year, metric),
  }));
}

export function getAreaJobsAndResidents(
  indicators: Indicators,
  level: Level,
  id: string | null,
  year: number,
): { jobs: number | null; residents: number | null } {
  if (!id) {
    if (level === 'municipality') {
      const row = indicators.nationalByMunicipalityScope[String(year)];
      return {
        jobs: row?.workplaceEmployed ?? null,
        residents: row?.residentsEmployed ?? null,
      };
    }
    const totals = indicators.regions.reduce(
      (acc, region) => {
        const row = indicators.regionOdSeries[region.id]?.[String(year)];
        if (!row) return acc;
        return {
          jobs: acc.jobs + row.workplaceEmployed,
          residents: acc.residents + row.residentsEmployed,
        };
      },
      { jobs: 0, residents: 0 },
    );
    return { jobs: totals.jobs, residents: totals.residents };
  }
  if (level === 'municipality') {
    const row = indicators.municipalitySeries[id]?.[String(year)];
    return {
      jobs: row?.workplaceEmployed ?? null,
      residents: row?.residentsEmployed ?? null,
    };
  }
  const row = indicators.regionOdSeries[id]?.[String(year)];
  return {
    jobs: row?.workplaceEmployed ?? null,
    residents: row?.residentsEmployed ?? null,
  };
}

export function getChangeFromBaseline(
  indicators: Indicators,
  level: Level,
  id: string | null,
  year: number,
  metric: Metric,
  baselineYear = 2019,
): { current: number | null; baseline: number | null; delta: number | null } {
  const current = id
    ? getAreaMetricValue(indicators, level, id, year, metric)
    : getNationalMetricValue(indicators, level, year, metric);
  const baseline = id
    ? getAreaMetricValue(indicators, level, id, baselineYear, metric)
    : getNationalMetricValue(indicators, level, baselineYear, metric);
  return {
    current,
    baseline,
    delta: current !== null && baseline !== null ? current - baseline : null,
  };
}

export function getUnknownResidenceRow(
  indicators: Indicators,
  year: number,
): MunicipalityYear | undefined {
  return indicators.unknownResidenceSeries[String(year)];
}

export function compareNames(a: string, b: string): number {
  return a.localeCompare(b, 'sl') || (a < b ? -1 : a > b ? 1 : 0);
}
