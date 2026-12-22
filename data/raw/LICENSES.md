# Source licensing and attribution

This directory caches raw source responses used by the data pipeline. Source
provenance, exact API request bodies, retrieval timestamps, and checksums are
recorded in `fetch_log.json` and in the generated `public/data/manifest.json`.

## Statistical Office of the Republic of Slovenia (SURS)

- Dataset: SiStat table `0723405S` — Persons in employment (excluding farmers)
  by municipality of residence, sex, year and municipality of workplace.
- API endpoint: <https://pxweb.stat.si/SiStatData/api/v1/en/Data/0723405S.px>
  (PxWeb API v1, `json-stat2` responses cached in `surs_0723405S/`).
- Supplied CSV exports: `data/migracije_med_obcinami_2019_2025.csv`,
  `data/migracije_po_obcinah_2019_2025.csv`,
  `data/migracije_po_regijah_2019_2025.csv`.
- Provider: Statistični urad Republike Slovenije (SURS).
- Licence / terms: SURS data reuse terms; Creative Commons Attribution 4.0
  International (CC BY 4.0) for SiStat open data.
  See <https://www.stat.si/StatWeb/en/Methods/Classifications> and
  <https://creativecommons.org/licenses/by/4.0/>.

Required attribution for the application's methods view:
> Vir: Statistični urad Republike Slovenije (SURS), SiStat, tabela 0723405S in
> izvozi kazalnikov delovnih migracij 2019–2025. Licenca CC BY 4.0.

## Geodetska uprava Republike Slovenije (GURS)

- Dataset: Register prostorskih enot (RPE) — municipality polygons and
  statistical-region membership.
- Supplied geometry file: `Obcine-epsg4326.geojson` (municipality polygons,
  WGS84 / EPSG:4326, supplied locally in the repository).
- Municipality → statistical region membership attributes and region codes:
  eUprava GH prostorske enote MapServer (GURS RPE), cached in `geohub/`:
  <https://geohub.gov.si/ags/rest/services/MDP_DGO_APPS/eUprava_GH_prostorske_enote/MapServer>
- Dataset landing page:
  <https://podatki.gov.si/dataset/register-prostorskih-enot>
- Provider: Geodetska uprava Republike Slovenije (GURS).
- Licence: Creative Commons Attribution 4.0 International (CC BY 4.0),
  <https://creativecommons.org/licenses/by/4.0/>.

Required attribution for the application's methods view:
> Vir: Geodetska uprava Republike Slovenije (GURS), Register prostorskih enot
> (občine in statistične regije), CC BY 4.0.
