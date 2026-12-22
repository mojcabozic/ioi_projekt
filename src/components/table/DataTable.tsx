import { useMemo, useState } from 'react';
import type { Indicators, Level, Metric } from '../../data/types';
import {
  formatMetricValue,
  formatNumber,
  formatPercent,
  formatSignedCount,
  getMunicipalityYear,
  getRegionNameForMunicipality,
  getRegionOdYear,
  getRegionYear,
  metricLabel,
} from '../../lib/format';
import { normaliseSearch } from '../controls/AreaCombobox';
import { SegmentedControl } from '../controls/SegmentedControl';
import { YearSelect } from '../controls/YearControl';
import type { MethodsState } from '../../lib/urlState';

type RowValue = string | number | null;

interface TableRow {
  id: string;
  areaId: string;
  areaName: string;
  regionName?: string;
  year: number;
  values: Record<string, RowValue>;
}

interface Column {
  key: string;
  label: string;
  format: (value: RowValue) => string;
  metric?: Metric;
}

interface DataTableProps {
  indicators: Indicators;
  state: MethodsState;
  onStateChange: (next: MethodsState) => void;
}

function formatCell(value: RowValue, format: Column['format']): string {
  return format(value);
}

const municipalityColumns = (indicators: Indicators): Column[] => [
  {
    key: 'residentsEmployed',
    label: 'Employed residents',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'workplaceEmployed',
    label: 'Jobs located there',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'netJobBalance',
    label: 'Net job balance',
    metric: 'net',
    format: (value) => (value === null ? '—' : formatSignedCount(Number(value))),
  },
  {
    key: 'migrationIndex',
    label: 'Migration index',
    metric: 'index',
    format: (value) => (value === null ? '—' : formatMetricValue('index', Number(value))),
  },
  {
    key: 'localSharePct',
    label: 'Share working locally',
    format: (value) => (value === null ? '—' : formatPercent(Number(value))),
  },
  {
    key: 'outsideSharePct',
    label: 'Share working outside municipality',
    metric: 'outside',
    format: (value) => (value === null ? '—' : formatPercent(Number(value))),
  },
  {
    key: 'workplaceInMigrants',
    label: 'Incoming workers',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'residentOutMigrants',
    label: 'Residents working elsewhere',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
];

const regionColumns = (indicators: Indicators): Column[] => [
  {
    key: 'migrationIndex',
    label: 'Migration index (published)',
    metric: 'index',
    format: (value) => (value === null ? '—' : formatMetricValue('index', Number(value))),
  },
  {
    key: 'outsideRegionSharePct',
    label: 'Outside-region share (published)',
    metric: 'outside',
    format: (value) => (value === null ? '—' : formatPercent(Number(value))),
  },
  {
    key: 'insideRegionSharePct',
    label: 'Inside-region share (published)',
    format: (value) => (value === null ? '—' : formatPercent(Number(value))),
  },
  {
    key: 'residentsEmployed',
    label: 'Employed residents (OD)',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'workplaceEmployed',
    label: 'Workplace workers (OD)',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'netJobBalance',
    label: 'Net job balance (OD)',
    metric: 'net',
    format: (value) => (value === null ? '—' : formatSignedCount(Number(value))),
  },
  {
    key: 'sameRegion',
    label: 'Within-region workers (OD)',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'outMigrants',
    label: 'Cross-region outgoing (OD)',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'inMigrants',
    label: 'Cross-region incoming, incl. unknown (OD)',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
  {
    key: 'unknownResidenceWorkers',
    label: 'Unknown-residence workers (OD)',
    format: (value) => (value === null ? '—' : formatNumber(Number(value))),
  },
];

export function buildIndicatorRows(
  indicators: Indicators,
  level: Level,
  columns: Column[],
): TableRow[] {
  const rows: TableRow[] = [];
  if (level === 'municipality') {
    for (const muni of indicators.municipalities) {
      for (const year of indicators.years) {
        const row = getMunicipalityYear(indicators, muni.id, year);
        if (!row) continue;
        const values: Record<string, RowValue> = {};
        for (const column of columns) {
          values[column.key] = (row as unknown as Record<string, RowValue>)[column.key] ?? null;
        }
        rows.push({
          id: `${muni.id}-${year}`,
          areaId: muni.id,
          areaName: muni.name,
          regionName: getRegionNameForMunicipality(indicators, muni.id),
          year,
          values,
        });
      }
    }
  } else {
    for (const region of indicators.regions) {
      for (const year of indicators.years) {
        const published = getRegionYear(indicators, region.id, year);
        const od = getRegionOdYear(indicators, region.id, year);
        if (!published || !od) continue;
        const values: Record<string, RowValue> = {};
        for (const column of columns) {
          if (column.key in published) {
            values[column.key] = (published as unknown as Record<string, RowValue>)[column.key] ?? null;
          } else {
            values[column.key] = (od as unknown as Record<string, RowValue>)[column.key] ?? null;
          }
        }
        rows.push({
          id: `${region.id}-${year}`,
          areaId: region.id,
          areaName: region.name,
          year,
          values,
        });
      }
    }
  }
  return rows;
}

function compareValues(a: RowValue, b: RowValue): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'sl');
}

function csvEscape(value: RowValue): string {
  if (value === null) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function DataTable({ indicators, state, onStateChange }: DataTableProps) {
  const { level, year, metric } = state;
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'areaName',
    dir: 'asc',
  });
  const columns = useMemo(
    () => (level === 'municipality' ? municipalityColumns(indicators) : regionColumns(indicators)),
    [indicators, level],
  );
  const allRows = useMemo(
    () => buildIndicatorRows(indicators, level, columns),
    [indicators, level, columns],
  );
  const filteredRows = useMemo(() => {
    const needle = normaliseSearch(query);
    if (!needle) return allRows;
    return allRows.filter(
      (row) =>
        normaliseSearch(row.areaName).includes(needle) ||
        normaliseSearch(row.regionName ?? '').includes(needle),
    );
  }, [allRows, query]);

  const sortedRows = useMemo(() => {
    const direction = sort.dir === 'asc' ? 1 : -1;
    const sorted = [...filteredRows].sort((a, b) => {
      if (sort.key === 'areaName') {
        return (
          direction *
          (a.areaName.localeCompare(b.areaName, 'sl') ||
            a.areaId.localeCompare(b.areaId) ||
            a.year - b.year)
        );
      }
      if (sort.key === 'regionName') {
        return (
          direction *
          ((a.regionName ?? '').localeCompare(b.regionName ?? '', 'sl') ||
            a.areaName.localeCompare(b.areaName, 'sl') ||
            a.year - b.year)
        );
      }
      if (sort.key === 'year') {
        return direction * (a.year - b.year || a.areaName.localeCompare(b.areaName, 'sl'));
      }
      const av = a.values[sort.key] ?? null;
      const bv = b.values[sort.key] ?? null;
      return (
        direction *
        (compareValues(av, bv) ||
          a.areaName.localeCompare(b.areaName, 'sl') ||
          a.year - b.year)
      );
    });
    return sorted;
  }, [filteredRows, sort]);

  const handleSort = (key: string) => {
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'areaName' || key === 'regionName' ? 'asc' : 'desc' },
    );
  };

  const activeColumnKey =
    level === 'municipality'
      ? metric === 'index'
        ? 'migrationIndex'
        : metric === 'net'
          ? 'netJobBalance'
          : 'outsideSharePct'
      : metric === 'index'
        ? 'migrationIndex'
        : metric === 'net'
          ? 'netJobBalance'
          : 'outsideRegionSharePct';

  const downloadCsv = () => {
    const header = [
      ...(level === 'municipality' ? ['Area', 'Region', 'Year'] : ['Area', 'Year']),
      ...columns.map((column) => column.label),
    ];
    const lines = [header.map(csvEscape).join(',')];
    for (const row of allRows) {
      const cells: RowValue[] = [
        row.areaName,
        ...(level === 'municipality' ? [row.regionName ?? ''] : []),
        row.year,
        ...columns.map((column) => row.values[column.key] ?? null),
      ];
      lines.push(cells.map(csvEscape).join(','));
    }
    const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ioi-indicators-${level === 'municipality' ? 'municipalities' : 'regions'}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const sortLabel = (key: string, label: string) => {
    const active = sort.key === key;
    const indicator = active ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : '';
    return (
      <button
        type="button"
        className="table-sort-button"
        onClick={() => handleSort(key)}
        aria-label={`Sort by ${label}${active ? ` (${sort.dir === 'asc' ? 'ascending' : 'descending'})` : ''}`}
      >
        {label}
        {indicator}
      </button>
    );
  };

  return (
    <section className="data-table-section card" aria-labelledby="data-table-heading">
      <div className="section-heading-row">
        <div>
          <h2 id="data-table-heading">Cleaned indicator table</h2>
          <p className="chart-caption">
            All areas and all years, exact values. The active map measure column is highlighted;
            search by area or region and click column headers to sort. Undefined values are shown
            as “—” and left blank in CSV downloads.
          </p>
        </div>
        <button type="button" className="button-secondary" onClick={downloadCsv}>
          Download CSV
        </button>
      </div>
      <div className="table-controls">
        <SegmentedControl<Level>
          label="Geography"
          value={level}
          onChange={(nextLevel) => onStateChange({ ...state, level: nextLevel })}
          options={[
            { value: 'municipality', label: 'Municipalities' },
            { value: 'region', label: 'Statistical regions' },
          ]}
        />
        <YearSelect
          id="methods-table-year"
          label="Highlighted year"
          value={year}
          onChange={(nextYear) => onStateChange({ ...state, year: nextYear })}
        />
        <SegmentedControl<Metric>
          label="Highlighted metric"
          value={metric}
          onChange={(nextMetric) => onStateChange({ ...state, metric: nextMetric })}
          options={[
            { value: 'index', label: 'Migration index' },
            { value: 'net', label: 'Net job balance' },
            { value: 'outside', label: 'Outside share' },
          ]}
        />
        <label className="field-control" htmlFor="table-search">
          <span className="control-label">Search table</span>
          <input
            id="table-search"
            type="search"
            value={query}
            placeholder="Filter by area or region"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      <p className="list-summary" role="status" aria-live="polite">
        Showing {sortedRows.length} of {allRows.length} area-year rows for{' '}
        {level === 'municipality' ? 'municipalities' : 'statistical regions'}. Active metric:{' '}
        {metricLabel(metric, level)}; highlighted year: {year}.
      </p>
      <div className="table-scroll data-table-scroll">
        <table className="data-table">
          <caption>
            Cleaned indicator table, {level === 'municipality' ? 'municipalities' : 'statistical regions'}, 2019–2025
          </caption>
          <thead>
            <tr>
              <th scope="col" aria-sort={sort.key === 'areaName' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                {sortLabel('areaName', level === 'municipality' ? 'Municipality' : 'Region')}
              </th>
              {level === 'municipality' && (
                <th scope="col" aria-sort={sort.key === 'regionName' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  {sortLabel('regionName', 'Region')}
                </th>
              )}
              <th scope="col" aria-sort={sort.key === 'year' ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                {sortLabel('year', 'Year')}
              </th>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    sort.key === column.key
                      ? sort.dir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                  }
                  className={column.key === activeColumnKey ? 'is-active-metric' : ''}
                >
                  {sortLabel(column.key, column.label)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => (
              <tr key={row.id} className={row.year === year ? 'is-current-year' : ''}>
                <th scope="row">{row.areaName}</th>
                {level === 'municipality' && <td>{row.regionName}</td>}
                <td>{row.year}</td>
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={column.key === activeColumnKey ? 'is-active-metric' : ''}
                  >
                    {formatCell(row.values[column.key] ?? null, column.format)}
                  </td>
                ))}
              </tr>
            ))}
            {sortedRows.length === 0 && (
              <tr>
                <td colSpan={3 + columns.length}>No areas match “{query}”.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
