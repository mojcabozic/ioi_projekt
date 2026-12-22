import type { Indicators, Level, Metric } from '../../data/types';
import {
  METRIC_INFO,
  areaTypeLabel,
  formatDelta,
  formatMetricValue,
  formatNumber,
  formatPercent,
  formatSignedCount,
  getAreaMetricValue,
  getAreaName,
  getChangeFromBaseline,
  getMunicipalityYear,
  getNationalMetricValue,
  getRegionNameForMunicipality,
  getRegionOdYear,
  getRegionYear,
  metricLabel,
} from '../../lib/format';
import type { FlowAdjacency } from '../../lib/flows';
import { KpiCard } from './KpiCard';
import { TrendChart } from './TrendChart';
import { NationalLinksList, TopFlowLists } from './TopFlowLists';
import { InfoTip } from '../controls/InfoTip';

interface DetailRailProps {
  indicators: Indicators;
  level: Level;
  year: number;
  metric: Metric;
  focusId: string | null;
  links: number;
  adjacency: FlowAdjacency | null;
  baselineAdjacency: FlowAdjacency | null;
  baselineLoading: boolean;
  flowsLoading: boolean;
  flowsError: string | null;
  hoveredKey: string | null;
  onHoverKey: (key: string | null) => void;
  onSelectArea: (id: string) => void;
  onBackNational: () => void;
  backTarget: { id: string; name: string } | null;
  onBack: () => void;
}

function deltaTone(delta: number | null): 'positive' | 'negative' | 'neutral' {
  if (delta === null || Math.abs(delta) < 1e-9) return 'neutral';
  return delta > 0 ? 'positive' : 'negative';
}

function HeadlineCard({
  indicators,
  level,
  year,
  metric,
  focusId,
}: {
  indicators: Indicators;
  level: Level;
  year: number;
  metric: Metric;
  focusId: string | null;
}) {
  const change = getChangeFromBaseline(indicators, level, focusId, year, metric, 2019);
  const label = metricLabel(metric, level);
  return (
    <div className="headline-card">
      <div className="headline-top">
        <span className="headline-label">
          {label} in {year}
        </span>
        <InfoTip label={label}>{METRIC_INFO[metric].description(level)}</InfoTip>
      </div>
      <p className="headline-value">{formatMetricValue(metric, change.current)}</p>
      <p className={`headline-change headline-change--${deltaTone(change.delta)}`}>
        {year === 2019
          ? 'Baseline year 2019'
          : `Change from 2019: ${formatDelta(metric, change.delta)}`}
      </p>
      {metric === 'index' && (
        <p className="headline-note">
          {change.current !== null && change.current >= 100
            ? 'More jobs located in the area than employed residents.'
            : change.current !== null
              ? 'Fewer jobs located in the area than employed residents.'
              : 'Value unavailable.'}
        </p>
      )}
    </div>
  );
}

function MunicipalityKpis({
  indicators,
  id,
  year,
  adjacency,
}: {
  indicators: Indicators;
  id: string;
  year: number;
  adjacency: FlowAdjacency | null;
}) {
  const row = getMunicipalityYear(indicators, id, year);
  if (!row) return <p className="empty-note">No indicators available for this municipality/year.</p>;
  const unknownIncoming = adjacency?.unknownByArea.get(id) ?? null;
  return (
    <div className="kpi-grid">
      <KpiCard
        label="Employed residents"
        value={formatNumber(row.residentsEmployed)}
        info="Employed residents (excluding farmers) living in the municipality: published CSV count R."
        note="People living in the municipality."
      />
      <KpiCard
        label="Jobs located there"
        value={formatNumber(row.workplaceEmployed)}
        info="Employed people (excluding farmers) whose workplace is in the municipality: published CSV count W."
        note="Workplaces in the municipality."
      />
      <KpiCard
        label="Net job balance"
        value={formatSignedCount(row.netJobBalance)}
        info="Jobs located in the municipality minus employed residents: W − R = I − O. Positive means more jobs than employed residents."
        note="W − R = I − O"
      />
      <KpiCard
        label="Migration index"
        value={formatMetricValue('index', row.migrationIndex)}
        info="Jobs located in the municipality per 100 employed residents: W ÷ R × 100. Published value; 100 means jobs equal employed residents."
        note="100 = jobs equal residents"
      />
      <KpiCard
        label="Share working locally"
        value={formatPercent(row.localSharePct)}
        info="Share of employed residents who live and work in the same municipality: S ÷ R × 100. Published value."
      />
      <KpiCard
        label="Share working outside"
        value={formatPercent(row.outsideSharePct)}
        info="Share of employed residents working outside their municipality of residence: O ÷ R × 100. Published value."
      />
      <KpiCard
        label="Incoming workers"
        value={formatNumber(row.workplaceInMigrants)}
        info="Workers whose workplace is in the municipality but who live elsewhere: W − S. This is an annual count of people, not paired links. It includes workers with unknown municipality of residence when present."
        note={
          unknownIncoming !== null && unknownIncoming > 0
            ? `Count of people, not links · includes ${formatNumber(unknownIncoming)} with unknown residence.`
            : 'Count of people, not paired links.'
        }
      />
      <KpiCard
        label="Residents working elsewhere"
        value={formatNumber(row.residentOutMigrants)}
        info="Employed residents whose workplace is outside their municipality of residence: R − S. This is an annual count of people, not paired links; their destinations come from official flow data separately."
        note="Count of people, not paired links."
      />
    </div>
  );
}

function RegionKpis({
  indicators,
  id,
  year,
}: {
  indicators: Indicators;
  id: string;
  year: number;
}) {
  const published = getRegionYear(indicators, id, year);
  const od = getRegionOdYear(indicators, id, year);
  if (!published || !od) {
    return <p className="empty-note">No indicators available for this region/year.</p>;
  }
  const knownIncoming = od.inMigrants - od.unknownResidenceWorkers;
  return (
    <div className="kpi-grid">
      <KpiCard
        label="Migration index"
        value={formatMetricValue('index', published.migrationIndex)}
        info="Published regional migration index: workplace workers in the region per 100 employed residents (W ÷ R × 100). 100 means jobs equal employed residents."
        note="Published regional value"
      />
      <KpiCard
        label="Outside-region share"
        value={formatPercent(published.outsideRegionSharePct)}
        info="Published share of employed residents working outside their statistical region of residence."
        note="Published regional value"
      />
      <KpiCard
        label="Inside-region share"
        value={formatPercent(published.insideRegionSharePct)}
        info="Published share of employed residents working inside their statistical region of residence."
        note="Published regional value"
      />
      <KpiCard
        label="Employed residents"
        value={formatNumber(od.residentsEmployed)}
        info="OD-derived employed residents living in the region (sum of flows from the region's municipalities to all destinations). Unknown-residence workers are not assigned to a region."
      />
      <KpiCard
        label="Workplace workers"
        value={formatNumber(od.workplaceEmployed)}
        info="OD-derived workers whose workplace is in the region, including workers with unknown municipality of residence."
      />
      <KpiCard
        label="Net job balance"
        value={formatSignedCount(od.netJobBalance)}
        info="Workplace workers minus employed residents for the region: W − R. Includes unknown-residence workers in workplaces; those workers are shown separately."
        note="OD-derived"
      />
      <KpiCard
        label="Within-region workers"
        value={formatNumber(od.sameRegion)}
        info="Workers who both live and work in the same statistical region (OD-derived, known municipality origins)."
      />
      <KpiCard
        label="Cross-region outgoing"
        value={formatNumber(od.outMigrants)}
        info="Residents of the region working in another region: employed residents minus within-region workers."
      />
      <KpiCard
        label="Cross-region incoming"
        value={formatNumber(od.inMigrants)}
        info={`Workers from another region or with unknown residence whose workplace is in the region: W − sameRegion. Includes ${formatNumber(od.unknownResidenceWorkers)} workers with unknown municipality of residence.`}
        note={`Includes ${formatNumber(knownIncoming)} known-origin cross-region workers plus ${formatNumber(od.unknownResidenceWorkers)} unknown-residence workers.`}
      />
      <KpiCard
        label="Unknown-residence workers"
        value={formatNumber(od.unknownResidenceWorkers)}
        info="Workers whose workplace is in the region but whose municipality of residence is unknown (source code 999). Shown separately and never mapped as an arc."
        note="Separate from known-origin flows"
      />
    </div>
  );
}

export function DetailRail({
  indicators,
  level,
  year,
  metric,
  focusId,
  links,
  adjacency,
  baselineAdjacency,
  baselineLoading,
  flowsLoading,
  flowsError,
  hoveredKey,
  onHoverKey,
  onSelectArea,
  onBackNational,
  backTarget,
  onBack,
}: DetailRailProps) {
  const areaName = focusId ? getAreaName(indicators, level, focusId) : 'Slovenia';
  const scopeLabel =
    level === 'municipality' ? 'municipality scope' : 'statistical-region scope';
  const national = getChangeFromBaseline(indicators, level, null, year, metric, 2019);
  const nationalRowMuni = indicators.nationalByMunicipalityScope[String(year)];
  const nationalRowRegion = indicators.nationalByRegionScope[String(year)];

  return (
    <aside className="detail-rail" aria-label="Selected area details">
      {focusId ? (
        <div className="detail-header card">
          <div className="detail-title-row">
            <div>
              <p className="eyebrow">{areaTypeLabel(level)}</p>
              <h2>{areaName}</h2>
              {level === 'municipality' && (
                <p className="detail-subtitle">
                  Statistical region: {getRegionNameForMunicipality(indicators, focusId)}
                </p>
              )}
            </div>
            <div className="focus-actions">
              {backTarget && (
                <button type="button" className="button-secondary" onClick={onBack}>
                  ← Back to {backTarget.name}
                </button>
              )}
              <button type="button" className="button-secondary" onClick={onBackNational}>
                Back to national view
              </button>
            </div>
          </div>
          <HeadlineCard
            indicators={indicators}
            level={level}
            year={year}
            metric={metric}
            focusId={focusId}
          />
        </div>
      ) : (
        <div className="detail-header card">
          <div className="detail-title-row">
            <div>
              <p className="eyebrow">National overview · {scopeLabel}</p>
              <h2>Slovenia</h2>
              <p className="detail-subtitle">
                {level === 'municipality'
                  ? 'Municipality-scope national row (outside-municipality figures).'
                  : 'Statistical-region-scope national row (outside-region figures).'}
              </p>
            </div>
          </div>
          <HeadlineCard
            indicators={indicators}
            level={level}
            year={year}
            metric={metric}
            focusId={null}
          />
        </div>
      )}

      {focusId ? (
        <>
          {level === 'municipality' ? (
            <section className="detail-section" aria-labelledby="kpi-heading">
              <h3 id="kpi-heading" className="detail-section-title">
                Key figures · {year}
              </h3>
              <MunicipalityKpis indicators={indicators} id={focusId} year={year} adjacency={adjacency} />
            </section>
          ) : (
            <section className="detail-section" aria-labelledby="kpi-heading">
              <h3 id="kpi-heading" className="detail-section-title">
                Key figures · {year}
              </h3>
              <RegionKpis indicators={indicators} id={focusId} year={year} />
            </section>
          )}
          <TrendChart
            indicators={indicators}
            level={level}
            focusId={focusId}
            metric={metric}
            year={year}
          />
          {flowsError ? (
            <div className="inline-error card" role="alert">
              <p>
                Workplace link lists are unavailable because the flow file could not be loaded
                ({flowsError}). The map and indicator cards remain usable.
              </p>
            </div>
          ) : flowsLoading && !adjacency ? (
            <div className="inline-loading card" role="status">
              Loading {year} workplace link lists…
            </div>
          ) : adjacency ? (
            <TopFlowLists
              indicators={indicators}
              level={level}
              year={year}
              focusId={focusId}
              adjacency={adjacency}
              baselineAdjacency={baselineAdjacency}
              baselineLoading={baselineLoading}
              limit={links}
              hoveredKey={hoveredKey}
              onHoverKey={onHoverKey}
              onSelectArea={onSelectArea}
            />
          ) : null}
        </>
      ) : (
        <>
          <section className="detail-section" aria-labelledby="national-kpi-heading">
            <h3 id="national-kpi-heading" className="detail-section-title">
              National summary · {year} · {scopeLabel}
            </h3>
            <div className="kpi-grid kpi-grid--national">
              {level === 'municipality' && nationalRowMuni ? (
                <>
                  <KpiCard
                    label="Employed residents"
                    value={formatNumber(nationalRowMuni.residentsEmployed)}
                    info="National municipality-scope row: employed residents excluding farmers, including Neznano (unknown residence)."
                  />
                  <KpiCard
                    label="Jobs located in Slovenia"
                    value={formatNumber(nationalRowMuni.workplaceEmployed)}
                    info="National municipality-scope row: employed people whose workplace is in a Slovenian municipality."
                  />
                  <KpiCard
                    label="Local workers"
                    value={formatNumber(nationalRowMuni.sameMunicipality)}
                    info="National municipality-scope row: people who live and work in the same municipality."
                  />
                  <KpiCard
                    label="Residents working outside municipality"
                    value={formatNumber(nationalRowMuni.residentOutMigrants)}
                    info="National municipality-scope row: out-migrants by municipality of residence, including the Neznano unknown-residence row."
                  />
                </>
              ) : nationalRowRegion ? (
                <>
                  <KpiCard
                    label="Migration index"
                    value={formatMetricValue('index', nationalRowRegion.migrationIndex)}
                    info="National statistical-region-scope row: published migration index (100 for Slovenia)."
                  />
                  <KpiCard
                    label="Outside-region share"
                    value={formatPercent(nationalRowRegion.outsideRegionSharePct)}
                    info="National statistical-region-scope row: share of employed residents working outside their statistical region."
                  />
                  <KpiCard
                    label="Inside-region share"
                    value={formatPercent(nationalRowRegion.insideRegionSharePct)}
                    info="National statistical-region-scope row: share of employed residents working inside their statistical region."
                  />
                  <KpiCard
                    label="Unknown-residence workers"
                    value={formatNumber(indicators.unknownResidenceSeries[String(year)]?.residentsEmployed)}
                    info="Workers with unknown municipality of residence recorded as out-migrants; handled separately from known-origin region flows."
                  />
                </>
              ) : null}
            </div>
          </section>
          <TrendChart
            indicators={indicators}
            level={level}
            focusId={null}
            metric={metric}
            year={year}
          />
          {flowsError ? (
            <div className="inline-error card" role="alert">
              <p>
                Strongest national links are unavailable because the flow file could not be loaded
                ({flowsError}). The map and indicators remain usable.
              </p>
            </div>
          ) : flowsLoading && !adjacency ? (
            <div className="inline-loading card" role="status">
              Loading {year} strongest national links…
            </div>
          ) : adjacency ? (
            <NationalLinksList
              indicators={indicators}
              level={level}
              year={year}
              adjacency={adjacency}
              baselineAdjacency={baselineAdjacency}
              baselineLoading={baselineLoading}
              limit={links}
              hoveredKey={hoveredKey}
              onHoverKey={onHoverKey}
              onSelectArea={onSelectArea}
            />
          ) : null}
          <p className="method-note">
            National figure for {metricLabel(metric, level)}: {formatMetricValue(metric, national.current)}{' '}
            in {year} ({formatDelta(metric, national.delta)} since 2019). Municipality-scope and
            region-scope national rows are never mixed.
          </p>
        </>
      )}
    </aside>
  );
}
