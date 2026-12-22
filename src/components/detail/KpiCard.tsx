import { InfoTip } from '../controls/InfoTip';

interface KpiCardProps {
  label: string;
  value: string;
  note?: string;
  info?: string;
  delta?: {
    text: string;
    tone?: 'positive' | 'negative' | 'neutral';
    label?: string;
  };
}

export function KpiCard({ label, value, note, info, delta }: KpiCardProps) {
  return (
    <article className="kpi-card">
      <div className="kpi-label-row">
        <h3 className="kpi-label">{label}</h3>
        {info && <InfoTip label={label}>{info}</InfoTip>}
      </div>
      <p className="kpi-value">{value}</p>
      {delta && (
        <p className={`kpi-delta kpi-delta--${delta.tone ?? 'neutral'}`}>
          {delta.text}
          {delta.label ? ` ${delta.label}` : ''}
        </p>
      )}
      {note && <p className="kpi-note">{note}</p>}
    </article>
  );
}
