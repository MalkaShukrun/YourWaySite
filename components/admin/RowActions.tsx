"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ConfirmAction, type ConfirmItem } from "@/components/ui/ConfirmAction";
import { Toast } from "@/components/ui/Toast";

type Action = () => Promise<{ error?: string }>;

type Props = {
  // "מחיקת הקבוצה" and the rest, with the row as the pop-up names it; left
  // out when the row can't be deleted.
  remove?: { label: string; question: string; item: ConfirmItem; note: string; success: string; action: Action };
  children: (run: (action: Action) => void, pending: boolean) => ReactNode;
};

// A row's buttons on group management: its own, then the delete button, which
// asks first (docs/CANCELLATION-SPEC.md #8, #9). One of its own actions runs at
// a time; its error shows as a toast.
export function RowActions({ remove, children }: Props) {
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  const run = (action: Action) =>
    startTransition(async () => {
      setError("");
      const result = await action();
      if (result.error) setError(result.error);
    });

  return (
    <div className="row-actions">
      {children(run, pending)}
      {remove && (
        <ConfirmAction
          verb="delete"
          label={remove.label}
          question={remove.question}
          item={remove.item}
          note={remove.note}
          onConfirm={remove.action}
          success={remove.success}
        />
      )}
      <Toast message={error} />
    </div>
  );
}
