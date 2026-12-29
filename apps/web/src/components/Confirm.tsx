import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** A window that asks "are you sure?". It is drawn at the end of the page, so the styles of the place it was opened from do not change it. The browser keeps the keyboard inside it, and Escape means no. */
export function Confirm({ title, yes, danger, busy, error, onYes, onNo, children }: { title: string; yes: string; danger?: boolean; busy: boolean; error: string | null; onYes: () => void; onNo: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    if (d.showModal) d.showModal(); else d.setAttribute('open', ''); // The test browser does not know showModal.
    return () => d.close?.();
  }, []);
  return createPortal(<dialog ref={box} className="sure" aria-label={title} onCancel={(e) => { e.preventDefault(); if (!busy) onNo(); }}>
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); onYes(); }}><h2>{title}</h2>{children}
      {error && <div className="error" role="alert">{error}</div>}
      <div className="btns"><button type="button" className="btn" disabled={busy} onClick={onNo}>No, go back</button><button className={`btn ${danger ? 'no' : 'main'}`} disabled={busy}>{yes}</button></div></form>
  </dialog>, document.body);
}
