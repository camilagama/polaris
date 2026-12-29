// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  closedStoreLineText,
  rememberClosedStores,
} from "../organization/closed-stores-memory";
import { ClosedStoreLine } from "./closed-store-line";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(cleanup);

const closed = [
  { id: "org-b", name: "Loja Verde" },
  { id: "org-c", name: "Loja Roxa" },
] as const;

describe("ClosedStoreLine com mais de uma loja encerrada", () => {
  it("cada loja tem a sua linha, com o seu nome e o seu destino", () => {
    rememberClosedStores(window.localStorage, closed);
    render(<ClosedStoreLine activeIds={["org-a"]} />);

    const lines = screen.getAllByRole("listitem");
    expect(lines).toHaveLength(closed.length);
    lines.forEach((line, index) => {
      const { id, name } = closed[index] ?? closed[0];
      expect(line.textContent).toContain(closedStoreLineText(name));
      const link = within(line).getByRole("link", {
        name: `Ver a loja encerrada ${name}`,
      });
      expect(link.getAttribute("href")).toBe(`/loja-encerrada?loja=${id}`);
    });
  });
});
