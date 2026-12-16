"use client";

import { useEffect, useId, useRef, useState, type FormEventHandler, type KeyboardEvent, type ReactNode } from "react";
import { trapTab } from "./focusTrap";

type Props = {
  icon: ReactNode;
  title: string;
  description: string;
  error: string; // the server's answer, under the fields
  submitLabel: string;
  submitDisabled: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
  children: ReactNode; // the fields
};

// The design's small modal form: a close button, an icon, a title with a line
// under it, the fields, and a full-width submit button. Clicking outside it or
// pressing Escape closes it; Tab goes round inside it; once it closes, focus
// goes back to whatever opened it (like ConfirmAction's pop-up).
export function ModalForm({ icon, title, description, error, submitLabel, submitDisabled, onSubmit, onClose, children }: Props) {
  const titleId = useId();
  const cardRef = useRef<HTMLFormElement>(null);
  // Read while rendering, before a field's autoFocus moves focus into the form.
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));
  useEffect(() => {
    const card = cardRef.current;
    // A form without a field that takes focus by itself: focus moves to the
    // form, so the keyboard (Tab, Escape) and screen readers are inside it.
    if (card && !card.contains(document.activeElement)) card.focus();
    // Only once the form has really left the page: React's dev-mode remount
    // runs this cleanup too, and must not pull focus out of the open form.
    return () => queueMicrotask(() => {
      if (!card?.isConnected && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    });
  }, [opener]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      // An open list or picker inside closes first (usePopover); the next Escape closes this.
      if (cardRef.current?.querySelector('[aria-expanded="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else trapTab(event, cardRef.current);
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form ref={cardRef} className="modal-card small-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate>
        <button type="button" className="modal-close" onClick={onClose} aria-label="סגירה">×</button>
        <span className="modal-icon">{icon}</span>
        <h2 id={titleId}>{title}</h2>
        <p>{description}</p>
        {children}
        {error && <p className="form-alert" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary full-button" disabled={submitDisabled}>{submitLabel}</button>
      </form>
    </div>
  );
}
