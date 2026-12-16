"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, Clock } from "lucide-react";
import { usePopover } from "./usePopover";
import { iconProps } from "@/components/ui/icon";

const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));

type Props = {
  value: string; // "HH:MM"
  onChange: (value: string) => void;
  label: string; // accessible name
  icon?: ReactNode;
  disabled?: boolean;
  placeholder?: string; // shown while value is ""
  // Enter on the closed field sends its form (the search's filters); Space or
  // ↓ opens the panel.
  keyboardSubmits?: boolean;
};

// The design's time field: a trigger like the dropdown and two scrolling
// columns (hours, then minutes in 5-minute steps). Used instead of the native
// <input type="time">, whose picker ignores the RTL layout.
export function TimePicker({
  value,
  onChange,
  label,
  icon = <Clock {...iconProps} size={20} />,
  disabled = false,
  placeholder = "",
  keyboardSubmits = false,
}: Props) {
  const { open, setOpen, ref } = usePopover();
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Nothing is highlighted while empty; the other part starts at 00.
  const [hour, minute] = value ? value.split(":") : ["", ""];
  const hoursRef = useRef<HTMLDivElement>(null);
  const minutesRef = useRef<HTMLDivElement>(null);

  // Center the selected hour and minute when the panel opens, and put focus on
  // the hour, so the keyboard starts there.
  useEffect(() => {
    if (!open) return;
    for (const column of [hoursRef.current, minutesRef.current]) {
      const selected = column?.querySelector<HTMLElement>(".selected");
      if (column && selected) column.scrollTop = selected.offsetTop - (column.clientHeight - selected.offsetHeight) / 2;
    }
    hoursRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
  }, [open]);

  const minutes = !minute || MINUTES.includes(minute) ? MINUTES : [...MINUTES, minute].sort();

  // ↑ ↓ move within a column, Home and End to its ends, ← → between the
  // columns (the panel reads left to right). Enter or Space picks.
  function onPanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const active = document.activeElement as HTMLElement | null;
    const column = [hoursRef.current, minutesRef.current].find((c) => c?.contains(active));
    if (!column || !active) return;
    const items = [...column.querySelectorAll<HTMLElement>('[role="option"]')];
    const i = items.indexOf(active);
    let next: HTMLElement | null | undefined;
    if (event.key === "ArrowDown") next = items[Math.min(i + 1, items.length - 1)];
    else if (event.key === "ArrowUp") next = items[Math.max(i - 1, 0)];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const other = column === hoursRef.current ? minutesRef.current : hoursRef.current;
      next = other?.querySelector<HTMLElement>('[tabindex="0"]');
    }
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  // In each column one option is a Tab stop: the selected one, else the first.
  const stop = (current: string, list: string[], item: string) => (list.includes(current) ? item === current : item === list[0]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === "Enter" && keyboardSubmits) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <div className={`dropdown time-picker ${open ? "open" : ""}`} ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className="input-shell dropdown-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${value || placeholder}`}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        onKeyDown={onKeyDown}
      >
        {icon}
        {value ? <span dir="ltr">{value}</span> : <span className="placeholder">{placeholder}</span>}
        <ChevronDown className="icon dropdown-chevron" size={16} strokeWidth={1.8} />
      </button>

      {open && (
        // ltr: hours on the left, minutes on the right, in the order the time reads ("06:10").
        <div className="dropdown-options time-panel" role="dialog" aria-label={label} dir="ltr" onKeyDown={onPanelKeyDown}>
          <div className="time-column">
            <small>שעה</small>
            <div ref={hoursRef} role="listbox" aria-label="שעה">
              {HOURS.map((h) => (
                <button
                  key={h}
                  type="button"
                  role="option"
                  tabIndex={stop(hour, HOURS, h) ? 0 : -1}
                  aria-selected={h === hour}
                  className={h === hour ? "selected" : ""}
                  onClick={() => onChange(`${h}:${minute || "00"}`)}
                >
                  {h}
                </button>
              ))}
            </div>
          </div>
          <div className="time-column">
            <small>דקות</small>
            <div ref={minutesRef} role="listbox" aria-label="דקות">
              {minutes.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="option"
                  tabIndex={stop(minute, minutes, m) ? 0 : -1}
                  aria-selected={m === minute}
                  className={m === minute ? "selected" : ""}
                  onClick={() => {
                    onChange(`${hour || "00"}:${m}`);
                    setOpen(false);
                    // The minute's button goes with the panel: focus back on the field.
                    triggerRef.current?.focus();
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
