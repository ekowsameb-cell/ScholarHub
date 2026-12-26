import React from 'react';

interface State { error: Error | null }

/**
 * Catches a crash in any screen so staff see a way out instead of a blank page.
 * Their data is safe: it is already saved on the device and in the cloud.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ScholarHub screen crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" style={{ maxWidth: 480, margin: '4rem auto', padding: '1.5rem', textAlign: 'center' }}>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '0.75rem' }}>Something went wrong on this screen</h2>
        <p className="text-muted" style={{ marginBottom: '1.25rem' }}>
          Your saved work is safe. Reload to carry on. If it keeps happening, tell your school administrator what you were doing.
        </p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload ScholarHub</button>
      </div>
    );
  }
}
