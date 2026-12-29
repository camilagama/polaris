// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./app";

const WATCH = "observador da fila";

vi.mock("../lib/current-organization", () => ({
  OrganizationProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../offline/runtime/runtime-provider", () => ({
  OfflineRuntimeProvider: ({ children }: { children: ReactNode }) => (
    <section aria-label="runtime da loja">{children}</section>
  ),
}));
vi.mock("../offline/runtime/sent-from-queue-watch", () => ({
  SentFromQueueWatch: () => <p>{WATCH}</p>,
}));
// the screens are not the matter here: whichever is in front, the watch sits beside it
vi.mock("./app-shell", () => ({ AppShell: () => <p>shell</p> }));

afterEach(cleanup);

describe("o observador da fila no app", () => {
  it.each(["/", "/dashboard", "/sales", "/attention"])(
    "%s: montado dentro do runtime da loja, ao lado da tela",
    (path) => {
      window.history.replaceState(null, "", path);

      render(<App />);

      expect(
        screen.getByRole("region", { name: "runtime da loja" }).textContent
      ).toContain(WATCH);
    }
  );
});
