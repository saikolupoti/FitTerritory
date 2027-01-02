import { useEffect, useState } from 'react';
import { api } from '../api';
import { NAME_MAX, isUnnamed, nameIdeas, nameLength } from '../names';
import Modal from './Modal';

// `fresh` right after winning: it can be skipped, and offers ideas.
export default function NameLand({ land, fresh = false, username, onClose, onSaved }) {
  const [name, setNameText] = useState(isUnnamed(land.name) ? '' : land.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [city, setCity] = useState(land.city);
  useEffect(() => { // only for an idea, so it may fail
    if (!fresh || land.city) return;
    let active = true;
    api.territory(land.id).then((found) => { if (active) setCity(found?.city); }).catch(() => {});
    return () => { active = false; };
  }, [fresh, land.city, land.id]);
  const length = nameLength(name);
  const refused = /not allowed/.test(error);
  const setName = (value) => { setNameText(value); setError(''); };
  async function save(event) {
    event.preventDefault();
    if (busy || length < 2 || length > NAME_MAX) return;
    setBusy(true); setError('');
    try { onSaved(await api.renameTerritory(land.id, name.trim())); }
    catch (problem) { setError(problem.message); setBusy(false); }
  }
  return (
    <Modal title={fresh ? 'Name your new land' : 'Name your land'} onClose={onClose} className="name-sheet">
      <form className="stack" onSubmit={save}>
        <label className="name-field"><span>Everyone who looks at the map will see it.</span>
          <span className="name-box"><input value={name} onChange={(event) => setName(event.target.value)} autoFocus={!fresh} autoComplete="off"
            enterKeyHint="done" maxLength={60} placeholder="Like Lake Kingdom" aria-label="Name" aria-invalid={refused || undefined} disabled={busy} />
            <small className={length > NAME_MAX ? 'over' : ''}>{length} of {NAME_MAX}</small></span></label>
        {isUnnamed(land.name) && <div className="ideas" role="group" aria-label="Ideas">
          {nameIdeas({ username, city }).map((idea) => <button type="button" className="secondary" key={idea} onClick={() => setName(idea)}>{idea}</button>)}</div>}
        {error && <div className={refused ? 'name-problem' : 'notice error'} role="alert">{error}</div>}
        <div className="dialog-actions"><button type="button" className="secondary" onClick={onClose}>{fresh ? 'Skip' : 'Cancel'}</button>
          <button type="submit" disabled={busy || refused || length < 2 || length > NAME_MAX}>{busy ? 'Saving...' : 'Save name'}</button></div>
      </form>
    </Modal>
  );
}
