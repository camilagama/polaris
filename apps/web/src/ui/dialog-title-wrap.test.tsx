// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

const LONG_NAME = "A".repeat(80);

let root: Root | null = null;
let host: HTMLElement | null = null;

function renderTitle(className?: string) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <Dialog open>
        <DialogContent>
          <DialogTitle className={className}>
            Encerrar a loja {LONG_NAME}
          </DialogTitle>
        </DialogContent>
      </Dialog>
    );
  });
  const title = document.querySelector("[data-slot='dialog-title']");
  if (!(title instanceof HTMLElement)) {
    throw new Error("título do diálogo não renderizou");
  }
  return title;
}

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
});

describe("DialogTitle wrap rule", () => {
  it("breaks a long free-text word like a screen title", () => {
    const title = renderTitle();
    for (const token of [
      "min-w-0",
      "[overflow-wrap:anywhere]",
      "hyphens-auto",
    ]) {
      expect(title.classList.contains(token)).toBe(true);
    }
  });

  it("keeps the caller's className on top of the wrap rule", () => {
    const title = renderTitle("text-destructive");
    expect(title.classList.contains("text-destructive")).toBe(true);
    expect(title.classList.contains("[overflow-wrap:anywhere]")).toBe(true);
  });
});
