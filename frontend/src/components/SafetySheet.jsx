import { useState } from 'react';
import { lessMotion } from './CountUp';
import Icon from './Icon';
import Modal from './Modal';

const key = (userId) => `ft-safety-${userId}`;
const seen = (userId) => { try { return !!localStorage.getItem(key(userId)); } catch { return false; } };
const RULES = [['eye', 'Look up when you cross a road.'], ['road', 'Stay on public paths.'], ['gate', 'Never enter private land to win it.']];

// Slides up over the whole lower part of the screen before the first walk, once.
export default function SafetySheet({ userId }) {
  const [show, setShow] = useState(() => !seen(userId));
  const [leaving, setLeaving] = useState(false);
  if (!show) return null;
  function understood() {
    try { localStorage.setItem(key(userId), 'seen'); } catch { /* shown again next time */ }
    if (lessMotion()) { setShow(false); return; }
    setLeaving(true);
    setTimeout(() => setShow(false), 280);
  }
  return (
    <Modal title="Walk safely" bare onClose={() => {}} className={`safety-sheet ${leaving ? 'leaving' : ''}`}>
      <h2>Walk safely</h2>
      <ul>{RULES.map(([icon, text]) => <li key={icon}><span aria-hidden="true"><Icon name={icon} size={28} /></span>{text}</li>)}</ul>
      <button onClick={understood}>I understand</button>
    </Modal>
  );
}
