// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./dialog";

const heights = { client: 40, scroll: 40 };
const observed = new Set<{ callback: () => void; target: Element }>();

/** As in the browser, only an element that was observed is told its size changed. */
class FakeResizeObserver {
  readonly callback: () => void;

  constructor(callback: () => void) {
    this.callback = callback;
  }

  observe(target: Element) {
    observed.add({ callback: this.callback, target });
  }

  unobserve(target: Element) {
    for (const entry of observed) {
      if (entry.callback === this.callback && entry.target === target) {
        observed.delete(entry);
      }
    }
  }

  disconnect() {
    for (const entry of observed) {
      if (entry.callback === this.callback) {
        observed.delete(entry);
      }
    }
  }
}

let root: Root | null = null;
let host: HTMLElement | null = null;

function openForm(): HTMLElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <Dialog open>
        <DialogContent layout="form">
          <DialogTitle>Devolução</DialogTitle>
          <DialogDescription>O que volta para o estoque.</DialogDescription>
        </DialogContent>
      </Dialog>
    );
  });
  const description = document.querySelector(
    "[data-slot='dialog-description']"
  );
  if (!(description instanceof HTMLElement)) {
    throw new Error("a descrição não renderizou");
  }
  return description;
}

function resizeBox(target: HTMLElement, height: number) {
  heights.client = height;
  act(() => {
    for (const entry of observed) {
      if (entry.target === target) {
        entry.callback();
      }
    }
  });
}

beforeEach(() => {
  heights.client = 40;
  heights.scroll = 40;
  observed.clear();
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  Object.defineProperties(HTMLParagraphElement.prototype, {
    clientHeight: { configurable: true, get: () => heights.client },
    scrollHeight: { configurable: true, get: () => heights.scroll },
  });
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
  Reflect.deleteProperty(HTMLParagraphElement.prototype, "clientHeight");
  Reflect.deleteProperty(HTMLParagraphElement.prototype, "scrollHeight");
  vi.unstubAllGlobals();
});

describe("a descrição do Dialog de formulário é parada do Tab só quando rola", () => {
  it("a folga de 1 px do arredondamento não conta como rolagem", () => {
    heights.scroll = 41;
    expect(openForm().getAttribute("tabindex")).toBeNull();
  });

  it("2 px além do que cabe já rolam: o teclado alcança a descrição", () => {
    heights.scroll = 42;
    expect(openForm().getAttribute("tabindex")).toBe("0");
  });

  it("passa a ser alcançada quando deixa de caber com o formulário aberto, e sai do Tab quando volta a caber", () => {
    const description = openForm();
    expect(description.getAttribute("tabindex")).toBeNull();

    // the keyboard opens and the header's ceiling shrinks the box
    resizeBox(description, 20);
    expect(description.getAttribute("tabindex")).toBe("0");

    resizeBox(description, 40);
    expect(description.getAttribute("tabindex")).toBeNull();
  });
});
