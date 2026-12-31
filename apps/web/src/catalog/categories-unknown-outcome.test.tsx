// @vitest-environment happy-dom

import { ORPCError } from "@orpc/client";
import type { CategoryReadModel } from "@polaris/contracts";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const list = vi.fn();
const create = vi.fn();
const archive = vi.fn();

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    category: {
      archive: (input: unknown) => archive(input),
      create: (input: unknown) => create(input),
      list: (input: unknown, options?: unknown) => list(input, options),
    },
  },
}));

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

import { StaticOrganizationProvider } from "../lib/current-organization";
import {
  ACCESS_DENIED_TEXT,
  CHANGE_FAILED_TEXT,
  CHANGE_FAULT_UNKNOWN,
} from "../lib/rpc-error";
import { type CategoryFailure, categoryErrorMessage } from "./categories-model";
import { CategoriesPage } from "./categories-page";

const ACTIONS: readonly CategoryFailure[] = [
  "create",
  "rename",
  "archive",
  "restore",
  "delete",
];
const NEW_CATEGORY_BUTTON = /Nova categoria/;
const ADD_CATEGORY_BUTTON = /Adicionar/;
const SERVER_FAULTS = [500, 502, 504] as const;

function category(name: string): CategoryReadModel {
  return {
    archivedAt: null,
    createdAt: "2026-10-14T12:00:00.000Z",
    deletedAt: null,
    id: "0199c2d0-0000-7000-8000-000000000041",
    name,
    organizationId: "org_1",
    status: "active",
    updatedAt: "2026-10-14T12:00:00.000Z",
  };
}

describe("the message of a category write whose outcome is unknown", () => {
  for (const action of ACTIONS) {
    it(`${action}: a dropped connection and a 5xx may have been saved`, () => {
      expect(
        categoryErrorMessage(new TypeError("Failed to fetch"), action)
      ).toBe(CHANGE_FAULT_UNKNOWN);
      for (const status of SERVER_FAULTS) {
        expect(categoryErrorMessage({ code: "INTERNAL", status }, action)).toBe(
          CHANGE_FAULT_UNKNOWN
        );
      }
    });

    it(`${action}: a 4xx and an error with a code only keep today's sentence`, () => {
      expect(categoryErrorMessage({ status: 400 }, action)).toBe(
        CHANGE_FAILED_TEXT
      );
      expect(
        categoryErrorMessage({ code: "INTERNAL_SERVER_ERROR" }, action)
      ).toBe(CHANGE_FAILED_TEXT);
    });
  }

  it("reading the list says the categories did not load", () => {
    expect(categoryErrorMessage(new TypeError("Failed to fetch"))).toBe(
      "Não foi possível carregar as categorias: a conexão falhou. Tente novamente."
    );
    for (const status of SERVER_FAULTS) {
      expect(categoryErrorMessage({ status })).toBe(
        "Não foi possível carregar as categorias. Tente novamente."
      );
    }
  });
});

function renderPage() {
  return render(
    <StaticOrganizationProvider
      organization={{
        id: "org_1",
        name: "Loja do teste",
        role: "owner",
        timezone: "America/Sao_Paulo",
      }}
    >
      <CategoriesPage />
    </StaticOrganizationProvider>
  );
}

async function submitNewCategory(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole("button", { name: NEW_CATEGORY_BUTTON })
  );
  const dialog = await screen.findByRole("dialog");
  const field = within(dialog).getByRole("textbox", {
    name: "Nome da categoria",
  });
  await user.type(field, "Blusas");
  await user.click(
    within(dialog).getByRole("button", { name: ADD_CATEGORY_BUTTON })
  );
  return { dialog, field };
}

describe("creating a category whose outcome is unknown", () => {
  beforeEach(() => {
    list.mockResolvedValue({ categories: [category("Camisetas")] });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  const doubts: ReadonlyArray<readonly [string, () => unknown]> = [
    ["a dropped connection", () => new TypeError("Failed to fetch")],
    ["a 502", () => new ORPCError("BAD_GATEWAY", { status: 502 })],
    ["a 503", () => new ORPCError("SERVICE_UNAVAILABLE")],
  ];

  for (const [label, makeError] of doubts) {
    it(`${label} reads the list once, keeps the form and the name, and sends nothing again`, async () => {
      const user = userEvent.setup();
      create.mockRejectedValue(makeError());
      renderPage();
      const { dialog, field } = await submitNewCategory(user);

      expect(
        await within(dialog).findByText(CHANGE_FAULT_UNKNOWN)
      ).toBeTruthy();
      expect((field as HTMLInputElement).value).toBe("Blusas");
      expect(list).toHaveBeenCalledTimes(2);
      expect(create).toHaveBeenCalledTimes(1);
    });
  }

  it("a read of the list that fails does not change the message of the form", async () => {
    const user = userEvent.setup();
    list
      .mockResolvedValueOnce({ categories: [category("Camisetas")] })
      .mockRejectedValue(new ORPCError("FORBIDDEN"));
    create.mockRejectedValue(new ORPCError("BAD_GATEWAY", { status: 502 }));
    renderPage();
    const { dialog } = await submitNewCategory(user);

    expect(await within(dialog).findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(await screen.findByText(ACCESS_DENIED_TEXT)).toBeTruthy();
    expect(within(dialog).getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("a repeated name does not read the list", async () => {
    const user = userEvent.setup();
    create.mockRejectedValue(new ORPCError("CONFLICT"));
    renderPage();
    const { dialog } = await submitNewCategory(user);

    expect(
      await within(dialog).findByText(
        "Já existe uma categoria com esse nome nesta loja. Veja também Arquivadas e Excluídas. Nome de categoria excluída não pode ser usado de novo."
      )
    ).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });
});

describe("the sentence of a write in doubt does not wait for the read of the list", () => {
  beforeEach(() => {
    list.mockResolvedValue({ categories: [category("Camisetas")] });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("shows the sentence with the name typed and the button free while the read is held, and keeps it when the read ends", async () => {
    const user = userEvent.setup();
    let release: (value: { categories: CategoryReadModel[] }) => void = () =>
      undefined;
    list
      .mockResolvedValueOnce({ categories: [category("Camisetas")] })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          release = resolve;
        })
      );
    create.mockRejectedValue(new ORPCError("BAD_GATEWAY", { status: 502 }));
    renderPage();
    const { dialog, field } = await submitNewCategory(user);

    expect(await within(dialog).findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect((field as HTMLInputElement).value).toBe("Blusas");
    await waitFor(() =>
      expect(
        (
          within(dialog).getByRole("button", {
            name: ADD_CATEGORY_BUTTON,
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false)
    );
    expect(list).toHaveBeenCalledTimes(2);

    release({ categories: [category("Camisetas"), category("Regatas")] });

    expect(await screen.findByText("Regatas")).toBeTruthy();
    expect(within(dialog).getByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("archiving shows the sentence on the page and reads the list once", async () => {
    const user = userEvent.setup();
    archive.mockRejectedValue(new ORPCError("BAD_GATEWAY", { status: 502 }));
    renderPage();
    await user.click(
      await screen.findByRole("button", { name: "Mais ações para Camisetas" })
    );
    await user.click(await screen.findByRole("menuitem", { name: "Arquivar" }));

    expect(await screen.findByText(CHANGE_FAULT_UNKNOWN)).toBeTruthy();
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(archive).toHaveBeenCalledTimes(1);
  });
});
