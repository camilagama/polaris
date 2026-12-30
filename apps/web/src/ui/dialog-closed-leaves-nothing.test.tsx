// @vitest-environment happy-dom
import { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { Dialog, DialogContent, DialogTitle } from "./dialog";
import { openDialogCount } from "./dialog-history";

/*
 * The history of the page, with `back()` queued as in the browser: nothing moves until `landSteps` delivers each step
 * followed by its `popstate`. `goTo` is the person's own step back or forward.
 */
const writeState = window.history.replaceState.bind(window.history);
let entries: unknown[] = [null];
let position = 0;
let asked = 0;

function goTo(next: number) {
  act(() => {
    position = next;
    writeState(entries[next], "");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}

function landSteps() {
  while (asked > 0) {
    asked -= 1;
    goTo(position - 1);
  }
}

function Screen() {
  const [open, setOpen] = useState(false);
  const openForm = useCallback(() => setOpen(true), []);
  return (
    <>
      <button onClick={openForm} type="button">
        Novo cadastro
      </button>
      <Dialog onOpenChange={setOpen} open={open}>
        <DialogContent layout="form">
          <DialogTitle>Cadastro</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
}

let root: Root | null = null;
let host: HTMLElement | null = null;

function renderScreen() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(<Screen />);
  });
}

const dialog = () => document.querySelector("[role='dialog']");

function click(label: string) {
  const button = [...document.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === label
  );
  if (!button) {
    throw new Error(`botão "${label}" não está na tela`);
  }
  act(() => {
    button.click();
  });
}

const closed = () => vi.waitFor(() => expect(dialog()).toBeNull());

beforeEach(() => {
  entries = [null];
  position = 0;
  asked = 0;
  writeState(null, "");
  vi.spyOn(window.history, "pushState").mockImplementation((state) => {
    entries = [...entries.slice(0, position + 1), state];
    position += 1;
    writeState(state, "");
  });
  vi.spyOn(window.history, "back").mockImplementation(() => {
    asked += 1;
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: () => undefined,
    matches: query === PHONE_QUERY,
    media: query,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
  landSteps();
  writeState(null, "");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("o Dialog de formulário fechado não deixa nada para trás", () => {
  it("fechado pelo voltar, o avançar não para numa entrada morta: a tela volta à entrada dela", async () => {
    renderScreen();
    click("Novo cadastro");
    expect(position).toBe(1);

    goTo(0);
    await closed();

    goTo(1);
    landSteps();
    expect(dialog()).toBeNull();
    expect(position).toBe(0);
  });

  it("reaberto antes de o passo do 'Fechar' chegar, o formulário continua aberto", async () => {
    renderScreen();
    click("Novo cadastro");

    click("Fechar");
    await closed();
    click("Novo cadastro");
    landSteps();

    expect(dialog()).not.toBeNull();
    expect(position).toBe(1);
  });

  it("fechado, a troca de versão do app deixa de esperar por ele", async () => {
    renderScreen();
    expect(openDialogCount()).toBe(0);

    click("Novo cadastro");
    expect(openDialogCount()).toBe(1);

    click("Fechar");
    await closed();
    // the count the swap of the build waits on (pwa/swap-guard.ts)
    expect(openDialogCount()).toBe(0);
  });
});
