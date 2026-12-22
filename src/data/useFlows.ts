import { useCallback, useEffect, useState } from 'react';
import { loadMunicipalityFlows, loadRegionFlows } from './loaders';
import type { Indicators, Level } from './types';
import {
  buildMunicipalityAdjacency,
  buildRegionAdjacency,
  type FlowAdjacency,
} from '../lib/flows';

const adjacencyCache = new Map<string, Promise<FlowAdjacency>>();

export function loadFlowAdjacency(
  year: number,
  level: Level,
  indicators: Indicators,
): Promise<FlowAdjacency> {
  const key = `${level}:${year}`;
  const existing = adjacencyCache.get(key);
  if (existing) return existing;
  const promise = (async () => {
    if (level === 'municipality') {
      const flows = await loadMunicipalityFlows(year);
      return buildMunicipalityAdjacency(flows, indicators);
    }
    const flows = await loadRegionFlows(year);
    return buildRegionAdjacency(flows, indicators);
  })();
  adjacencyCache.set(key, promise);
  promise.catch(() => {
    if (adjacencyCache.get(key) === promise) adjacencyCache.delete(key);
  });
  return promise;
}

export function clearFlowAdjacencyCache(): void {
  adjacencyCache.clear();
}

export interface FlowAdjacencyState {
  adjacency: FlowAdjacency | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

export function useFlowAdjacency(
  year: number | null,
  level: Level,
  indicators: Indicators,
): FlowAdjacencyState {
  const [state, setState] = useState<{
    key: string | null;
    adjacency: FlowAdjacency | null;
    loading: boolean;
    error: string | null;
  }>({ key: null, adjacency: null, loading: false, error: null });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (year === null) {
      setState({ key: null, adjacency: null, loading: false, error: null });
      return;
    }
    const key = `${level}:${year}`;
    let cancelled = false;
    setState((previous) => ({
      key,
      adjacency: previous.key === key ? previous.adjacency : null,
      loading: true,
      error: null,
    }));
    loadFlowAdjacency(year, level, indicators)
      .then((adjacency) => {
        if (cancelled) return;
        setState({ key, adjacency, loading: false, error: null });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          key,
          adjacency: null,
          loading: false,
          error: error instanceof Error ? error.message : 'Could not load flow data.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [year, level, indicators, attempt]);

  const stale = state.key !== (year === null ? null : `${level}:${year}`);
  return {
    adjacency: stale ? null : state.adjacency,
    loading: year !== null && (stale || state.loading),
    error: stale ? null : state.error,
    retry,
  };
}
