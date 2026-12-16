import type { KeyboardEvent } from "react";

// Enter ticks a checkbox (or turns a switch) as Space does. A browser ignores
// Enter on a checkbox, or sends the form the checkbox is in — in the route
// editor that would save the route. Put on the checkbox's onKeyDown.
export function enterToggles(event: KeyboardEvent<HTMLInputElement>) {
  if (event.key !== "Enter") return;
  event.preventDefault();
  event.currentTarget.click(); // does nothing while disabled
}
