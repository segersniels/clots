import { makeStore } from "@clots/client-runtime";

/** Follows whether the operator works in this window. */
export const windowFocused = makeStore(document.hasFocus(), (set) => {
  const readFocus = () => set(() => document.hasFocus());
  const loseFocus = () => set(() => false);

  addEventListener("focus", readFocus);
  addEventListener("blur", readFocus);

  // The browser can keep a left page frozen with its connection open, and such a page gets no blur.
  addEventListener("pagehide", loseFocus);
  addEventListener("pageshow", readFocus);
  readFocus();

  return () => {
    removeEventListener("focus", readFocus);
    removeEventListener("blur", readFocus);
    removeEventListener("pagehide", loseFocus);
    removeEventListener("pageshow", readFocus);
  };
});
