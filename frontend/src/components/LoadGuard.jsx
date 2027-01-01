import { Component } from 'react';

const TRIED = 'ft-reloaded-for-update';

// Shown when a part of the app cannot be downloaded: no signal, or a new version was published
// while this page was open. A new version is picked up by reloading once.
export default class LoadGuard extends Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) {
    console.warn('Part of the app could not be loaded.', error);
    if (!error.notLoaded || !navigator.onLine) return;
    try {
      const last = Number(sessionStorage.getItem(TRIED));
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(TRIED, String(Date.now()));
    } catch { return; } // without storage it could reload for ever
    window.location.reload();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <div className={this.props.className || 'wrap stack'}>
      <div className="error" role="alert">This part could not be loaded. Check your connection and try again.</div>
      <button onClick={() => window.location.reload()}>Try again</button>
    </div>;
  }
}
