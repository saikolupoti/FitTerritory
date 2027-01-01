import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import Icon from '../components/Icon.jsx';
import { canVibrate, feel, feelOn, readySound, setFeel } from '../feel';
import { needsHomeScreen, pushState, turnPushOff, turnPushOn } from '../push';

const KINDS = [
  ['land', 'bases', 'Someone takes my land', 'The one worth keeping on', ''],
  ['friends', 'users', 'Friends', 'Requests, and friends who join', 'friend'],
  ['streak', 'flame', 'Streak reminder', 'Only on a day it would end', 'orange'],
  ['quietHours', 'moon', 'Quiet hours', 'Nothing from 10 pm to 7 am', 'plain'],
];

function Switch({ icon, tone, title, detail, on, disabled, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="setting" disabled={disabled} onClick={() => onChange(!on)}>
      <span className={`face ${tone}`} aria-hidden="true"><Icon name={icon} size={22} /></span>
      <span className="grow"><strong>{title}</strong><span>{detail}</span></span>
      <i className="switch" aria-hidden="true" />
    </button>
  );
}

export default function Settings() {
  const { user } = useAuth();
  const [state, setState] = useState(() => pushState(user.userId));
  const [choices, setChoices] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sound, setSound] = useState(() => feelOn('sound'));
  const [vibration, setVibration] = useState(() => feelOn('vibration'));
  const on = state === 'on';

  useEffect(() => {
    if (!on) return;
    let active = true;
    api.push().then((info) => { if (active) setChoices(info.choices); }).catch((problem) => { if (active) setError(problem.message); });
    return () => { active = false; };
  }, [on]);

  async function toggle(wanted) {
    setBusy(true); setError('');
    try {
      if (wanted) await turnPushOn(user.userId); else await turnPushOff(user.userId);
    } catch (problem) { setError(`That did not work: ${problem.message}`); }
    setState(pushState(user.userId));
    setBusy(false);
  }
  async function choose(key, value) {
    const before = choices;
    setChoices({ ...before, [key]: value }); setBusy(true); setError('');
    try { await api.savePush({ ...before, [key]: value }); }
    catch (problem) { setChoices(before); setError(`Not saved: ${problem.message}`); }
    setBusy(false);
  }

  return (
    <div className="wrap stack settings-page">
      <h1 className="title">Notifications and sound</h1>
      <section className="settings" aria-label="Notifications">
        {state === 'unsupported' ? <p className="settings-note"><strong>{needsHomeScreen() ? 'Add FitTerritory to your Home Screen first' : 'This browser cannot show notifications'}</strong>
          {needsHomeScreen() ? 'On an iPhone, tap Share in Safari, then Add to Home Screen. Open FitTerritory from there and come back to this page.'
            : 'Your alerts are still in the app, under the bell.'}</p>
          : state === 'blocked' ? <p className="settings-note"><strong>Notifications are blocked</strong>Allow them for this site in your browser's settings, then reload this page.</p>
            : <Switch icon="bell" tone="" title="Notifications on this phone" detail="At most 3 a day" on={on} disabled={busy} onChange={toggle} />}
        {on && choices && KINDS.map(([key, icon, title, detail, tone]) => <Switch key={key} icon={icon} tone={tone} title={title} detail={detail}
          on={choices[key]} disabled={busy} onChange={(value) => choose(key, value)} />)}
      </section>
      {error && <div className="notice error" role="alert">{error}</div>}
      <h2 className="section-heading">While walking</h2>
      <section className="settings" aria-label="While walking">
        <Switch icon="sound" tone="plain" title="Sound" detail="When your loop closes and when you win" on={sound}
          onChange={(value) => { setFeel('sound', value); setSound(value); if (value) { readySound(); feel('loop'); } }} />
        {canVibrate() ? <Switch icon="activity" tone="plain" title="Vibration" detail="At the same moments" on={vibration}
          onChange={(value) => { setFeel('vibration', value); setVibration(value); if (value) feel('loop'); }} />
          : <p className="settings-note">Vibration works on Android phones only.</p>}
      </section>
    </div>
  );
}
