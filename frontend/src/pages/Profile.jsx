import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth.jsx';
import { forgetDevice } from '../push';
import { useTheme } from '../theme.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { ProfileBadges } from '../components/Badges.jsx';
import ChangePassword from '../components/ChangePassword.jsx';
import DeleteAccount from '../components/DeleteAccount.jsx';
import Guide from '../components/Guide.jsx';
import { SkeletonBlock } from '../components/Skeleton.jsx';

const EMOJIS = [
  ['🏃', 'Runner'], ['🚶', 'Walker'], ['🏅', 'Medal'], ['🔥', 'Fire'], ['⚡', 'Lightning'],
  ['🌟', 'Star'], ['🐺', 'Wolf'], ['🦅', 'Eagle'], ['🐯', 'Tiger'],
  ['🚀', 'Rocket'], ['🏔️', 'Mountain'], ['🌊', 'Wave'],
];
const COLORS = [
  ['#C43A00', 'Orange'], ['#356AA0', 'Blue'], ['#15803d', 'Green'], ['#7e22ce', 'Purple'],
  ['#be185d', 'Rose'], ['#0e7490', 'Teal'], ['#475569', 'Slate'],
];
const THEME_OPTIONS = [
  { key: 'auto', label: 'Auto', icon: 'auto' },
  { key: 'light', label: 'Light', icon: 'sun' },
  { key: 'dark', label: 'Dark', icon: 'moon' },
];

function memberDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not available' :
    date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function Profile() {
  const { user, logout, updateUser } = useAuth();
  const { mode, effective, setMode } = useTheme();
  const avKey = `ft-avatar-${user?.userId}`;
  const [avatar, setAvatar] = useState(null);
  const [avatarError, setAvatarError] = useState('');
  const [prof, setProf] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [guide, setGuide] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [changing, setChanging] = useState(false);
  const nav = useNavigate();
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    setAvatar(null);
    setAvatarError('');
    try {
      const stored = localStorage.getItem(avKey);
      if (!stored) return;
      const value = JSON.parse(stored);
      if (!value || typeof value !== 'object' ||
        (value.emoji != null && !EMOJIS.some(([emoji]) => emoji === value.emoji)) ||
        (value.color != null && !/^#[0-9a-f]{6}$/i.test(value.color))) {
        throw new Error('Saved avatar has an invalid format.');
      }
      setAvatar(value);
    } catch (error) {
      console.warn('Unable to read the device avatar.', error);
      setAvatarError('Your saved avatar could not be loaded. Choose an avatar to save it again.');
    }
  }, [avKey]);

  useEffect(() => {
    let active = true;
    async function loadProfile() {
      setLoading(true);
      setLoadError('');
      try {
        const me = await api.me();
        if (active) setProf(me);
      } catch (error) {
        if (active) setLoadError(error.message || 'Unable to load your profile.');
      } finally {
        if (active) setLoading(false);
      }
    }
    loadProfile();
    return () => { active = false; };
  }, [user?.userId, reload]);

  const username = prof?.username || user?.username || 'Your profile';
  const initial = username.charAt(0).toUpperCase();
  const color = avatar?.color || COLORS[0][0];

  // Stop this phone's notifications first, while the server still knows who is asking.
  async function leave() {
    setLeaving(true);
    await Promise.race([forgetDevice().catch((error) => console.warn('Notifications could not be stopped.', error.message)),
      new Promise((resolve) => { setTimeout(resolve, 3000); })]);
    logout();
  }

  function saveAvatar(next) {
    setAvatarError('');
    try {
      localStorage.setItem(avKey, JSON.stringify(next));
      setAvatar(next);
    } catch (error) {
      console.warn('Unable to save the device avatar.', error);
      setAvatarError('This avatar could not be saved on your device. Your previous choice is unchanged.');
    }
  }

  function resetDraft() {
    setName(prof?.username || '');
    setCity(prof?.city || '');
    setSaveError('');
  }

  function closeEditor() {
    if (saving) return;
    resetDraft();
    setEditing(false);
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (saving || name.trim().length < 2) return;
    setSaving(true);
    setSaveError('');
    try {
      const result = await api.updateProfile({ username: name.trim(), city: city.trim() });
      setProf(result);
      updateUser({ username: result.username });
      setEditing(false);
    } catch (error) {
      setSaveError(error.message || 'Unable to save your profile.');
    } finally {
      setSaving(false);
    }
  }

  const refused = /not allowed/.test(saveError);
  return (
    <div className="wrap stack profile-page">
      <h1 className="title">Profile</h1>

      {loadError && (
        <div className="stack">
          <div className="error" role="alert">{loadError}</div>
          <button className="secondary" onClick={() => setReload((value) => value + 1)}>
            <Icon name="refresh" /> Try again
          </button>
        </div>
      )}

      <section className="stack profile-identity" aria-label="Identity">
        <div className="row profile-identity-row">
          <button className="profile-avatar" style={{ background: color }}
            onClick={() => setPicking((value) => !value)} aria-label="Customize avatar on this device"
            aria-expanded={picking} aria-controls="avatar-picker">
            {avatar?.emoji || initial}
            <span className="profile-avatar-edit"><Icon name="edit" size={12} /></span>
          </button>
          <div className="grow">
            <h2 className="profile-name">{username}</h2>
            <div className="muted profile-city"><Icon name="location" size={16} />
              {prof ? prof.city || 'City not set' : 'City unavailable'}
            </div>
          </div>
          <button className="secondary" disabled={loading || !prof}
            onClick={() => { resetDraft(); setEditing(true); }}>
            <Icon name="edit" size={16} /> Edit
          </button>
        </div>
        {avatarError && <div className="error" role="alert">{avatarError}</div>}

        {picking && (
          <div id="avatar-picker" className="avatar-picker stack">
            <fieldset className="profile-choices">
              <legend>Avatar, saved only on this device</legend>
              <div className="emoji-row">
                <button className={`emoji-opt ${!avatar?.emoji ? 'active' : ''}`}
                  onClick={() => saveAvatar({ ...avatar, emoji: null })}
                  aria-label="Use your initial" aria-pressed={!avatar?.emoji}>{initial}</button>
                {EMOJIS.map(([emoji, label]) => (
                  <button key={label} className={`emoji-opt ${avatar?.emoji === emoji ? 'active' : ''}`}
                    onClick={() => saveAvatar({ ...avatar, emoji })}
                    aria-label={label} aria-pressed={avatar?.emoji === emoji}>{emoji}</button>
                ))}
              </div>
            </fieldset>
            <fieldset className="profile-choices">
              <legend>Avatar color</legend>
              <div className="emoji-row">
                {COLORS.map(([value, label]) => (
                  <button key={value} className={`color-opt ${color === value ? 'active' : ''}`}
                    style={{ background: value }} aria-label={label} aria-pressed={color === value}
                    onClick={() => saveAvatar({ ...avatar, color: value })}>
                    {color === value && <Icon name="check" />}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        )}
      </section>

      {loading && !prof && <SkeletonBlock height={90} label="Loading your profile..." />}
      {prof && <section className="home-stats" aria-label="Your progress">
        <div><strong>{(prof.totalPoints ?? 0).toLocaleString()}</strong><span>points</span></div>
        <div><strong>{(prof.streakCount ?? 0).toLocaleString()}</strong><span>day streak</span></div>
        <Link to="/leaderboard"><Icon name="trophy" size={26} /><span>Leaderboard</span></Link>
      </section>}
      <ProfileBadges userId={user?.userId} />
      <Link className="button-link clear" to="/progress"><Icon name="activity" /> Your bests and your week</Link>
      <Link className="button-link clear" to="/settings"><Icon name="bell" /> Notifications and sound</Link>

      <section aria-labelledby="account-heading">
        <h2 id="account-heading" className="section-heading">Account</h2>
        <dl className="profile-details">
          <div className="prof-row"><dt>Email</dt><dd>{prof?.email || 'Not available'}</dd></div>
          <div className="prof-row"><dt>Member since</dt><dd>{memberDate(prof?.createdAt)}</dd></div>
        </dl>
        <button className="secondary password-button" onClick={() => setChanging(true)}><Icon name="lock" size={18} /> Change password</button>
      </section>
      {changing && <ChangePassword onClose={() => setChanging(false)} />}

      <section className="stack" aria-labelledby="appearance-heading">
        <h2 id="appearance-heading" className="section-heading">Appearance</h2>
        <div className="theme-seg" role="group" aria-label="Appearance">
          {THEME_OPTIONS.map((option) => (
            <button key={option.key} className={mode === option.key ? 'active' : ''}
              aria-pressed={mode === option.key} onClick={() => setMode(option.key)}>
              <Icon name={option.icon} size={18} /> {option.label}
            </button>
          ))}
        </div>
        {mode === 'auto' && <p className="profile-note">Light from 7 am to 7 pm, then dark. Currently {effective}.</p>}
      </section>

      <button className="secondary" onClick={() => setGuide(true)}><Icon name="info" /> How it works</button>
      {guide && <Guide onClose={() => setGuide(false)} onStart={() => nav('/record')} />}
      <button className="secondary profile-logout" onClick={leave} disabled={leaving}><Icon name="logout" /> Log out</button>
      <button className="text-button delete-link" onClick={() => setDeleting(true)}><Icon name="trash" size={18} /> Delete my account</button>
      {deleting && <DeleteAccount onClose={() => setDeleting(false)} />}

      {editing && (
        <Modal title="Edit profile" onClose={closeEditor}>
          <form className="stack profile-form" onSubmit={saveProfile} aria-busy={saving}>
            <label className="stack" htmlFor="profile-name">
              <span>Display name</span>
              <input id="profile-name" name="username" autoComplete="nickname" autoFocus
                value={name} onChange={(event) => { setName(event.target.value); setSaveError(''); }} aria-invalid={refused || undefined}
                minLength={2} maxLength={40} required disabled={saving} />
            </label>
            <label className="stack" htmlFor="profile-city">
              <span>City</span>
              <input id="profile-city" name="city" autoComplete="address-level2"
                value={city} onChange={(event) => setCity(event.target.value)}
                placeholder="e.g. Hyderabad" maxLength={100} disabled={saving} />
            </label>
            {saveError && <div className={refused ? 'name-problem' : 'error'} role="alert">{saveError}</div>}
            <div className="row">
              <button type="button" className="secondary grow" onClick={closeEditor} disabled={saving}>Cancel</button>
              <button type="submit" className="grow" disabled={saving || refused || name.trim().length < 2}>
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
