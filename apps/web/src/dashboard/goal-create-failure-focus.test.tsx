// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalsPanel } from "./goals-panel";

/**
 * "Criar meta" is disabled while the request runs, so the browser drops the focus from it. When the server then
 * fails, the form stays open with its notice and the focus has to go to that notice, as it does for the plan's limit
 * and for the edit of a goal. The panel, the form and the commands are the real ones; only the network, the plan's
 * help and the organization are replaced.
 */

const api = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { goal: { create: (input: unknown) => api.create(input) } },
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-1",
  }),
}));
vi.mock("../subscription/limit-help", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../subscription/limit-help")>()),
  LimitHelp: (): ReactNode => null,
  useLimitHelp: () => ({ help: null, show: vi.fn() }),
}));

const NAME_FIELD = { name: /^Nome/ };
const TARGET_FIELD = { name: /^Valor da meta/ };
const CREATE_BUTTON = /^(Criar meta|Salvando)/;

function deferred() {
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<never>((_, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

function openForm() {
  const host = document.createElement("div");
  document.body.append(host);
  render(
    <GoalsPanel
      actionsHost={host}
      goals={{
        reload: () => Promise.resolve(true),
        state: { error: null, goals: [], isLoading: false },
      }}
      month="2026-12"
      organizationId="org-1"
      timezone="America/Sao_Paulo"
      today="2026-12-01"
    />
  );
  fireEvent.click(screen.getByRole("button", { name: "Nova meta" }));
}

function typeInto(name: RegExp, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name }), {
    target: { value },
  });
}

function createButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: CREATE_BUTTON });
}

function submit() {
  const form = screen.getByRole("dialog").querySelector("form");
  if (!form) {
    throw new Error("o diálogo não tem formulário");
  }
  createButton().focus();
  fireEvent.submit(form);
}

/**
 * What the browser does when the focused button turns `disabled`: the focus is released to the page. `blur()` is
 * enough for most controls, but happy-dom keeps a disabled button as the active element, so the body takes it.
 */
async function releaseFocusWhileSending() {
  await waitFor(() => expect(createButton().disabled).toBe(true));
  const focused = document.activeElement;
  if (focused instanceof HTMLElement) {
    focused.blur();
  }
  if (document.activeElement !== document.body) {
    document.body.tabIndex = -1;
    document.body.focus();
  }
  expect(document.activeElement).toBe(document.body);
}

/** The notice is the alert holding the failure text; it is what takes the focus. */
async function failOnce() {
  const request = deferred();
  api.create.mockReturnValueOnce(request.promise);
  submit();
  await releaseFocusWhileSending();
  request.reject(new Error("falhou"));
  await waitFor(() => {
    const notice = screen.getByRole("alert");
    expect(document.activeElement).toBe(notice);
  });
}

beforeEach(() => {
  api.create.mockReset();
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  document.body.removeAttribute("tabindex");
});

describe("Nova meta: a falha ao criar", () => {
  it("o formulário segue aberto, com o que foi digitado, e o foco termina no aviso", async () => {
    openForm();
    typeInto(NAME_FIELD.name, "Meta de dezembro");
    typeInto(TARGET_FIELD.name, "5000,00");

    await failOnce();

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(
      (screen.getByRole("textbox", NAME_FIELD) as HTMLInputElement).value
    ).toBe("Meta de dezembro");
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("o valor digitado na meta continua no campo", async () => {
    openForm();
    typeInto(NAME_FIELD.name, "Meta de dezembro");
    typeInto(TARGET_FIELD.name, "5000,00");

    await failOnce();

    expect(
      (screen.getByRole("textbox", TARGET_FIELD) as HTMLInputElement).value
    ).toBe("5000,00");
  });

  it("uma segunda falha igual leva o foco ao aviso outra vez", async () => {
    openForm();
    typeInto(NAME_FIELD.name, "Meta de dezembro");
    typeInto(TARGET_FIELD.name, "5000,00");

    await failOnce();
    const firstText = screen.getByRole("alert").textContent;
    await waitFor(() => expect(createButton().disabled).toBe(false));

    await failOnce();

    expect(screen.getByRole("alert").textContent).toBe(firstText);
    expect(api.create).toHaveBeenCalledTimes(2);
  });
});
