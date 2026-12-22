import { useMemo, useState } from 'react';
import type { Indicators, Level, Metric } from '../../data/types';
import {
  formatMetricValue,
  getAreaName,
  getAreaMetricValue,
  getMunicipalityYear,
  getRegionOdYear,
  metricLabel,
} from '../../lib/format';
import {
  buildRankingSpec,
  type RankingRow,
} from '../../lib/charts';
import { serializeState } from '../../lib/urlState';
import { VegaChart } from './VegaChart';
import { InternalLink } from '../InternalLink';

interface RankingSectionProps {
  indicators: Indicators;
  level: Level;
  year: number;
  metric: Metric;
  focusId: string | null;
  onFocus: (id: string) => void;
}

export function RankingSection({
  indicators,
  level,
  year,
  metric,
  focusId,
  onFocus,
}: RankingSectionProps) {
  const [mode, setMode] = useState<'topBottom' | 'all'>('topBottom');

  const rows = useMemo<RankingRow[]>(() => {
    const areas = level === 'municipality' ? indicators.municipalities : indicators.regions;
    const result: RankingRow[] = [];
    for (const area of areas) {
      const value = getAreaMetricValue(indicators, level, area.id, year, metric);
      if (value === null) continue;
      const employedResidents =
        level === 'municipality'
          ? getMunicipalityYear(indicators, area.id, year)?.residentsEmployed ?? null
          : getRegionOdYear(indicators, area.id, year)?.residentsEmployed ?? null;
      result.push({
        id: area.id,
        name: area.name,
        value,
        employedResidents,
      });
    }
    return result.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'sl'));
  }, [indicators, level, year, metric]);

  const selectedRows = useMemo(() => {
    if (mode === 'all') return rows;
    const top = rows.slice(0, 10);
    const bottom = rows.slice(-10);
    const ids = new Set([...top, ...bottom].map((row) => row.id));
    return rows.filter((row) => ids.has(row.id));
  }, [rows, mode]);

  const spec = useMemo(
    () => buildRankingSpec({ rows, metric, level, year, focusId, mode }),
    [rows, metric, level, year, focusId, mode],
  );

  const methodsHref = serializeState({ view: 'methods', level, year, metric });
  const levelName = level === 'municipality' ? 'municipalities' : 'statistical regions';

  return (
    <section className="ranking-section card" aria-labelledby="ranking-heading">
      <div className="section-heading-row">
        <div>
          <h2 id="ranking-heading">Across Slovenia: {levelName}</h2>
          <p className="chart-caption">
            {metricLabel(metric, level)} in {year}. {mode === 'all' ? `All ${rows.length} areas` : 'Top 10 and bottom 10 areas'} sorted descending; employed residents are shown for size context.
          </p>
        </div>
        <div className="mini-toggle" role="group" aria-label="Ranking range">
          <button
            type="button"
            aria-pressed={mode === 'topBottom'}
            className={mode === 'topBottom' ? 'is-active' : ''}
            onClick={() => setMode('topBottom')}
          >
            Top &amp; bottom
          </button>
          <button
            type="button"
            aria-pressed={mode === 'all'}
            className={mode === 'all' ? 'is-active' : ''}
            onClick={() => setMode('all')}
          >
            All areas
          </button>
        </div>
      </div>
      <p className="chart-caption">
        Click a bar or area name to focus it; use the table link for searchable exact values.
        {' '}
        <InternalLink href={methodsHref} className="text-link">
          Open full searchable table
        </InternalLink>
      </p>
      <div className="ranking-chart-scroll">
        <VegaChart
          spec={spec}
          ariaLabel={`Ranking of ${levelName} by ${metricLabel(metric, level)} in ${year}. Accessible values are in the ranked table below.`}
          onDatumClick={(datum) => {
            if (typeof datum.id === 'string') onFocus(datum.id);
          }}
        />
      </div>
      <details className="data-details">
        <summary>Show ranked values table ({selectedRows.length} rows)</summary>
        <div className="table-scroll ranking-table-scroll">
          <table className="compact-table">
            <caption>
              {metricLabel(metric, level)} ranking, {year}
            </caption>
            <thead>
              <tr>
                <th scope="col">Area</th>
                <th scope="col">{metricLabel(metric, level)}</th>
                <th scope="col">Employed residents</th>
              </tr>
            </thead>
            <tbody>
              {selectedRows.map((row) => (
                <tr key={row.id} className={row.id === focusId ? 'is-highlighted-row' : ''}>
                  <th scope="row">
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => onFocus(row.id)}
                    >
                      {getAreaName(indicators, level, row.id)}
                    </button>
                  </th>
                  <td>{formatMetricValue(metric, row.value)}</td>
                  <td>{row.employedResidents === null ? '—' : row.employedResidents.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
