import type { KeyboardEvent } from "react";

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

// Keeps Tab inside a pop-up: from its last control Tab goes to its first, and
// Shift+Tab from the first to the last; with focus on the pop-up itself, Tab
// goes to the first and Shift+Tab to the last. Call from the pop-up's onKeyDown.
export function trapTab(event: KeyboardEvent, container: HTMLElement | null) {
  if (event.key !== "Tab" || !container) return;
  const focusable = [...container.querySelectorAll<HTMLElement>(FOCUSABLE)];
  if (!focusable.length) return event.preventDefault();
  const [first, last] = [focusable[0], focusable[focusable.length - 1]];
  const active = document.activeElement;
  const target = active === container ? (event.shiftKey ? last : first) : event.shiftKey ? (active === first ? last : null) : active === last ? first : null;
  if (!target) return;
  event.preventDefault();
  target.focus();
}
