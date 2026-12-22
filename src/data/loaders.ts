import type {
  Crosswalk,
  Indicators,
  Manifest,
  MunicipalityFlows,
  RegionFlows,
  Topology,
  ValidationReport,
} from './types';

const cache = new Map<string, Promise<unknown>>();

export function dataUrl(path: string): string {
  const base = import.meta.env.BASE_URL ?? '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}data/${path}`;
}

async function cachedJson<T>(key: string, path: string): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing as Promise<T>;
  const promise = (async () => {
    const response = await fetch(dataUrl(path));
    if (!response.ok) {
      throw new Error(`Could not load ${path} (${response.status})`);
    }
    return (await response.json()) as T;
  })();
  cache.set(key, promise);
  promise.catch(() => {
    // Allow a retry after a failed optional file fetch.
    if (cache.get(key) === promise) cache.delete(key);
  });
  return promise;
}

export function loadCoreData(): Promise<{
  indicators: Indicators;
  crosswalk: Crosswalk;
  municipalitiesTopo: Topology;
  regionsTopo: Topology;
}> {
  return Promise.all([
    cachedJson<Indicators>('indicators', 'indicators.json'),
    cachedJson<Crosswalk>('crosswalk', 'geo/crosswalk.json'),
    cachedJson<Topology>('municipalitiesTopo', 'geo/municipalities.topo.json'),
    cachedJson<Topology>('regionsTopo', 'geo/regions.topo.json'),
  ]).then(([indicators, crosswalk, municipalitiesTopo, regionsTopo]) => ({
    indicators,
    crosswalk,
    municipalitiesTopo,
    regionsTopo,
  }));
}

export function loadIndicators(): Promise<Indicators> {
  return cachedJson<Indicators>('indicators', 'indicators.json');
}

export function loadCrosswalk(): Promise<Crosswalk> {
  return cachedJson<Crosswalk>('crosswalk', 'geo/crosswalk.json');
}

export function loadMunicipalityFlows(year: number): Promise<MunicipalityFlows> {
  return cachedJson<MunicipalityFlows>(`flows:${year}`, `flows/${year}.json`);
}

export function loadRegionFlows(year: number): Promise<RegionFlows> {
  return cachedJson<RegionFlows>(`region-flows:${year}`, `region-flows/${year}.json`);
}

export function loadManifest(): Promise<Manifest> {
  return cachedJson<Manifest>('manifest', 'manifest.json');
}

export function loadValidationReport(): Promise<ValidationReport> {
  return cachedJson<ValidationReport>('validation-report', 'validation-report.json');
}

export function clearDataCache(): void {
  cache.clear();
}
