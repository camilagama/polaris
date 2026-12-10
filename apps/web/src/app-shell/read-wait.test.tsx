// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SLOW_READ_TEXT, STALE_COPY_TITLE } from "../lib/read-wait-text";
import { SlowReadNote } from "@/ui/slow-read-note";
import { StaleCopyNotice } from "./read-wait";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe("SlowReadNote", () => {
  it("a região de status existe desde o começo, vazia, e a frase chega aos 3 s", () => {
    render(<SlowReadNote />);
    const note = screen.getByRole("status");
    expect(note.tagName).toBe("SPAN");
    expect(note.textContent).toBe("");

    advance(2999);
    expect(screen.getByRole("status")).toBe(note);
    expect(note.textContent).toBe("");

    advance(1);
    expect(screen.getByRole("status")).toBe(note);
    expect(note.textContent).toBe(SLOW_READ_TEXT);
  });

  it("dentro de uma região que já anuncia, o span não leva role", () => {
    const { container } = render(<SlowReadNote announce={false} />);
    const note = container.querySelector("span");
    expect(note).not.toBeNull();
    expect(note?.hasAttribute("role")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();

    advance(3000);
    expect(note?.textContent).toBe(SLOW_READ_TEXT);
  });

  it("sair da tela antes dos 3 s desarma o relógio e nada é escrito depois", () => {
    const { container, unmount } = render(<SlowReadNote />);
    const note = container.querySelector("span");
    advance(1000);
    expect(vi.getTimerCount()).toBe(1);

    unmount();
    expect(vi.getTimerCount()).toBe(0);

    advance(10_000);
    expect(note?.textContent).toBe("");
  });
});

describe("StaleCopyNotice", () => {
  const SHOWN =
    "Mostrando os números de 14:05. Vendas feitas depois não estão aqui.";

  it("mostra o título, o que a tela exibe e o que mais houver", () => {
    render(
      <StaleCopyNotice onRetry={vi.fn()} shown={SHOWN}>
        <p>2 vendas ainda neste aparelho.</p>
      </StaleCopyNotice>
    );
    expect(screen.getByText(STALE_COPY_TITLE)).toBeTruthy();
    expect(screen.getByText(SHOWN)).toBeTruthy();
    expect(screen.getByText("2 vendas ainda neste aparelho.")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });

  it("Tentar novamente chama onRetry uma vez", () => {
    const onRetry = vi.fn();
    render(<StaleCopyNotice onRetry={onRetry} shown={SHOWN} />);
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("sem children o aviso continua com título, o que a tela exibe e o botão", () => {
    render(<StaleCopyNotice onRetry={vi.fn()} shown={SHOWN} />);
    expect(screen.getByText(STALE_COPY_TITLE)).toBeTruthy();
    expect(screen.getByText(SHOWN)).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
