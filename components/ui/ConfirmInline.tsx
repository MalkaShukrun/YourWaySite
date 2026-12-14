"use client";

type Props = {
  question: string;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

// "Are you sure?" in place of the buttons that asked — for questions that
// aren't cancellations (replacing a guest, D5). Cancellations use
// ConfirmAction. "חזרה" backs out: "ביטול" is kept for cancellations.
export function ConfirmInline({ question, confirmLabel, pendingLabel, pending, onConfirm, onCancel }: Props) {
  return (
    <span className="confirm-inline">
      <span>{question}</span>
      <button type="button" className="btn btn-ghost" disabled={pending} onClick={onConfirm}>
        {pending ? pendingLabel : confirmLabel}
      </button>
      <button type="button" className="btn btn-secondary" onClick={onCancel}>חזרה</button>
    </span>
  );
}
