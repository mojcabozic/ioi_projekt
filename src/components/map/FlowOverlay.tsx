import { useEffect, useMemo, useState } from 'react';
import type { Indicators, Level } from '../../data/types';
import {
  INCOMING_COLOR,
  OUTGOING_COLOR,
  flowWidthForCount,
} from '../../lib/scales';
import {
  UNKNOWN_ORIGIN_ID,
  formatNumber,
  formatShare,
  getAreaName,
  getMunicipalityYear,
  getRegionOdYear,
} from '../../lib/format';
import { buildArcGeometry, projectLonLat, type GeoLayer } from '../../lib/geo';
import type { FlowLink } from '../../lib/flows';
import { MAP_HEIGHT, MAP_WIDTH } from '../../lib/geo';

interface FlowOverlayProps {
  links: FlowLink[];
  indicators: Indicators;
  level: Level;
  year: number;
  focusId: string | null;
  geoLayer: GeoLayer;
  pointsById: Map<string, [number, number]>;
  highlightedKey: string | null;
  onHoverLink: (link: FlowLink | null) => void;
  svgIdPrefix: string;
}

function originOutTotal(indicators: Indicators, level: Level, originId: string, year: number): number | null {
  if (originId === UNKNOWN_ORIGIN_ID) return null;
  if (level === 'municipality') {
    return getMunicipalityYear(indicators, originId, year)?.residentOutMigrants ?? null;
  }
  return getRegionOdYear(indicators, originId, year)?.outMigrants ?? null;
}

export function flowTooltipText(
  indicators: Indicators,
  level: Level,
  year: number,
  link: Pick<FlowLink, 'originId' | 'destinationId' | 'count'>,
): string {
  const originName = getAreaName(indicators, level, link.originId);
  const destinationName = getAreaName(indicators, level, link.destinationId);
  const base = `Residents of ${originName} working in ${destinationName}: ${formatNumber(link.count)}`;
  const total = originOutTotal(indicators, level, link.originId, year);
  if (total && total > 0) {
    return `${base} (${formatShare(link.count, total)} of ${originName}'s out-migrants)`;
  }
  return base;
}

function flowLinkColor(
  link: Pick<FlowLink, 'originId' | 'destinationId'>,
  focusId: string | null,
): string {
  if (!focusId) return '#17324D';
  if (link.originId === focusId) return OUTGOING_COLOR;
  if (link.destinationId === focusId) return INCOMING_COLOR;
  return '#17324D';
}

interface ArcRender {
  key: string;
  link: FlowLink;
  d: string;
  anchor: [number, number];
  color: string;
  width: number;
  tooltip: string;
}

export function FlowOverlay({
  links,
  indicators,
  level,
  year,
  focusId,
  geoLayer,
  pointsById,
  highlightedKey,
  onHoverLink,
  svgIdPrefix,
}: FlowOverlayProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  useEffect(() => {
    setHoveredKey(null);
    setPinnedKey(null);
  }, [links, year, level, focusId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPinnedKey(null);
        setHoveredKey(null);
        onHoverLink(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onHoverLink]);

  const arcs = useMemo<ArcRender[]>(() => {
    const projected = new Map<string, [number, number]>();
    for (const [id, lonLat] of pointsById.entries()) {
      projected.set(id, projectLonLat(geoLayer.projection, lonLat));
    }
    const result: ArcRender[] = [];
    for (const link of links) {
      const start = projected.get(link.originId);
      const end = projected.get(link.destinationId);
      if (!start || !end) continue;
      const geometry = buildArcGeometry(start, end, 1);
      if (!geometry.d) continue;
      const key = `${link.originId}>${link.destinationId}`;
      result.push({
        key,
        link,
        d: geometry.d,
        anchor: geometry.anchor,
        color: flowLinkColor(link, focusId),
        width: flowWidthForCount(link.count),
        tooltip: flowTooltipText(indicators, level, year, link),
      });
    }
    return result;
  }, [links, pointsById, geoLayer, indicators, level, year, focusId]);

  const activeTooltipKey = hoveredKey ?? pinnedKey;
  const activeArc = arcs.find((arc) => arc.key === activeTooltipKey) ?? null;
  const focusKey = hoveredKey ?? pinnedKey ?? highlightedKey;
  const focusedArc = focusKey ? arcs.find((arc) => arc.key === focusKey) : null;
  // While an arc is hovered or pinned, remove every other arc so the connection
  // itself is the only thing being read on the map.
  const arcsToRender = focusedArc ? [focusedArc] : arcs;

  const markerColors: Record<string, { color: string; id: string }> = {
    out: { color: OUTGOING_COLOR, id: `${svgIdPrefix}-arrow-out` },
    in: { color: INCOMING_COLOR, id: `${svgIdPrefix}-arrow-in` },
    neutral: { color: '#17324D', id: `${svgIdPrefix}-arrow-neutral` },
  };
  const markerForColor = (color: string) =>
    color === OUTGOING_COLOR
      ? markerColors.out.id
      : color === INCOMING_COLOR
        ? markerColors.in.id
        : markerColors.neutral.id;

  return (
    <g className="flow-overlay" data-testid="flow-overlay">
      <defs>
        {Object.values(markerColors).map(({ color, id }) => (
          <marker
            key={id}
            id={id}
            viewBox="0 0 10 10"
            refX="9.2"
            refY="5"
            markerWidth="10"
            markerHeight="10"
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path d="M 0 0.8 L 10 5 L 0 9.2 Z" fill={color} />
          </marker>
        ))}
      </defs>
      {arcsToRender.map((arc) => {
        const isHighlighted =
          arc.key === highlightedKey || arc.key === hoveredKey || arc.key === pinnedKey;
        return (
          <g key={arc.key} className={`flow-arc-group ${isHighlighted ? 'is-highlighted' : ''}`}>
            <path
              d={arc.d}
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity={0.92}
              strokeWidth={arc.width + 3.2}
              strokeLinecap="round"
              pointerEvents="none"
            />
            <path
              data-testid="flow-arc"
              data-origin={arc.link.originId}
              data-destination={arc.link.destinationId}
              data-count={arc.link.count}
              data-flow-key={arc.key}
              d={arc.d}
              fill="none"
              stroke={arc.color}
              strokeWidth={arc.width + (isHighlighted ? 1.2 : 0)}
              strokeOpacity={isHighlighted || !highlightedKey ? 0.95 : 0.8}
              strokeLinecap="round"
              markerEnd={`url(#${markerForColor(arc.color)})`}
              tabIndex={0}
              role="button"
              aria-pressed={pinnedKey === arc.key}
              aria-label={arc.tooltip}
              className="flow-arc"
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => {
                setHoveredKey(arc.key);
                onHoverLink(arc.link);
              }}
              onMouseLeave={() => {
                setHoveredKey(null);
                if (!pinnedKey) onHoverLink(null);
              }}
              onFocus={() => {
                setHoveredKey(arc.key);
                onHoverLink(arc.link);
              }}
              onBlur={() => {
                if (pinnedKey !== arc.key) setHoveredKey(null);
                if (!pinnedKey || pinnedKey !== arc.key) onHoverLink(null);
              }}
              onClick={(event) => {
                event.stopPropagation();
                setPinnedKey((current) => (current === arc.key ? null : arc.key));
                onHoverLink(arc.link);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  setPinnedKey((current) => (current === arc.key ? null : arc.key));
                } else if (event.key === 'Escape') {
                  setPinnedKey(null);
                  setHoveredKey(null);
                  onHoverLink(null);
                }
              }}
            />
          </g>
        );
      })}
      {activeArc && (
        <foreignObject
          x={0}
          y={0}
          width={MAP_WIDTH}
          height={MAP_HEIGHT}
          pointerEvents="none"
        >
          <div
            className="svg-tooltip-layer svg-tooltip-layer--fixed"
            style={{
              position: 'absolute',
              left: '14px',
              top: '14px',
            }}
          >
            <div
              className="map-tooltip flow-tooltip"
              role="status"
              data-testid="flow-tooltip"
            >
              <p>{activeArc.tooltip}</p>
              {pinnedKey === activeArc.key && (
                <span className="tooltip-hint">Pinned · press Esc to dismiss</span>
              )}
            </div>
          </div>
        </foreignObject>
      )}
    </g>
  );
}
