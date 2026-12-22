import type { Direction, Level } from '../../data/types';
import { formatNumber } from '../../lib/format';
import {
  FLOW_WIDTH_LEGEND_COUNTS,
  INCOMING_COLOR,
  OUTGOING_COLOR,
  flowWidthForCount,
} from '../../lib/scales';

interface FlowLegendProps {
  level: Level;
  focusId: string | null;
  direction: Direction;
}

export function FlowLegend({ level, focusId, direction }: FlowLegendProps) {
  const showOut = focusId !== null && (direction === 'out' || direction === 'both');
  const showIn = focusId !== null && (direction === 'in' || direction === 'both');
  const showNational = focusId === null;
  return (
    <div className="flow-legend card" aria-label="Flow overlay legend">
      <div className="legend-heading">
        <strong>Workplace links</strong>
        <span className="legend-midpoint">fixed width scale, all years</span>
      </div>
      <div className="flow-direction-legend">
        {showNational && (
          <span className="flow-key">
            <span className="flow-key-arrow" aria-hidden="true">
              →
            </span>
            <span>Strongest links: residents of origin working in destination</span>
          </span>
        )}
        {showOut && (
          <span className="flow-key">
            <span
              className="flow-key-line"
              style={{ background: OUTGOING_COLOR }}
              aria-hidden="true"
            />
            <span>
              <strong>Outgoing</strong>: arrows start at the focused area
            </span>
          </span>
        )}
        {showIn && (
          <span className="flow-key">
            <span
              className="flow-key-line"
              style={{ background: INCOMING_COLOR }}
              aria-hidden="true"
            />
            <span>
              <strong>Incoming</strong>: arrows end at the focused area
            </span>
          </span>
        )}
      </div>
      <div className="flow-width-legend">
        {FLOW_WIDTH_LEGEND_COUNTS.map((count) => (
          <div className="flow-width-sample" key={count}>
            <svg
              width="68"
              height="18"
              viewBox="0 0 68 18"
              aria-hidden="true"
              focusable="false"
            >
              <line
                x1="2"
                y1="9"
                x2="62"
                y2="9"
                stroke="#17324D"
                strokeOpacity="0.14"
                strokeWidth={flowWidthForCount(count) + 2.5}
                strokeLinecap="round"
              />
              <line
                x1="2"
                y1="9"
                x2="62"
                y2="9"
                stroke="#17324D"
                strokeWidth={flowWidthForCount(count)}
                strokeLinecap="round"
              />
              <path d="M 60 3 L 67 9 L 60 15 Z" fill="#17324D" />
            </svg>
            <span>{formatNumber(count)}</span>
          </div>
        ))}
      </div>
      <p className="legend-note">
        Width uses a square-root scale of employee counts, fixed from 1 to 25,000 across years and
        both Compare panels. {level === 'municipality' ? 'Municipality' : 'Region'} links only;
        same-area workers are not drawn as arcs.
      </p>
    </div>
  );
}
