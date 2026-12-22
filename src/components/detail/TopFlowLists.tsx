import type { Indicators, Level } from '../../data/types';
import {
  UNKNOWN_ORIGIN_ID,
  formatNumber,
  formatShare,
  formatSignedCount,
  getAreaName,
  getMunicipalityYear,
  getRegionOdYear,
} from '../../lib/format';
import type { FlowAdjacency, FlowLink } from '../../lib/flows';
import { getLinkCount, pairKey } from '../../lib/flows';
import { InfoTip } from '../controls/InfoTip';

interface TopFlowListsProps {
  indicators: Indicators;
  level: Level;
  year: number;
  focusId: string;
  adjacency: FlowAdjacency;
  baselineAdjacency: FlowAdjacency | null;
  baselineLoading: boolean;
  limit: number;
  hoveredKey: string | null;
  onHoverKey: (key: string | null) => void;
  onSelectArea: (id: string) => void;
}

function rowDelta(
  baselineAdjacency: FlowAdjacency | null,
  link: FlowLink,
  year: number,
): number | null {
  if (year === 2019) return 0;
  if (!baselineAdjacency) return null;
  const previous = getLinkCount(baselineAdjacency, link.originId, link.destinationId);
  if (previous === null) return null;
  return link.count - previous;
}

function FlowListRows({
  rows,
  kind,
  total,
  baselineAdjacency,
  year,
  hoveredKey,
  onHoverKey,
  onSelectArea,
}: {
  rows: FlowLink[];
  kind: 'out' | 'in';
  total: number;
  baselineAdjacency: FlowAdjacency | null;
  year: number;
  hoveredKey: string | null;
  onHoverKey: (key: string | null) => void;
  onSelectArea: (id: string) => void;
}) {
  return (
    <ul className="flow-list">
      {rows.map((link) => {
        const key = pairKey(link.originId, link.destinationId);
        const isOutgoing = kind === 'out';
        const isUnknown = link.isUnknownOrigin;
        const counterpartId = isUnknown ? null : isOutgoing ? link.destinationId : link.originId;
        const counterpartName = isUnknown
          ? link.originName
          : isOutgoing
            ? link.destinationName
            : link.originName;
        const delta = rowDelta(baselineAdjacency, link, year);
        const isHighlighted = hoveredKey === key;
        return (
          <li
            key={key}
            className={`flow-list-row ${isHighlighted ? 'is-highlighted' : ''} ${
              isUnknown ? 'is-unknown' : ''
            }`}
            onMouseEnter={() => onHoverKey(key)}
            onMouseLeave={() => onHoverKey(null)}
          >
            <div className="flow-list-main">
              {counterpartId && !isUnknown ? (
                <button
                  type="button"
                  className="link-button flow-list-name"
                  onClick={() => onSelectArea(counterpartId)}
                  onFocus={() => onHoverKey(key)}
                  onBlur={() => onHoverKey(null)}
                >
                  {counterpartName}
                </button>
              ) : (
                <span className="flow-list-name flow-list-name--unknown">
                  {counterpartName}
                  <span className="badge-unknown">not mapped</span>
                </span>
              )}
              {isUnknown && (
                <InfoTip label="Unknown municipality of residence">
                  These workers have a workplace in the area but no known municipality of residence
                  in the source table. They are shown as a separate row and are included in the
                  incoming total, but never drawn as an arc.
                </InfoTip>
              )}
            </div>
            <div className="flow-list-metrics">
              <span className="flow-list-count" title={`Exact count: ${link.count}`}>
                {formatNumber(link.count)}
              </span>
              <span className="flow-list-share" title="Share of the area's total">
                {formatShare(link.count, total)}
              </span>
              <span
                className={`flow-list-delta ${
                  delta === null ? '' : delta > 0 ? 'delta-up' : delta < 0 ? 'delta-down' : ''
                }`}
                title={`Change since 2019${
                  delta === null ? ' (baseline year flows not available)' : ''
                }`}
              >
                {formatSignedCount(delta)}
              </span>
            </div>
            <span className="sr-only">
              {`${counterpartName}: ${link.count} workers, ${formatShare(link.count, total)} of total, change since 2019 ${formatSignedCount(delta)}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function TopFlowLists({
  indicators,
  level,
  year,
  focusId,
  adjacency,
  baselineAdjacency,
  baselineLoading,
  limit,
  hoveredKey,
  onHoverKey,
  onSelectArea,
}: TopFlowListsProps) {
  const outgoingAll = adjacency.outgoing.get(focusId) ?? [];
  const incomingAll = adjacency.incoming.get(focusId) ?? [];
  const outgoingTotal = outgoingAll.reduce((sum, link) => sum + link.count, 0);
  const incomingTotal = incomingAll.reduce((sum, link) => sum + link.count, 0);
  const outgoingRows = outgoingAll.slice(0, limit);
  const incomingBase = incomingAll.slice(0, limit);
  const unknownLink = incomingAll.find((link) => link.isUnknownOrigin) ?? null;
  const incomingRows =
    unknownLink && !incomingBase.some((link) => link.isUnknownOrigin)
      ? [...incomingBase, unknownLink]
      : incomingBase;

  const localWorkers =
    level === 'municipality'
      ? getMunicipalityYear(indicators, focusId, year)?.sameMunicipality ?? null
      : getRegionOdYear(indicators, focusId, year)?.sameRegion ?? null;
  const areaName = getAreaName(indicators, level, focusId);
  const unit = level === 'municipality' ? 'municipality' : 'region';

  return (
    <div className="top-flows">
      {localWorkers !== null && (
        <p className="callout-note">
          <strong>Works in the same {unit}:</strong> {formatNumber(localWorkers)} people live and
          work in the same {unit}. Same-area workers are not drawn as arcs.
        </p>
      )}
      <section className="flow-list-section" aria-labelledby="outgoing-list-heading">
        <div className="section-heading-row">
          <h3 id="outgoing-list-heading">Top outgoing destinations</h3>
          <InfoTip label="Outgoing destinations">
            Residents of {areaName} who work in another {unit}, grouped by workplace. Counts are
            annual counts of employed people, not daily trips. Change is the exact count difference
            since 2019.
          </InfoTip>
        </div>
        <p className="list-summary">
          Total out-migrants: <strong>{formatNumber(outgoingTotal)}</strong>
          {outgoingAll.length > outgoingRows.length
            ? ` · showing top ${outgoingRows.length} of ${outgoingAll.length} destinations`
            : ''}
          {baselineLoading && year !== 2019 ? ' · loading 2019 baseline…' : ''}
        </p>
        {outgoingRows.length > 0 ? (
          <FlowListRows
            rows={outgoingRows}
            kind="out"
            total={outgoingTotal}
            baselineAdjacency={baselineAdjacency}
            year={year}
            hoveredKey={hoveredKey}
            onHoverKey={onHoverKey}
            onSelectArea={onSelectArea}
          />
        ) : (
          <p className="empty-note">No recorded out-migrants working elsewhere in this year.</p>
        )}
      </section>

      <section className="flow-list-section" aria-labelledby="incoming-list-heading">
        <div className="section-heading-row">
          <h3 id="incoming-list-heading">Top incoming origins</h3>
          <InfoTip label="Incoming origins">
            Workers whose workplace is in {areaName}, grouped by municipality of residence. The
            total includes workers with unknown municipality of residence; those workers are shown
            as a separate non-selectable row and never mapped as an arc. Counts are annual counts of
            employed people, not daily trips.
          </InfoTip>
        </div>
        <p className="list-summary">
          Total incoming workers: <strong>{formatNumber(incomingTotal)}</strong>
          {incomingAll.length > incomingRows.length
            ? ` · showing top ${incomingRows.length} of ${incomingAll.length} origins (including unknown residence)`
            : ''}
          {baselineLoading && year !== 2019 ? ' · loading 2019 baseline…' : ''}
        </p>
        {incomingRows.length > 0 ? (
          <FlowListRows
            rows={incomingRows}
            kind="in"
            total={incomingTotal}
            baselineAdjacency={baselineAdjacency}
            year={year}
            hoveredKey={hoveredKey}
            onHoverKey={onHoverKey}
            onSelectArea={onSelectArea}
          />
        ) : (
          <p className="empty-note">No recorded incoming workers in this year.</p>
        )}
      </section>
      <p className="method-note">
        Incoming and outgoing cards and totals are counts of people published in the detailed CSV
        (and reconciled against official flows); they are not paired links. Lists show at least as
        many links as the map's Top N control.
      </p>
    </div>
  );
}

export function NationalLinksList({
  indicators,
  level,
  year,
  adjacency,
  baselineAdjacency,
  baselineLoading,
  limit,
  hoveredKey,
  onHoverKey,
  onSelectArea,
}: {
  indicators: Indicators;
  level: Level;
  year: number;
  adjacency: FlowAdjacency;
  baselineAdjacency: FlowAdjacency | null;
  baselineLoading: boolean;
  limit: number;
  hoveredKey: string | null;
  onHoverKey: (key: string | null) => void;
  onSelectArea: (id: string) => void;
}) {
  const rows = adjacency.allOffDiagonal.slice(0, limit);
  return (
    <section className="flow-list-section" aria-labelledby="national-links-heading">
      <div className="section-heading-row">
        <h3 id="national-links-heading">Strongest national links</h3>
        <InfoTip label="Strongest national links">
          The largest off-diagonal origin–destination flows in {year}. Click a place name to focus
          it and see its incoming and outgoing connections. Workers with unknown residence are not
          included here because they have no map location.
        </InfoTip>
      </div>
      <p className="list-summary">
        Top {rows.length} of {adjacency.allOffDiagonal.length} off-diagonal links
        {baselineLoading && year !== 2019 ? ' · loading 2019 baseline…' : ''}
      </p>
      {rows.length > 0 ? (
        <ul className="flow-list flow-list--national">
          {rows.map((link) => {
            const key = pairKey(link.originId, link.destinationId);
            const previous = baselineAdjacency
              ? getLinkCount(baselineAdjacency, link.originId, link.destinationId)
              : null;
            const delta =
              year === 2019
                ? 0
                : previous === null
                  ? null
                  : link.count - previous;
            return (
              <li
                key={key}
                className={`flow-list-row ${hoveredKey === key ? 'is-highlighted' : ''}`}
                onMouseEnter={() => onHoverKey(key)}
                onMouseLeave={() => onHoverKey(null)}
              >
                <div className="flow-list-main flow-list-pair">
                  <button
                    type="button"
                    className="link-button flow-list-name"
                    onClick={() => onSelectArea(link.originId)}
                    onFocus={() => onHoverKey(key)}
                    onBlur={() => onHoverKey(null)}
                  >
                    {link.originName}
                  </button>
                  <span aria-hidden="true">→</span>
                  <button
                    type="button"
                    className="link-button flow-list-name"
                    onClick={() => onSelectArea(link.destinationId)}
                    onFocus={() => onHoverKey(key)}
                    onBlur={() => onHoverKey(null)}
                  >
                    {link.destinationName}
                  </button>
                </div>
                <div className="flow-list-metrics">
                  <span className="flow-list-count">{formatNumber(link.count)}</span>
                  <span className="flow-list-delta">{formatSignedCount(delta)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="empty-note">No links are available for this selection.</p>
      )}
      <p className="method-note">
        Level: {level === 'municipality' ? 'municipalities' : 'statistical regions'}. Strongest
        national links exclude same-area workers and the unknown residence group.
      </p>
    </section>
  );
}
