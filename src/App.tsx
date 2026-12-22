import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { CoreData } from './data/types';
import { loadCoreData } from './data/loaders';
import {
  parseLocation,
  serializeState,
  type CompareState,
  type ExploreState,
  type MethodsState,
  type ValidAreaIds,
  type ViewState,
} from './lib/urlState';
import { ExploreView } from './views/Explore';
import { NavigationContext, InternalLink } from './components/InternalLink';

const CompareView = lazy(() => import('./views/Compare'));
const MethodsView = lazy(() => import('./views/Methods'));

function validIdsFor(core: CoreData): ValidAreaIds {
  return {
    municipality: new Set(core.indicators.municipalities.map((municipality) => municipality.id)),
    region: new Set(core.indicators.regions.map((region) => region.id)),
  };
}

export default function App() {
  const [core, setCore] = useState<CoreData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [state, setState] = useState<ViewState | null>(null);
  const [notices, setNotices] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    loadCoreData()
      .then((data) => {
        if (!cancelled) setCore(data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : 'Could not load the validated data files.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loadAttempt]);

  useEffect(() => {
    if (!core) return;
    const validIds = validIdsFor(core);
    const parsed = parseLocation(window.location.pathname, window.location.search, validIds);
    setState(parsed.state);
    setNotices(parsed.notices);
    const canonical = serializeState(parsed.state);
    const current = `${window.location.pathname}${window.location.search}`;
    if (canonical !== current) {
      window.history.replaceState(null, '', canonical);
    }
    const onPopState = () => {
      const next = parseLocation(window.location.pathname, window.location.search, validIds);
      setState(next.state);
      setNotices(next.notices);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [core]);

  const handleNavigatePath = useCallback(
    (path: string) => {
      if (!core) return;
      window.history.pushState(null, '', path);
      const parsed = parseLocation(path.split('?')[0], path.includes('?') ? `?${path.split('?')[1]}` : '', validIdsFor(core));
      setState(parsed.state);
      setNotices(parsed.notices);
    },
    [core],
  );

  const handleStateChange = useCallback((next: ViewState) => {
    const url = serializeState(next);
    window.history.pushState(null, '', url);
    setState(next);
    setNotices([]);
  }, []);

  const activeView = state?.view ?? 'explore';

  useEffect(() => {
    const titles: Record<string, string> = {
      explore: 'Explore · Slovenia workplace connections',
      compare: 'Compare years · Slovenia workplace connections',
      methods: 'Data & methods · Slovenia workplace connections',
    };
    document.title = titles[activeView] ?? 'Slovenia workplace connections';
  }, [activeView]);

  const navItems = useMemo(
    () => [
      { href: '/', label: 'Explore', view: 'explore' },
      { href: '/compare', label: 'Compare', view: 'compare' },
      { href: '/methods', label: 'Data & methods', view: 'methods' },
    ],
    [],
  );

  return (
    <NavigationContext.Provider value={handleNavigatePath}>
      <div className="app-shell">
        <a className="skip-link" href="#main-content">
          Skip to main content
        </a>
        <header className="site-header">
          <div className="header-inner">
            <div className="brand-block">
              <p className="eyebrow">Slovenia · 2019–2025</p>
              <h1>Workplace connections</h1>
              <p className="scope-sentence">
                Annual counts of employed people (excluding farmers) by residence and workplace —
                workplace connections, not daily trips or residential migration.
              </p>
            </div>
            <nav className="site-nav" aria-label="Primary">
              {navItems.map((item) => (
                <InternalLink
                  key={item.href}
                  href={item.href}
                  className={`nav-link ${activeView === item.view ? 'is-active' : ''}`}
                  aria-current={activeView === item.view ? 'page' : undefined}
                >
                  {item.label}
                </InternalLink>
              ))}
            </nav>
          </div>
        </header>

        {notices.length > 0 && (
          <div className="notice-banner" role="status">
            <div>
              {notices.map((notice) => (
                <p key={notice}>{notice}</p>
              ))}
            </div>
            <button
              type="button"
              className="button-secondary"
              onClick={() => setNotices([])}
            >
              Dismiss
            </button>
          </div>
        )}

        <main id="main-content" className="main-content" tabIndex={-1}>
          {!core || !state ? (
            loadError ? (
              <div className="state-panel card" role="alert">
                <h2>Data could not be loaded</h2>
                <p>{loadError}</p>
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => setLoadAttempt((value) => value + 1)}
                >
                  Retry loading data
                </button>
              </div>
            ) : (
              <div className="state-panel card" role="status">
                <h2>Loading validated datasets…</h2>
                <p>
                  Reading indicators, crosswalk and simplified boundaries. No external services are
                  contacted.
                </p>
              </div>
            )
          ) : state.view === 'explore' ? (
            <ExploreView
              indicators={core.indicators}
              crosswalk={core.crosswalk}
              municipalitiesTopo={core.municipalitiesTopo}
              regionsTopo={core.regionsTopo}
              state={state as ExploreState}
              onStateChange={handleStateChange}
            />
          ) : state.view === 'compare' ? (
            <Suspense
              fallback={
                <div className="state-panel card" role="status">
                  <h2>Loading Compare view…</h2>
                </div>
              }
            >
              <CompareView
                indicators={core.indicators}
                crosswalk={core.crosswalk}
                municipalitiesTopo={core.municipalitiesTopo}
                regionsTopo={core.regionsTopo}
                state={state as CompareState}
                onStateChange={handleStateChange}
              />
            </Suspense>
          ) : (
            <Suspense
              fallback={
                <div className="state-panel card" role="status">
                  <h2>Loading Data &amp; methods…</h2>
                </div>
              }
            >
              <MethodsView
                indicators={core.indicators}
                state={state as MethodsState}
                onStateChange={handleStateChange}
              />
            </Suspense>
          )}
        </main>

        <footer className="site-footer">
          <div className="footer-inner">
            <p>
              Sources: Statistični urad Republike Slovenije (SURS), SiStat table 0723405S and CSV
              indicator exports; Geodetska uprava Republike Slovenije (GURS), Register prostorskih
              enot. See{' '}
              <InternalLink href="/methods" className="text-link">
                Data &amp; methods
              </InternalLink>{' '}
              for definitions, citations and limitations.
            </p>
          </div>
        </footer>
      </div>
    </NavigationContext.Provider>
  );
}
