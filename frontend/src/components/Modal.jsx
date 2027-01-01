import { useLayoutEffect, useRef } from 'react';
import Icon from './Icon';
import '../experience.css';

export default function Modal({ title, children, onClose, className = '', bare = false }) {
  const dialogRef = useRef(null);

  useLayoutEffect(() => {
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => {
      dialog.close();
      previous?.focus();
    };
  }, []);

  return (
    <dialog ref={dialogRef} className={`app-dialog ${className}`} aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.target === event.currentTarget &&
            (event.clientX < bounds.left || event.clientX > bounds.right ||
             event.clientY < bounds.top || event.clientY > bounds.bottom)) onClose();
      }}>
      {!bare && <div className="dialog-heading">
        <h2>{title}</h2>
        <button type="button" className="ghost icon-button" onClick={onClose} aria-label="Close dialog">
          <Icon name="close" />
        </button>
      </div>}
      {children}
    </dialog>
  );
}
