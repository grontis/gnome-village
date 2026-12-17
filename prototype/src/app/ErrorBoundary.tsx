import { Component, type ReactNode } from 'react';
import { MessageScreen } from './MessageScreen';

/** The last resort: a plain message instead of a blank page. React logs the error itself. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <MessageScreen title="Something went wrong">
        <p>
          Gnome Village has stopped. Answers that were already saved are safe. Reload the page to carry on.
        </p>
      </MessageScreen>
    );
  }
}
