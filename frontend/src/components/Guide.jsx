import { useState } from 'react';
import Icon from './Icon';
import Modal from './Modal';

const LOOP = 'M70 128 L74 56 L122 40 L190 48 L206 92 L176 130 L96 136 Z';
const Streets = () => <path className="g-street" d="M0 48H280M0 92H280M0 136H280M54 0V170M122 0V170M190 0V170M240 0V170" />;
const PAGES = [
  { title: 'Walk or run anywhere', text: 'Press Start and go outside. Switch between walking and running any time. Your path is drawn on the map as you move.',
    art: <><Streets /><path className="g-route" d="M70 128 L74 56 L122 40 L190 48" /><circle className="g-start" cx="70" cy="128" r="7" /><circle className="g-head" cx="190" cy="48" r="9" /></> },
  { title: 'Come back to fill the loop', text: 'Finish close to where you started and everything inside is yours. A one-way walk gives you a strip along your path.',
    art: <><Streets /><path className="g-mine" d={LOOP} /><path className="g-route" d={LOOP} /><circle className="g-start" cx="70" cy="128" r="7" /></> },
  { title: 'Take ground, and keep yours', text: 'Walk over a rival’s base to take that part. They can do the same to you, so walk your area again.',
    art: <><Streets /><path className="g-rival" d="M150 24 L250 30 L244 118 L150 112 Z" /><path className="g-mine solid" d={LOOP} /><path className="g-route" d={LOOP} /></> },
  { title: 'Your home stays private', text: 'About 100 m around your start and finish is never part of a base. So make your first walk a bit longer, about 500 m or more.',
    art: <><Streets /><path className="g-mine" d="M98 135.8 L176 130 L206 92 L190 48 L122 40 L74 56 L72 86 A46 46 0 0 1 98 135.8 Z" /><circle className="g-hidden" cx="62" cy="130" r="44" /><path className="g-home" d="M50 131 L62 120 L74 131 V143 H50 Z" /></> },
];

export const guideKey = (userId) => `ft-guide-${userId}`;

export default function Guide({ onClose, onStart }) {
  const [page, setPage] = useState(0);
  const { title, text, art } = PAGES[page];
  const last = page === PAGES.length - 1;
  return (
    <Modal title="How it works" onClose={onClose} className="guide">
      <svg viewBox="0 0 280 170" aria-hidden="true">{art}</svg>
      <div className="guide-text" aria-live="polite"><h3>{title}</h3><p>{text}</p></div>
      <div className="guide-dots" role="img" aria-label={`Page ${page + 1} of ${PAGES.length}`}>
        {PAGES.map((item, i) => <i key={item.title} className={i === page ? 'on' : ''} />)}
      </div>
      <div className="dialog-actions">
        <button className="secondary" onClick={() => (page ? setPage(page - 1) : onClose())}>{page ? 'Back' : 'Skip'}</button>
        <button onClick={() => (last ? onStart() : setPage(page + 1))}>{last ? <>Start <Icon name="arrow-right" size={18} /></> : 'Next'}</button>
      </div>
    </Modal>
  );
}
