import { useMemo, useState } from 'react';
import type { Indicators, Level, Metric } from '../../data/types';
import {
  formatMetricValue,
  getAreaJobsAndResidents,
  getAreaName,
  getAreaSeries,
  getNationalMetricValue,
  metricLabel,
} from '../../lib/format';
import {
  buildJobsResidentsSpec,
  buildTrendSpec,
  formatTrendSummary,
} from '../../lib/charts';
import { VegaChart } from './VegaChart';

interface TrendChartProps {
  indicators: Indicators;
  level: Level;
  focusId: string | null;
  metric: Metric;
  year: number;
}

export function TrendChart({ indicators, level, focusId, metric, year }: TrendChartProps) {
  const [netView, setNetView] = useState<'balance' | 'counts'>('balance');
  const areaName = focusId ? getAreaName(indicators, level, focusId) : 'SLOVENIJA';
  const rows = useMemo(
    () => getAreaSeries(indicators, level, focusId, metric),
    [indicators, level, focusId, metric],
  );
  const referenceRows = useMemo(() => {
    if (!focusId) return [];
    if (metric === 'index') {
      return indicators.years.map((y) => ({ year: y, value: 100 }));
    }
    if (metric === 'net') {
      return indicators.years.map((y) => ({ year: y, value: 0 }));
    }
    return indicators.years.map((y) => ({
      year: y,
      value: getNationalMetricValue(indicators, level, y, 'outside'),
    }));
  }, [indicators, level, focusId, metric]);
  const referenceName =
    metric === 'index'
      ? 'Reference: 100 (jobs = residents)'
      : metric === 'net'
        ? 'Reference: 0 (jobs = residents)'
        : level === 'region'
          ? 'Slovenia (outside-region share)'
          : 'Slovenia (outside-municipality share)';

  const jobsResidentsRows = useMemo(
    () =>
      indicators.years.map((y) => ({
        year: y,
        ...getAreaJobsAndResidents(indicators, level, focusId, y),
      })),
    [indicators, level, focusId],
  );

  const showCountsAlternate = metric === 'net' && netView === 'counts';
  const spec = useMemo(() => {
    if (showCountsAlternate) {
      return buildJobsResidentsSpec({ rows: jobsResidentsRows, level });
    }
    return buildTrendSpec({
      areaName,
      rows,
      referenceRows,
      referenceName,
      metric,
      currentYear: year,
      level,
    });
  }, [
    showCountsAlternate,
    jobsResidentsRows,
    level,
    areaName,
    rows,
    referenceRows,
    referenceName,
    metric,
    year,
  ]);

  const summary = formatTrendSummary(areaName, rows, metric, level);

  return (
    <section className="trend-card card" aria-labelledby="trend-heading">
      <div className="section-heading-row">
        <h3 id="trend-heading">Trend 2019–2025</h3>
        {metric === 'net' && (
          <div className="mini-toggle" role="group" aria-label="Net balance chart mode">
            <button
              type="button"
              aria-pressed={netView === 'balance'}
              className={netView === 'balance' ? 'is-active' : ''}
              onClick={() => setNetView('balance')}
            >
              Net balance
            </button>
            <button
              type="button"
              aria-pressed={netView === 'counts'}
              className={netView === 'counts' ? 'is-active' : ''}
              onClick={() => setNetView('counts')}
            >
              Jobs vs residents
            </button>
          </div>
        )}
      </div>
      <p className="chart-caption">
        {showCountsAlternate
          ? `${areaName}: jobs located there vs employed residents, 2019–2025.`
          : `${areaName}: ${metricLabel(metric, level)}, 2019–2025. Current year ${year} highlighted${focusId ? `; dashed reference: ${referenceName}` : ''}.`}
      </p>
      <VegaChart
        spec={spec}
        ariaLabel={
          showCountsAlternate
            ? `${areaName} jobs and employed residents trend, 2019 to 2025`
            : `${summary} Current year ${year}.`
        }
      />
      <details className="data-details">
        <summary>Show exact trend values</summary>
        {showCountsAlternate ? (
          <table className="compact-table">
            <caption className="sr-only">{areaName} jobs and employed residents by year</caption>
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Jobs located there</th>
                <th scope="col">Employed residents</th>
              </tr>
            </thead>
            <tbody>
              {jobsResidentsRows.map((row) => (
                <tr key={row.year} className={row.year === year ? 'is-current-year' : ''}>
                  <th scope="row">{row.year}</th>
                  <td>{row.jobs === null ? '—' : row.jobs.toLocaleString('en-US')}</td>
                  <td>{row.residents === null ? '—' : row.residents.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="compact-table">
            <caption className="sr-only">{areaName} {metricLabel(metric, level)} by year</caption>
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">{metricLabel(metric, level)}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.year} className={row.year === year ? 'is-current-year' : ''}>
                  <th scope="row">{row.year}</th>
                  <td>{formatMetricValue(metric, row.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </details>
    </section>
  );
}
