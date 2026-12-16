"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { he } from "date-fns/locale";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { usePopover } from "./usePopover";
import { iconProps } from "@/components/ui/icon";

const WEEKDAY_LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

type Props = {
  value: string; // "YYYY-MM-DD", or "" for no date
  onChange: (value: string) => void;
  label: string; // accessible name
  today: string; // Israel's today from the server ("YYYY-MM-DD")
  min?: string; // earliest selectable day
  placeholder?: string;
  clearable?: boolean; // show "ניקוי" to reset to ""
  display?: string; // custom text for the selected date
  selectedDays?: string[]; // highlight these days instead of just `value` (dashboard week)
  button?: boolean; // render the trigger as a secondary button (dashboard)
  icon?: ReactNode;
  // Enter on the closed field sends its form (the search's filters); Space or
  // ↓ opens the calendar.
  keyboardSubmits?: boolean;
};

// The design's date field: a trigger like the dropdown and a Hebrew,
// Sunday-first month calendar. Dates are plain "YYYY-MM-DD" strings, so no
// time-zone shifts.
export function DatePicker({
  value,
  onChange,
  label,
  today,
  min,
  placeholder = "בחרי תאריך",
  clearable = false,
  display,
  selectedDays,
  button = false,
  icon = <CalendarDays {...iconProps} size={20} />,
  keyboardSubmits = false,
}: Props) {
  const { open, setOpen, ref } = usePopover();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const focusDay = useRef<string | null>(null); // the day to move focus to once it is drawn
  const [month, setMonth] = useState(() => startOfMonth(parseISO(value || min || today)));

  useEffect(() => {
    if (!open || !focusDay.current) return;
    const day = focusDay.current;
    focusDay.current = null;
    gridRef.current?.querySelector<HTMLElement>(`[data-day="${day}"]`)?.focus();
  });

  const days = eachDayOfInterval({
    start: startOfWeek(month, { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
  });
  const canGoBack = !min || month > startOfMonth(parseISO(min));
  const text = value ? (display ?? format(parseISO(value), "d בMMMM yyyy", { locale: he })) : placeholder;
  const isDisabled = (day: string) => Boolean(min && day < min);
  // The one day Tab stops on (the arrows reach the rest): the chosen day if
  // it is in this month, else today, else the month's first day she can pick.
  const inMonth = days.map((date) => format(date, "yyyy-MM-dd")).filter((day) => isSameMonth(parseISO(day), month) && !isDisabled(day));
  const tabDay = [value, today].find((day) => inMonth.includes(day)) ?? inMonth[0];

  function toggle() {
    if (!open) {
      const start = value || min || today;
      setMonth(startOfMonth(parseISO(start)));
      focusDay.current = start;
    }
    setOpen(!open);
  }

  // Arrows move by a day or a week (in a right-to-left calendar ← is the next
  // day), Home and End to the week's ends, PageUp and PageDown by a month.
  function onDayKeyDown(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const date = parseISO(day);
    const targets: Record<string, () => Date> = {
      ArrowLeft: () => addDays(date, 1),
      ArrowRight: () => addDays(date, -1),
      ArrowDown: () => addDays(date, 7),
      ArrowUp: () => addDays(date, -7),
      Home: () => startOfWeek(date, { weekStartsOn: 0 }),
      End: () => endOfWeek(date, { weekStartsOn: 0 }),
      PageUp: () => addMonths(date, -1),
      PageDown: () => addMonths(date, 1),
    };
    const target = targets[event.key];
    if (!target) return;
    event.preventDefault();
    let next = format(target(), "yyyy-MM-dd");
    if (isDisabled(next)) next = min!;
    focusDay.current = next;
    setMonth(startOfMonth(parseISO(next)));
  }

  // The day's button goes with the calendar: focus back on the field, so the
  // keyboard carries on from there.
  function pick(day: string) {
    onChange(day);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      toggle();
    } else if (event.key === "Enter" && keyboardSubmits) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <div className={`dropdown date-picker ${open ? "open" : ""}`} ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        className={button ? "btn btn-secondary dropdown-trigger date-picker-button" : "input-shell dropdown-trigger"}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${text}`}
        onClick={toggle}
        onKeyDown={onKeyDown}
      >
        {icon}
        <span className={value ? "" : "placeholder"}>{text}</span>
        {!button && <ChevronDown className="icon dropdown-chevron" size={16} strokeWidth={1.8} />}
      </button>

      {open && (
        <div className="dropdown-options calendar" role="dialog" aria-label={label}>
          <div className="calendar-head">
            <button type="button" onClick={() => setMonth(addMonths(month, -1))} disabled={!canGoBack} aria-label="החודש הקודם">
              <ChevronRight {...iconProps} size={18} />
            </button>
            <strong>{format(month, "LLLL yyyy", { locale: he })}</strong>
            <button type="button" onClick={() => setMonth(addMonths(month, 1))} aria-label="החודש הבא">
              <ChevronLeft {...iconProps} size={18} />
            </button>
          </div>

          <div className="calendar-grid" ref={gridRef}>
            {WEEKDAY_LETTERS.map((letter) => <span key={letter} className="calendar-weekday">{letter}</span>)}
            {days.map((date) => {
              const day = format(date, "yyyy-MM-dd");
              const disabled = isDisabled(day);
              const selected = selectedDays ? selectedDays.includes(day) : day === value;
              const classes = [
                selected && "selected",
                day === today && "today",
                !isSameMonth(date, month) && "outside",
              ].filter(Boolean).join(" ");
              return (
                <button
                  key={day}
                  type="button"
                  className={classes}
                  data-day={day}
                  tabIndex={day === tabDay ? 0 : -1}
                  disabled={disabled}
                  aria-pressed={selected}
                  aria-label={format(date, "EEEE, d בMMMM yyyy", { locale: he })}
                  onClick={() => pick(day)}
                  onKeyDown={(event) => onDayKeyDown(event, day)}
                >
                  {format(date, "d")}
                </button>
              );
            })}
          </div>

          {clearable && value && (
            <div className="calendar-foot">
              <button type="button" className="muted" onClick={() => pick("")}>ניקוי</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
