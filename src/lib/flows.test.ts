import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  Indicators,
  MunicipalityFlows,
  RegionFlows,
} from '../data/types';
import {
  buildMunicipalityAdjacency,
  buildRegionAdjacency,
  getLinkCount,
  selectChangedLinks,
  selectCompareLinks,
  selectFlowLinks,
} from './flows';

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(resolve(process.cwd(), 'public', 'data', path), 'utf8')) as T;
}

const indicators = readJson<Indicators>('indicators.json');
const flows2025 = readJson<MunicipalityFlows>('flows/2025.json');
const regionFlows2025 = readJson<RegionFlows>('region-flows/2025.json');

describe('municipality flow selectors', () => {
  const adjacency = buildMunicipalityAdjacency(flows2025, indicators);

  it('selects the known top destination for Kamnik in 2025', () => {
    const selection = selectFlowLinks(adjacency, {
      focusId: '043',
      direction: 'out',
      links: 12,
      minCount: 0,
    });
    expect(selection.links[0]).toMatchObject({
      originId: '043',
      destinationId: '061',
      originName: 'Kamnik',
      destinationName: 'Ljubljana',
      count: 4389,
    });
    expect(selection.links.every((link) => link.originId === '043')).toBe(true);
    expect(selection.links.every((link) => link.originId !== link.destinationId)).toBe(true);
    expect(selection.links).toHaveLength(12);
  });

  it('filters incident links by direction, excludes self-links, and applies threshold before top N', () => {
    const allOut = selectFlowLinks(adjacency, {
      focusId: '043',
      direction: 'out',
      links: 50,
      minCount: 0,
    });
    expect(allOut.localCount).toBeGreaterThan(0);
    expect(allOut.links.every((link) => link.originId === '043')).toBe(true);
    expect(allOut.links.every((link) => link.originId !== link.destinationId)).toBe(true);

    const incoming = selectFlowLinks(adjacency, {
      focusId: '061',
      direction: 'in',
      links: 50,
      minCount: 0,
    });
    expect(incoming.links.every((link) => link.destinationId === '061')).toBe(true);
    expect(incoming.links.every((link) => link.originId !== '061')).toBe(true);
    expect(incoming.links.every((link) => !link.isUnknownOrigin)).toBe(true);

    const thresholded = selectFlowLinks(adjacency, {
      focusId: '061',
      direction: 'both',
      links: 5,
      minCount: 1000,
    });
    expect(thresholded.links.every((link) => link.count >= 1000)).toBe(true);
    expect(thresholded.links.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < thresholded.links.length; i += 1) {
      expect(thresholded.links[i - 1].count).toBeGreaterThanOrEqual(thresholded.links[i].count);
    }
  });

  it('handles ties deterministically by count then name', () => {
    const tiedFlows: MunicipalityFlows = {
      year: 2025,
      origins: ['043', '061', '070', '001'],
      destinations: ['043', '061', '070', '001'],
      pairs: [
        ['043', '070', 100],
        ['043', '061', 100],
        ['043', '043', 999],
      ],
    };
    const tiedAdjacency = buildMunicipalityAdjacency(tiedFlows, indicators);
    const selection = selectFlowLinks(tiedAdjacency, {
      focusId: '043',
      direction: 'out',
      links: 2,
      minCount: 0,
    });
    expect(selection.links.map((link) => link.destinationName)).toEqual([
      'Ljubljana',
      'Maribor',
    ]);
    expect(selection.links.every((link) => link.count === 100)).toBe(true);
  });

  it('keeps unknown origin 999 out of arcs but visible in incoming ranking and totals', () => {
    const selection = selectFlowLinks(adjacency, {
      focusId: '061',
      direction: 'in',
      links: 50,
      minCount: 0,
    });
    expect(selection.unknownIncoming).not.toBeNull();
    expect(selection.unknownIncoming?.originId).toBe('999');
    expect(selection.unknownIncoming?.originName).toBe('Unknown municipality of residence');
    expect(selection.unknownIncoming?.count).toBe(3143);
    expect(selection.links.some((link) => link.originId === '999')).toBe(false);
    expect(selection.incomingRanking.some((link) => link.isUnknownOrigin)).toBe(true);
    expect(adjacency.allOffDiagonal.some((link) => link.originId === '999')).toBe(false);
  });

  it('reconciles incoming arcs plus unknown row with published inflow totals and outgoing sums', () => {
    for (const code of ['061', '043', '070', '081']) {
      const row = indicators.municipalitySeries[code]['2025'];
      const selection = selectFlowLinks(adjacency, {
        focusId: code,
        direction: 'both',
        links: 50,
        minCount: 0,
      });
      expect(selection.totalOutgoing).toBe(row.residentOutMigrants);
      expect(selection.totalIncoming).toBe(row.workplaceInMigrants);
      expect(selection.totalIncomingKnown + (selection.unknownIncoming?.count ?? 0)).toBe(
        selection.totalIncoming,
      );
      expect(selection.localCount).toBe(row.sameMunicipality);
    }
  });
});

describe('region flow aggregation lookup', () => {
  const adjacency = buildRegionAdjacency(regionFlows2025, indicators);

  it('uses official region aggregation and keeps unknown residence separate', () => {
    const focusId = '8';
    const selection = selectFlowLinks(adjacency, {
      focusId,
      direction: 'in',
      links: 50,
      minCount: 0,
    });
    expect(selection.links.every((link) => link.destinationId === focusId)).toBe(true);
    expect(selection.links.every((link) => !link.isUnknownOrigin)).toBe(true);
    expect(selection.unknownIncoming?.count).toBe(
      regionFlows2025.unknownResidenceByWorkRegion[focusId],
    );
    const od = indicators.regionOdSeries[focusId]['2025'];
    expect(selection.totalIncoming).toBe(od.inMigrants);
    expect(selection.totalOutgoing).toBe(od.outMigrants);
    expect(selection.localCount).toBe(od.sameRegion);
  });
});

describe('compare link selection', () => {
  it('selects the same pairs from the comparison year and keeps absent baseline pairs as zero', () => {
    const baselineFlows: MunicipalityFlows = {
      year: 2019,
      origins: ['043', '061', '070'],
      destinations: ['043', '061', '070'],
      pairs: [['043', '061', 300]],
    };
    const comparisonFlows: MunicipalityFlows = {
      year: 2025,
      origins: ['043', '061', '070'],
      destinations: ['043', '061', '070'],
      pairs: [
        ['043', '061', 400],
        ['043', '070', 100],
      ],
    };
    const baseline = buildMunicipalityAdjacency(baselineFlows, indicators);
    const comparison = buildMunicipalityAdjacency(comparisonFlows, indicators);
    const selection = selectCompareLinks(comparison, baseline, {
      focusId: '043',
      direction: 'out',
      links: 10,
      minCount: 0,
    });
    expect(selection.links).toHaveLength(2);
    const kept = selection.links.find((link) => link.destinationId === '061');
    expect(kept).toMatchObject({ baselineCount: 300, comparisonCount: 400, delta: 100 });
    const absent = selection.links.find((link) => link.destinationId === '070');
    expect(absent).toMatchObject({
      baselineCount: 0,
      comparisonCount: 100,
      baselinePresent: false,
      comparisonPresent: true,
    });
    expect(selection.absentInBaseline).toBe(1);
    expect(selection.rule).toContain('same origin–destination pairs');
    expect(getLinkCount(baseline, '043', '070')).toBe(0);
  });

  it('finds links with the largest changes between years', () => {
    const adjacency2019 = buildMunicipalityAdjacency(
      {
        year: 2019,
        origins: ['043', '061', '070'],
        destinations: ['043', '061', '070'],
        pairs: [
          ['043', '061', 500],
          ['043', '070', 100],
        ],
      },
      indicators,
    );
    const adjacency2025 = buildMunicipalityAdjacency(
      {
        year: 2025,
        origins: ['043', '061', '070'],
        destinations: ['043', '061', '070'],
        pairs: [
          ['043', '061', 300],
          ['043', '070', 250],
        ],
      },
      indicators,
    );
    const changed = selectChangedLinks(adjacency2019, adjacency2025, 1);
    expect(changed[0]).toMatchObject({ destinationId: '070', delta: 150 });
    expect(changed[1]).toMatchObject({ destinationId: '061', delta: -200 });
  });
});
