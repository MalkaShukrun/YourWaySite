"use client";

import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CircleAlert } from "lucide-react";
import { iconProps } from "@/components/ui/icon";
import { showToast } from "@/components/ui/Toast";

// Every action that cancels, removes or deletes something saved
// (docs/CANCELLATION-SPEC.md): one button, shaped like "עריכה" with red text,
// that asks first in a pop-up naming the item. Only "כן, …" acts; "חזרה", Esc
// or a click outside changes nothing.

type Verb = "cancel" | "remove" | "delete";

const WORDS: Record<Verb, { yes: string; pending: string }> = {
  cancel: { yes: "כן, לבטל", pending: "מבטל..." },
  remove: { yes: "כן, להסיר", pending: "מסיר..." },
  delete: { yes: "כן, למחוק", pending: "מוחק..." },
};

// What it acts on, as the pop-up shows it: a bold line (the route, the name,
// the address) and, under it, the date and time or other details.
export type ConfirmItem = { title: ReactNode; details?: ReactNode };

// Every pop-up has the same parts, in this order, each shown only when it has
// something: the item, the sentence on what follows, the warning, the
// checkbox, then the buttons (docs/CANCELLATION-SPEC.md §4.1).
type DialogProps = {
  verb: Verb;
  question: string; // the title: "לבטל את ההרשמה?"
  item: ConfirmItem;
  note?: ReactNode; // what follows: "אי אפשר להחזיר אותה."
  warning?: ReactNode; // what she should do first: "יש נוסעות רשומות. עדכני אותן על השינוי."
  checkbox?: ConfirmCheckbox; // the other leg of a return trip
  pending: boolean; // while it works: nothing can be pressed or closed
  onConfirm: () => void;
  onBack: () => void;
};

// "לבטל גם את נסיעת החזור באותו יום": the caller keeps it, unchecked to start.
type ConfirmCheckbox = { label: string; checked: boolean; onChange: (checked: boolean) => void };

// The pop-up itself, over the page. Focus starts on "חזרה", so a stray Enter
// changes nothing, and stays inside it (Tab goes round).
function ConfirmDialog({ verb, question, item, note, warning, checkbox, pending, onConfirm, onBack }: DialogProps) {
  const titleId = useId();
  const textId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const words = WORDS[verb];

  useEffect(() => backRef.current?.focus(), []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!pending) onBack();
    } else if (event.key === "Tab") {
      const focusable = [...(cardRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)") ?? [])];
      if (!focusable.length) return event.preventDefault();
      const [first, last] = [focusable[0], focusable[focusable.length - 1]];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  return createPortal(
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !pending && onBack()}>
      <div
        ref={cardRef}
        className="modal-card small-modal confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        onKeyDown={onKeyDown}
      >
        <span className="modal-icon confirm-dialog-icon"><CircleAlert {...iconProps} size={22} /></span>
        <h2 id={titleId}>{question}</h2>
        <div id={textId}>
          <div className="confirm-item">
            <strong>{item.title}</strong>
            {item.details && <span>{item.details}</span>}
          </div>
          {note && <p className="confirm-note">{note}</p>}
        </div>
        {warning && (
          <p className="form-alert confirm-warning" role="alert">
            {warning}
          </p>
        )}
        {checkbox && (
          <label className="check-row">
            <input type="checkbox" checked={checkbox.checked} disabled={pending} onChange={(event) => checkbox.onChange(event.target.checked)} />
            <span>{checkbox.label}</span>
          </label>
        )}
        <div className="confirm-dialog-buttons">
          <button type="button" className="btn btn-secondary btn-cancel" disabled={pending} onClick={onConfirm}>
            {pending ? words.pending : words.yes}
          </button>
          <button ref={backRef} type="button" className="btn btn-secondary" disabled={pending} onClick={onBack}>
            חזרה
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type Props = Omit<DialogProps, "pending" | "onConfirm" | "onBack"> & {
  label: string; // the button: "ביטול ההרשמה"
  ariaLabel?: string; // when the label alone doesn't say which row
  // Resolves with an error to show, or nothing. An action that redirects to a
  // page with its own notice never resolves.
  onConfirm: () => Promise<{ error?: string } | void | undefined>;
  // The toast once it's done; left out when the action's page shows its own.
  success?: string;
  onClose?: () => void; // put the checkbox back to unchecked
};

// The button, and its pop-up while it asks. Backing out puts focus back on the
// button; after an error too, with the error as a toast, so she can try again.
export function ConfirmAction({ verb, label, ariaLabel, question, item, note, warning, checkbox, onConfirm, success, onClose }: Props) {
  const [asking, setAsking] = useState(false);
  const [pending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);

  function close(focusButton = true) {
    setAsking(false);
    onClose?.();
    if (focusButton) triggerRef.current?.focus();
  }

  const confirm = () =>
    startTransition(async () => {
      const result = await onConfirm();
      if (result?.error) {
        showToast(result.error);
        close();
        return;
      }
      if (success) showToast(success);
      close(false);
    });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="btn btn-secondary btn-cancel"
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
      {asking && (
        <ConfirmDialog
          verb={verb}
          question={question}
          item={item}
          note={note}
          warning={warning}
          checkbox={checkbox}
          pending={pending}
          onConfirm={confirm}
          onBack={() => close()}
        />
      )}
    </>
  );
}
