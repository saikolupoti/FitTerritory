import { useEffect, useRef, useState } from 'react';
import { ROUGH_METERS, watchMe } from '../location';
import { metresText } from '../land';
import { carryOnState, kmText, recordedMeters } from '../sendRecording';
import Modal from './Modal';

const ago = (minutes) => (minutes < 1 ? 'less than a minute ago' : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`);
const WAIT = 12_000;

// A walk that stopped by itself, for example because the phone closed the browser. It can go on
// only soon after and close to where it stopped; what happened in between is never counted.
export default function CarryOn({ draft, busy, onContinue, onFinish, onDelete, onClose }) {
  const soon = carryOnState(draft, null).why === 'unknown';
  const [place, setPlace] = useState(null); // where the person is, or 'none'
  useEffect(() => {
    if (!soon) return;
    let rough = true;
    const stop = watchMe((fix) => { if (fix.accuracy <= ROUGH_METERS) { rough = false; setPlace(fix); } }, () => setPlace((now) => now || 'none'));
    const timer = setTimeout(() => { if (rough) setPlace('none'); }, WAIT);
    return () => { clearTimeout(timer); stop(); };
  }, [soon]);

  const here = place === 'none' ? null : place;
  const { can, why, minutes, away } = carryOnState(draft, here);
  const meters = draft.source === 'live' ? recordedMeters(draft) : 0, km = kmText(meters);
  const enough = draft.source === 'draw' ? draft.drawPoints.length >= 3 : draft.livePoints.length >= 2;
  const looking = soon && !place;
  const [title, text] = looking ? ['Carry on with your walk?', 'Checking how far you are from where you stopped...']
    : can ? ['Carry on with your walk?', `You stopped ${ago(minutes)}, ${metresText(away)} from here. You have ${km} so far.`]
      : !enough ? ['This walk is too short to save', 'Nothing was recorded before it stopped.']
        : why === 'far' ? ['You moved too far to continue', `You are ${metresText(away)} from where your walk stopped. Your first ${km} is safe. Save it, then start a new walk.`]
          : why === 'unknown' ? ['Your walk is safe', `We could not find where you are, so this walk can't go on. Your first ${km} can still be saved.`]
            : why === 'late' ? ['Your walk is safe', `It stopped more than 30 minutes ago, so it can't go on. Your first ${km} can still be saved.`]
              : ['Your walk is safe', 'Save what was recorded, then start a new one.'];
  // The heading has the focus until Continue can be used.
  const headRef = useRef(null), goRef = useRef(null);
  useEffect(() => { (can ? goRef : headRef).current?.focus(); }, [can]);
  return (
    <Modal title={title} bare onClose={onClose} className="moment left carry-on">
      <h2 ref={headRef} tabIndex={-1}>{title}</h2><p role="status">{text}</p>
      <div className="dialog-actions stacked">
        {(can || looking) && <button ref={goRef} disabled={busy || !can} onClick={onContinue}>{looking ? 'Checking...' : 'Continue'}</button>}
        {enough && <button className={can || looking ? 'secondary' : ''} disabled={busy} onClick={onFinish}>{can || looking ? 'Finish with what I have' : meters ? `Save my ${km}` : 'Save it'}</button>}
        {!can && !looking && <button className="secondary" disabled={busy} onClick={onDelete}>Delete this walk</button>}
      </div>
    </Modal>
  );
}
