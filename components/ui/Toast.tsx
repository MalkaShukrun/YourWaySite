"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { iconProps } from "@/components/ui/icon";

// Small confirmation message from the design (bottom corner, auto-hides).
// Pass a new `id` to show the same text again. A new text always shows: a page
// that stays open (a server action redirecting back to it, e.g. "הנסיעות קושרו"
// then "הקישור בוטל") keeps this component, and the message it hid before must
// not hide the next one.
export function Toast({ message, id }: { message: string; id?: number }) {
  const shown = `${id ?? 0}:${message}`;
  const [current, setCurrent] = useState(shown);
  const [hidden, setHidden] = useState(false);
  // A new message (or id) starts visible again.
  if (current !== shown) {
    setCurrent(shown);
    setHidden(false);
  }

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setHidden(true), 3400);
    return () => window.clearTimeout(timer);
  }, [message, shown]);

  if (!message || hidden) return null;
  return (
    <div className="toast" role="status">
      <span><Check {...iconProps} size={18} /></span>
      {message}
    </div>
  );
}

// A toast that outlives the component that asked for it: a row that is
// cancelled or removed leaves the page as the list refreshes, but its
// message still shows. <ToastHost /> (in the app shell) shows it.
const TOAST_EVENT = "yourway:toast";

export function showToast(message: string) {
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: message }));
}

export function ToastHost() {
  const [toast, setToast] = useState({ message: "", id: 0 });
  useEffect(() => {
    const show = (event: Event) => setToast((t) => ({ message: (event as CustomEvent<string>).detail, id: t.id + 1 }));
    window.addEventListener(TOAST_EVENT, show);
    return () => window.removeEventListener(TOAST_EVENT, show);
  }, []);
  return <Toast message={toast.message} id={toast.id} />;
}
