import { useEffect, useState, type ReactNode } from 'react';
import type { Indicators, Manifest, ValidationReport } from '../data/types';
import { loadManifest, loadValidationReport } from '../data/loaders';
import type { MethodsState } from '../lib/urlState';
import {
  formatMetricValue,
  formatNumber,
  formatPercent,
  METRIC_INFO,
} from '../lib/format';
import { DataTable } from '../components/table/DataTable';
import { InfoTip } from '../components/controls/InfoTip';

interface MethodsViewProps {
  indicators: Indicators;
  state: MethodsState;
  onStateChange: (next: MethodsState) => void;
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-link">
      {children}
    </a>
  );
}

export default function MethodsView({ indicators, state, onStateChange }: MethodsViewProps) {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadManifest()
      .then((value) => {
        if (!cancelled) setManifest(value);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setManifestError(error instanceof Error ? error.message : 'Manifest could not be loaded.');
        }
      });
    loadValidationReport()
      .then((value) => {
        if (!cancelled) setValidation(value);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setValidationError(
            error instanceof Error ? error.message : 'Validation report could not be loaded.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const sursSource = (manifest?.sources as Record<string, Record<string, unknown>> | undefined)
    ?.sursOriginDestination;
  const geohubSource = (manifest?.sources as Record<string, Record<string, unknown>> | undefined)
    ?.geohubCrosswalk;
  const geometrySource = (manifest?.sources as Record<string, Record<string, unknown>> | undefined)
    ?.geometry;
  const sursRetrieved =
    typeof sursSource?.retrievedAt === 'string'
      ? sursSource.retrievedAt
      : indicators.meta.retrievalDate;
  const geometryVersion =
    geometrySource &&
    typeof geometrySource.version === 'object' &&
    geometrySource.version !== null
      ? (geometrySource.version as Record<string, unknown>).maxValidOnDate
      : null;
  const geohubRetrieved =
    geohubSource &&
    typeof geohubSource.requests === 'object' &&
    geohubSource.requests !== null
      ? (() => {
          const requests = geohubSource.requests as Record<string, Record<string, unknown>>;
          const dates = Object.values(requests)
            .map((entry) => entry.retrievedAt)
            .filter((value): value is string => typeof value === 'string');
          return dates.length ? dates.sort()[dates.length - 1] : null;
        })()
      : null;

  const unknownYears = indicators.years.map((year) => ({
    year,
    row: indicators.unknownResidenceSeries[String(year)],
  }));
  const roundingCases = validation?.summary.roundingExceptionCases ?? [];

  return (
    <div className="view view--methods">
      <header className="methods-intro card">
        <p className="eyebrow">Data &amp; methods</p>
        <h1>What this dashboard measures</h1>
        <p className="lead">
          This dashboard explores <strong>annual workplace connections</strong> in Slovenia from
          2019 to 2025. Every count refers to employed people excluding farmers, recorded by
          municipality or statistical region of residence and workplace in an annual reference
          period. These are <strong>not daily trips, travel routes, or changes of residence</strong>.
        </p>
        <p>
          The supplied SURS CSV exports are the published reference for headline measures. They
          contain only totals per area and year—counts of employed residents, jobs located there,
          local workers and in/out-migrants—so they cannot tell us where a resident works or where
          an in-migrant comes from. Actual origin–destination pairs come exclusively from official
          SiStat table <code>0723405S</code>; every drawn arc is backed by a positive pair in that
          table.
        </p>
      </header>

      <section className="methods-section card" aria-labelledby="definitions-heading">
        <div className="section-heading-row">
          <h2 id="definitions-heading">Definitions and formulas</h2>
        </div>
        <dl className="definition-list">
          <div>
            <dt>R — Employed residents</dt>
            <dd>
              Employed people (excluding farmers) whose municipality of residence is the area.
              At the national municipality-scope row this includes the separate <em>Neznano</em>{' '}
              unknown-residence row.
            </dd>
          </div>
          <div>
            <dt>W — Jobs located there / workplace employed</dt>
            <dd>
              Employed people whose workplace is in the area, regardless of where they live.{' '}
              <code>W − S</code> is the published incoming-worker count.
            </dd>
          </div>
          <div>
            <dt>S — Same-municipality / local workers</dt>
            <dd>Employed people who live and work in the same municipality.</dd>
          </div>
          <div>
            <dt>O = R − S — Resident out-migrants</dt>
            <dd>
              Employed residents whose workplace is outside their municipality of residence. The
              supplied CSV gives only this total; it does not identify destinations.
            </dd>
          </div>
          <div>
            <dt>I = W − S — Incoming workers by workplace</dt>
            <dd>
              Workers whose workplace is in the area and whose residence is elsewhere. The
              published CSV count does not identify origins; official flows supply origins and
              include workers with unknown residence separately.
            </dd>
          </div>
          <div>
            <dt>Net job balance = W − R = I − O</dt>
            <dd>
              Positive means more jobs located in the area than employed residents; negative means
              more employed residents than jobs.
            </dd>
          </div>
          <div>
            <dt>Local share = S ÷ R × 100</dt>
            <dd>
              Published percentage of employed residents working in their municipality of
              residence. <code>Outside share = O ÷ R × 100</code> is the published complement; for
              statistical regions it is the share working outside the region.
            </dd>
          </div>
          <div>
            <dt>Migration index = W ÷ R × 100</dt>
            <dd>
              Jobs located in the area per 100 employed residents; 100 means jobs equal employed
              residents. Published values are preserved as published even where half rounding
              differs by 0.1 from recomputation.
            </dd>
          </div>
          <div>
            <dt>Regional measures and boundaries</dt>
            <dd>
              Same-named regional measures (outside-region share, inside-region share, regional
              migration index) refer to movement <strong>outside the statistical region</strong>,
              not outside a municipality. Regional OD aggregates are derived by mapping each
              municipality code to its statistical region and summing official flows. Unknown
              residence (<code>999</code>) remains separate: it is included in regional workplace
              workers/in-migrants where it contributes, but is never assigned to an origin region
              or drawn as an arc.
            </dd>
          </div>
        </dl>
        <p className="method-note">
          Municipal and regional definitions are never mixed in one card. Number formatting uses
          locale-aware thousands separators; undefined values display as “—”, never as zero.
        </p>
      </section>

      <section className="methods-section card" aria-labelledby="sources-heading">
        <div className="section-heading-row">
          <h2 id="sources-heading">Sources, coverage and attribution</h2>
          <InfoTip label="Source provenance">
            Exact API requests, retrieval timestamps, raw-file checksums and output checksums are
            recorded in <code>data/raw/fetch_log.json</code> and{' '}
            <code>public/data/manifest.json</code>. The browser reads only generated static files
            and never calls SURS or another external API at runtime.
          </InfoTip>
        </div>
        {(manifestError || validationError) && (
          <p className="inline-error" role="status">
            Some provenance metadata could not be loaded ({manifestError ?? validationError});
            showing the source summary from the indicators metadata.
          </p>
        )}
        <div className="source-grid">
          <article className="source-card">
            <h3>Supplied SURS CSV exports</h3>
            <p>
              Reference for published indicators: employed residents, jobs by workplace, local
              workers, in-migrants and out-migrants, shares and migration index.
            </p>
            <ul className="source-meta">
              <li>Coverage: 2019–2025; 212 municipalities, 12 statistical regions, SLOVENIJA and Neznano where applicable.</li>
              <li>Files: migracije_med_obcinami_2019_2025.csv, migracije_po_obcinah_2019_2025.csv, migracije_po_regijah_2019_2025.csv.</li>
              <li>Encoding: Windows-1250; only Spol - SKUPAJ (total sex) is available.</li>
              <li>Provider: Statistični urad Republike Slovenije (SURS). Licence: CC BY 4.0 / SURS reuse terms.</li>
              <li>
                <ExternalLink href="https://www.stat.si/StatWeb/en/Methods/Classifications">
                  SURS data reuse and classifications
                </ExternalLink>
              </li>
            </ul>
          </article>
          <article className="source-card">
            <h3>SiStat table 0723405S — official flows</h3>
            <p>
              Origin–destination counts by municipality of residence and municipality of workplace,
              total sex, 2019–2025. Supplies every non-zero flow pair, including same-municipality
              pairs and origin 999 (unknown residence).
            </p>
            <ul className="source-meta">
              <li>Coverage: 2019–2025; 212 municipalities plus unknown residence code 999.</li>
              <li>Retrieval date: {sursRetrieved ?? indicators.meta.retrievalDate ?? '—'}.</li>
              <li>Provider: SURS, SiStat PxWeb API v1 (json-stat2). Licence: CC BY 4.0 / SURS reuse terms.</li>
              <li>
                <ExternalLink href="https://pxweb.stat.si/SiStatData/api/v1/en/Data/0723405S.px">
                  SiStat PxWeb table 0723405S metadata
                </ExternalLink>
              </li>
            </ul>
          </article>
          <article className="source-card">
            <h3>Official geodata — GURS RPE</h3>
            <p>
              Municipality polygons from the supplied <code>Obcine-epsg4326.geojson</code> and
              official municipality → statistical-region membership attributes from the GURS RPE
              eUprava GH service.
            </p>
            <ul className="source-meta">
              <li>Coverage: 212 municipalities and 12 statistical regions in WGS84.</li>
              <li>
                Geometry dataset version (max valid-on date): {String(geometryVersion ?? '—')}; supplied locally.
              </li>
              <li>Region crosswalk retrieval date: {geohubRetrieved ?? '—'}.</li>
              <li>Provider: Geodetska uprava Republike Slovenije (GURS). Licence: CC BY 4.0.</li>
              <li>
                <ExternalLink href="https://podatki.gov.si/dataset/register-prostorskih-enot">
                  GURS Register prostorskih enot
                </ExternalLink>
              </li>
            </ul>
          </article>
        </div>
      </section>

      <section className="methods-section card" aria-labelledby="limitations-heading">
        <h2 id="limitations-heading">Known limitations</h2>
        <ul className="limitations-list">
          <li>
            <strong>Annual counts, not trips.</strong> A recorded workplace connection does not show
            how often someone commutes, the route taken, travel time, or whether they moved home.
          </li>
          <li>
            <strong>Unknown residence.</strong> <code>Neznano</code> is an unknown municipality of
            residence, not a place on the map. It is never a polygon or an arc origin. Its
            workplace/in-migrant counts are zero; its shares/index are undefined (
            <code>null</code>) except the supplied 2022 CSV publishes local share 0.0, which is
            preserved as published. It is included in totals through a distinct non-selectable
            row.
          </li>
          <li>
            <strong>Small-area variability.</strong> Small denominators can produce large rates and
            shifts; rankings and cards show employed-resident counts for size context and exact
            values remain in the table.
          </li>
          <li>
            <strong>Rounding exceptions.</strong> Published percentages and indices are preserved.
            Known half-rounding differences are listed explicitly in the validation report
            {validation ? (
              <>
                {' '}
                ({validation.summary.toleratedRoundingDifferences} tolerated,{' '}
                {validation.summary.unexplainedDiscrepancies} unexplained discrepancies):{' '}
                {roundingCases.length ? roundingCases.join('; ') : 'none'}.
              </>
            ) : (
              ' (Muta 2019, Vojnik 2021, Šmartno pri Litiji 2024, and complementary outside shares).'
            )}
          </li>
          <li>
            <strong>2020–2021 disruption.</strong> Pandemic-period labour-market changes may affect
            comparability across years; use the year comparison and exact counts rather than reading
            short-term change as a trend.
          </li>
          <li>
            <strong>Different geographic scopes.</strong> Municipality-scope figures (working
            outside a municipality) and region-scope figures (working outside a statistical region)
            are different measures and are never mixed. Regional boundaries are larger than
            municipal boundaries.
          </li>
          <li>
            <strong>Coverage.</strong> Only 2019–2025 and workplace connections within Slovenia are
            covered; cross-border commuting and sex breakdowns are out of scope.
          </li>
        </ul>
        <div className="section-heading-row">
          <h3>Neznano (unknown municipality of residence)</h3>
          <InfoTip label="Neznano series">
            These counts are part of the national municipality-scope totals but cannot be located
            on the map. The 2022 localSharePct is 0.0 in the supplied source; other undefined
            shares/index are shown as “—”.
          </InfoTip>
        </div>
        <div className="table-scroll">
          <table className="compact-table">
            <caption>Unknown-residence series, 2019–2025</caption>
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Employed residents</th>
                <th scope="col">Out-migrants</th>
                <th scope="col">Local share</th>
                <th scope="col">Outside share</th>
                <th scope="col">Migration index</th>
              </tr>
            </thead>
            <tbody>
              {unknownYears.map(({ year, row }) => (
                <tr key={year}>
                  <th scope="row">{year}</th>
                  <td>{row ? formatNumber(row.residentsEmployed) : '—'}</td>
                  <td>{row ? formatNumber(row.residentOutMigrants) : '—'}</td>
                  <td>{row ? formatPercent(row.localSharePct) : '—'}</td>
                  <td>{row ? formatPercent(row.outsideSharePct) : '—'}</td>
                  <td>{row ? formatMetricValue('index', row.migrationIndex) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="methods-section card" aria-labelledby="citations-heading">
        <h2 id="citations-heading">Citations and reused work</h2>
        <ul className="citations-list">
          <li>
            Statistični urad Republike Slovenije (SURS). <em>SiStat database</em>, table 0723405S:
            Persons in employment (excluding farmers) by municipalities of residence, sex, year and
            municipality of workplace; and supplied labour-migration indicator CSV exports,
            2019–2025. Data reuse under CC BY 4.0 / SURS terms.
          </li>
          <li>
            Geodetska uprava Republike Slovenije (GURS). <em>Register prostorskih enot (RPE)</em>:
            municipality polygons and statistical-region membership, CC BY 4.0.
          </li>
          <li>
            Bostock, M., Ogievetsky, V., &amp; Heer, J. (2011). D3: Data-Driven Documents.{' '}
            <em>IEEE Transactions on Visualization and Computer Graphics</em>, 17(12), 2301–2309.
            doi:10.1109/TVCG.2011.185.
          </li>
          <li>
            Satyanarayan, A., Moritz, D., Wongsuphasawat, K., &amp; Heer, J. (2017). Vega-Lite: A
            Grammar of Interactive Graphics.{' '}
            <em>IEEE Transactions on Visualization and Computer Graphics</em>, 23(1), 341–350.
            doi:10.1109/TVCG.2016.2599030.
          </li>
          <li>
            Boyandin, I., Bertini, E., Bak, P., &amp; Lalanne, D. (2011). Flowstrates: An Approach
            for Visual Exploration of Temporal Origin–Destination Data.{' '}
            <em>Computer Graphics Forum</em>, 30(3), 971–980.
            doi:10.1111/j.1467-8659.2011.01946.x.
          </li>
          <li>
            Johnson, H., &amp; Nelson, E. S. (1998). Using Flow Maps to Visualize Time-Series Data:
            Comparing the Effectiveness of a Paper Map Series, a Computer Map Series, and
            Animation. <em>Cartographic Perspectives</em>, 30, 47–64. doi:10.14714/CP30.663.
          </li>
          <li>
            Bostock, M. <em>TopoJSON / topojson-client</em> for boundary topology loading; Vega and
            Vega-Embed for local chart rendering. All libraries are bundled at build time; no
            runtime external requests are made.
          </li>
        </ul>
        <p className="method-note">
          Definitions for all measures are also available through info buttons on cards and chart
          headers. {METRIC_INFO.index.description('municipality')}
        </p>
      </section>

      <DataTable indicators={indicators} state={state} onStateChange={onStateChange} />
    </div>
  );
}
