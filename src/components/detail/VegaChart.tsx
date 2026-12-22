import { useEffect, useMemo, useRef, useState } from 'react';

interface VegaChartProps {
  // Vega-Lite specification assembled by the views.
  spec: Record<string, unknown>;
  ariaLabel: string;
  className?: string;
  onDatumClick?: (datum: Record<string, unknown>) => void;
}

export function VegaChart({ spec, ariaLabel, className, onDatumClick }: VegaChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const clickRef = useRef(onDatumClick);
  const [error, setError] = useState<string | null>(null);
  const specKey = useMemo(() => JSON.stringify(spec), [spec]);

  useEffect(() => {
    clickRef.current = onDatumClick;
  }, [onDatumClick]);

  useEffect(() => {
    let cancelled = false;
    let view: { finalize?: () => void } | null = null;
    setError(null);
    const container = containerRef.current;
    if (!container) return;

    (async () => {
      try {
        const module = await import('vega-embed');
        const embed = (module.default ?? module) as (
          el: HTMLElement,
          specification: Record<string, unknown>,
          options: Record<string, unknown>,
        ) => Promise<{ view: { finalize?: () => void; addEventListener?: (type: string, handler: (event: unknown, item: unknown) => void) => void } }>;
        if (cancelled || !containerRef.current) return;
        container.innerHTML = '';
        const parsedSpec = JSON.parse(specKey) as Record<string, unknown>;
        const result = await embed(container, parsedSpec, {
          actions: false,
          renderer: 'svg',
          config: {
            autosize: { type: 'fit', contains: 'padding' },
          },
        });
        view = result.view;
        if (result.view.addEventListener) {
          result.view.addEventListener('click', (_event: unknown, item: unknown) => {
            if (!clickRef.current || !item || typeof item !== 'object') return;
            const candidate = item as { datum?: Record<string, unknown>; items?: Array<{ datum?: Record<string, unknown> }> };
            const datum = candidate.datum ?? candidate.items?.[0]?.datum;
            if (datum) clickRef.current(datum);
          });
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Chart could not be rendered.');
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        view?.finalize?.();
      } catch {
        // Ignore cleanup errors from an already finalized view.
      }
    };
  }, [specKey]);

  return (
    <div className={`vega-chart ${className ?? ''}`}>
      <div ref={containerRef} role="img" aria-label={ariaLabel} className="vega-chart-canvas" />
      {error && (
        <p className="chart-error" role="status">
          Chart could not be rendered: {error}
        </p>
      )}
    </div>
  );
}
