"use client";

import { useEffect } from "react";
import { stepOfAnchor } from "./planning-steps";

/**
 * Old links and bookmarks name a section by its #anchor on the bare planning page. The page shows one step at a time, so when the address has
 * a hash and no element with that id is on the open step, this moves the person to the step that holds it (the same table planningHref uses).
 * An id that is on the page, or that is not a planning section, is left alone. It renders nothing.
 */
export function PlanningAnchorFallback() {
  useEffect(() => {
    const check = () => {
      let id = window.location.hash.replace(/^#/, "");
      try {
        id = decodeURIComponent(id);
      } catch {
        return;
      }
      if (!id || document.getElementById(id)) return;
      const step = stepOfAnchor(id);
      if (!step || new URLSearchParams(window.location.search).get("step") === step) return;
      window.location.replace(`${window.location.pathname}?step=${step}#${id}`);
    };
    check();
    window.addEventListener("hashchange", check);
    return () => window.removeEventListener("hashchange", check);
  }, []);
  return null;
}
