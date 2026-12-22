# ioi_projekt

Project for course Interaction and information design at UL FRI.

A static, client-only web dashboard for exploring annual workplace connections in
Slovenia (2019–2025) by municipality and statistical region, backed by the
validated data pipeline in `scripts/` and generated files in `public/data/`.

The wording throughout the interface is **commuting/workplace connections based
on annual counts of employed people (excluding farmers)**. These are not daily
trips, travel routes, or changes of residence.

## Web viewer (Vite + React + TypeScript)

### Technology

- **Vite + React + TypeScript**, client-only static site with no backend and no
  database.
- **D3 modules** (`d3-geo`, `d3-scale`, `d3-shape`, `d3-array`) for projection,
  map paths, colour/size scales, arc geometry and ticks. SVG is rendered through
  React; geographic and scale primitives are not reimplemented.
- **Vega-Lite via `vega-embed`** for trends, rankings, change comparison charts
  and paired flow bars. The chart embedding chunk is code-split and lazy-loaded.
- **`topojson-client`** for local boundary loading.
- Plain CSS with custom properties; system fonts only; no runtime font CDN.
- The browser reads only validated static files from `public/data/` and never
  calls SURS or another external service at runtime.

### Local setup and commands

Requirements: Node.js and npm (dependencies pinned in `package-lock.json`).
For the data pipeline also Python 3.11+ and the cached/raw sources described
below.

```sh
npm install

npm run dev        # local development server (Vite, http://localhost:5173)
npm run build      # type-check, then build static files into dist/
npm run preview    # serve the production build locally

npm run test:run   # unit + component tests (Vitest, jsdom, RTL)
npx playwright install chromium
npm run test:e2e   # Playwright end-to-end + axe accessibility checks
```

Data pipeline commands (also documented below):

```sh
make refresh       # or npm run data:refresh: fetch API inputs + rebuild + validate
make build         # or npm run data:build: offline rebuild from cached inputs
make check         # or npm run data:check: offline validation + manifest + determinism
```

### Views and URL state

Three views are reachable without a full page reload:

- **Explore** (`/`) — map, D3 flow overlay, area search, detail rail, KPI cards,
  Vega-Lite trend and ranking, top outgoing/incoming lists and unknown-residence
  row for one year.
- **Compare** (`/compare`) — two years side by side with shared fill and flow-width
  scales, a shared link set selected from the comparison year, detail deltas,
  paired flow bars/dumbbells and a Vega-Lite change ranking. The link set rule is
  stated in the interface: the same origin–destination pairs are evaluated in
  both years, and pairs absent in a year are shown as `0 / not present`.
- **Data & methods** (`/methods`) — definitions and formulas, source cards with
  links/coverage/retrieval dates/attribution, known limitations, citations,
  Neznano series, and a searchable, sortable, CSV-downloadable cleaned indicator
  table covering all areas and years.

State lives in React plus the URL query string; no global state library is used.
Defaults are omitted from the URL. Supported parameters:

- `level=municipality|region`
- `year=2019…2025` (Explore / Methods highlighted year)
- `metric=index|net|outside`
- `focus=<official code>` (municipality or region code; invalid IDs fall back to
  the national overview with a visible non-blocking notice)
- `dir=out|in|both`
- `links=1…50` (top-N links, default 12)
- `min=<integer>` (minimum count filter, default 0)
- on Compare: `from=2019&to=2025` etc.

Defaults: Explore municipalities, 2025, migration index, no focus, both
directions, top 12 links, minimum 0. On Compare the defaults are 2019 vs 2025.
Switching municipality → region while focused follows the focused municipality’s
region; switching region → municipality clears focus to the national overview.
Browser back/forward is handled via `popstate`.

### Map and flow rules

- Municipality polygons: 212 features; region polygons: 12 features. `Neznano`
  (`999`) and `SLOVENIJA` are never polygons or arcs.
- Representative points from `geo/crosswalk.json` are used for curved arc
  endpoints and labels; polygons are projected with `d3-geo` mercator fit to the
  same extent on both Compare panels.
- Every arc is backed by a positive pair in the official origin–destination data.
  CSV marginals are never used to infer destinations or origins.
- Flow selection excludes same-area links (shown as local workers instead),
  applies the minimum-count filter, then takes the top N with a deterministic
  count-then-name tie-breaker. Origin `999` never becomes an arc; when it
  contributes to incoming workers it appears as a distinct, non-selectable
  “Unknown municipality of residence” row and in the incoming total.
- Both-direction links between the same pair use curved paths offset to opposite
  sides, fixed-size arrowheads, and distinct outgoing (teal `#007F82`) and incoming
  (accessible amber `#B45309`) colours plus text/arrow legends. Counts use a
  fixed square-root width scale (1–25,000) shared across years and both Compare
  panels; fill scales are fixed across all years and shared by Compare panels.
- Hovering or pinning an arrow isolates that connection: all other arrows are
  removed, the two connected areas keep their choropleth colour and outline, and
  every other area is muted to neutral grey. The tooltip is held at the top-left
  of the map so it does not cover the connected areas; Escape dismisses a pinned
  tooltip and restores all arrows.
- Map measures: migration index (diverging around 100, clipped at 20–190 with
  legend label), net job balance (symmetric symlog diverging scale around 0 with
  clipping label), outside share (sequential teal 0–100%).
- Lazy-loaded `flows/YYYY.json` and `region-flows/YYYY.json` are cached after
  parsing; adjacency indexes are built once per loaded year. A failed optional
  flow file shows an inline error with Retry while indicators and map remain
  usable. Empty filter results show “No links above this threshold.” with a
  Relax filters action.
- Slow transitions respect `prefers-reduced-motion`.

### Accessibility and visual direction

- Colour tokens: ink `#17324D`, teal `#007F82`, muted slate `#526273`, warm
  neutral background `#F7F4EE`, amber/orange accent `#B45309`; checked text
  contrast meets WCAG AA (e.g. ink on white 13.1:1, slate on background 5.7:1,
  teal on white 4.8:1, amber on white 5.0:1).
- Accessible combobox with keyboard navigation (ArrowUp/Down, Home/End, Enter,
  Escape), announced result counts, semantic headings, labelled controls,
  visible focus styles, 44 px primary tap targets, skip link, polite live
  announcements for selection changes, keyboard-focusable/pinnable flow tooltips
  dismissed with Escape, accessible fallback tables/rankings for every map
  encoding, and no reliance on colour alone for direction or sign.
- Responsive layout: desktop map + detail rail; narrow screens stack toolbar →
  map → detail → ranking. No horizontal overflow at 390 px.
- Automated axe checks cover Explore, Compare and Data & methods.

### Methodology, sources, citations and limitations

Definitions and formulas are documented in the Data & methods view, including
`R`, `W`, `S`, `O = R − S`, `I = W − S`, `netJobBalance = W − R = I − O`,
`localSharePct = S ÷ R × 100`, `outsideSharePct = O ÷ R × 100`, and
`migrationIndex = W ÷ R × 100`. Regional measures refer to movement outside the
statistical region, not outside a municipality. The supplied CSV marginals
cannot identify destinations/origins; all flow pairs come from SiStat table
`0723405S`.

Sources:

- **SURS** — SiStat table `0723405S` (origin–destination flows, total sex,
  2019–2025) and supplied CSV indicator exports. Licence CC BY 4.0 / SURS reuse
  terms. Attribution for the methods view:
  > Vir: Statistični urad Republike Slovenije (SURS), SiStat, tabela 0723405S in
  > izvozi kazalnikov delovnih migracij 2019–2025. Licenca CC BY 4.0.
- **GURS** — Register prostorskih enot (RPE): supplied
  `Obcine-epsg4326.geojson` municipality polygons and eUprava GH
  municipality → statistical-region membership attributes. Licence CC BY 4.0.
  Attribution:
  > Vir: Geodetska uprava Republike Slovenije (GURS), Register prostorskih enot
  > (občine in statistične regije), CC BY 4.0.

Citations for reused work: Bostock, Ogievetsky & Heer (2011) D3; Satyanarayan
et al. (2017) Vega-Lite; Boyandin, Bertini, Bak & Lalanne (2011) Flowstrates;
Johnson & Nelson (1998) flow maps for time-series data; TopoJSON/topojson-client.

Known limitations: annual counts rather than trips/routes/duration; unknown
residence (`Neznano`) separate and never mapped; small-area denominators can
produce large rates/shifts and size context is shown; 2020–2021 disruption;
municipality-scope and region-scope national figures are never mixed; coverage
is 2019–2025 Slovenia workplace connections only; published rounding exceptions
(Muta 2019, Vojnik 2021, Šmartno pri Litiji 2024 and complementary outside
shares) are preserved and listed in the validation report; `Neznano` 2022
published local share `0.0` is preserved as published while other undefined
metrics are `null`.

### Deployment

`npm run build` produces a static site in `dist/`. Serve `dist/` from any static
file host with SPA history fallback: routes `/compare` and `/methods` should
rewrite to `/index.html`. Static data files are served under `/data/...` from
`public/data/` (copied into `dist/data/`). No server-side code or environment
variables are required, and no runtime requests leave the deployment origin.

### Code shape

- `src/data/` — typed loaders (`loaders.ts`), lazy flow hooks (`useFlows.ts`),
  shared types.
- `src/lib/` — pure selectors for flow filtering/sorting/compare link sets
  (`flows.ts`), fixed scale domains (`scales.ts`), formatting/data access
  (`format.ts`), projection/arc geometry (`geo.ts`), Vega-Lite specs (`charts.ts`),
  URL state parsing/serialisation (`urlState.ts`).
- `src/components/controls/` — geography, year, metric, direction, top-N,
  threshold, combobox, info tips.
- `src/components/map/` — D3 map panel, flow overlay, legends.
- `src/components/detail/` — KPI cards, top-flow lists, trend/ranking wrappers,
  Vega-Lite wrapper, DetailRail.
- `src/components/table/` — searchable/sortable cleaned indicator table.
- `src/views/` — `Explore`, `Compare` (lazy-loaded), `Methods` (lazy-loaded).
- `src/test/`, `src/**/*.test.ts(x)`, `e2e/` — unit, component, Playwright and
  axe accessibility tests.

---

## Data preprocessing pipeline

The static datasets for the web viewer are generated by the pipeline in
`scripts/` and committed under `public/data/`. The viewer never calls SURS at
runtime. Inputs are:

- supplied SURS CSV exports in `data/` (Windows-1250 encoded):
  `migracije_med_obcinami_2019_2025.csv`,
  `migracije_po_obcinah_2019_2025.csv`,
  `migracije_po_regijah_2019_2025.csv`;
- official SiStat PxWeb table `0723405S` (municipality-to-municipality flows),
  cached per year in `data/raw/surs_0723405S/`;
- supplied official GURS municipality polygons in
  `Obcine-epsg4326.geojson` (repository root, WGS84);
- official GURS/RPE municipality → statistical-region crosswalk attributes and
  region codes cached in `data/raw/geohub/`.

Source attribution and licensing are recorded in `data/raw/LICENSES.md`;
exact API URLs, request bodies, retrieval timestamps, and checksums are in
`data/raw/fetch_log.json` and `public/data/manifest.json`.

### Pipeline requirements

- Python 3.11+ (standard library only; no database or server).
- Node.js and npm, with `mapshaper` **0.8.25** pinned as a local dev dependency
  in `package.json` / `package-lock.json`.
- `Obcine-epsg4326.geojson` in the repository root.

### Pipeline commands

One refresh command fetches the official API inputs, rebuilds everything
offline from the cached sources and the supplied GeoJSON, and runs validation:

```sh
make refresh
# or: npm run data:refresh
```

Offline build from the cached inputs in `data/raw/` (no network):

```sh
make build
# or: npm run data:build
# or: python3 scripts/build_data.py
```

Offline validation of the existing `public/data/` outputs without rewriting
them. This checks manifest checksums, runs every validation gate, and rebuilds
into a temporary directory to verify deterministic byte-identical output:

```sh
make check
# or: npm run data:check
# or: python3 scripts/validate_data.py
```

`python3 scripts/fetch_sources.py --refresh` can also be run separately to
refresh only the cached raw responses.

### Generated data contract

All generated files are UTF-8, deterministic, and live under `public/data/`:

- `indicators.json` — `meta`, `years`, 212 `municipalities` with official
  three-digit codes and CSV display names, 12 `regions`, `municipalitySeries`,
  `regionSeries`, `regionOdSeries`, separate `nationalByMunicipalityScope` and
  `nationalByRegionScope` rows, and `unknownResidenceSeries` for `Neznano`.
  Series are keyed by official code/ID, then year as a string.
- `flows/YYYY.json` — `year`, `origins` (212 municipalities + `999`),
  `destinations` (212 municipalities), and sorted sparse
  `[originCode, destinationCode, count]` pairs for every non-zero cell,
  including diagonal and origin `999` pairs. Counts are exact integers.
- `region-flows/YYYY.json` — `year`, `regions`, sparse sorted
  `[originRegionId, destinationRegionId, count]` pairs from known municipality
  origins (including same-region pairs), and
  `unknownResidenceByWorkRegion` counts for origin `999`.
- `geo/municipalities.topo.json` — 212 municipality polygons, feature IDs are
  the official three-digit codes; topology-preservingly simplified with
  mapshaper (3%, `keep-shapes`, no quantization).
- `geo/regions.topo.json` — 12 region polygons, IDs are official region codes,
  obtained by dissolving the simplified municipalities by region.
- `geo/crosswalk.json` — municipality ID/name/regionId, region ID/name and
  municipalityIds, plus interior representative points (guaranteed inside the
  simplified feature) and bounding boxes/map bounds.
- `validation-report.json` — all validation gate results, summary, and every
  tolerated rounding difference.
- `manifest.json` — schema version, source URLs/requests/retrieval timestamps,
  raw-file and output checksums, row/pair counts, and validation summary.

### Data notes handled by the pipeline

- Municipality joins to geography and flows use official municipality codes,
  never names; CSV names are kept as display labels.
- `Neznano` is an unknown municipality of residence, not a map feature. Its
  workplace/in-migrant counts are zero; its shares/index are `null` except the
  supplied 2022 CSV publishes `localSharePct = 0.0`, which is preserved as
  published.
- Published percentages and indices are preserved rather than recomputed.
  Known half-rounding differences (`Muta 2019`, `Vojnik 2021`,
  `Šmartno pri Litiji 2024`, including the complementary outside shares) are
  listed explicitly in `validation-report.json`; there are zero unexplained
  discrepancies.
- Region OD aggregates include unknown-residence workers in
  `workplaceEmployed`/`inMigrants` (so `workplaceEmployed` reconciles with
  national totals), while `unknownResidenceWorkers` and the region flow pairs
  keep the unknown-residence group separate.

### Repository layout

- `scripts/common.py` — shared CSV/API parsing, geometry helpers, checksums.
- `scripts/fetch_sources.py` — fetches and caches SiStat and geohub responses.
- `scripts/build_data.py` / `scripts/build_lib.py` — offline build, mapshaper
  geometry processing, manifest and validation report generation.
- `scripts/validate_data.py` / `scripts/validate_lib.py` — offline checks and
  determinism verification.
- `data/` — supplied CSV exports; `data/raw/` — cached official responses.
- `public/data/` — versioned generated outputs for the web viewer.
- `src/`, `e2e/`, `index.html`, `vite.config.ts`, `playwright.config.ts` — web
  viewer application and tests.
