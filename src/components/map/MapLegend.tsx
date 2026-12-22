import type { MapScale } from '../../lib/scales';

interface MapLegendProps {
  scale: MapScale;
}

export function MapLegend({ scale }: MapLegendProps) {
  const gradient = `linear-gradient(to right, ${scale.gradientStops.join(', ')})`;
  return (
    <div className="map-legend card" aria-label={`${scale.legendTitle} legend`}>
      <div className="legend-heading">
        <strong>{scale.legendTitle}</strong>
        {scale.kind === 'diverging' && scale.midpoint !== undefined && (
          <span className="legend-midpoint">
            midpoint {scale.midpoint === 100 ? '100' : '0'}
          </span>
        )}
      </div>
      <div className="legend-bar" style={{ background: gradient }} />
      <div className="legend-ticks">
        {scale.ticks.map((tick) => (
          <span
            key={`${tick.value}-${tick.position}`}
            className="legend-tick"
            style={{ left: `${tick.position * 100}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>
      {scale.clipNote && <p className="legend-note">{scale.clipNote}</p>}
    </div>
  );
}
