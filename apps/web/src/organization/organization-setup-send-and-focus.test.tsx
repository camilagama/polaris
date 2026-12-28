// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { documentTitle } from "../app-shell/navigation-model";
import { SessionEndedNotice } from "../app-shell/session-ended-notice";
import { UNSENT_INPUT_WARNING } from "../lib/session-ended-text";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { OrganizationSetup } from "./organization-setup";
import { SETUP_SESSION_ENDED } from "./organization-setup-model";

const api = vi.hoisted(() => ({ createInitial: vi.fn() }));

vi.mock("../lib/orpc", () => ({
  orpcClient: { organization: { createInitial: api.createInitial } },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    read: () => Promise.resolve({ body: null, status: 401 }),
  },
}));

afterEach(() => {
  cleanup();
  api.createInitial.mockReset();
  document.title = "";
});

const nameField = () => screen.getByLabelText<HTMLInputElement>("Nome da loja");
const openButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Abrir loja" });

function typeName(value: string) {
  fireEvent.change(nameField(), { target: { value } });
}

function holdAnswer() {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<unknown>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  api.createInitial.mockReturnValueOnce(promise);
  return { reject, resolve };
}

const refusal = (code: string, status: number) =>
  Object.assign(new Error(code), { code, status });

async function send() {
  await act(async () => {
    fireEvent.click(openButton());
    await Promise.resolve();
  });
}

describe("sending the first store", () => {
  it("shows Abrindo… on a button that is off, sends once, and opens only after the answer", async () => {
    const onOpened = vi.fn();
    const answer = holdAnswer();
    render(<OrganizationSetup onOpened={onOpened} />);
    typeName("Loja Horizonte");

    await send();

    const busy = screen.getByRole<HTMLButtonElement>("button", {
      name: "Abrindo…",
    });
    expect(busy.disabled).toBe(true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    fireEvent.click(busy);
    expect(api.createInitial).toHaveBeenCalledTimes(1);
    expect(onOpened).not.toHaveBeenCalled();

    await act(async () => {
      answer.resolve(undefined);
      await Promise.resolve();
    });

    expect(onOpened).toHaveBeenCalledTimes(1);
  });

  it("gives the button back after a refusal, and the next try takes the old refusal off the screen", async () => {
    api.createInitial.mockRejectedValueOnce(
      refusal("SERVICE_UNAVAILABLE", 503)
    );
    render(<OrganizationSetup onOpened={vi.fn()} />);
    typeName("Loja Horizonte");

    await send();

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(openButton().disabled).toBe(false);

    holdAnswer();
    await send();

    expect(api.createInitial).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the browser from reloading the page on submit, which would lose what was typed", () => {
    render(<OrganizationSetup onOpened={vi.fn()} />);

    const notCancelled = fireEvent.submit(
      screen.getByRole("form", { name: "Abra a sua loja" })
    );

    expect(notCancelled).toBe(false);
  });
});

describe("where the focus goes after a refusal", () => {
  it("goes to the alert that says why the store was not opened", async () => {
    api.createInitial.mockRejectedValueOnce(
      refusal("SERVICE_UNAVAILABLE", 503)
    );
    render(<OrganizationSetup onOpened={vi.fn()} />);
    typeName("Loja Horizonte");

    await send();

    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });

  it("stays where it is when the session ended, since the shell notice is the one to read", async () => {
    const answer = holdAnswer();
    render(
      <>
        <button type="button">Entrar de novo</button>
        <OrganizationSetup onOpened={vi.fn()} />
      </>
    );
    typeName("Loja Horizonte");
    await send();
    const elsewhere = screen.getByRole("button", { name: "Entrar de novo" });
    act(() => {
      elsewhere.focus();
    });

    await act(async () => {
      answer.reject(refusal("UNAUTHORIZED", 401));
      await Promise.resolve();
    });

    expect(screen.getByRole("alert").textContent).toBe(SETUP_SESSION_ENDED);
    expect(document.activeElement).toBe(elsewhere);
  });
});

describe("what the first access holds and shows", () => {
  it("makes the session notice warn about typed work only when there is a name, not just spaces", () => {
    render(
      <>
        <SessionEndedNotice alone />
        <OrganizationSetup onOpened={vi.fn()} />
      </>
    );
    expect(screen.queryByText(UNSENT_INPUT_WARNING)).toBeNull();

    typeName("   ");
    expect(screen.queryByText(UNSENT_INPUT_WARNING)).toBeNull();

    typeName("Loja");
    expect(screen.getByText(UNSENT_INPUT_WARNING)).toBeTruthy();
  });

  it("names the tab after the screen and gives the title back on the way out", () => {
    document.title = "Início · Polaris";

    const view = render(<OrganizationSetup onOpened={vi.fn()} />);
    expect(document.title).toBe(documentTitle("Abra a sua loja"));

    view.unmount();
    expect(document.title).toBe("Início · Polaris");
  });

  it("announces the name as required", () => {
    render(<OrganizationSetup onOpened={vi.fn()} />);

    expect(nameField().required).toBe(true);
  });

  it("offers the support address under the card", () => {
    render(<OrganizationSetup onOpened={vi.fn()} />);

    const link = screen.getByRole("link", {
      name: `Escrever para o suporte: ${SUPPORT_EMAIL}`,
    });
    expect(link.getAttribute("href")).toContain(`mailto:${SUPPORT_EMAIL}`);
  });

  it("is one column, without the art half of the entry", () => {
    const view = render(<OrganizationSetup onOpened={vi.fn()} />);

    expect(view.container.querySelector("[data-entry-art]")).toBeNull();
  });
});
