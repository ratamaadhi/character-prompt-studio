import type { KeyboardEvent } from "react";

/** Move focus (and selection when auto-activated) within a radio group or tab list. */
export function handleSelectionKeys(
  event: KeyboardEvent<HTMLElement>,
  role: "radio" | "tab",
  activation: "auto" | "manual" = "auto",
) {
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(`[role="${role}"]:not(:disabled)`));
  const current = options.indexOf(event.target as HTMLButtonElement);
  if (current < 0 || options.length === 0) return;

  let next: number;
  switch (event.key) {
    case "ArrowRight":
      next = (current + 1) % options.length;
      break;
    case "ArrowLeft":
      next = (current - 1 + options.length) % options.length;
      break;
    case "ArrowDown":
      if (role !== "radio") return;
      next = (current + 1) % options.length;
      break;
    case "ArrowUp":
      if (role !== "radio") return;
      next = (current - 1 + options.length) % options.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = options.length - 1;
      break;
    default:
      return;
  }

  event.preventDefault();
  options[next]?.focus();
  if (activation === "auto") options[next]?.click();
}
