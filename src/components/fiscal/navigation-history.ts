import { useEffect, useRef, useState } from "react";

import type { ModuleId } from "./modules";

const HISTORY_KEY = "wdtechFiscalNavigation";

export type NavigationEntry = { moduleId: ModuleId; depth: number };

export const INITIAL_NAVIGATION: NavigationEntry = { moduleId: "dashboard", depth: 0 };

export function readNavigation(state: unknown, validModules: readonly ModuleId[]): NavigationEntry {
  if (!state || typeof state !== "object") return INITIAL_NAVIGATION;
  const value = (state as Record<string, unknown>)[HISTORY_KEY];
  if (!value || typeof value !== "object") return INITIAL_NAVIGATION;
  const entry = value as Partial<NavigationEntry>;
  if (
    !entry.moduleId ||
    !validModules.includes(entry.moduleId) ||
    typeof entry.depth !== "number" ||
    !Number.isSafeInteger(entry.depth) ||
    entry.depth < 0 ||
    (entry.depth === 0 && entry.moduleId !== "dashboard")
  ) {
    return INITIAL_NAVIGATION;
  }
  return { moduleId: entry.moduleId, depth: entry.depth };
}

export function navigationState(state: unknown, entry: NavigationEntry): Record<string, unknown> {
  const existing = state && typeof state === "object" && !Array.isArray(state) ? state : {};
  return { ...existing, [HISTORY_KEY]: entry };
}

export function nextNavigation(current: NavigationEntry, target: ModuleId): NavigationEntry {
  if (current.moduleId === target) return current;
  return { moduleId: target, depth: current.depth + 1 };
}

export function canGoBack(entry: NavigationEntry): boolean {
  return entry.depth > 0;
}

// Only module identifiers are stored in browser history, never fiscal data or credentials.
export function useFiscalNavigation(validModules: readonly ModuleId[]) {
  const [entry, setEntry] = useState(() => readNavigation(window.history.state, validModules));
  const current = useRef(entry);
  const backing = useRef(false);
  const [backPending, setBackPending] = useState(false);

  useEffect(() => {
    window.history.replaceState(navigationState(window.history.state, current.current), "");
    function onPopState(event: PopStateEvent) {
      const next = readNavigation(event.state, validModules);
      current.current = next;
      backing.current = false;
      setBackPending(false);
      setEntry(next);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [validModules]);

  function navigate(target: ModuleId) {
    if (backing.current || !validModules.includes(target)) return;
    const next = nextNavigation(current.current, target);
    if (next === current.current) return;
    window.history.pushState(navigationState(window.history.state, next), "");
    current.current = next;
    setEntry(next);
  }

  function goBack() {
    if (backing.current || !canGoBack(current.current)) return;
    backing.current = true;
    setBackPending(true);
    window.history.back();
  }

  return { activeId: entry.moduleId, navigate, goBack, canGoBack: canGoBack(entry) && !backPending };
}
