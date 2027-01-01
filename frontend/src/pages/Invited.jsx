import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import LandArt from '../components/LandArt.jsx';
import { keepInvite, validCode } from '../invite';

// What someone sees after tapping a friend's invite link.
export default function Invited() {
  const { code } = useParams();
  const { isAuthed } = useAuth();
  const nav = useNavigate();
  const [host, setHost] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    if (!validCode(code)) { setError('This invite link does not work any more.'); return; }
    api.invited(code).then((info) => { if (active) setHost(info.username); })
      .catch((problem) => { if (active) setError(problem.message === 'Failed to fetch' ? 'No connection. Check your internet and try again.' : problem.message); });
    return () => { active = false; };
  }, [code, attempt]);
  const go = (to) => { if (host) keepInvite(code); nav(to, { replace: to === '/' }); };
  return (
    <main className="invited">
      <div className="invited-brand"><img src="/icons/logo-small.png" alt="" width="34" height="34" />FitTerritory</div>
      <LandArt />
      {host && <span className="face mine" aria-hidden="true">{host[0].toUpperCase()}</span>}
      <h1>{host ? `${host} wants to play with you` : error ? 'Walk your streets. Win the land.' : 'Opening your invitation...'}</h1>
      <p>Walk around your streets. The land inside your loop becomes yours, until someone takes it.</p>
      {error && <p role="alert" className="invited-error">{error} {validCode(code) && <button type="button" className="text-button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>}</p>}
      <div className="invited-go">
        {isAuthed ? <button onClick={() => go('/')} disabled={!host && !error}>{host ? `Become friends with ${host}` : 'Open FitTerritory'}</button>
          : <><button onClick={() => go('/register')} disabled={!host && !error}>{host ? 'Join and become friends' : 'Create an account'}</button>
            <button className="secondary" onClick={() => go('/login')}>I already have an account</button></>}
        {isAuthed && host && <Link to="/">Not now</Link>}
      </div>
    </main>
  );
}
