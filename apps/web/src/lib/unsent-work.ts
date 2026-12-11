import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { createListenerSet } from "./listener-set";

/**
 * Which screens hold work that was typed or picked and not sent yet. Each screen says so itself, from
 * its own state (the sale cart, a stock or expense draft, a customer form): the shell does not guess
 * from the fields on the page. A field that still has its initial value is not work, and a cart built
 * only by taps and selections is. Memory only: nothing is written to the browser.
 */
const dirtySources = new Set<string>();
const changes = createListenerSet();

export const subscribeUnsentWork = changes.subscribe;

/** Marks a source as holding unsent work; the returned function clears it. */
export function markUnsentWork(source: string): () => void {
  dirtySources.add(source);
  changes.emit();
  return () => {
    dirtySources.delete(source);
    changes.emit();
  };
}

export function hasUnsentWork(): boolean {
  return dirtySources.size > 0;
}

/**
 * A part of a screen that wants to know whether the forms inside it hold unsent work (a tab of the product dialog,
 * whose save must not close the dialog over the variants typed in another tab). The page-wide sign is the same.
 */
type UnsentWorkReport = (
  source: string,
  dirty: boolean,
  saveLabel?: string
) => void;
const UnsentWorkScopeContext = createContext<UnsentWorkReport | null>(null);
export const UnsentWorkScope = UnsentWorkScopeContext.Provider;

/**
 * The report a scope gives to the forms inside it, whether any of them holds unsent work now, and the labels of the
 * buttons that save that work (sorted, each once), so a notice can say which button to touch.
 */
export function useUnsentWorkScope(): [
  UnsentWorkReport,
  boolean,
  readonly string[],
] {
  const [sources, setSources] = useState<ReadonlyMap<string, string>>(
    new Map()
  );
  const report = useCallback(
    (source: string, dirty: boolean, saveLabel = "") => {
      setSources((current) => {
        if (!(dirty || current.has(source))) {
          return current;
        }
        if (dirty && current.get(source) === saveLabel) {
          return current;
        }
        const next = new Map(current);
        if (dirty) {
          next.set(source, saveLabel);
        } else {
          next.delete(source);
        }
        return next;
      });
    },
    []
  );
  return useMemo(() => {
    const labels = [...new Set(sources.values())]
      .filter((label) => label !== "")
      .sort((a, b) => a.localeCompare(b, "pt-BR"));
    return [report, sources.size > 0, labels];
  }, [report, sources]);
}

/**
 * A screen's own sign that its form was changed and not sent. It clears when the screen leaves. Every screen that
 * edits declares it (a test lists them): it holds the swap of the build (`pwa/swap-guard.ts`), and it is the warning
 * of "Sair" and of the session notice. `saveLabel` is the name of the button that sends this form, for a scope that
 * tells the person which one to touch.
 */
export function useHoldSwap(dirty: boolean, saveLabel?: string): void {
  const source = useId();
  const scope = useContext(UnsentWorkScopeContext);
  useEffect(() => {
    if (!dirty) {
      return;
    }
    const clear = markUnsentWork(source);
    scope?.(source, true, saveLabel);
    return () => {
      clear();
      scope?.(source, false);
    };
  }, [dirty, saveLabel, scope, source]);
}

/** Whether any screen on the page holds work that is not sent (the session notice's warning). */
export function useHasUnsentWork(): boolean {
  return useSyncExternalStore(subscribeUnsentWork, hasUnsentWork);
}

/** Whether a draft differs from the one the form started with (compared field by field, as text or flags). */
export function isDraftChanged<T extends object>(
  draft: T,
  initial: T
): boolean {
  const current = draft as Record<string, unknown>;
  const start = initial as Record<string, unknown>;
  return Object.keys(start).some((key) => current[key] !== start[key]);
}
