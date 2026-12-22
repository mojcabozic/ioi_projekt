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
  DEFAULT_EXPLORE_STATE,
  serializeState,
  type ExploreState,
} from '../lib/urlState';
import {
  formatDelta,
  formatMetricValue,
  getAreaMetricValue,
  getAreaName,
  getChangeFromBaseline,
  getRegionNameForMunicipality,
  levelLabel,
  METRIC_INFO,
  metricLabel,
} from '../lib/format';
import { createGeoLayer } from '../lib/geo';
import { getMapScale } from '../lib/scales';
import { pairKey, selectFlowLinks } from '../lib/flows';
import type { FlowLink } from '../lib/flows';
import { SegmentedControl } from '../components/controls/SegmentedControl';
import { YearStepper } from '../components/controls/YearControl';
import { AreaCombobox } from '../components/controls/AreaCombobox';
import { FlowControls } from '../components/controls/FlowControls';
import { MapPanel } from '../components/map/MapPanel';
import { MapLegend } from '../components/map/MapLegend';
import { FlowLegend } from '../components/map/FlowLegend';
import { DetailRail } from '../components/detail/DetailRail';
import { RankingSection } from '../components/detail/RankingSection';
import { InfoTip } from '../components/controls/InfoTip';
import { InternalLink } from '../components/InternalLink';

interface ExploreViewProps {
  indicators: Indicators;
  crosswalk: Crosswalk;
  municipalitiesTopo: Topology;
  regionsTopo: Topology;
  state: ExploreState;
  onStateChange: (next: ExploreState) => void;
}

export function ExploreView({
  indicators,
  crosswalk,
  municipalitiesTopo,
  regionsTopo,
  state,
  onStateChange,
}: ExploreViewProps) {
  const { level, year, metric, focus: focusId, dir, links, min } = state;
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [backFocusId, setBackFocusId] = useState<string | null>(null);

  const currentFlows = useFlowAdjacency(year, level, indicators);
  const baselineYear = year === 2019 ? null : 2019;
  const baselineFlows = useFlowAdjacency(baselineYear, level, indicators);
  const baselineAdjacency =
    year === 2019 ? currentFlows.adjacency : baselineFlows.adjacency;
  const baselineLoading = year !== 2019 && baselineFlows.loading;
  const adjacency = currentFlows.adjacency;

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

  const selection = useMemo(
    () =>
      adjacency
        ? selectFlowLinks(adjacency, {
            focusId,
            direction: dir,
            links,
            minCount: min,
          })
        : null,
    [adjacency, focusId, dir, links, min],
  );

  useEffect(() => {
    setHoveredKey(null);
  }, [focusId, year, level, dir, links, min]);

  useEffect(() => {
    if (!backFocusId) return;
    if (!focusId || focusId === backFocusId) setBackFocusId(null);
  }, [focusId, backFocusId]);

  const updateState = useCallback(
    (partial: Partial<ExploreState>) => {
      onStateChange({ ...state, ...partial });
    },
    [state, onStateChange],
  );

  const handleLevelChange = (nextLevel: Level) => {
    if (nextLevel === level) return;
    let nextFocus = focusId;
    if (level === 'municipality' && nextLevel === 'region' && focusId) {
      const muni = indicators.municipalities.find((item) => item.id === focusId);
      nextFocus = muni?.regionId ?? null;
    } else if (level === 'region' && nextLevel === 'municipality') {
      nextFocus = null;
    }
    setBackFocusId(null);
    updateState({ level: nextLevel, focus: nextFocus });
  };

  const focusArea = (id: string | null, options?: { fromCounterpart?: boolean }) => {
    if (id === focusId) return;
    if (options?.fromCounterpart && focusId) {
      setBackFocusId(focusId);
    } else if (options?.fromCounterpart && !focusId) {
      setBackFocusId(null);
    } else if (!options?.fromCounterpart) {
      setBackFocusId(null);
    }
    updateState({ focus: id });
  };

  const handleSelectCounterpart = (id: string) => {
    focusArea(id, { fromCounterpart: true });
  };

  const handleReset = () => {
    setBackFocusId(null);
    setHoveredKey(null);
    onStateChange({ ...DEFAULT_EXPLORE_STATE });
  };

  const handleRelaxFilters = () => {
    updateState({ min: 0, links: Math.max(links, 12) });
  };

  const flowLinks: FlowLink[] = selection?.links ?? [];
  const emptyFlowMessage =
    selection && !currentFlows.loading && !currentFlows.error && flowLinks.length === 0
      ? min > 0
        ? 'No links above this threshold.'
        : 'No recorded links for this area and direction.'
      : undefined;

  const focusAreaName = focusId ? getAreaName(indicators, level, focusId) : null;
  const backTarget = backFocusId
    ? { id: backFocusId, name: getAreaName(indicators, level, backFocusId) }
    : null;
  const currentValue = focusId
    ? getAreaMetricValue(indicators, level, focusId, year, metric)
    : getChangeFromBaseline(indicators, level, null, year, metric, 2019).current;
  const change = getChangeFromBaseline(indicators, level, focusId, year, metric, 2019);
  const announcement = focusId
    ? `Focused ${focusAreaName}, ${level === 'municipality' ? 'municipality' : 'statistical region'}${level === 'municipality' ? ` in ${getRegionNameForMunicipality(indicators, focusId)}` : ''}, ${year}. ${metricLabel(metric, level)} ${formatMetricValue(metric, currentValue)}, change from 2019 ${formatDelta(metric, change.delta)}.`
    : `National overview for ${levelLabel(level)}, ${year}. ${metricLabel(metric, level)} ${formatMetricValue(metric, currentValue)}, change from 2019 ${formatDelta(metric, change.delta)}.`;

  const methodsHref = serializeState({
    view: 'methods',
    level,
    year,
    metric,
  });

  return (
    <div className="view view--explore">
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
      <section className="toolbar card" aria-label="Explore controls">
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
          <YearStepper
            label="Year"
            value={year}
            onChange={(nextYear) => updateState({ year: nextYear })}
          />
          <SegmentedControl<Metric>
            label="Map measure"
            value={metric}
            onChange={(nextMetric) => updateState({ metric: nextMetric })}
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
            onChange={(id) => {
              if (id) focusArea(id);
              else focusArea(null);
            }}
            placeholder={level === 'municipality' ? 'e.g. Kamnik' : 'e.g. Osrednjeslovenska'}
          />
          <button type="button" className="button-secondary reset-button" onClick={handleReset}>
            Reset
          </button>
        </div>
        <div className="toolbar-note-row">
          <p className="control-hint">
            {level === 'municipality'
              ? 'Annual counts of employed people (excluding farmers) by municipality of residence and workplace. Not daily trips or residential migration.'
              : 'Annual counts of employed people (excluding farmers) by statistical region of residence and workplace. Region measures refer to movement outside the region.'}
          </p>
          <span className="metric-help">
            <InfoTip label={metricLabel(metric, level)}>
              {METRIC_INFO[metric].description(level)}
            </InfoTip>
            <span>{METRIC_INFO[metric].description(level)}</span>
          </span>
        </div>
      </section>

      <div className="explore-grid">
        <div className="map-toolbar card grid-area-map-controls">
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
        <div className="grid-area-map">
          <MapPanel
            indicators={indicators}
            level={level}
            year={year}
            metric={metric}
            focusId={focusId}
            geoLayer={geoLayer}
            scale={mapScale}
            pointsById={pointsById}
            flowLinks={flowLinks}
            flowsLoading={currentFlows.loading}
            flowsError={currentFlows.error}
            onRetryFlows={currentFlows.retry}
            onFocus={(id) => focusArea(id)}
            highlightedKey={hoveredKey}
            onHoverLink={(link) =>
              setHoveredKey(link ? pairKey(link.originId, link.destinationId) : null)
            }
            onRelaxFilters={handleRelaxFilters}
            emptyFlowMessage={emptyFlowMessage}
            svgIdPrefix="explore"
          />
        </div>
        {selection && adjacency && !currentFlows.loading && !currentFlows.error && (
          <p className="flow-count-note grid-area-flow-note" role="status">
            Showing {flowLinks.length} of {selection.linksBeforeTopN} eligible known-origin links
            {focusId ? ` for ${focusAreaName}` : ' nationally'} in {year}
            {min > 0 ? ` with at least ${min} workers` : ''}.
            {focusId && selection.unknownIncoming && (dir === 'in' || dir === 'both')
              ? ` Unknown-residence workers (${selection.unknownIncoming.count.toLocaleString('en-US')}) are listed separately and not drawn as arcs.`
              : ''}
          </p>
        )}
        <div className="legends-row grid-area-legends">
          <MapLegend scale={mapScale} />
          <FlowLegend level={level} focusId={focusId} direction={dir} />
        </div>
        <DetailRail
          indicators={indicators}
          level={level}
          year={year}
          metric={metric}
          focusId={focusId}
          links={links}
          adjacency={adjacency}
          baselineAdjacency={baselineAdjacency}
          baselineLoading={baselineLoading}
          flowsLoading={currentFlows.loading}
          flowsError={currentFlows.error}
          hoveredKey={hoveredKey}
          onHoverKey={setHoveredKey}
          onSelectArea={handleSelectCounterpart}
          onBackNational={() => focusArea(null)}
          backTarget={backTarget}
          onBack={() => {
            if (backFocusId) {
              const target = backFocusId;
              setBackFocusId(null);
              updateState({ focus: target });
            }
          }}
        />
        <div className="grid-area-ranking">
          <RankingSection
            indicators={indicators}
            level={level}
            year={year}
            metric={metric}
            focusId={focusId}
            onFocus={(id) => focusArea(id)}
          />
        </div>
        <p className="method-note grid-area-note">
          Need exact values for every area and year?{' '}
          <InternalLink href={methodsHref} className="text-link">
            Open the full searchable table and methods
          </InternalLink>
          .
        </p>
      </div>
    </div>
  );
}
