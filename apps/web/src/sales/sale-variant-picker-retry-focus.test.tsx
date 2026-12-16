// @vitest-environment happy-dom
import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { getConfig } from "@testing-library/dom";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { FormEvent } from "react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VariantSearch } from "./sale-variant-picker";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const RETRY = "Tentar novamente";
const FIELD = "Produto ou variante";
const TYPED = "cinza";
const GRAY_SHIRT = "Camiseta Cinza";
const FAILED_SENTENCE = /Não foi possível/;

interface SearchResult {
  entries: InventoryBalanceEntryReadModel[];
  more: boolean;
}

type Answer = () => Promise<SearchResult>;

function entry(n: number, productName: string) {
  return {
    isDefaultVariant: true,
    listPrice: null,
    movingAverageCost: null,
    productId: "11111111-1111-4111-8111-111111111111",
    productName,
    productStatus: "active",
    quantity: 3,
    sku: `CAM-${n}`,
    updatedAt: "2026-10-09T12:00:00.000Z",
    values: [],
    variantId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    version: 1,
  } as InventoryBalanceEntryReadModel;
}

const failing: Answer = () => Promise.reject(new Error("offline"));

function deferred() {
  let settle: (result: SearchResult) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<SearchResult>((resolve) => {
      settle = resolve;
    });
  return {
    answer,
    resolve: () =>
      settle({
        entries: [entry(1, GRAY_SHIRT), entry(2, "Camiseta Cinza Clara")],
        more: false,
      }),
  };
}

let typedAnswers: Answer[] = [];
const picked = vi.fn();
const cancelled = vi.fn();
const submitted = vi.fn();

function localSearch(query: string) {
  if (query === "") {
    return Promise.resolve({
      entries: [entry(9, "Camiseta Aberta")],
      more: false,
    });
  }
  const next = typedAnswers.shift();
  return next ? next() : Promise.reject(new Error("unexpected_call"));
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function handleSubmit(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  submitted();
}

function mount(changing: boolean) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const user = userEvent.setup({ delay: null });
  render(
    <form onSubmit={handleSubmit}>
      <button type="button">Outro</button>
      <VariantSearch
        autoFocus={changing}
        error={undefined}
        id="line"
        localSearch={localSearch}
        onCancel={changing ? cancelled : undefined}
        onPick={picked}
        organizationId="org-1"
      />
    </form>
  );
  return user;
}

function field() {
  return screen.getByLabelText(FIELD) as HTMLInputElement;
}

function retryButton() {
  return screen.getByRole("button", { hidden: true, name: RETRY });
}

function listIsOpen() {
  return document.querySelector("[data-slot=combobox-content]") !== null;
}

type User = ReturnType<typeof userEvent.setup>;

async function failedSearch(changing: boolean, ...next: Answer[]) {
  typedAnswers = [failing, ...next];
  const user = mount(changing);
  if (!changing) {
    act(() => field().focus());
    fireEvent.click(field());
  }
  act(() => {
    fireEvent.change(field(), { target: { value: TYPED } });
    fireEvent.keyDown(field(), { key: "ArrowDown" });
  });
  await advance(400);
  expect(screen.getByText(FAILED_SENTENCE)).toBeTruthy();
  return user;
}

async function pressRetryByTouch(user: User) {
  await act(async () => {
    await user.click(retryButton());
  });
}

async function pressRetryByKeyboard(user: User) {
  await act(async () => {
    await user.tab();
  });
  expect(document.activeElement).toBe(retryButton());
  await act(async () => {
    await user.keyboard("{Enter}");
  });
}

const PRESSES = [
  ["toque", pressRetryByTouch],
  ["teclado (Tab até o botão e Enter)", pressRetryByKeyboard],
] as const;

const restoreWrapper = getConfig().asyncWrapper;

beforeEach(() => {
  vi.useFakeTimers();
  // the default wrapper waits on timers the fake clock never fires, which hangs every user-event call
  configure({ asyncWrapper: (callback) => callback() });
  typedAnswers = [];
  picked.mockReset();
  cancelled.mockReset();
  submitted.mockReset();
});

afterEach(() => {
  configure({ asyncWrapper: restoreWrapper });
  cleanup();
  vi.useRealTimers();
});

describe("Tentar novamente da busca de produto, em Vender", () => {
  describe.each(PRESSES)("por %s", (_how, press) => {
    it("leva o foco ao campo, mantém o texto e a lista aberta durante a leitura", async () => {
      const pending = deferred();
      const user = await failedSearch(false, pending.answer);
      await press(user);
      expect(document.activeElement).toBe(field());
      expect(field().value).toBe(TYPED);
      expect(listIsOpen()).toBe(true);
      expect(screen.queryByRole("button", { hidden: true, name: RETRY })).toBe(
        null
      );
    });

    it("escolhe com a seta para baixo e o Enter quando as opções chegam, sem enviar a venda", async () => {
      const pending = deferred();
      const user = await failedSearch(false, pending.answer);
      await press(user);
      act(() => pending.resolve());
      await advance(0);
      expect(screen.getAllByRole("option")).toHaveLength(2);
      await act(async () => {
        await user.keyboard("{ArrowDown}{Enter}");
      });
      expect(picked).toHaveBeenCalledTimes(1);
      expect(picked.mock.calls[0]?.[0].productName).toBe(GRAY_SHIRT);
      expect(submitted).not.toHaveBeenCalled();
    });

    it("mostra o aviso de novo na lista e deixa o foco no campo quando a leitura falha outra vez", async () => {
      const user = await failedSearch(false, failing);
      await press(user);
      await advance(0);
      expect(screen.getByText(FAILED_SENTENCE)).toBeTruthy();
      expect(retryButton()).toBeTruthy();
      expect(document.activeElement).toBe(field());
      expect(listIsOpen()).toBe(true);
    });

    it("em Trocar, não cancela a troca", async () => {
      const pending = deferred();
      const user = await failedSearch(true, pending.answer);
      await press(user);
      expect(cancelled).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(field());
      expect(listIsOpen()).toBe(true);
    });
  });

  it("em Trocar, Esc continua cancelando depois do Tentar novamente", async () => {
    const user = await failedSearch(true, deferred().answer);
    await pressRetryByTouch(user);
    expect(cancelled).not.toHaveBeenCalled();
    await act(async () => {
      await user.keyboard("{Escape}");
    });
    expect(cancelled).toHaveBeenCalled();
  });

  it("em Trocar, o toque fora continua cancelando depois do Tentar novamente", async () => {
    const user = await failedSearch(true, deferred().answer);
    await pressRetryByTouch(user);
    expect(cancelled).not.toHaveBeenCalled();
    await act(async () => {
      await user.click(screen.getByText("Outro"));
    });
    expect(cancelled).toHaveBeenCalled();
  });
});
