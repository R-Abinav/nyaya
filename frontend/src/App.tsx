import { Component, type ReactNode } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/layout';
import { HomePage } from './components/home-page';
import { JurorsPage } from './components/jurors-page';
import { JurorDetailPage } from './components/juror-detail-page';
import { CasesPage } from './components/cases-page';
import { CaseDetailPage } from './components/case-detail-page';
import { MyPositionsPage } from './components/my-positions-page';
import { DemoTriggerPage } from './components/demo-trigger-page';
import { HirePage } from './components/hire-page';
import { LedgerPage } from './components/ledger-page';
import { Button } from './components/ui';

// ─── Error boundary ───────────────────────────────────────────────────────────

type EBState = { error?: Error };

class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Nyaya] render error', error); }
  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
          <p className="text-sm font-medium text-ink">Something went wrong</p>
          <p className="text-sm text-muted-fg max-w-xs">{this.state.error.message}</p>
          <Button onClick={() => this.setState({ error: undefined })}>Try again</Button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── 404 ──────────────────────────────────────────────────────────────────────

function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 py-24">
      <p className="font-mono text-micro text-ink-3">404</p>
      <h1 className="font-serif text-h2 text-ink">No page at {pathname}</h1>
      <p className="text-body text-ink-2">The address may be mistyped, or the page may have moved.</p>
      <nav className="flex flex-wrap gap-x-5 gap-y-2 text-ui">
        <Link to="/" className="link-ext">Home</Link>
        <Link to="/cases" className="link-ext">Cases</Link>
        <Link to="/jurors" className="link-ext">Jurors</Link>
        <Link to="/hire" className="link-ext">Hire the Court</Link>
        <Link to="/ledger" className="link-ext">Court ledger</Link>
      </nav>
    </div>
  );
}

// ─── App ──────────────────────────────────────────────────────────────────────

export function App() {
  return (
    <ErrorBoundary>
      <Routes>
        {/* Main app shell */}
        <Route element={<Layout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/jurors" element={<JurorsPage />} />
          <Route path="/jurors/:id" element={<JurorDetailPage />} />
          <Route path="/hire" element={<HirePage />} />
          <Route path="/ledger" element={<LedgerPage />} />
          <Route path="/cases" element={<CasesPage />} />
          <Route path="/cases/:id" element={<CaseDetailPage />} />
          <Route path="/my-positions" element={<MyPositionsPage />} />
          <Route path="/admin/demo" element={<DemoTriggerPage />} />
          {/* Unknown routes: a plain 404 inside the app shell, not a silent redirect */}
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}
