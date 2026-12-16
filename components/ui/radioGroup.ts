import type { KeyboardEvent } from "react";

// For a role="radiogroup" of buttons, as native radio buttons do: the arrows
// move to the next or previous choice (in the right-to-left layout ← is next)
// and choose it, going round at the ends. Put on the group's onKeyDown, and
// make only the chosen button a Tab stop (radioTabIndex).
export function radioGroupKeyDown(event: KeyboardEvent<HTMLElement>) {
  const step = ({ ArrowDown: 1, ArrowLeft: 1, ArrowUp: -1, ArrowRight: -1 } as Record<string, number>)[event.key];
  if (!step) return;
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')];
  const index = radios.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const next = radios[(index + step + radios.length) % radios.length];
  next.focus();
  next.click();
}

// The chosen radio is the group's one Tab stop; with none chosen, the first.
export const radioTabIndex = (isChosen: boolean, index: number, anyChosen: boolean) => (isChosen || (!anyChosen && index === 0) ? 0 : -1);
