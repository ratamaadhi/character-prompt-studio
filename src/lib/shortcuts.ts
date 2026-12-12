import { useEffect, useRef, useState } from "react";

type KeyChord = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "repeat" | "isComposing">;

/** ⌘+Enter or Ctrl+Enter, the shortcut that runs a workspace's analysis. */
export function isRunShortcut(event: KeyChord) {
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.repeat && !event.isComposing && event.key === "Enter";
}

/** Open menus, listboxes and dialogs own the keyboard (typeahead, Enter to choose). */
export function isOverlayOpen() {
  return !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
}

/** True when keys typed at `target` are text input, so single-letter shortcuts must stay out. */
export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
    !!target.closest('[role="textbox"], [role="combobox"], [role="searchbox"]')
  );
}

/** The run shortcut as shown on the button for this platform. */
export function runShortcutLabel(platform: string) {
  return /mac|iphone|ipad/i.test(platform) ? "⌘ Enter" : "Ctrl Enter";
}

function currentPlatform() {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return nav.userAgentData?.platform || nav.platform || nav.userAgent;
}

/** The platform's run shortcut label; null until mounted, so server and client render alike. */
export function useRunShortcutLabel() {
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => setLabel(runShortcutLabel(currentPlatform())), []);
  return label;
}

/**
 * Runs `run` on ⌘/Ctrl+Enter anywhere on the page, including inside the rail's text fields.
 * Skipped while an overlay is open or an "Edit teks" editor (which saves on the same keys) exists.
 */
export function useRunShortcut(run: () => void, enabled: boolean) {
  // Read through a ref so the listener is attached once but always sees the latest state.
  const latest = useRef({ run, enabled });
  latest.current = { run, enabled };

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || !isRunShortcut(event) || isOverlayOpen()) return;
      if (!latest.current.enabled || document.querySelector("[data-raw-editor]")) return;
      event.preventDefault();
      latest.current.run();
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
}
