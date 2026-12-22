import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMPARE_STATE,
  DEFAULT_EXPLORE_STATE,
  parseLocation,
  serializeState,
} from './urlState';

const validIds = {
  municipality: new Set(['043', '061']),
  region: new Set(['8', '11']),
};

describe('URL state', () => {
  it('parses the default Explore state', () => {
    const parsed = parseLocation('/', '', validIds);
    expect(parsed.state).toEqual(DEFAULT_EXPLORE_STATE);
    expect(parsed.notices).toEqual([]);
  });

  it('parses a valid deep link and serializes without defaults', () => {
    const parsed = parseLocation(
      '/',
      '?level=region&year=2024&metric=net&focus=8&dir=in&links=24&min=50',
      validIds,
    );
    expect(parsed.notices).toEqual([]);
    expect(parsed.state).toEqual({
      view: 'explore',
      level: 'region',
      year: 2024,
      metric: 'net',
      focus: '8',
      dir: 'in',
      links: 24,
      min: 50,
    });
    expect(serializeState(parsed.state)).toBe(
      '/?level=region&year=2024&metric=net&focus=8&dir=in&links=24&min=50',
    );
    expect(serializeState(DEFAULT_EXPLORE_STATE)).toBe('/');
  });

  it('falls back to defaults with visible notices for invalid IDs and values', () => {
    const parsed = parseLocation(
      '/',
      '?level=town&year=1900&metric=pay&focus=zzz&dir=sideways&links=999&min=-4',
      validIds,
    );
    expect(parsed.state).toEqual(DEFAULT_EXPLORE_STATE);
    expect(parsed.notices.length).toBeGreaterThanOrEqual(6);
    expect(parsed.notices.join(' ')).toContain('zzz');
    expect(parsed.notices.join(' ')).toContain('1900');
  });

  it('parses and serializes Compare state with independent years', () => {
    const parsed = parseLocation(
      '/compare',
      '?level=municipality&from=2020&to=2024&metric=outside&focus=043&dir=out',
      validIds,
    );
    expect(parsed.notices).toEqual([]);
    expect(parsed.state).toMatchObject({
      view: 'compare',
      level: 'municipality',
      from: 2020,
      to: 2024,
      metric: 'outside',
      focus: '043',
      dir: 'out',
    });
    expect(serializeState(parsed.state)).toBe(
      '/compare?from=2020&to=2024&metric=outside&focus=043&dir=out',
    );
    expect(serializeState(DEFAULT_COMPARE_STATE)).toBe('/compare');
  });

  it('parses Methods state and handles unknown paths', () => {
    const parsed = parseLocation('/methods', '?level=region&year=2023&metric=net', validIds);
    expect(parsed.state).toEqual({
      view: 'methods',
      level: 'region',
      year: 2023,
      metric: 'net',
    });
    expect(serializeState(parsed.state)).toBe('/methods?level=region&year=2023&metric=net');
    const unknown = parseLocation('/meaning-of-life', '', validIds);
    expect(unknown.state.view).toBe('explore');
    expect(unknown.notices.length).toBe(1);
  });
});
