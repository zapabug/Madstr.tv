import { Component, type ErrorInfo, type ReactNode } from 'react';

// When a screen throws while drawing (everything it shows comes from relays, feeds and files, so one odd event
// can do it), only that screen is replaced by a card with one way out, instead of the whole app going black
// (audit 2026-12-12 M3). The button is a focus start point, so OK on a remote works at once.

interface Props {
  children: ReactNode;
  /** The card's way out: back to the board (inside the app) or a fresh start (around the whole app). */
  recover: 'board' | 'reload';
  /** A new value (the route) clears the error, so leaving the broken screen brings the app back. */
  resetKey?: string;
}

interface State {
  failed: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[app] a screen failed to draw:', error, info.componentStack);
  }

  componentDidUpdate(before: Props): void {
    if (this.state.failed && before.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  private readonly recover = () => {
    if (this.props.recover === 'reload') {
      location.hash = '#/';
      location.reload();
      return;
    }
    if (location.hash === '#/' || location.hash === '') this.setState({ failed: false });
    else location.hash = '#/';
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const board = this.props.recover === 'board';
    return (
      <div className="crash">
        <div className="leave" role="alert">
          <h2>{board ? 'This screen broke' : 'Juke⚡tr broke'}</h2>
          <p>Something it was showing could not be drawn.</p>
          <div className="leave-buttons">
            <button type="button" className="chip-btn solid" data-nav data-nav-start="1" autoFocus onClick={this.recover}>
              {board ? 'Back to the board' : 'Start again'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
