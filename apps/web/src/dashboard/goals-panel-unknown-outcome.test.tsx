// @vitest-environment happy-dom
import type { GoalReadModel } from "@polaris/contracts";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_FAULT_UNKNOWN } from "../lib/rpc-error";
import { GoalsPanel } from "./goals-panel";
import { useGoals } from "./use-goals";

const api = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  update: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    goal: {
      create: (input: unknown) => api.create(input),
      list: (input: unknown, options: unknown) => api.list(input, options),
      update: (input: unknown) => api.update(input),
    },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: <T,>(read: (signal: AbortSignal) => Promise<T>) =>
    read(new AbortController().signal),
}));
vi.mock("../subscription/limit-help", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../subscription/limit-help")>()),
  LimitHelp: (): ReactNode => null,
  useLimitHelp: () => ({ help: null, show: vi.fn() }),
}));

const GOAL = {
  achievedValue: null,
  createdAt: "2026-11-01T12:00:00.000Z",
  endsOn: "2026-12-31",
  id: "0199c2d0-0000-7000-8000-000000000001",
  kind: "net_sales",
  name: "Meta de dezembro",
  organizationId: "org-1",
  paused: false,
  progress: {
    percent: "30.0",
    periodEnded: false,
    reached: false,
    value: "1500.00",
  },
  settledAt: null,
  startsOn: "2026-12-01",
  status: "active",
  target: "5000.00",
  updatedAt: "2026-12-01T12:00:00.000Z",
  version: 1,
} as unknown as GoalReadModel;

const NAME_FIELD = { name: /^Nome/ };
const TARGET_FIELD = { name: /^Valor da meta/ };
const EDIT_BUTTON = { name: /^Editar/ };

function Screen() {
  const goals = useGoals("org-1");
  return (
    <GoalsPanel
      actionsHost={document.body}
      goals={goals}
      month="2026-12"
      organizationId="org-1"
      timezone="America/Sao_Paulo"
      today="2026-12-10"
    />
  );
}

function nameField(): HTMLInputElement {
  return screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement;
}

function submit() {
  const form = screen.getByRole("dialog").querySelector("form");
  if (!form) {
    throw new Error("o diálogo não tem formulário");
  }
  fireEvent.submit(form);
}

async function mountList(goals: GoalReadModel[]) {
  api.list.mockResolvedValue({ goals });
  render(<Screen />);
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));
  await screen.findByRole("button", EDIT_BUTTON);
}

async function mountEmpty() {
  api.list.mockResolvedValue({ goals: [] });
  render(<Screen />);
  await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));
  await screen.findByText("Nenhuma meta ainda.");
}

function fillCreate() {
  fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));
  fireEvent.change(screen.getByRole("textbox", NAME_FIELD), {
    target: { value: "Meta nova" },
  });
  fireEvent.change(screen.getByRole("textbox", TARGET_FIELD), {
    target: { value: "5000,00" },
  });
}

beforeEach(() => {
  for (const mock of Object.values(api)) {
    mock.mockReset();
  }
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

const READS_THAT_END: [string, () => void][] = [
  ["a releitura boa", () => undefined],
  [
    "a releitura que falha",
    () => api.list.mockRejectedValue(new Error("leitura falhou")),
  ],
];

describe("Nova meta: a escrita sem resposta", () => {
  for (const [label, arrange] of READS_THAT_END) {
    it(`deixa o formulário aberto com o digitado, com ${label}`, async () => {
      await mountEmpty();
      fillCreate();
      api.create.mockRejectedValue(new TypeError("Failed to fetch"));
      arrange();

      submit();

      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
      expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(nameField().value).toBe("Meta nova");
      expect(
        (screen.getByRole("textbox", TARGET_FIELD) as HTMLInputElement).value
      ).toBe("5000,00");
      expect(api.create).toHaveBeenCalledTimes(1);
    });
  }
});

describe("Editar meta: a escrita sem resposta", () => {
  async function openEdit() {
    await mountList([GOAL]);
    fireEvent.click(screen.getByRole("button", EDIT_BUTTON));
    await screen.findByRole("dialog");
    fireEvent.change(nameField(), { target: { value: "Outro nome" } });
  }

  for (const [label, arrange] of READS_THAT_END) {
    it(`deixa o diálogo aberto com o digitado, com ${label}`, async () => {
      await openEdit();
      api.update.mockRejectedValue({ status: 502 });
      arrange();

      submit();

      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
      expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(nameField().value).toBe("Outro nome");
      expect(api.update).toHaveBeenCalledTimes(1);
    });
  }

  it("mantém o digitado quando a releitura traz outra versão da meta", async () => {
    await openEdit();
    api.update.mockRejectedValue({ status: 504 });
    api.list.mockResolvedValue({
      goals: [{ ...GOAL, name: "Salvo antes da queda", version: 2 }],
    });

    submit();

    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(nameField().value).toBe("Outro nome");
  });

  it("mantém o digitado também quando o segundo envio falha depois de a versão ter trocado", async () => {
    await openEdit();
    api.update.mockRejectedValue({ status: 504 });
    api.list.mockResolvedValue({
      goals: [{ ...GOAL, name: "Salvo antes da queda", version: 2 }],
    });

    submit();
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
    await screen.findByText(CHANGE_FAULT_UNKNOWN);
    await waitFor(() => expect(nameField().disabled).toBe(false));
    submit();

    await waitFor(() => expect(api.update).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(nameField().disabled).toBe(false));
    expect(nameField().value).toBe("Outro nome");
    expect(api.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ expectedVersion: 2 })
    );
  });
});
