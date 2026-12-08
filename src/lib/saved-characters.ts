/** Fired after the Karakter Tersimpan list changes, so the sidebar can reload it. */
export const SAVED_CHARACTERS_EVENT = "prompt-studio:saved-characters";

export function notifySavedCharactersChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SAVED_CHARACTERS_EVENT));
}
