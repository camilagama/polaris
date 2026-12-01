// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoadMoreButton, useListPage } from "./screen-parts";

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => index + 1);

const itens120 = numbered(120);

function mountList(attribute: string, value: string, rows: string[]) {
  const list = document.createElement("ul");
  list.setAttribute(attribute, value);
  for (const html of rows) {
    const row = document.createElement("li");
    row.innerHTML = html;
    list.append(row);
  }
  document.body.append(list);
  return list;
}

function mountDecoys() {
  const rows = [1, 2, 3, 4].map((n) => `<button>Isca ${n}</button>`);
  mountList("aria-labelledby", "outra", rows);
  mountList("aria-label", "Outras", rows);
}

function appendRow(list: HTMLElement, html: string) {
  const row = document.createElement("li");
  row.innerHTML = html;
  list.append(row);
}

function flushFocus() {
  act(() => {
    vi.runAllTimers();
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("useListPage", () => {
  it("grows by one page at each loadMore until the list is all drawn", () => {
    const { result } = renderHook(() => useListPage(itens120, "a"));
    expect(result.current.items).toHaveLength(50);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(100);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(120);
    expect(result.current.hasMore).toBe(false);
  });

  it("starts again from one page when the key changes, also when going back to a key seen before", () => {
    const { result, rerender } = renderHook(
      ({ resetKey }) => useListPage(itens120, resetKey),
      { initialProps: { resetKey: "a" } }
    );
    act(() => result.current.loadMore());
    act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(120);

    rerender({ resetKey: "b" });
    expect(result.current.items).toHaveLength(50);

    rerender({ resetKey: "a" });
    expect(result.current.items).toHaveLength(50);
    expect(result.current.hasMore).toBe(true);
  });

  it("keeps the size when the same key gets another list", () => {
    const { result, rerender } = renderHook(
      ({ items }) => useListPage(items, "a"),
      { initialProps: { items: itens120 } }
    );
    act(() => result.current.loadMore());
    expect(result.current.items).toHaveLength(100);

    rerender({ items: numbered(80) });
    expect(result.current.items).toEqual(numbered(80));
    expect(result.current.hasMore).toBe(false);
  });
});

describe("LoadMoreButton", () => {
  it("draws the button and calls onClick once per click", () => {
    const onClick = vi.fn();
    render(
      <LoadMoreButton listHeadingId="lista" onClick={onClick} shown={2} />
    );
    const button = screen.getByRole("button", { name: "Carregar mais" });
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("moves the focus to the first control of the first new row of the ListBlock list", () => {
    mountDecoys();
    const list = mountList("aria-labelledby", "lista", [
      "<button>Linha 1</button>",
      "<button>Linha 2</button>",
    ]);
    const onClick = () =>
      appendRow(list, '<a href="/x">Linha 3</a><button>Extra</button>');
    render(
      <LoadMoreButton listHeadingId="lista" onClick={onClick} shown={2} />
    );

    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    flushFocus();

    expect(document.activeElement).toBe(
      list.querySelector("li:nth-child(3) a")
    );
  });

  it("moves the focus to the button of a new row that has no link", () => {
    mountDecoys();
    const list = mountList("aria-labelledby", "lista", [
      "<button>Linha 1</button>",
    ]);
    const onClick = () => appendRow(list, "<button>Linha 2</button>");
    render(
      <LoadMoreButton listHeadingId="lista" onClick={onClick} shown={1} />
    );

    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    flushFocus();

    expect(document.activeElement).toBe(
      list.querySelector("li:nth-child(2) button")
    );
  });

  it("finds the rows of a list with no ListBlock by its aria-label", () => {
    mountDecoys();
    const list = mountList("aria-label", "Fotos", [
      "<button>Foto 1</button>",
      "<button>Foto 2</button>",
    ]);
    const onClick = () =>
      appendRow(list, '<a href="/x">Foto 3</a><button>Extra</button>');
    render(<LoadMoreButton listLabel="Fotos" onClick={onClick} shown={2} />);

    fireEvent.click(screen.getByRole("button", { name: "Carregar mais" }));
    flushFocus();

    expect(document.activeElement).toBe(
      list.querySelector("li:nth-child(3) a")
    );
  });

  it("leaves the focus alone on the last page, when there is no new row", () => {
    const list = mountList("aria-labelledby", "lista", [
      "<button>Linha 1</button>",
      "<button>Linha 2</button>",
    ]);
    const onClick = vi.fn();
    render(
      <LoadMoreButton listHeadingId="lista" onClick={onClick} shown={2} />
    );
    const button = screen.getByRole("button", { name: "Carregar mais" });
    button.focus();

    fireEvent.click(button);
    expect(() => flushFocus()).not.toThrow();

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button);
  });
});
