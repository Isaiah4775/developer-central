import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** Last line of defence: a render crash surfaces an explanation, not a blank window. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Unhandled interface error", error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="error-screen" role="alert">
          <span className="logo" aria-hidden="true">
            ◆
          </span>
          <h1 className="error-screen__title">The interface hit an unexpected error</h1>
          <p className="error-screen__message">{this.state.error.message}</p>
          <p className="error-screen__hint">
            Files on disk are untouched; only unsaved editor changes could be affected.
            Reloading the interface is safe.
          </p>
          <button
            className="btn btn--primary"
            onClick={() => window.location.reload()}
          >
            Reload interface
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
