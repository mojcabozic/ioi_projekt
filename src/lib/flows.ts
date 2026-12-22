import type {
  Direction,
  Indicators,
  Level,
  MunicipalityFlows,
  RegionFlows,
} from '../data/types';
import {
  UNKNOWN_ORIGIN_ID,
  UNKNOWN_ORIGIN_NAME,
  compareNames,
  getAreaName,
} from './format';

export interface FlowLink {
  originId: string;
  destinationId: string;
  originName: string;
  destinationName: string;
  count: number;
  isUnknownOrigin: boolean;
}

export interface FlowAdjacency {
  level: Level;
  year: number;
  outgoing: Map<string, FlowLink[]>;
  incoming: Map<string, FlowLink[]>;
  selfByArea: Map<string, number>;
  allOffDiagonal: FlowLink[];
  pairCounts: Map<string, number>;
  unknownByArea: Map<string, number>;
}

export function pairKey(originId: string, destinationId: string): string {
  return `${originId}>${destinationId}`;
}

function sortLinks(links: FlowLink[]): FlowLink[] {
  return [...links].sort(
    (a, b) =>
      b.count - a.count ||
      compareNames(a.originName, b.originName) ||
      compareNames(a.destinationName, b.destinationName) ||
      a.originId.localeCompare(b.originId) ||
      a.destinationId.localeCompare(b.destinationId),
  );
}

function pushMap(map: Map<string, FlowLink[]>, key: string, link: FlowLink): void {
  const list = map.get(key);
  if (list) list.push(link);
  else map.set(key, [link]);
}

export function buildMunicipalityAdjacency(
  flows: MunicipalityFlows,
  indicators: Indicators,
): FlowAdjacency {
  const outgoing = new Map<string, FlowLink[]>();
  const incoming = new Map<string, FlowLink[]>();
  const selfByArea = new Map<string, number>();
  const allOffDiagonal: FlowLink[] = [];
  const pairCounts = new Map<string, number>();
  const unknownByArea = new Map<string, number>();

  for (const [originId, destinationId, count] of flows.pairs) {
    if (count <= 0) continue;
    pairCounts.set(pairKey(originId, destinationId), count);
    if (originId === destinationId) {
      selfByArea.set(originId, (selfByArea.get(originId) ?? 0) + count);
      continue;
    }
    const isUnknownOrigin = originId === UNKNOWN_ORIGIN_ID;
    const link: FlowLink = {
      originId,
      destinationId,
      originName: isUnknownOrigin
        ? UNKNOWN_ORIGIN_NAME
        : getAreaName(indicators, 'municipality', originId),
      destinationName: getAreaName(indicators, 'municipality', destinationId),
      count,
      isUnknownOrigin,
    };
    if (isUnknownOrigin) {
      unknownByArea.set(destinationId, (unknownByArea.get(destinationId) ?? 0) + count);
      pushMap(incoming, destinationId, link);
    } else {
      pushMap(outgoing, originId, link);
      pushMap(incoming, destinationId, link);
      allOffDiagonal.push(link);
    }
  }

  for (const list of outgoing.values()) list.sort(
    (a, b) => b.count - a.count || compareNames(a.destinationName, b.destinationName) || a.destinationId.localeCompare(b.destinationId),
  );
  for (const list of incoming.values()) list.sort(
    (a, b) =>
      b.count - a.count ||
      compareNames(a.originName, b.originName) ||
      a.originId.localeCompare(b.originId),
  );
  return {
    level: 'municipality',
    year: flows.year,
    outgoing,
    incoming,
    selfByArea,
    allOffDiagonal: sortLinks(allOffDiagonal),
    pairCounts,
    unknownByArea,
  };
}

export function buildRegionAdjacency(
  flows: RegionFlows,
  indicators: Indicators,
): FlowAdjacency {
  const outgoing = new Map<string, FlowLink[]>();
  const incoming = new Map<string, FlowLink[]>();
  const selfByArea = new Map<string, number>();
  const allOffDiagonal: FlowLink[] = [];
  const pairCounts = new Map<string, number>();
  const unknownByArea = new Map<string, number>();

  for (const [originId, destinationId, count] of flows.pairs) {
    if (count <= 0) continue;
    pairCounts.set(pairKey(originId, destinationId), count);
    if (originId === destinationId) {
      selfByArea.set(originId, (selfByArea.get(originId) ?? 0) + count);
      continue;
    }
    const link: FlowLink = {
      originId,
      destinationId,
      originName: getAreaName(indicators, 'region', originId),
      destinationName: getAreaName(indicators, 'region', destinationId),
      count,
      isUnknownOrigin: false,
    };
    pushMap(outgoing, originId, link);
    pushMap(incoming, destinationId, link);
    allOffDiagonal.push(link);
  }

  for (const [destinationId, unknownCount] of Object.entries(
    flows.unknownResidenceByWorkRegion,
  )) {
    if (unknownCount <= 0) continue;
    pairCounts.set(pairKey(UNKNOWN_ORIGIN_ID, destinationId), unknownCount);
    unknownByArea.set(destinationId, unknownCount);
    pushMap(incoming, destinationId, {
      originId: UNKNOWN_ORIGIN_ID,
      destinationId,
      originName: UNKNOWN_ORIGIN_NAME,
      destinationName: getAreaName(indicators, 'region', destinationId),
      count: unknownCount,
      isUnknownOrigin: true,
    });
  }

  for (const list of outgoing.values()) list.sort(
    (a, b) => b.count - a.count || compareNames(a.destinationName, b.destinationName) || a.destinationId.localeCompare(b.destinationId),
  );
  for (const list of incoming.values()) list.sort(
    (a, b) =>
      b.count - a.count ||
      compareNames(a.originName, b.originName) ||
      a.originId.localeCompare(b.originId),
  );
  return {
    level: 'region',
    year: flows.year,
    outgoing,
    incoming,
    selfByArea,
    allOffDiagonal: sortLinks(allOffDiagonal),
    pairCounts,
    unknownByArea,
  };
}

export interface FlowSelectionOptions {
  focusId: string | null;
  direction: Direction;
  links: number;
  minCount: number;
}

export interface SelectedFlows {
  adjacency: FlowAdjacency;
  focusId: string | null;
  direction: Direction;
  /** Known-origin links selected for drawing (never unknown origin, never self-links). */
  links: FlowLink[];
  /** Known links after direction/minimum filter, before the top-N cut. */
  rankedKnown: FlowLink[];
  outgoingRanking: FlowLink[];
  incomingRanking: FlowLink[];
  unknownIncoming: FlowLink | null;
  totalOutgoing: number;
  totalIncoming: number;
  totalIncomingKnown: number;
  localCount: number;
  linksBeforeTopN: number;
  availableKnownCount: number;
  isNational: boolean;
}

function matchesDirection(link: FlowLink, focusId: string, direction: Direction): boolean {
  if (direction === 'out') return link.originId === focusId;
  if (direction === 'in') return link.destinationId === focusId;
  return link.originId === focusId || link.destinationId === focusId;
}

export function selectFlowLinks(
  adjacency: FlowAdjacency,
  options: FlowSelectionOptions,
): SelectedFlows {
  const { focusId, direction, links: limit, minCount } = options;
  if (!focusId) {
    const rankedKnown = adjacency.allOffDiagonal.filter((link) => link.count >= minCount);
    const links = rankedKnown.slice(0, limit);
    return {
      adjacency,
      focusId: null,
      direction,
      links,
      rankedKnown,
      outgoingRanking: [],
      incomingRanking: [],
      unknownIncoming: null,
      totalOutgoing: 0,
      totalIncoming: 0,
      totalIncomingKnown: 0,
      localCount: 0,
      linksBeforeTopN: rankedKnown.length,
      availableKnownCount: adjacency.allOffDiagonal.length,
      isNational: true,
    };
  }

  const outgoing = adjacency.outgoing.get(focusId) ?? [];
  const incoming = adjacency.incoming.get(focusId) ?? [];
  const unknownIncoming = incoming.find((link) => link.isUnknownOrigin) ?? null;
  const incomingKnown = incoming.filter((link) => !link.isUnknownOrigin);
  const totalOutgoing = outgoing.reduce((sum, link) => sum + link.count, 0);
  const totalIncomingKnown = incomingKnown.reduce((sum, link) => sum + link.count, 0);
  const totalIncoming = totalIncomingKnown + (unknownIncoming?.count ?? 0);
  const outgoingRanking = sortLinks(outgoing);
  const incomingRanking = sortLinks(incoming);
  const localCount = adjacency.selfByArea.get(focusId) ?? 0;

  const candidates: FlowLink[] = [];
  if (direction === 'out') {
    candidates.push(...outgoing);
  } else if (direction === 'in') {
    candidates.push(...incomingKnown);
  } else {
    // Both directions; keep reverse pairs distinct so curves can be offset.
    const seen = new Set<string>();
    for (const link of [...outgoing, ...incomingKnown]) {
      if (!matchesDirection(link, focusId, direction)) continue;
      const key = pairKey(link.originId, link.destinationId);
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(link);
    }
  }
  const rankedKnown = sortLinks(candidates).filter((link) => link.count >= minCount);
  const links = rankedKnown.slice(0, limit);

  return {
    adjacency,
    focusId,
    direction,
    links,
    rankedKnown,
    outgoingRanking,
    incomingRanking,
    unknownIncoming,
    totalOutgoing,
    totalIncoming,
    totalIncomingKnown,
    localCount,
    linksBeforeTopN: rankedKnown.length,
    availableKnownCount: sortLinks(
      direction === 'out' ? outgoing : direction === 'in' ? incomingKnown : [...outgoing, ...incomingKnown],
    ).length,
    isNational: false,
  };
}

export function getLinkCount(
  adjacency: FlowAdjacency | null | undefined,
  originId: string,
  destinationId: string,
): number | null {
  if (!adjacency) return null;
  return adjacency.pairCounts.get(pairKey(originId, destinationId)) ?? 0;
}

export interface ChangedLink {
  originId: string;
  destinationId: string;
  originName: string;
  destinationName: string;
  baselineCount: number;
  comparisonCount: number;
  delta: number;
}

export function selectChangedLinks(
  baselineAdjacency: FlowAdjacency,
  comparisonAdjacency: FlowAdjacency,
  limitEach = 5,
): ChangedLink[] {
  const baselineByKey = new Map<string, FlowLink>();
  for (const link of baselineAdjacency.allOffDiagonal) {
    baselineByKey.set(pairKey(link.originId, link.destinationId), link);
  }
  const comparisonByKey = new Map<string, FlowLink>();
  for (const link of comparisonAdjacency.allOffDiagonal) {
    comparisonByKey.set(pairKey(link.originId, link.destinationId), link);
  }
  const keys = new Set([...baselineByKey.keys(), ...comparisonByKey.keys()]);
  const changed: ChangedLink[] = [];
  for (const key of keys) {
    const baselineLink = baselineByKey.get(key);
    const comparisonLink = comparisonByKey.get(key);
    const source = comparisonLink ?? baselineLink;
    if (!source) continue;
    const baselineCount = baselineLink?.count ?? 0;
    const comparisonCount = comparisonLink?.count ?? 0;
    if (baselineCount === comparisonCount) continue;
    changed.push({
      originId: source.originId,
      destinationId: source.destinationId,
      originName: source.originName,
      destinationName: source.destinationName,
      baselineCount,
      comparisonCount,
      delta: comparisonCount - baselineCount,
    });
  }
  const increases = changed
    .filter((link) => link.delta > 0)
    .sort(
      (a, b) =>
        b.delta - a.delta ||
        compareNames(a.originName, b.originName) ||
        compareNames(a.destinationName, b.destinationName),
    )
    .slice(0, limitEach);
  const decreases = changed
    .filter((link) => link.delta < 0)
    .sort(
      (a, b) =>
        a.delta - b.delta ||
        compareNames(a.originName, b.originName) ||
        compareNames(a.destinationName, b.destinationName),
    )
    .slice(0, limitEach);
  return [...increases, ...decreases].sort(
    (a, b) => b.delta - a.delta || compareNames(a.originName, b.originName),
  );
}

export interface CompareLink {
  originId: string;
  destinationId: string;
  originName: string;
  destinationName: string;
  baselineCount: number;
  comparisonCount: number;
  delta: number;
  baselinePresent: boolean;
  comparisonPresent: boolean;
}

export interface CompareLinkSelection {
  links: CompareLink[];
  rule: string;
  absentInBaseline: number;
  absentInComparison: number;
}

export function selectCompareLinks(
  comparisonAdjacency: FlowAdjacency,
  baselineAdjacency: FlowAdjacency,
  options: FlowSelectionOptions,
): CompareLinkSelection {
  const selected = selectFlowLinks(comparisonAdjacency, options);
  const links: CompareLink[] = selected.links.map((link) => {
    const baselineCount = getLinkCount(baselineAdjacency, link.originId, link.destinationId) ?? 0;
    const comparisonCount = link.count;
    return {
      originId: link.originId,
      destinationId: link.destinationId,
      originName: link.originName,
      destinationName: link.destinationName,
      baselineCount,
      comparisonCount,
      delta: comparisonCount - baselineCount,
      baselinePresent: baselineCount > 0,
      comparisonPresent: comparisonCount > 0,
    };
  });
  return {
    links,
    rule:
      'The top links are chosen from the comparison year using the current focus, direction and threshold; the same origin–destination pairs are then evaluated in both years. Pairs absent in a year are shown as 0 / not present, not dropped.',
    absentInBaseline: links.filter((link) => !link.baselinePresent).length,
    absentInComparison: links.filter((link) => !link.comparisonPresent).length,
  };
}
