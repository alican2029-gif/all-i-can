'use client';
// Fehlergrenze (AP H3): Ein Fehler in einem Werkzeug zeigt eine ruhige Seite statt eines weißen Bildschirms. Die Fehlermeldung selbst
// erscheint nie in der Oberfläche (sie könnte Daten enthalten); die Einzelheiten stehen nur in der Konsole des Geräts.
import { Component, type ReactNode } from 'react';

interface Props { children: ReactNode; /** Wechselt der Wert (z. B. Werkzeug oder Seite), wird die Grenze zurückgesetzt */ resetKey?: string; /** ganze Anwendung statt nur ein Werkzeug */ full?: boolean }
interface State { failed: boolean; bomb: boolean }

/** nur Entwicklung: löst einen echten Darstellungsfehler aus, damit sich die Grenze prüfen lässt (`window.dispatchEvent(new Event('allican-test-crash'))`) */
function Bomb(): ReactNode { throw new Error('Test-Absturz'); }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, bomb: false };
  static getDerivedStateFromError(): Partial<State> { return { failed: true, bomb: false }; }
  componentDidCatch(error: Error) { console.error('[Oberfläche] Fehler abgefangen:', error.name); }
  componentDidUpdate(prev: Props) { if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false, bomb: false }); }
  private onCrash = () => this.setState({ bomb: true });
  componentDidMount() { if (process.env.NODE_ENV !== 'production' && !this.props.full) window.addEventListener('allican-test-crash', this.onCrash); }
  componentWillUnmount() { window.removeEventListener('allican-test-crash', this.onCrash); }
  render() {
    if (!this.state.failed) return <>{this.props.children}{this.state.bomb && <Bomb />}</>;
    return <ErrorPanel full={this.props.full} />;
  }
}

export function ErrorPanel({ full }: { full?: boolean }) {
  return (
    <div role="alert" data-testid="error-boundary" className={`mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm ${full ? 'mt-24' : 'mt-8'}`}>
      <h1 className="text-lg font-extrabold text-slate-900">Hier ist etwas schiefgelaufen</h1>
      <p className="mt-2 text-sm text-slate-700">Ihre Daten sind nicht verloren: Was gespeichert war, bleibt gespeichert. Bitte laden Sie die Seite neu oder gehen Sie zur Startseite.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => location.reload()} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white">Seite neu laden</button>
        <a href="#/start" onClick={() => setTimeout(() => location.reload(), 0)} className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800">Zur Startseite</a>
      </div>
    </div>
  );
}
