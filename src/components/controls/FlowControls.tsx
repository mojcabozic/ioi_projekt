import type { Direction } from '../../data/types';
import { MAX_LINKS } from '../../lib/urlState';
import { SegmentedControl } from './SegmentedControl';

interface FlowControlsProps {
  focusId: string | null;
  direction: Direction;
  links: number;
  min: number;
  onDirection: (value: Direction) => void;
  onLinks: (value: number) => void;
  onMin: (value: number) => void;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  if (!/^-?\d+$/.test(raw.trim())) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function FlowControls({
  focusId,
  direction,
  links,
  min,
  onDirection,
  onLinks,
  onMin,
}: FlowControlsProps) {
  const directionDisabled = !focusId;
  return (
    <div className="flow-controls" aria-label="Flow overlay controls">
      <SegmentedControl<Direction>
        label="Direction"
        value={direction}
        onChange={onDirection}
        options={[
          {
            value: 'out',
            label: 'Outgoing',
            disabled: directionDisabled,
            title: directionDisabled ? 'Focus an area to filter by direction' : undefined,
          },
          {
            value: 'in',
            label: 'Incoming',
            disabled: directionDisabled,
            title: directionDisabled ? 'Focus an area to filter by direction' : undefined,
          },
          {
            value: 'both',
            label: 'Both',
            disabled: directionDisabled,
            title: directionDisabled ? 'Focus an area to filter by direction' : undefined,
          },
        ]}
      />
      <label className="field-control field-control--compact" htmlFor="flow-links-input">
        <span className="control-label">Top N links</span>
        <input
          id="flow-links-input"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_LINKS}
          value={links}
          onChange={(event) => onLinks(clampInt(event.target.value, 1, MAX_LINKS, links))}
        />
      </label>
      <label className="field-control field-control--compact" htmlFor="flow-min-input">
        <span className="control-label">Minimum count</span>
        <input
          id="flow-min-input"
          type="number"
          inputMode="numeric"
          min={0}
          step={10}
          value={min}
          onChange={(event) => onMin(clampInt(event.target.value, 0, 1000000, min))}
        />
      </label>
      {directionDisabled && (
        <p className="control-hint">
          At the national overview, the strongest off-diagonal links are shown. Focus an area to
          filter direction.
        </p>
      )}
    </div>
  );
}
