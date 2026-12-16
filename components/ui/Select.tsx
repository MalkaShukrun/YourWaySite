"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { usePopover } from "./usePopover";
import { pickSummary, toggleValue } from "./multiSelect";
import { iconProps } from "@/components/ui/icon";

type SelectOption = { value: string; label: string; nested?: string }; // nested: its short label, shown indented under the option before it

type Props = {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label: string; // accessible name for the list
  icon?: ReactNode; // shown before the selected value
  prefix?: ReactNode; // inline caption inside the trigger (compact variant)
  compact?: boolean; // small pill, e.g. the payments month filter
  note?: ReactNode; // small print under the options
  searchable?: boolean; // the field is a text box that filters the options as you type
  keyboardSubmits?: boolean; // searchable only: see SearchListProps
};

// The design's dropdown: a field-style trigger and a floating list with the
// selected option highlighted in lime. Used instead of the native <select>.
export function Select(props: Props) {
  return props.searchable ? <Combobox {...props} /> : <ListSelect {...props} />;
}

// Keys in the open list move focus between its options; the option in focus is
// the one Enter or Space picks.
const LIST_KEYS: Record<string, (index: number, count: number) => number> = {
  ArrowDown: (i, n) => (i + 1) % n,
  ArrowUp: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

// Opening the list puts focus on the chosen option, and the arrow keys move it
// (↓ or ↑ on the closed field opens it). Picking, or Escape, puts focus back on
// the field; Tab leaves the list closed and goes on to the next field.
function ListSelect({ value, options, onChange, label, icon, prefix, compact = false, note }: Props) {
  const { open, setOpen, ref } = usePopover();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    (list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]'))?.focus();
  }, [open]);

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (open || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    event.preventDefault();
    setOpen(true);
  }

  function onListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") {
      // From the field, the browser's own Tab goes on to the field after it (the options aren't stops).
      triggerRef.current?.focus();
      return setOpen(false);
    }
    const move = LIST_KEYS[event.key];
    if (!move) return;
    event.preventDefault();
    const items = [...(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    if (!items.length) return;
    items[move(Math.max(0, items.indexOf(document.activeElement as HTMLElement)), items.length)].focus();
  }

  return (
    <div className={`dropdown ${compact ? "compact" : ""} ${open ? "open" : ""}`} ref={ref}>
      <button
        ref={triggerRef}
        className={`dropdown-trigger ${compact ? "" : "input-shell"}`}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${label}: ${selected?.label ?? ""}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onTriggerKeyDown}
      >
        {icon}
        {/* The space keeps "prefix value" two words for assistive tech; a flex box doesn't draw it. */}
        {prefix && <><small>{prefix}</small>{" "}</>}
        <span>{selected?.label}</span>
        <ChevronDown className="icon dropdown-chevron" size={16} strokeWidth={1.8} />
      </button>
      {open && (
        <div className="dropdown-options" role="listbox" aria-label={label} ref={listRef} onKeyDown={onListKeyDown}>
          {options.map((option) => {
            const isSelected = option.value === selected?.value;
            return (
              <button
                key={option.value || "all"}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={isSelected}
                className={isSelected ? "selected" : ""}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
              >
                <span>{option.label}</span>
                {isSelected && <Check {...iconProps} size={16} />}
              </button>
            );
          })}
          {note && <p className="dropdown-note">{note}</p>}
        </div>
      )}
    </div>
  );
}

// Autocomplete variant: type into the field to filter the list, then pick with
// a click or the arrow keys + Enter. Opening clears the text; leaving the field
// without picking puts the last pick back.
function Combobox({ value, options, onChange, label, icon, note, keyboardSubmits }: Props) {
  const selected = options.find((o) => o.value === value) ?? options[0];
  return (
    <SearchList
      label={label}
      icon={icon}
      note={note}
      options={options}
      display={selected?.label ?? ""}
      startAt={Math.max(0, options.indexOf(selected))}
      isSelected={(option) => option.value === selected?.value}
      onPick={(option) => onChange(option.value)}
      keyboardSubmits={keyboardSubmits}
    />
  );
}

type MultiProps = {
  values: string[];
  options: SelectOption[];
  onChange: (values: string[]) => void;
  label: string; // accessible name for the list
  allLabel: string; // the first option, picked when nothing else is — it clears the rest
  icon?: ReactNode;
  keyboardSubmits?: boolean; // see SearchListProps
};

// Searchable select that picks several options: clicking an option toggles it
// and the list stays open. The field shows the first pick and how many more.
export function MultiSelect({ values, options, onChange, label, allLabel, icon, keyboardSubmits }: MultiProps) {
  return (
    <SearchList
      label={label}
      icon={icon}
      options={options}
      unfiltered={[{ value: "", label: allLabel }, ...options]}
      display={pickSummary(options, values, allLabel)}
      isSelected={(option) => (option.value ? values.includes(option.value) : values.length === 0)}
      onPick={(option) => onChange(toggleValue(values, option.value))}
      multiple
      keyboardSubmits={keyboardSubmits}
    />
  );
}

type SearchListProps = {
  label: string;
  icon?: ReactNode;
  note?: ReactNode;
  options: SelectOption[]; // what typing filters
  unfiltered?: SelectOption[]; // the list before she types; the options by default
  display: string; // the field's text while she isn't typing
  startAt?: number; // the option highlighted on opening
  isSelected: (option: SelectOption) => boolean;
  onPick: (option: SelectOption) => void;
  multiple?: boolean; // picking keeps the list open
  // Enter in the closed field sends its form (the search's filters). So that
  // Enter there isn't taken by the list, it doesn't open on focus — a click,
  // typing, ↓ or Space opens it — and a pick with Enter closes it, even with
  // `multiple`: the next Enter sends the form.
  keyboardSubmits?: boolean;
};

// The text field and list that Combobox and MultiSelect share.
function SearchList({
  label,
  icon,
  note,
  options,
  unfiltered = options,
  display,
  startAt = 0,
  isSelected,
  onPick,
  multiple = false,
  keyboardSubmits = false,
}: SearchListProps) {
  const { open, setOpen, ref } = usePopover();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [query, setQuery] = useState<string | null>(null); // null: not typing
  const [active, setActive] = useState(0);

  const typing = open ? query : null;
  const term = typing?.trim().toLowerCase() ?? "";
  const matches = term ? options.filter((o) => o.label.toLowerCase().includes(term)) : unfiltered;

  function show() {
    if (open) return;
    setQuery(""); // start from an empty field; the current pick stays as the placeholder
    setActive(startAt);
    setOpen(true);
  }

  function pick(option: SelectOption, { byEnter = false } = {}) {
    onPick(option);
    if (multiple && !(byEnter && keyboardSubmits)) return setQuery("");
    setQuery(null);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (matches.length ? (i + step + matches.length) % matches.length : 0));
    } else if (event.key === "Enter" && open) {
      // Don't submit the form while choosing.
      event.preventDefault();
      if (matches[active]) pick(matches[active], { byEnter: true });
    } else if (event.key === " " && !open && keyboardSubmits) {
      // Opens the list, as Enter does in other fields.
      event.preventDefault();
      show();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className={`dropdown combobox ${open ? "open" : ""}`} ref={ref}>
      <div
        className="dropdown-trigger input-shell"
        onClick={() => {
          inputRef.current?.focus();
          show();
        }}
      >
        {icon}
        <input
          ref={inputRef}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={typing ?? display}
          placeholder={display}
          onFocus={keyboardSubmits ? undefined : show}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        <ChevronDown
          className="icon dropdown-chevron"
          size={16}
          strokeWidth={1.8}
          onClick={(event) => {
            event.stopPropagation();
            if (open) setOpen(false);
            else {
              inputRef.current?.focus();
              show();
            }
          }}
        />
      </div>
      {open && (
        <div className="dropdown-options" role="listbox" aria-multiselectable={multiple || undefined} id={listId} aria-label={label}>
          {matches.map((option, index) => {
            const selected = isSelected(option);
            // Indented only under its parent; a filtered list may leave the parent out.
            const nested = term ? undefined : option.nested;
            return (
              <button
                key={option.value || "all"}
                id={`${listId}-${index}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={selected}
                aria-label={nested ? option.label : undefined}
                className={`${selected ? "selected" : ""} ${index === active ? "active" : ""} ${nested ? "nested" : ""}`}
                onMouseDown={(event) => event.preventDefault()} // keep focus in the field
                onMouseEnter={() => setActive(index)}
                onClick={() => pick(option)}
              >
                <span>{nested ?? option.label}</span>
                {selected && <Check {...iconProps} size={16} />}
              </button>
            );
          })}
          {matches.length === 0 && <p className="dropdown-empty">לא נמצאו תוצאות</p>}
          {note && <p className="dropdown-note">{note}</p>}
        </div>
      )}
    </div>
  );
}
