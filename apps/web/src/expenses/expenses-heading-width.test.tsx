// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { Heading } from "./expenses-page";

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: {} } }));

const noop = () => undefined;

afterEach(cleanup);

describe("a linha do título de Despesas", () => {
  it("fica na largura da lista (56 rem), com a ação dentro da moldura", () => {
    const { container } = render(<Heading busy={false} onNew={noop} />);
    const header = container.querySelector("header");
    expect(REGISTRY_LIST_WIDTH).toBe("max-w-4xl");
    expect(header?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    expect(header?.querySelector("[data-expense-new]")).not.toBeNull();
  });
});
