import { useMemo, useState } from 'react';
import type { Indicators, Level, Metric } from '../../data/types';
import {
  areaTypeLabel,
  formatMetricValue,
  getAreaName,
  getAreaMetricValue,
  getRegionNameForMunicipality,
  metricLabel,
} from '../../lib/format';
import { MAP_HEIGHT, MAP_WIDTH, projectLonLat, type GeoLayer } from '../../lib/geo';
import type { MapScale } from '../../lib/scales';
import type { FlowLink } from '../../lib/flows';
import { pairKey } from '../../lib/flows';
import { FlowOverlay } from './FlowOverlay';

interface MapPanelProps {
  indicators: Indicators;
  level: Level;
  year: number;
  metric: Metric;
  focusId: string | null;
  geoLayer: GeoLayer;
  scale: MapScale;
  pointsById: Map<string, [number, number]>;
  flowLinks: FlowLink[];
  flowsLoading: boolean;
  flowsError: string | null;
  onRetryFlows: () => void;
  onFocus: (id: string | null) => void;
  highlightedKey: string | null;
  onHoverLink: (link: FlowLink | null) => void;
  onRelaxFilters?: () => void;
  emptyFlowMessage?: string;
  title?: string;
  svgIdPrefix: string;
}

export function MapPanel({
  indicators,
  level,
  year,
  metric,
  focusId,
  geoLayer,
  scale,
  pointsById,
  flowLinks,
  flowsLoading,
  flowsError,
  onRetryFlows,
  onFocus,
  highlightedKey,
  onHoverLink,
  onRelaxFilters,
  emptyFlowMessage,
  title,
  svgIdPrefix,
}: MapPanelProps) {
  const [hoveredAreaId, setHoveredAreaId] = useState<string | null>(null);

  const projectedPoints = useMemo(() => {
    const map = new Map<string, [number, number]>();
    for (const [id, lonLat] of pointsById.entries()) {
      map.set(id, projectLonLat(geoLayer.projection, lonLat));
    }
    return map;
  }, [pointsById, geoLayer]);

  const connectedIds = useMemo(() => {
    const set = new Set<string>();
    if (focusId) set.add(focusId);
    for (const link of flowLinks) {
      set.add(link.originId);
      set.add(link.destinationId);
    }
    return set;
  }, [focusId, flowLinks]);

  const activeLink = useMemo(
    () =>
      highlightedKey
        ? flowLinks.find(
            (link) => pairKey(link.originId, link.destinationId) === highlightedKey,
          ) ?? null
        : null,
    [flowLinks, highlightedKey],
  );
  const activeEndpointIds = useMemo(
    () => (activeLink ? new Set([activeLink.originId, activeLink.destinationId]) : null),
    [activeLink],
  );

  const hoveredArea = hoveredAreaId ? indicators[level === 'municipality' ? 'municipalities' : 'regions'].find((area) => area.id === hoveredAreaId) : null;
  const hoveredValue = hoveredAreaId
    ? getAreaMetricValue(indicators, level, hoveredAreaId, year, metric)
    : null;
  const hoveredPoint = hoveredAreaId ? projectedPoints.get(hoveredAreaId) : null;

  const hasFocus = focusId !== null;
  const fadeNonConnected = hasFocus && flowLinks.length > 0;
  const titleId = `${svgIdPrefix}-map-title`;

  return (
    <div className="map-panel card">
      {title && (
        <div className="map-panel-heading">
          <h3>{title}</h3>
        </div>
      )}
      <div className="map-canvas">
        <svg
          className="slovenia-map"
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          role="group"
          aria-labelledby={titleId}
          data-testid={`map-svg-${svgIdPrefix}`}
        >
          <title id={titleId}>
            {`Map of Slovenia by ${level === 'municipality' ? 'municipality' : 'statistical region'}, ${metricLabel(metric, level)}, ${year}`}
          </title>
          <rect
            className="map-background"
            x="0"
            y="0"
            width={MAP_WIDTH}
            height={MAP_HEIGHT}
            onClick={() => onFocus(null)}
          />
          <g className="map-polygons">
            {geoLayer.features.map((feature) => {
              const id = String(
                feature.id ?? (feature.properties as Record<string, unknown> | null)?.id ?? '',
              );
              const d = geoLayer.pathById.get(id);
              if (!d) return null;
              const value = getAreaMetricValue(indicators, level, id, year, metric);
              const isFocused = id === focusId;
              const isHovered = id === hoveredAreaId;
              const isConnected = connectedIds.has(id);
              const isEndpoint = activeEndpointIds?.has(id) ?? false;
              const hasActiveLink = activeEndpointIds !== null;
              const baseFill = scale.colorForValue(value);
              // While an arc is hovered/pinned, only the two connected areas keep
              // their choropleth colour; every other area recedes to neutral grey.
              const fill = hasActiveLink
                ? isEndpoint
                  ? baseFill
                  : '#DAD5CB'
                : baseFill;
              const name = getAreaName(indicators, level, id);
              const opacity = hasActiveLink
                ? isEndpoint
                  ? 1
                  : 0.72
                : fadeNonConnected && !isConnected
                  ? 0.38
                  : 0.96;
              const strokeOpacity = hasActiveLink
                ? isEndpoint
                  ? 1
                  : 0.22
                : isFocused || isHovered
                  ? 0.95
                  : 0.7;
              const strokeWidth = hasActiveLink
                ? isEndpoint
                  ? 2.8
                  : 0.6
                : isFocused
                  ? 2.4
                  : isHovered
                    ? 1.7
                    : 0.9;
              return (
                <path
                  key={id}
                  d={d}
                  data-testid="map-area"
                  data-area-id={id}
                  data-area-name={name}
                  className={`map-area ${isFocused ? 'is-focused' : ''} ${isHovered ? 'is-hovered' : ''} ${isEndpoint ? 'is-flow-endpoint' : ''} ${hasActiveLink && !isEndpoint ? 'is-flow-muted' : ''}`}
                  fill={fill}
                  fillOpacity={opacity}
                  stroke="#17324D"
                  strokeOpacity={strokeOpacity}
                  strokeWidth={strokeWidth}
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    onFocus(id);
                  }}
                  onMouseEnter={() => setHoveredAreaId(id)}
                  onMouseLeave={() => setHoveredAreaId((current) => (current === id ? null : current))}
                >
                  <title>{`${name}: ${metricLabel(metric, level)} ${formatMetricValue(metric, value)} (${year})`}</title>
                </path>
              );
            })}
          </g>
          <FlowOverlay
            links={flowLinks}
            indicators={indicators}
            level={level}
            year={year}
            focusId={focusId}
            geoLayer={geoLayer}
            pointsById={pointsById}
            highlightedKey={highlightedKey}
            onHoverLink={onHoverLink}
            svgIdPrefix={svgIdPrefix}
          />
        </svg>

        {hoveredArea && hoveredPoint && (
          <div
            className="map-hover-tooltip"
            style={{
              left: `${(hoveredPoint[0] / MAP_WIDTH) * 100}%`,
              top: `${(hoveredPoint[1] / MAP_HEIGHT) * 100}%`,
            }}
          >
            <div className="map-tooltip" role="tooltip">
              <strong>{hoveredArea.name}</strong>
              <span>
                {areaTypeLabel(level)}
                {level === 'municipality'
                  ? ` · ${getRegionNameForMunicipality(indicators, hoveredArea.id)}`
                  : ''}
              </span>
              <p>
                {metricLabel(metric, level)}: <strong>{formatMetricValue(metric, hoveredValue)}</strong>{' '}
                ({year})
              </p>
              <span className="tooltip-hint">Click to focus</span>
            </div>
          </div>
        )}

        {flowsLoading && (
          <div className="map-status map-status--loading" role="status">
            Loading {year} workplace links…
          </div>
        )}
        {flowsError && (
          <div className="map-status map-status--error" role="alert">
            <p>Links could not be loaded: {flowsError}</p>
            <button type="button" className="button-secondary" onClick={onRetryFlows}>
              Retry links
            </button>
          </div>
        )}
        {!flowsLoading && !flowsError && flowLinks.length === 0 && emptyFlowMessage && (
          <div className="map-status map-status--empty" role="status">
            <p>{emptyFlowMessage}</p>
            {onRelaxFilters && (
              <button type="button" className="button-secondary" onClick={onRelaxFilters}>
                Relax filters
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
