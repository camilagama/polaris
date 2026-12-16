// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalHistoryBody } from "./goal-history";

const BOX_NAME = /^Mudanças da meta /;

const targetChanges = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { targetChanges } },
}));

vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));

interface Deferred {
  reject: (reason: unknown) => void;
  resolve: (value: unknown) => void;
}

function holdNextRead(): Deferred {
  let held: Deferred | undefined;
  targetChanges.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        held = { reject, resolve };
      })
  );
  return {
    reject: (reason) => held?.reject(reason),
    resolve: (value) => held?.resolve(value),
  };
}

const goalOf = (id: string) =>
  ({ id, kind: "net_sales", version: 1 }) as unknown as GoalReadModel;

function history(ids: string[]) {
  return (
    <>
      {ids.map((id) => (
        <GoalHistoryBody
          goal={goalOf(id)}
          key={id}
          open
          organizationId="o1"
          timezone="UTC"
        />
      ))}
      <button type="button">Outro controle</button>
    </>
  );
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function openInError(ids = ["g1"]) {
  for (const _id of ids) {
    targetChanges.mockRejectedValueOnce(new Error("falha"));
  }
  render(history(ids));
  await settle();
}

function retryButtons() {
  return screen.getAllByRole("button", { name: "Tentar novamente" });
}

function boxes() {
  return screen.getAllByRole("group", { name: BOX_NAME });
}

function focusFirstRetry() {
  const [retry] = retryButtons();
  if (!retry) {
    throw new Error("Tentar novamente ausente");
  }
  act(() => {
    retry.focus();
  });
  expect(document.activeElement).toBe(retry);
  return retry;
}

afterEach(() => {
  cleanup();
  targetChanges.mockReset();
});

describe("o foco das mudanças da meta ao tentar de novo", () => {
  it("o toque em Tentar novamente leva o foco à caixa da meta e ele fica lá quando a lista chega", async () => {
    await openInError();
    const retry = focusFirstRetry();
    const read = holdNextRead();

    fireEvent.click(retry);
    await settle();

    const [box] = boxes();
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" })
    ).toBeNull();
    expect(box?.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(box);

    await act(async () => {
      read.resolve({
        changes: [
          {
            changedAt: "2026-11-30T15:00:00.000Z",
            newTarget: "200000",
            previousTarget: "100000",
          },
        ],
      });
      await Promise.resolve();
    });

    expect(screen.getByRole("list")).toBeTruthy();
    expect(document.activeElement).toBe(box);
  });

  it("se a leitura falha de novo, o foco continua na caixa", async () => {
    await openInError();
    const retry = focusFirstRetry();
    const read = holdNextRead();

    fireEvent.click(retry);
    await settle();
    const [box] = boxes();
    expect(document.activeElement).toBe(box);

    await act(async () => {
      read.reject(new Error("falha"));
      await Promise.resolve();
    });

    expect(retryButtons()).toHaveLength(1);
    expect(document.activeElement).toBe(box);
  });

  it("com duas metas abertas, o foco vai à caixa da meta tocada", async () => {
    await openInError(["g1", "g2"]);
    const [, second] = retryButtons();
    if (!second) {
      throw new Error("segundo Tentar novamente ausente");
    }
    act(() => {
      second.focus();
    });
    holdNextRead();

    fireEvent.click(second);
    await settle();

    const [first, other] = boxes();
    expect(document.activeElement).toBe(other);
    expect(document.activeElement).not.toBe(first);
  });

  it("quem já foi a outro controle fica nele, e a lista que chega não rouba o foco", async () => {
    await openInError();
    const retry = focusFirstRetry();
    const read = holdNextRead();
    const other = screen.getByRole("button", { name: "Outro controle" });
    act(() => {
      other.focus();
    });

    fireEvent.click(retry);
    await settle();
    expect(document.activeElement).toBe(other);

    await act(async () => {
      read.resolve({ changes: [] });
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(other);
  });

  it("abrir o histórico não move o foco", async () => {
    targetChanges.mockResolvedValue({ changes: [] });
    render(history(["g1"]));
    await settle();

    expect(screen.getByText("O valor da meta nunca mudou.")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
  });
});
