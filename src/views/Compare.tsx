import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  Crosswalk,
  Indicators,
  Level,
  Metric,
  Topology,
} from '../data/types';
import { useFlowAdjacency } from '../data/useFlows';
import {
  DEFAULT_COMPARE_STATE,
  type CompareState,
} from '../lib/urlState';
import {
  formatDelta,
  formatMetricValue,
  formatNumber,
  formatPercent,
  formatSignedCount,
  getAreaMetricValue,
  getAreaName,
  getChangeFromBaseline,
  getMunicipalityYear,
  getRegionNameForMunicipality,
  getRegionOdYear,
  getRegionYear,
  metricLabel,
} from '../lib/format';
import { createGeoLayer } from '../lib/geo';
import { getMapScale } from '../lib/scales';
import {
  getLinkCount,
  pairKey,
  selectChangedLinks,
  selectCompareLinks,
  selectFlowLinks,
  type FlowLink,
} from '../lib/flows';
import { SegmentedControl } from '../components/controls/SegmentedControl';
import { YearSelect } from '../components/controls/YearControl';
import { AreaCombobox } from '../components/controls/AreaCombobox';
import { FlowControls } from '../components/controls/FlowControls';
import { MapPanel } from '../components/map/MapPanel';
import { MapLegend } from '../components/map/MapLegend';
import { FlowLegend } from '../components/map/FlowLegend';
import { VegaChart } from '../components/detail/VegaChart';
import {
  buildChangeRankingSpec,
  buildFlowCompareSpec,
  selectChangeRows,
  type ChangeRow,
} from '../lib/charts';
import { InfoTip } from '../components/controls/InfoTip';

interface CompareViewProps {
  indicators: Indicators;
  crosswalk: Crosswalk;
  municipalitiesTopo: Topology;
  regionsTopo: Topology;
  state: CompareState;
  onStateChange: (next: CompareState) => void;
}

interface CompareField {
  key: string;
  label: string;
  kind: 'count' | 'index' | 'percent';
  value: (id: string, year: number) => number | null;
}

function formatCompareValue(kind: CompareField['kind'], value: number | null): string {
  if (kind === 'count') return formatSignedCount(value);
  if (kind === 'index') return formatMetricValue('index', value);
  return formatPercent(value);
}

function formatCompareDelta(kind: CompareField['kind'], delta: number | null): string {
  if (delta === null) return '—';
  if (kind === 'count') return formatSignedCount(delta);
  if (kind === 'index') return formatDelta('index', delta);
  return formatDelta('outside', delta);
}

function compareFields(indicators: Indicators, level: Level): CompareField[] {
  if (level === 'municipality') {
    return [
      {
        key: 'residentsEmployed',
        label: 'Employed residents',
        kind: 'count',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.residentsEmployed ?? null,
      },
      {
        key: 'workplaceEmployed',
        label: 'Jobs located there',
        kind: 'count',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.workplaceEmployed ?? null,
      },
      {
        key: 'netJobBalance',
        label: 'Net job balance',
        kind: 'count',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.netJobBalance ?? null,
      },
      {
        key: 'migrationIndex',
        label: 'Migration index',
        kind: 'index',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.migrationIndex ?? null,
      },
      {
        key: 'localSharePct',
        label: 'Share working locally',
        kind: 'percent',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.localSharePct ?? null,
      },
      {
        key: 'outsideSharePct',
        label: 'Share working outside municipality',
        kind: 'percent',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.outsideSharePct ?? null,
      },
      {
        key: 'workplaceInMigrants',
        label: 'Incoming workers (people)',
        kind: 'count',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.workplaceInMigrants ?? null,
      },
      {
        key: 'residentOutMigrants',
        label: 'Residents working elsewhere (people)',
        kind: 'count',
        value: (id, year) => getMunicipalityYear(indicators, id, year)?.residentOutMigrants ?? null,
      },
    ];
  }
  return [
    {
      key: 'migrationIndex',
      label: 'Published migration index',
      kind: 'index',
      value: (id, year) => getRegionYear(indicators, id, year)?.migrationIndex ?? null,
    },
    {
      key: 'outsideRegionSharePct',
      label: 'Outside-region share',
      kind: 'percent',
      value: (id, year) => getRegionYear(indicators, id, year)?.outsideRegionSharePct ?? null,
    },
    {
      key: 'insideRegionSharePct',
      label: 'Inside-region share',
      kind: 'percent',
      value: (id, year) => getRegionYear(indicators, id, year)?.insideRegionSharePct ?? null,
    },
    {
      key: 'residentsEmployed',
      label: 'Employed residents (OD)',
      kind: 'count',
      value: (id, year) => getRegionOdYear(indicators, id, year)?.residentsEmployed ?? null,
    },
    {
      key: 'workplaceEmployed',
      label: 'Workplace workers (OD)',
      kind: 'count',
      value: (id, year) => getRegionOdYear(indicators, id, year)?.workplaceEmployed ?? null,
    },
    {
      key: 'netJobBalance',
      label: 'Net job balance (OD)',
      kind: 'count',
      value: (id, year) => getRegionOdYear(indicators, id, year)?.netJobBalance ?? null,
    },
    {
      key: 'sameRegion',
      label: 'Within-region workers',
      kind: 'count',
      value: (id, year) => getRegionOdYear(indicators, id, year)?.sameRegion ?? null,
    },
    {
      key: 'outMigrants',
      label: 'Cross-region outgoing',
      kind: 'count',
      value: (id, year) => getRegionOdYear(indicators, id, year)?.outMigrants ?? null,
    },
    {
      key: 'inMigrants',
      label: 'Cross-region incoming (incl. unknown)',
      kind: 'count',
      value: (id, year) => getRegionOdYear(indicators, id, year)?.inMigrants ?? null,
    },
    {
      key: 'unknownResidenceWorkers',
      label: 'Unknown-residence workers',
      kind: 'count',
      value: (id, year) =>
        getRegionOdYear(indicators, id, year)?.unknownResidenceWorkers ?? null,
    },
  ];
}

export default function CompareView({
  indicators,
  crosswalk,
  municipalitiesTopo,
  regionsTopo,
  state,
  onStateChange,
}: CompareViewProps) {
  const { level, from, to, metric, focus: focusId, dir, links, min } = state;
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const fromFlows = useFlowAdjacency(from, level, indicators);
  const toFlows = useFlowAdjacency(to, level, indicators);
  const baselineAdjacency = fromFlows.adjacency;
  const comparisonAdjacency = toFlows.adjacency;

  const geoLayer = useMemo(
    () =>
      createGeoLayer(
        level,
        level === 'municipality' ? municipalitiesTopo : regionsTopo,
      ),
    [level, municipalitiesTopo, regionsTopo],
  );
  const mapScale = useMemo(
    () => getMapScale(indicators, level, metric),
    [indicators, level, metric],
  );
  const pointsById = useMemo(() => {
    const map = new Map<string, [number, number]>();
    const areas = level === 'municipality' ? crosswalk.municipalities : crosswalk.regions;
    for (const area of areas) map.set(area.id, area.point);
    return map;
  }, [crosswalk, level]);
  const areas = useMemo(
    () => (level === 'municipality' ? indicators.municipalities : indicators.regions),
    [indicators, level],
  );

  const options = { focusId, direction: dir, links, minCount: min };
  const compareSelection = useMemo(
    () =>
      comparisonAdjacency && baselineAdjacency
        ? selectCompareLinks(comparisonAdjacency, baselineAdjacency, options)
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [comparisonAdjacency, baselineAdjacency, focusId, dir, links, min],
  );
  const comparisonFallbackSelection = useMemo(
    () => (comparisonAdjacency ? selectFlowLinks(comparisonAdjacency, options) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [comparisonAdjacency, focusId, dir, links, min],
  );

  const comparisonLinks: FlowLink[] = useMemo(() => {
    if (!comparisonAdjacency) return [];
    if (compareSelection) {
      return compareSelection.links
        .filter((link) => link.comparisonCount > 0)
        .map((link) => ({
          originId: link.originId,
          destinationId: link.destinationId,
          originName: link.originName,
          destinationName: link.destinationName,
          count: link.comparisonCount,
          isUnknownOrigin: false,
        }));
    }
    return comparisonFallbackSelection?.links ?? [];
  }, [comparisonAdjacency, compareSelection, comparisonFallbackSelection]);

  const baselineLinks: FlowLink[] = useMemo(() => {
    if (!compareSelection) return [];
    return compareSelection.links
      .filter((link) => link.baselineCount > 0)
      .map((link) => ({
        originId: link.originId,
        destinationId: link.destinationId,
        originName: link.originName,
        destinationName: link.destinationName,
        count: link.baselineCount,
        isUnknownOrigin: false,
      }));
  }, [compareSelection]);

  useEffect(() => {
    setHoveredKey(null);
  }, [focusId, level, from, to, metric, dir, links, min]);

  const updateState = useCallback(
    (partial: Partial<CompareState>) => onStateChange({ ...state, ...partial }),
    [state, onStateChange],
  );

  const handleLevelChange = (nextLevel: Level) => {
    if (nextLevel === level) return;
    let nextFocus = focusId;
    if (level === 'municipality' && nextLevel === 'region' && focusId) {
      nextFocus = indicators.municipalities.find((item) => item.id === focusId)?.regionId ?? null;
    } else if (level === 'region' && nextLevel === 'municipality') {
      nextFocus = null;
    }
    updateState({ level: nextLevel, focus: nextFocus });
  };

  const focusArea = (id: string | null) => {
    updateState({ focus: id });
  };

  const handleReset = () => {
    setHoveredKey(null);
    onStateChange({ ...DEFAULT_COMPARE_STATE });
  };

  const changeRows = useMemo<ChangeRow[]>(() => {
    const list = level === 'municipality' ? indicators.municipalities : indicators.regions;
    return list
      .map((area) => {
        const baseline = getAreaMetricValue(indicators, level, area.id, from, metric);
        const comparison = getAreaMetricValue(indicators, level, area.id, to, metric);
        const employedResidents =
          level === 'municipality'
            ? getMunicipalityYear(indicators, area.id, to)?.residentsEmployed ?? null
            : getRegionOdYear(indicators, area.id, to)?.residentsEmployed ?? null;
        return {
          id: area.id,
          name: area.name,
          baseline,
          comparison,
          delta: baseline !== null && comparison !== null ? comparison - baseline : null,
          employedResidents,
        };
      });
  }, [indicators, level, from, to, metric]);

  const changeSpec = useMemo(
    () =>
      buildChangeRankingSpec({
        rows: changeRows,
        from,
        to,
        metric,
        level,
        focusId,
      }),
    [changeRows, from, to, metric, level, focusId],
  );
  const topChangeRows = useMemo(() => selectChangeRows(changeRows, 8), [changeRows]);

  const flowCompareSpec = useMemo(
    () =>
      compareSelection && compareSelection.links.length > 0
        ? buildFlowCompareSpec({ links: compareSelection.links, from, to })
        : null,
    [compareSelection, from, to],
  );

  const changedNationalLinks = useMemo(() => {
    if (!baselineAdjacency || !comparisonAdjacency) return [];
    return selectChangedLinks(baselineAdjacency, comparisonAdjacency, 5);
  }, [baselineAdjacency, comparisonAdjacency]);

  const focusAreaName = focusId ? getAreaName(indicators, level, focusId) : null;
  const headline = getChangeFromBaseline(indicators, level, focusId, to, metric, from);
  const scopeLabel =
    level === 'municipality' ? 'municipality scope' : 'statistical-region scope';
  const fields = useMemo(() => compareFields(indicators, level), [indicators, level]);

  const unknownCompare =
    focusId && baselineAdjacency && comparisonAdjacency
      ? {
          baseline: getLinkCount(baselineAdjacency, '999', focusId) ?? 0,
          comparison: getLinkCount(comparisonAdjacency, '999', focusId) ?? 0,
        }
      : null;

  const emptyThresholdMessage =
    min > 0
      ? 'No links above this threshold.'
      : 'No recorded links for this area and direction.';
  const relax = () => updateState({ min: 0, links: Math.max(links, 12) });

  const baselineEmptyMessage =
    compareSelection && compareSelection.links.length > 0 && baselineLinks.length === 0
      ? `None of the selected comparison-year links are present in ${from} (shown as 0 / not present).`
      : comparisonFallbackSelection && comparisonFallbackSelection.links.length === 0
        ? emptyThresholdMessage
        : !comparisonFallbackSelection && !toFlows.loading && !toFlows.error
          ? undefined
          : undefined;
  const comparisonEmptyMessage =
    comparisonFallbackSelection && comparisonFallbackSelection.links.length === 0
      ? emptyThresholdMessage
      : undefined;

  const announcement = focusId
    ? `Comparing ${from} and ${to}, ${level === 'municipality' ? 'municipalities' : 'statistical regions'}, ${metricLabel(metric, level)}. Focused ${focusAreaName}: ${formatMetricValue(metric, headline.baseline)} in ${from} to ${formatMetricValue(metric, headline.current)} in ${to}, change ${formatDelta(metric, headline.delta)}.`
    : `Comparing ${from} and ${to}, ${level === 'municipality' ? 'municipalities' : 'statistical regions'}, ${metricLabel(metric, level)}. National ${scopeLabel}: ${formatMetricValue(metric, headline.baseline)} in ${from} to ${formatMetricValue(metric, headline.current)} in ${to}, change ${formatDelta(metric, headline.delta)}.`;

  const handleHoverLink = (link: FlowLink | null) =>
    setHoveredKey(link ? pairKey(link.originId, link.destinationId) : null);

  return (
    <div className="view view--compare">
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
      <section className="toolbar card" aria-label="Compare controls">
        <div className="toolbar-row">
          <SegmentedControl<Level>
            label="Geography"
            value={level}
            onChange={handleLevelChange}
            options={[
              { value: 'municipality', label: 'Municipalities' },
              { value: 'region', label: 'Statistical regions' },
            ]}
          />
          <YearSelect
            id="compare-from"
            label="Baseline year"
            value={from}
            onChange={(year) => updateState({ from: year })}
          />
          <YearSelect
            id="compare-to"
            label="Comparison year"
            value={to}
            onChange={(year) => updateState({ to: year })}
          />
          <SegmentedControl<Metric>
            label="Map measure"
            value={metric}
            onChange={(next) => updateState({ metric: next })}
            options={[
              { value: 'index', label: 'Migration index' },
              { value: 'net', label: 'Net job balance' },
              { value: 'outside', label: 'Outside share' },
            ]}
          />
          <AreaCombobox
            label={level === 'municipality' ? 'Search municipality' : 'Search region'}
            areas={areas}
            value={focusId}
            onChange={(id) => focusArea(id)}
            placeholder={level === 'municipality' ? 'e.g. Kamnik' : 'e.g. Osrednjeslovenska'}
          />
          <button type="button" className="button-secondary reset-button" onClick={handleReset}>
            Reset
          </button>
        </div>
        <div className="toolbar-note-row">
          <p className="control-hint">
            Shared fill scale and flow-width scale across both years. Annual workplace connections
            based on counts of employed people (excluding farmers); not daily trips or residential
            migration.
          </p>
        </div>
      </section>

      <div className="map-toolbar card">
        <FlowControls
          focusId={focusId}
          direction={dir}
          links={links}
          min={min}
          onDirection={(next) => updateState({ dir: next })}
          onLinks={(next) => updateState({ links: next })}
          onMin={(next) => updateState({ min: next })}
        />
      </div>

      <div className="compare-maps-grid">
        <MapPanel
          indicators={indicators}
          level={level}
          year={from}
          metric={metric}
          focusId={focusId}
          geoLayer={geoLayer}
          scale={mapScale}
          pointsById={pointsById}
          flowLinks={baselineLinks}
          flowsLoading={fromFlows.loading}
          flowsError={fromFlows.error}
          onRetryFlows={fromFlows.retry}
          onFocus={focusArea}
          highlightedKey={hoveredKey}
          onHoverLink={handleHoverLink}
          onRelaxFilters={baselineLinks.length === 0 ? relax : undefined}
          emptyFlowMessage={baselineEmptyMessage}
          title={`Baseline · ${from}`}
          svgIdPrefix="compare-baseline"
        />
        <MapPanel
          indicators={indicators}
          level={level}
          year={to}
          metric={metric}
          focusId={focusId}
          geoLayer={geoLayer}
          scale={mapScale}
          pointsById={pointsById}
          flowLinks={comparisonLinks}
          flowsLoading={toFlows.loading}
          flowsError={toFlows.error}
          onRetryFlows={toFlows.retry}
          onFocus={focusArea}
          highlightedKey={hoveredKey}
          onHoverLink={handleHoverLink}
          onRelaxFilters={comparisonLinks.length === 0 ? relax : undefined}
          emptyFlowMessage={comparisonEmptyMessage}
          title={`Comparison · ${to}`}
          svgIdPrefix="compare-comparison"
        />
      </div>

      <div className="legends-row">
        <MapLegend scale={mapScale} />
        <FlowLegend level={level} focusId={focusId} direction={dir} />
      </div>

      <p className="callout-note link-rule" role="note">
        <strong>Link set rule:</strong>{' '}
        {compareSelection?.rule ??
          'The top links are chosen from the comparison year using the current focus, direction and threshold; the same origin–destination pairs are then evaluated in both years. Pairs absent in a year are shown as 0 / not present, not dropped.'}
        {compareSelection && (
          <>
            {' '}
            Selected {compareSelection.links.length} pair
            {compareSelection.links.length === 1 ? '' : 's'}
            {compareSelection.absentInBaseline > 0
              ? `; ${compareSelection.absentInBaseline} absent in ${from}`
              : ''}
            .
          </>
        )}
      </p>

      <section className="compare-detail card" aria-labelledby="compare-detail-heading">
        <div className="section-heading-row">
          <h2 id="compare-detail-heading">
            {focusId ? `${focusAreaName}: ${from} vs ${to}` : `Slovenia overview: ${from} vs ${to}`}
          </h2>
          {focusId && (
            <button type="button" className="button-secondary" onClick={() => focusArea(null)}>
              Back to national view
            </button>
          )}
        </div>
        {focusId && level === 'municipality' && (
          <p className="detail-subtitle">
            Municipality · {getRegionNameForMunicipality(indicators, focusId)}
          </p>
        )}
        {focusId && level === 'region' && <p className="detail-subtitle">Statistical region</p>}
        <div className="compare-headline">
          <div>
            <span className="headline-label">{metricLabel(metric, level)}</span>
            <strong>{formatMetricValue(metric, headline.current)}</strong>
            <span> in {to}</span>
          </div>
          <div>
            <span>in {from}: </span>
            <strong>{formatMetricValue(metric, headline.baseline)}</strong>
          </div>
          <div>
            <span>change: </span>
            <strong>{formatDelta(metric, headline.delta)}</strong>
          </div>
        </div>
        {!focusId && (
          <p className="callout-note">
            National comparison uses the {scopeLabel} row; municipality-scope and region-scope
            national figures are kept separate.
          </p>
        )}
        {focusId ? (
          <div className="table-scroll">
            <table className="compact-table compare-table">
              <caption>
                {focusAreaName} key values and deltas, {from} vs {to}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Measure</th>
                  <th scope="col">{from}</th>
                  <th scope="col">{to}</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {fields.map((field) => {
                  const baseline = field.value(focusId, from);
                  const comparison = field.value(focusId, to);
                  const delta =
                    baseline !== null && comparison !== null ? comparison - baseline : null;
                  return (
                    <tr key={field.key}>
                      <th scope="row">{field.label}</th>
                      <td>{formatCompareValue(field.kind, baseline)}</td>
                      <td>{formatCompareValue(field.kind, comparison)}</td>
                      <td>{formatCompareDelta(field.kind, delta)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="list-summary">
            Active measure in {from}:{' '}
            <strong>{formatMetricValue(metric, headline.baseline)}</strong>. In {to}:{' '}
            <strong>{formatMetricValue(metric, headline.current)}</strong>. Change:{' '}
            <strong>{formatDelta(metric, headline.delta)}</strong>.
          </p>
        )}
      </section>

      {compareSelection && (
        <section className="compare-flows card" aria-labelledby="compare-flows-heading">
          <div className="section-heading-row">
            <h2 id="compare-flows-heading">Selected flows: {from} vs {to}</h2>
            <InfoTip label="Selected flows in both years">
              The same origin–destination pairs are drawn and listed in both years. A pair absent
              in one year is shown as 0 / not present and is not silently dropped. Exact counts are
              in the table; the chart shows paired bars.
            </InfoTip>
          </div>
          {compareSelection.links.length === 0 ? (
            <p className="empty-note">No links satisfy the current focus, direction and threshold.</p>
          ) : (
            <>
              {flowCompareSpec && (
                <VegaChart
                  spec={flowCompareSpec}
                  ariaLabel={`Selected workplace links with counts in ${from} and ${to}; exact values are in the table below.`}
                />
              )}
              <div className="table-scroll">
                <table className="compact-table">
                  <caption>
                    Selected origin–destination links, exact counts in {from} and {to}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Origin → destination</th>
                      <th scope="col">{from}</th>
                      <th scope="col">{to}</th>
                      <th scope="col">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareSelection.links.map((link) => (
                      <tr key={pairKey(link.originId, link.destinationId)}>
                        <th scope="row">
                          {link.originName} → {link.destinationName}
                        </th>
                        <td>
                          {link.baselinePresent ? formatNumber(link.baselineCount) : '0 (not present)'}
                        </td>
                        <td>
                          {link.comparisonPresent
                            ? formatNumber(link.comparisonCount)
                            : '0 (not present)'}
                        </td>
                        <td>{formatSignedCount(link.delta)}</td>
                      </tr>
                    ))}
                    {unknownCompare && (dir === 'in' || dir === 'both') && (
                      <tr className="unknown-compare-row">
                        <th scope="row">
                          Unknown municipality of residence{' '}
                          <span className="badge-unknown">not mapped</span>
                        </th>
                        <td>{formatNumber(unknownCompare.baseline)}</td>
                        <td>{formatNumber(unknownCompare.comparison)}</td>
                        <td>{formatSignedCount(unknownCompare.comparison - unknownCompare.baseline)}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {unknownCompare && (dir === 'in' || dir === 'both') && (
                <p className="method-note">
                  Workers with unknown municipality of residence are included in the incoming total
                  for {focusAreaName} but are never drawn as an arc or treated as a place.
                </p>
              )}
            </>
          )}
        </section>
      )}

      {!focusId && baselineAdjacency && comparisonAdjacency && (
        <section className="compare-flows card" aria-labelledby="changed-links-heading">
          <div className="section-heading-row">
            <h2 id="changed-links-heading">Top links that grew or shrank most</h2>
          </div>
          {changedNationalLinks.length > 0 ? (
            <div className="table-scroll">
              <table className="compact-table">
                <caption>
                  Off-diagonal links with the largest count changes, {from} to {to}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Origin → destination</th>
                    <th scope="col">{from}</th>
                    <th scope="col">{to}</th>
                    <th scope="col">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {changedNationalLinks.map((link) => (
                    <tr key={pairKey(link.originId, link.destinationId)}>
                      <th scope="row">
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => focusArea(link.originId)}
                        >
                          {link.originName}
                        </button>{' '}
                        →{' '}
                        <button
                          type="button"
                          className="link-button"
                          onClick={() => focusArea(link.destinationId)}
                        >
                          {link.destinationName}
                        </button>
                      </th>
                      <td>{formatNumber(link.baselineCount)}</td>
                      <td>{formatNumber(link.comparisonCount)}</td>
                      <td>{formatSignedCount(link.delta)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty-note">No off-diagonal links changed between these years.</p>
          )}
        </section>
      )}

      <section className="ranking-section card" aria-labelledby="change-ranking-heading">
        <div className="section-heading-row">
          <div>
            <h2 id="change-ranking-heading">Largest changes: {from} → {to}</h2>
            <p className="chart-caption">
              {metricLabel(metric, level)} change ({to} minus {from}); up to 8 largest increases
              and 8 largest decreases. Hover for baseline and comparison values; exact values are
              in the table below.
            </p>
          </div>
        </div>
        <VegaChart
          spec={changeSpec}
          ariaLabel={`Largest increases and decreases in ${metricLabel(metric, level)} between ${from} and ${to}. Exact values are in the table below.`}
          onDatumClick={(datum) => {
            if (typeof datum.id === 'string') focusArea(datum.id);
          }}
        />
        <details className="data-details">
          <summary>Show change values table ({topChangeRows.length} rows)</summary>
          <div className="table-scroll">
            <table className="compact-table">
              <caption>
                Largest {metricLabel(metric, level)} changes, {from} to {to}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Area</th>
                  <th scope="col">{from}</th>
                  <th scope="col">{to}</th>
                  <th scope="col">Change</th>
                  <th scope="col">Employed residents ({to})</th>
                </tr>
              </thead>
              <tbody>
                {topChangeRows.map((row) => (
                  <tr key={row.id} className={row.id === focusId ? 'is-highlighted-row' : ''}>
                    <th scope="row">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => focusArea(row.id)}
                      >
                        {row.name}
                      </button>
                    </th>
                    <td>{formatMetricValue(metric, row.baseline)}</td>
                    <td>{formatMetricValue(metric, row.comparison)}</td>
                    <td>{formatDelta(metric, row.delta)}</td>
                    <td>{row.employedResidents === null ? '—' : formatNumber(row.employedResidents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </div>
  );
}
