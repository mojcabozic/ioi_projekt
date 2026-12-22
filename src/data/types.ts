export type Level = 'municipality' | 'region';
export type Metric = 'index' | 'net' | 'outside';
export type Direction = 'out' | 'in' | 'both';

export interface Municipality {
  id: string;
  name: string;
  regionId: string;
}

export interface Region {
  id: string;
  name: string;
  municipalityIds: string[];
}

export interface MunicipalityYear {
  residentsEmployed: number;
  workplaceEmployed: number;
  sameMunicipality: number;
  residentOutMigrants: number;
  workplaceInMigrants: number;
  netJobBalance: number;
  localSharePct: number | null;
  outsideSharePct: number | null;
  migrationIndex: number | null;
}

export interface RegionYear {
  migrationIndex: number | null;
  outsideRegionSharePct: number | null;
  insideRegionSharePct: number | null;
}

export interface RegionOdYear {
  residentsEmployed: number;
  workplaceEmployed: number;
  sameRegion: number;
  outMigrants: number;
  inMigrants: number;
  netJobBalance: number;
  unknownResidenceWorkers: number;
}

export interface IndicatorsMeta {
  schemaVersion: number;
  title: string;
  years: number[];
  retrievalDate: string | null;
  lastSursReleaseDate: string | null;
  lastSursReleaseDateNote?: string;
  displayNames?: { national?: string; unknownResidence?: string };
  sourceNotes: string[];
}

export interface Indicators {
  meta: IndicatorsMeta;
  years: number[];
  municipalities: Municipality[];
  regions: Region[];
  municipalitySeries: Record<string, Record<string, MunicipalityYear>>;
  regionSeries: Record<string, Record<string, RegionYear>>;
  regionOdSeries: Record<string, Record<string, RegionOdYear>>;
  nationalByMunicipalityScope: Record<string, MunicipalityYear>;
  nationalByRegionScope: Record<string, RegionYear>;
  unknownResidenceSeries: Record<string, MunicipalityYear>;
}

export type FlowPair = [string, string, number];

export interface MunicipalityFlows {
  year: number;
  origins: string[];
  destinations: string[];
  pairs: FlowPair[];
}

export interface RegionFlows {
  year: number;
  regions: string[];
  pairs: FlowPair[];
  unknownResidenceByWorkRegion: Record<string, number>;
}

export interface CrosswalkArea {
  id: string;
  name: string;
  regionId?: string;
  municipalityIds?: string[];
  point: [number, number];
  bbox: [number, number, number, number];
}

export interface Crosswalk {
  schemaVersion: number;
  coordinateSystem: string;
  municipalities: CrosswalkArea[];
  regions: CrosswalkArea[];
  bounds: [number, number, number, number];
}

// Minimal TopoJSON topology shape used through topojson-client.
export interface Topology {
  type: 'Topology';
  objects: Record<string, unknown>;
  arcs: unknown[];
  transform?: unknown;
  bbox?: number[];
}

export interface CoreData {
  indicators: Indicators;
  crosswalk: Crosswalk;
  municipalitiesTopo: Topology;
  regionsTopo: Topology;
}

export interface Manifest {
  schemaVersion: number;
  generator: string;
  years: number[];
  sources: Record<string, unknown>;
  rawFiles: Array<{ path: string; sha256: string; bytes: number }>;
  outputs: Array<{ path: string; sha256: string; bytes: number }>;
  counts: Record<string, unknown>;
  validation: {
    status: string;
    summary: Record<string, unknown>;
  };
}

export interface ValidationReport {
  schemaVersion: number;
  status: string;
  summary: {
    checksRun: number;
    checksPassed: number;
    checksFailed: number;
    failedChecks: string[];
    unexplainedDiscrepancies: number;
    toleratedRoundingDifferences: number;
    roundingExceptionCases: string[];
  };
  checks: Array<{
    id: string;
    gate: string;
    passed: boolean;
    details: Record<string, unknown>;
  }>;
}
