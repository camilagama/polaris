// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_LIST_WIDTH } from "../catalog/screen-parts";
import { ExpensesLoading } from "./expenses-loading";
import { Heading } from "./expenses-page";

vi.mock("../lib/orpc", () => ({ orpcClient: { expense: {} } }));

const noop = () => undefined;
/** The `xl` height (at least) and padding on a phone, the common ones back from 760 px, the whole line under the title. */
const CREATE_BUTTON = [
  "h-auto",
  "min-h-ctl-xl",
  "whitespace-normal",
  "min-[47.5rem]:whitespace-nowrap",
  "min-[47.5rem]:min-h-0",
  "px-4",
  "min-[47.5rem]:h-ctl-md",
  "min-[47.5rem]:px-3",
  "min-[47.5rem]:has-data-[icon=inline-start]:pl-2.5",
  "w-full",
  "min-[47.5rem]:w-auto",
];

afterEach(cleanup);

describe("a linha do título de Despesas", () => {
  it("fica na largura da lista (56 rem), com a ação dentro da moldura", () => {
    const { container } = render(<Heading busy={false} onNew={noop} />);
    const header = container.querySelector("header");
    expect(REGISTRY_LIST_WIDTH).toBe("max-w-4xl");
    expect(header?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
    expect(header?.querySelector("[data-expense-new]")).not.toBeNull();
  });

  it("o esqueleto guarda a mesma largura, para a ação não saltar ao carregar", () => {
    const { container } = render(<ExpensesLoading />);
    const titleRow = container.querySelector("[aria-hidden='true']");
    expect(titleRow?.classList.contains(REGISTRY_LIST_WIDTH)).toBe(true);
  });
});

describe("Nova despesa na linha do título", () => {
  it("é xl no celular e volta à altura e ao respiro comuns a partir de 760 px", () => {
    const { container } = render(<Heading busy={false} onNew={noop} />);
    const classes = container
      .querySelector("[data-expense-new]")
      ?.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(CREATE_BUTTON));
  });
});
