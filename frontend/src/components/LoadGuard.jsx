import { Component } from 'react';
import { reportError } from '../errors';
import Icon from './Icon';

const TRIED = 'ft-reloaded-for-update';

// Shown instead of a screen that broke, or a part of the app that cannot be downloaded: no signal,
// or a new version was published while this page was open. A new version is picked up by reloading
// once. With a className it stands in for one part of a screen, so it stays small.
export default class LoadGuard extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) { return { error: error || new Error('Unknown') }; }

  componentDidCatch(error) {
    console.warn('Part of the app could not be shown.', error);
    if (!error?.notLoaded) { reportError(error); return; }
    if (!navigator.onLine) return;
    try {
      const last = Number(sessionStorage.getItem(TRIED));
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem(TRIED, String(Date.now()));
    } catch { return; } // without storage it could reload for ever
    window.location.reload();
  }

  render() {
    const { error } = this.state, { children, className } = this.props;
    if (!error) return children;
    if (error.notLoaded || className) return <div className={className || 'wrap stack'}>
      <div className="error" role="alert">This part could not be loaded. Check your connection and try again.</div>
      <button onClick={() => window.location.reload()}>Try again</button>
    </div>;
    const page = window.location.pathname;
    return <div className="wrap crash" role="alert">
      <span className="face plain" aria-hidden="true"><Icon name="alert" size={38} /></span>
      <h1 className="title">Something went wrong</h1>
      <p>It's our fault, not yours. Your saved walks and your land are safe.
        {page === '/record' && ' If you were recording, open Record again to recover that walk.'}</p>
      <button onClick={() => window.location.reload()}><Icon name="refresh" /> Try again</button>
      {page !== '/' && <button className="secondary" onClick={() => window.location.assign('/')}>Go to Home</button>}
      <small>We've been told about it, without your name or location.</small>
    </div>;
  }
}
