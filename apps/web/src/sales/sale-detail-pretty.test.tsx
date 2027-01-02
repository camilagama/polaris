// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

import { CustomerHistory, type SaleCustomerLink } from "./sale-customer-panel";
import { ReturnsHistory } from "./sale-detail-page";
import type { SaleDetailView } from "./sale-history-model";

const RETURN_LINE = "Calça jeans · 42: 1 devolvida, nenhuma voltou ao estoque";
const HISTORY_TEXT = "Cliente associado: Ângela Souza";

const view = {
  returnsHistory: [
    {
      dateText: "15/10/2026,\u00A009:00",
      id: "r1",
      lines: [{ key: "l1", label: "Calça jeans · 42", text: RETURN_LINE }],
      noteText: null,
      reasonText: "Item com defeito",
    },
  ],
} as unknown as SaleDetailView;

const link = {
  history: [
    {
      dateText: "14/10/2026,\u00A009:05",
      key: "h1",
      text: HISTORY_TEXT,
      version: 1,
    },
  ],
} as unknown as SaleCustomerLink;

function textElement(text: string): HTMLElement {
  const found = Array.from(document.querySelectorAll<HTMLElement>("li, span"))
    .filter((element) => element.textContent?.includes(text))
    .at(-1);
  if (found === undefined) {
    throw new Error(`Sem elemento com o texto ${text}`);
  }
  return found;
}

afterEach(cleanup);

describe("o detalhe da venda não deixa palavra sozinha na última linha", () => {
  it("devoluções: a linha de cada item tem text-pretty e o texto segue igual", () => {
    render(<ReturnsHistory view={view} />);
    const line = textElement(RETURN_LINE);
    expect(line.tagName).toBe("LI");
    expect(line.classList.contains("text-pretty")).toBe(true);
    expect(line.textContent).toBe(RETURN_LINE);
  });

  it("histórico do cliente: o elemento do texto tem text-pretty e o texto segue igual", () => {
    render(<CustomerHistory framed link={link} />);
    const line = textElement(HISTORY_TEXT);
    expect(line.tagName).toBe("SPAN");
    expect(line.classList.contains("text-pretty")).toBe(true);
    expect(line.textContent).toBe(`14/10/2026,\u00A009:05 · ${HISTORY_TEXT}`);
  });
});
